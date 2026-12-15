// POST /api/onramp/coinbase/order-events: Coinbase's CDP webhook (v2) for
// onramp transaction events, including Apple Pay checkout orders.
//
// Record only. Each verified event from PROCESSING on is written to the
// server log, once per delivery (src/lib/onramp-order-events.ts). Nothing
// here moves funds, signs, notifies a member or calls Coinbase.
//
// The signature is CDP's X-Webhook-Signature over the raw bytes, with a
// five-minute window (src/lib/cdp-webhook-signature.ts). The secret is the
// one the subscription was created with: COINBASE_ONRAMP_EVENTS_SECRET.
// Coinbase calls this server to server, so it sends no CORS headers.
//
// Answers: 200 once an event is recorded or deliberately dropped, so Coinbase
// does not retry it or disable the subscription; 401 for a missing, wrong or
// stale signature; 503 while the secret is not configured.
import type { NextApiRequest, NextApiResponse } from 'next';
import { maskWalletAddress } from '@/services/coinbase-onramp-service';
import { createOnrampRequestLogger, hashForLogs } from '@/lib/onramp-logging';
import { registerWebhookEvent } from '@/lib/webhook-dedupe';
import { verifyCdpWebhookSignature } from '@/lib/cdp-webhook-signature';
import { deliveryKey, isRecordedStatus, orderRecordFrom } from '@/lib/onramp-order-events';

// The signature covers the exact bytes Coinbase sent: never a re-serialized body.
export const config = {
  api: {
    bodyParser: false,
  },
};

/** Coinbase's events are a few kilobytes; anything far larger is not one. */
export const MAX_BODY_BYTES = 64 * 1024;

/** Dedupe namespace, apart from the older webhook's 'coinbase'. */
const DEDUPE_PROVIDER = 'coinbase-order-events';

type EventsResponse =
  | { ok: true; recorded: boolean; duplicate: boolean }
  | { ok: false; error: string; message: string };

class BodyTooLargeError extends Error {}

function readRawBody(req: NextApiRequest): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk) => {
      const buffer = Buffer.from(chunk);
      size += buffer.length;
      if (size > MAX_BODY_BYTES) {
        reject(new BodyTooLargeError());
        return;
      }
      chunks.push(buffer);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function header(req: NextApiRequest, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse<EventsResponse>) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const logger = createOnrampRequestLogger(req, res, '/api/onramp/coinbase/order-events');
  const fail = (status: number, error: string, message: string) =>
    res.status(status).json({ ok: false, error, message });

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return fail(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
  }

  const secret = process.env.COINBASE_ONRAMP_EVENTS_SECRET?.trim();
  if (!secret) {
    logger.error('order_events_secret_missing');
    return fail(503, 'WEBHOOK_SECRET_MISSING', 'Coinbase order events are not configured.');
  }

  const signature = header(req, 'x-webhook-signature') ?? header(req, 'x-hook0-signature');
  if (!signature) {
    logger.warn('order_events_signature_missing');
    return fail(401, 'SIGNATURE_REQUIRED', 'Missing webhook signature.');
  }

  let rawBody: string;
  try {
    rawBody = await readRawBody(req);
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      logger.warn('order_events_body_too_large');
      return fail(413, 'PAYLOAD_TOO_LARGE', 'Webhook body is too large.');
    }
    logger.warn('order_events_body_read_failed');
    return fail(400, 'INVALID_PAYLOAD', 'Unable to read the webhook body.');
  }

  const check = verifyCdpWebhookSignature({ header: signature, rawBody, secret, headers: req.headers });
  if (!check.ok) {
    logger.warn('order_events_signature_invalid', { reason: check.reason });
    return fail(401, 'INVALID_SIGNATURE', 'Invalid webhook signature.');
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    logger.warn('order_events_payload_invalid');
    return fail(400, 'INVALID_PAYLOAD', 'Webhook body is not JSON.');
  }

  const record = orderRecordFrom(body, header(req, 'x-event-type'));
  if (!record) {
    // Signed by Coinbase but not an onramp event this route reads: drop it
    // without a retry.
    logger.info('order_events_ignored', { eventType: header(req, 'x-event-type') ?? null });
    return res.status(200).json({ ok: true, recorded: false, duplicate: false });
  }

  if (!isRecordedStatus(record.status)) {
    // Before the buyer committed payment: not recorded.
    logger.info('order_events_before_payment', { orderId: record.orderId, status: record.status });
    return res.status(200).json({ ok: true, recorded: false, duplicate: false });
  }

  // Fails open when the database errors (webhook-dedupe.ts): at worst one
  // event is logged twice.
  const duplicate = await registerWebhookEvent(DEDUPE_PROVIDER, deliveryKey(record, header(req, 'x-event-id')));

  logger.info(duplicate ? 'order_event_duplicate' : 'order_event_recorded', {
    eventType: record.eventType,
    orderId: record.orderId,
    status: record.status,
    paymentTotal: record.paymentTotal,
    paymentCurrency: record.paymentCurrency,
    purchaseAmount: record.purchaseAmount,
    purchaseCurrency: record.purchaseCurrency,
    network: record.network,
    txHash: record.txHash,
    destination: record.destinationAddress ? maskWalletAddress(record.destinationAddress) : undefined,
    buyerRefHash: record.partnerUserRef ? hashForLogs(record.partnerUserRef) : undefined,
    sandbox: record.sandbox,
    updatedAt: record.updatedAt,
    signedAt: check.timestamp,
  });
  if (!duplicate && (record.network !== 'sui' || record.purchaseCurrency !== 'USDC')) {
    // Every order Njangi creates is USDC on Sui; anything else is worth a look.
    logger.warn('order_event_unexpected_asset', {
      orderId: record.orderId,
      network: record.network ?? null,
      purchaseCurrency: record.purchaseCurrency ?? null,
    });
  }

  return res.status(200).json({ ok: true, recorded: !duplicate, duplicate });
}
