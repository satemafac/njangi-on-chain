// cdp-webhook-signature.ts: checks the signature Coinbase's CDP webhooks
// (v2) send in `X-Webhook-Signature` (the same value in the deprecated
// `X-Hook0-Signature`):
//
//   t=<unix seconds>,v0=<hex>,h=<header names>,v1=<hex>
//
//   v0 = HMAC-SHA256(secret, `${t}.${rawBody}`)
//   v1 = HMAC-SHA256(secret, `${t}.${h}.${values of the h headers, joined by "."}.${rawBody}`)
//
// The secret is the one Coinbase returned when the subscription was created
// (metadata.secret). The body is HMACed as the exact bytes received (a
// Buffer), never a decoded and re-encoded copy. The older
// onramp webhook (webhook.ts) signs the body alone under another header, so
// its check cannot verify these.

import crypto from 'crypto';

/** How far the signed time may be from ours, either way. */
export const MAX_SIGNATURE_AGE_SECONDS = 5 * 60;

export type SignatureCheck =
  | { ok: true; timestamp: number }
  | { ok: false; reason: 'malformed' | 'mismatch' | 'stale' };

interface SignatureParts {
  t: string;
  v0?: string;
  h?: string;
  v1?: string;
}

/** Splits the header into its fields; null when t or both signatures are missing. */
export function parseSignatureHeader(header: string): SignatureParts | null {
  const parts: Record<string, string> = {};
  for (const element of header.split(',')) {
    const at = element.indexOf('=');
    if (at <= 0) continue;
    const key = element.slice(0, at).trim();
    if (!(key in parts)) parts[key] = element.slice(at + 1).trim();
  }
  if (!parts.t || !/^\d+$/.test(parts.t)) return null;
  if (!parts.v0 && !parts.v1) return null;
  return { t: parts.t, v0: parts.v0, h: parts.h, v1: parts.v1 };
}

/** HMAC-SHA256 over `${prefix}` followed by the body's bytes. */
function hmacHex(secret: string, prefix: string, rawBody: Buffer | string): string {
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(prefix, 'utf8');
  hmac.update(typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody);
  return hmac.digest('hex');
}

function sameHex(expected: string, provided: string | undefined): boolean {
  if (!provided || !/^[0-9a-f]+$/i.test(provided)) return false;
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(provided.toLowerCase(), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function headerValue(headers: Record<string, string | string[] | undefined>, name: string): string {
  const value = headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

/**
 * Checks a CDP webhook signature over the raw body. v0 is checked when sent
 * (Coinbase's recommendation), otherwise v1 with its listed headers. A
 * signed time more than MAX_SIGNATURE_AGE_SECONDS away from now is stale,
 * so a captured delivery cannot be replayed later.
 */
export function verifyCdpWebhookSignature(input: {
  header: string;
  /** The body as received: pass the Buffer read from the request. */
  rawBody: Buffer | string;
  secret: string;
  headers?: Record<string, string | string[] | undefined>;
  nowMs?: number;
}): SignatureCheck {
  const parts = parseSignatureHeader(input.header);
  if (!parts) return { ok: false, reason: 'malformed' };

  let matches: boolean;
  if (parts.v0) {
    matches = sameHex(hmacHex(input.secret, `${parts.t}.`, input.rawBody), parts.v0);
  } else {
    if (parts.h === undefined) return { ok: false, reason: 'malformed' };
    const names = parts.h.split(' ').filter(Boolean);
    const values = names.map((name) => headerValue(input.headers ?? {}, name)).join('.');
    matches = sameHex(hmacHex(input.secret, `${parts.t}.${parts.h}.${values}.`, input.rawBody), parts.v1);
  }
  if (!matches) return { ok: false, reason: 'mismatch' };

  const timestamp = Number(parts.t);
  const nowSeconds = Math.floor((input.nowMs ?? Date.now()) / 1000);
  if (Math.abs(nowSeconds - timestamp) > MAX_SIGNATURE_AGE_SECONDS) {
    return { ok: false, reason: 'stale' };
  }
  return { ok: true, timestamp };
}
