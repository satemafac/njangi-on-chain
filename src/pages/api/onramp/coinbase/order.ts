// POST /api/onramp/coinbase/order: one Apple Pay guest checkout for USDC on
// Sui, run by Coinbase in its embedded checkout, or a price for one.
//
// Body: { walletAddress, paymentAmount, quote? }. Nothing else is accepted:
// the destination, the country and the buyer reference are all the server's.
// - walletAddress is the account the page shows. It must be the signed-in
//   session's address, and the order goes to the session's address.
// - paymentAmount is US dollars; Coinbase's fee comes out of it, and the
//   quote shows that fee before the member continues.
// - quote: true prices the order without creating it.
//
// An order answers only the single-use payment link. One order per tap on
// Continue: the route never pre-creates orders, and a reload or retry needs a
// new one. Orders have their own rate-limit bucket, peeked before and
// consumed only after Coinbase created the order.
//
// The checks run in the order of the session route (session.ts): provider
// flag, network, configuration, client IP, body, sanctioned location, US
// location, sign-in, wallet screen, then the drift check. Three differences:
// a US state where Coinbase sells no USDC on Sui (New York) is refused
// before the sign-in, the drift check refuses when it cannot run (a failed
// read is not "no drift"), and there is no CORS: only this app's own pages
// may call it.
import type { NextApiRequest, NextApiResponse } from 'next';
import { z } from 'zod';
import {
  CoinbaseOnrampError,
  CoinbaseOnrampService,
  type CoinbaseOrderQuote,
  maskWalletAddress,
} from '@/services/coinbase-onramp-service';
import {
  createOnrampRequestLogger,
  hashForLogs,
  upstreamErrorLogFields,
} from '@/lib/onramp-logging';
import { isSanctionedCountry } from '@/lib/ramp-geo';
import { screenRampWallet } from '@/lib/ramp-wallet-screen';
import { cardRampLocation } from '@/lib/ramp-location';
import {
  getDriftStatusForAddress,
  addressDriftErrorBody,
} from '@/lib/zklogin-address-bindings';
import { getTrustedClientIp } from '@/lib/trusted-client-ip';
import { requireSignedInAddress, signedInFailureFields } from '@/lib/session-auth';
import { hasAcceptedAllLegalDocs } from '@/lib/legal-acceptance-server';
import { isRampEnabled, isRampRefusedForNetwork } from '@/config/feature-flags';
import { getCanonicalBaseOrigin } from '@/lib/canonical-host';
import { consumeRateLimit, peekRateLimit } from '@/lib/rate-limit';
import { rateLimitKey } from '@/lib/rate-limit-key';
import {
  isOnrampSandbox,
  onrampUserRef,
  readOnrampUserRefSalt,
} from '@/lib/onramp-user-ref';

type ErrorResponse = {
  provider: 'coinbase';
  error: string;
  message: string;
  requiresReauth?: true;
  previousAddresses?: string[];
  /** LEGAL_ACCEPTANCE_REQUIRED: the documents still to accept. */
  missing?: string[];
};

type QuoteResponse = { provider: 'coinbase'; quote: CoinbaseOrderQuote };
type OrderResponse = { provider: 'coinbase'; paymentLinkUrl: string };
type OrderRouteResponse = QuoteResponse | OrderResponse | ErrorResponse;

/** Coinbase's weekly guest checkout limit; nothing above it can succeed. */
export const MAX_PAYMENT_USD = 500;
export const MIN_PAYMENT_USD = 1;

// A cheap in-memory shield in front of the session read, as in session.ts.
const REQUESTS_PER_MINUTE_PER_IP = 20;
const ipMinuteWindows = new Map<string, { count: number; resetAt: number }>();

// Durable limits (src/lib/rate-limit.ts), peeked before the Coinbase call and
// consumed after it succeeded. Ten-minute windows.
const LIMIT_WINDOW_MS = 10 * 60 * 1000;
export const ORDER_LIMITS = { perMember: 5, perIp: 15 } as const;
export const QUOTE_LIMITS = { perMember: 60, perIp: 120 } as const;

const orderBodySchema = z
  .object({
    walletAddress: z
      .string()
      .trim()
      .regex(/^0x[a-fA-F0-9]{1,64}$/, 'Invalid Sui wallet address format'),
    paymentAmount: z
      .union([z.number(), z.string().trim().regex(/^\d+(\.\d{1,2})?$/).transform(Number)])
      .refine(
        (value) =>
          Number.isFinite(value) && value >= MIN_PAYMENT_USD && value <= MAX_PAYMENT_USD,
      )
      .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6),
    quote: z.boolean().optional().default(false),
  })
  .strict();

function setSecurityHeaders(res: NextApiResponse): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
}

/** Only this app's own pages: an Origin header, when sent, must be this host. */
function isSameOrigin(req: NextApiRequest): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function withinIpMinuteLimit(ip: string): boolean {
  const now = Date.now();
  const current = ipMinuteWindows.get(ip);
  if (!current || current.resetAt <= now) {
    ipMinuteWindows.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (current.count >= REQUESTS_PER_MINUTE_PER_IP) return false;
  current.count += 1;
  return true;
}

function readBody(req: NextApiRequest): unknown {
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body) as unknown;
    } catch {
      return req.body;
    }
  }
  return req.body;
}

/** The host Coinbase frames the checkout on: this app's canonical one. */
function checkoutDomain(): string | null {
  const origin = getCanonicalBaseOrigin();
  if (!origin) return null;
  try {
    return new URL(origin).hostname;
  } catch {
    return null;
  }
}

function refuse(
  res: NextApiResponse<OrderRouteResponse>,
  status: number,
  error: string,
  message: string,
  extra: Partial<ErrorResponse> = {},
) {
  return res.status(status).json({ provider: 'coinbase', error, message, ...extra });
}

const TRY_AGAIN = 'Apple Pay checkout is temporarily unavailable. Please try again.';
const NOT_US = 'Apple Pay checkout is available in the United States only.';
const NOT_HERE =
  "Apple Pay checkout isn't available where you are. You can still send USDC from an exchange.";
const ACCEPT_TERMS_FIRST =
  'Please accept our terms and privacy policy first. Reload this page to review them.';

/**
 * US states (x-vercel-ip-country-region) where Coinbase's Buy Options list
 * USDC without the Sui network.
 */
export const NO_SUI_USDC_REGIONS: ReadonlySet<string> = new Set(['NY']);

/** Coinbase's sandbox replaces the real Apple Pay sheet only with this on the link. */
function withSandboxPaySheet(url: string): string {
  const link = new URL(url);
  link.searchParams.set('useApplePaySandbox', 'true');
  return link.toString();
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<OrderRouteResponse>,
) {
  setSecurityHeaders(res);
  const logger = createOnrampRequestLogger(req, res, '/api/onramp/coinbase/order');

  if (!isSameOrigin(req)) {
    logger.warn('order_cross_origin', { origin: req.headers.origin });
    return refuse(res, 403, 'CORS_FORBIDDEN', 'Origin is not allowed.');
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return refuse(res, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
  }

  if (!isRampEnabled('coinbase')) {
    logger.warn('order_provider_disabled');
    return refuse(
      res,
      503,
      'COINBASE_DISABLED',
      'Coinbase onramp is not enabled in this environment.',
    );
  }

  // Every card ramp is refused on a testnet deployment (NJA-5392), as in the
  // session routes: Coinbase sells real USDC on Sui mainnet.
  if (isRampRefusedForNetwork()) {
    logger.warn('order_network_refused');
    return refuse(res, 503, 'RAMP_TESTNET', 'Coinbase onramp is not available on testnet.');
  }

  const salt = readOnrampUserRefSalt();
  const domain = checkoutDomain();
  if (!salt || !domain) {
    logger.error('order_not_configured', { hasSalt: Boolean(salt), hasDomain: Boolean(domain) });
    return refuse(res, 503, 'COINBASE_NOT_CONFIGURED', TRY_AGAIN);
  }

  const clientIp = getTrustedClientIp(req);
  if (!clientIp) {
    logger.warn('order_ip_missing');
    return refuse(res, 400, 'IP_REQUIRED', 'Unable to determine client IP.');
  }

  if (!withinIpMinuteLimit(clientIp)) {
    logger.warn('order_rate_limited', { scope: 'ip_minute', ipHash: hashForLogs(clientIp) });
    res.setHeader('Retry-After', '60');
    return refuse(res, 429, 'RATE_LIMITED', 'Too many requests. Please wait and try again.');
  }

  const parsed = orderBodySchema.safeParse(readBody(req));
  if (!parsed.success) {
    // Only an amount problem gets the amount message; anything else in the
    // body (a bad address, an extra field, a non-boolean quote) is generic.
    const onlyAmount = parsed.error.issues.every((issue) => issue.path[0] === 'paymentAmount');
    logger.warn('order_validation_failed', {
      ipHash: hashForLogs(clientIp),
      fields: [...new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? '')))],
    });
    return refuse(
      res,
      400,
      'VALIDATION_ERROR',
      onlyAmount
        ? `Enter an amount between $${MIN_PAYMENT_USD} and $${MAX_PAYMENT_USD}, in dollars and cents.`
        : 'Invalid request.',
    );
  }
  const { walletAddress: shownAddress, paymentAmount, quote: isQuote } = parsed.data;

  // Location comes from the edge only, never from the body.
  const edgeCountry = (req.headers['x-vercel-ip-country'] as string | undefined)
    ?.trim()
    .toUpperCase();
  const edgeRegion = (req.headers['x-vercel-ip-country-region'] as string | undefined)
    ?.trim()
    .toUpperCase();
  if (isSanctionedCountry(edgeCountry, edgeRegion)) {
    logger.info('order_blocked_region', { ipHash: hashForLogs(clientIp) });
    return refuse(res, 403, 'BLOCKED_REGION', 'This service is not available in your region.');
  }

  const location = cardRampLocation(req);
  if (!location.allowed) {
    logger.info('order_unsupported_region', {
      country: location.country ?? 'unknown',
      ipHash: hashForLogs(clientIp),
    });
    return refuse(res, 400, 'UNSUPPORTED_REGION', NOT_US);
  }

  // Coinbase sells no USDC on the Sui network in New York. Refuse there from
  // the edge region, before the sign-in check and any call to Coinbase.
  if (edgeRegion && NO_SUI_USDC_REGIONS.has(edgeRegion)) {
    logger.info('order_region_not_offered', { region: edgeRegion, ipHash: hashForLogs(clientIp) });
    return refuse(res, 400, 'NOT_AVAILABLE_HERE', NOT_HERE);
  }

  // The order is only ever for the signed-in member's own wallet.
  const auth = await requireSignedInAddress(req, shownAddress);
  if (!auth.ok) {
    logger.warn('order_sign_in_refused', { code: auth.code, ipHash: hashForLogs(clientIp) });
    return res.status(auth.status).json({ provider: 'coinbase', ...signedInFailureFields(auth) });
  }
  const destinationAddress = auth.address;
  const { iss, sub } = auth.account;
  if (!iss || !sub) {
    // A session from before `iss` was recorded: a fresh sign-in records it.
    logger.warn('order_identity_incomplete', {
      walletAddress: maskWalletAddress(destinationAddress),
    });
    return refuse(res, 401, 'AUTH_REQUIRED', 'Please sign in again to continue.', {
      requiresReauth: true,
    });
  }

  // The member must have accepted the CURRENT terms, privacy policy and risk
  // disclosure (src/lib/legal-acceptance.ts) before anything about them goes
  // to Coinbase: the privacy policy is what describes this flow. The modal
  // alone (LegalAcceptanceGate) is not enough, since a direct call never sees
  // it; join-requests/create.ts enforces it the same way. Checked before the
  // sanctions screen, so a member who has not accepted leaves no screen row.
  // A read that fails is not an answer: refuse and ask for a retry.
  let legal: Awaited<ReturnType<typeof hasAcceptedAllLegalDocs>>;
  try {
    legal = await hasAcceptedAllLegalDocs(sub, auth.account.aud);
  } catch (error) {
    logger.error('order_legal_check_unavailable', {
      walletAddress: maskWalletAddress(destinationAddress),
      error: error instanceof Error ? error.message : String(error),
    });
    return refuse(res, 503, 'LEGAL_CHECK_UNAVAILABLE', TRY_AGAIN);
  }
  if (!legal.accepted) {
    logger.info('order_legal_acceptance_required', {
      walletAddress: maskWalletAddress(destinationAddress),
      missing: legal.missing,
    });
    return refuse(res, 403, 'LEGAL_ACCEPTANCE_REQUIRED', ACCEPT_TERMS_FIRST, {
      missing: legal.missing,
    });
  }

  const walletScreen = await screenRampWallet(destinationAddress);
  if (walletScreen.refused) {
    logger.warn('order_sanctions_blocked', {
      reason: walletScreen.reason,
      walletAddress: maskWalletAddress(destinationAddress),
    });
    return refuse(res, walletScreen.status, walletScreen.error, walletScreen.message);
  }

  // Unlike the session routes, refuse when the drift check cannot run.
  const drift = await getDriftStatusForAddress(destinationAddress);
  if (drift.drifted) {
    logger.warn('order_address_drift_blocked', {
      walletAddress: maskWalletAddress(destinationAddress),
      previousCount: drift.previousAddresses.length,
    });
    return res.status(409).json({
      provider: 'coinbase',
      ...addressDriftErrorBody(drift.previousAddresses),
    });
  }
  if (drift.status === 'unavailable') {
    logger.error('order_drift_check_unavailable', {
      walletAddress: maskWalletAddress(destinationAddress),
    });
    return refuse(res, 503, 'DRIFT_CHECK_UNAVAILABLE', TRY_AGAIN);
  }

  const limits = isQuote ? QUOTE_LIMITS : ORDER_LIMITS;
  const scope = isQuote ? 'onramp-quote' : 'onramp-order';
  const memberLimit = {
    key: rateLimitKey(`${scope}-member`, destinationAddress.toLowerCase()),
    limit: limits.perMember,
    windowMs: LIMIT_WINDOW_MS,
  };
  const ipLimit = {
    key: rateLimitKey(`${scope}-ip`, clientIp),
    limit: limits.perIp,
    windowMs: LIMIT_WINDOW_MS,
  };
  const [memberPeek, ipPeek] = await Promise.all([
    peekRateLimit(memberLimit),
    peekRateLimit(ipLimit),
  ]);
  if (!memberPeek.allowed || !ipPeek.allowed) {
    const exhausted = [memberPeek, ipPeek].filter((peek) => !peek.allowed);
    const retryAfter = Math.max(
      1,
      Math.ceil(Math.max(...exhausted.map((peek) => peek.resetMs)) / 1000),
    );
    logger.warn('order_rate_limited', {
      scope: memberPeek.allowed ? 'ip' : 'member',
      quote: isQuote,
      ipHash: hashForLogs(clientIp),
    });
    res.setHeader('Retry-After', String(retryAfter));
    return refuse(res, 429, 'RATE_LIMITED', 'Too many requests. Please wait and try again.');
  }

  const orderInput = {
    destinationAddress,
    paymentAmount: paymentAmount.toFixed(2),
    partnerUserRef: onrampUserRef({ salt, iss, sub, sandbox: isOnrampSandbox() }),
    clientIp,
    domain,
    correlationId: logger.correlationId,
  };

  // After Coinbase answered, a failed count must not cost the member the
  // answer: an order's link is single-use and cannot be fetched again.
  const countRequest = async () => {
    try {
      await Promise.all([consumeRateLimit(memberLimit), consumeRateLimit(ipLimit)]);
    } catch (error) {
      logger.error('order_rate_limit_consume_failed', {
        quote: isQuote,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  try {
    const service = new CoinbaseOnrampService();
    if (isQuote) {
      const quote = await service.quoteOrder(orderInput);
      await countRequest();
      return res.status(200).json({ provider: 'coinbase', quote });
    }

    const order = await service.createOrder(orderInput);
    await countRequest();
    logger.info('order_created', {
      ipHash: hashForLogs(clientIp),
      walletAddress: maskWalletAddress(destinationAddress),
      paymentTotal: order.paymentTotal,
      sandbox: isOnrampSandbox(),
    });
    // The sandbox's own reference prefix and this link flag go together:
    // isOnrampSandbox() is false on production, so real links stay as sent.
    const paymentLinkUrl = isOnrampSandbox()
      ? withSandboxPaySheet(order.paymentLinkUrl)
      : order.paymentLinkUrl;
    return res.status(200).json({ provider: 'coinbase', paymentLinkUrl });
  } catch (error) {
    if (error instanceof CoinbaseOnrampError) {
      const cause = (error as Error & { cause?: { status?: unknown; body?: unknown } }).cause;
      logger.error('order_failed', {
        code: error.code,
        statusCode: error.statusCode,
        upstreamStatus: typeof cause?.status === 'number' ? cause.status : undefined,
        upstreamBodyPreview:
          typeof cause?.body === 'string' ? cause.body.slice(0, 300) : undefined,
        // The preview above is cut short by the logger; these are what
        // Coinbase said, in fields that survive it.
        ...upstreamErrorLogFields(cause?.body),
        quote: isQuote,
        walletAddress: maskWalletAddress(destinationAddress),
      });
      return refuse(
        res,
        error.statusCode,
        error.code,
        error.exposeMessage ? error.message : TRY_AGAIN,
      );
    }

    logger.error('order_unexpected_failure', {
      quote: isQuote,
      walletAddress: maskWalletAddress(destinationAddress),
      error,
    });
    return refuse(res, 500, 'INTERNAL_ERROR', TRY_AGAIN);
  }
}
