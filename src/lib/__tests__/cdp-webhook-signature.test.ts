/**
 * CDP webhook (v2) signatures (src/lib/cdp-webhook-signature.ts), built here
 * exactly as Coinbase's docs describe them:
 *   v0 = HMAC-SHA256(secret, `${t}.${body}`)
 *   v1 = HMAC-SHA256(secret, `${t}.${h}.${header values joined by "."}.${body}`)
 */
import crypto from 'crypto';
import {
  MAX_SIGNATURE_AGE_SECONDS,
  parseSignatureHeader,
  verifyCdpWebhookSignature,
} from '../cdp-webhook-signature';

const SECRET = 'whsec-test-' + 'ab'.repeat(16);
const BODY = '{"eventType":"onramp.transaction.updated","orderId":"order-1","status":"ONRAMP_ORDER_STATUS_PROCESSING"}';
const NOW_MS = 1_765_000_000_000;
const T = String(Math.floor(NOW_MS / 1000));
const HEADERS = { 'content-type': 'application/json', 'x-event-id': 'evt-1', 'x-event-type': 'onramp.transaction.updated' };
const H = 'content-type x-event-id x-event-type';

function hmac(payload: string, secret = SECRET): string {
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

function v0(t = T, body = BODY, secret = SECRET): string {
  return hmac(`${t}.${body}`, secret);
}

function v1(t = T, body = BODY, headers: Record<string, string> = HEADERS): string {
  const values = H.split(' ').map((name) => headers[name] ?? '').join('.');
  return hmac(`${t}.${H}.${values}.${body}`);
}

function check(
  header: string,
  overrides: { body?: string | Buffer; nowMs?: number; headers?: Record<string, string> } = {},
) {
  return verifyCdpWebhookSignature({
    header,
    rawBody: overrides.body ?? BODY,
    secret: SECRET,
    headers: overrides.headers ?? HEADERS,
    nowMs: overrides.nowMs ?? NOW_MS,
  });
}

describe('verifyCdpWebhookSignature', () => {
  it('accepts a header as Coinbase sends it (v0 and v1)', () => {
    expect(check(`t=${T},v0=${v0()},h=${H},v1=${v1()}`)).toEqual({ ok: true, timestamp: Number(T) });
  });

  it('checks v0 when present, whatever v1 says', () => {
    expect(check(`t=${T},v0=${v0()},h=${H},v1=${'0'.repeat(64)}`).ok).toBe(true);
    expect(check(`t=${T},v0=${'0'.repeat(64)},h=${H},v1=${v1()}`)).toEqual({ ok: false, reason: 'mismatch' });
  });

  it('checks v1 with its listed headers when v0 is absent', () => {
    expect(check(`t=${T},h=${H},v1=${v1()}`).ok).toBe(true);
    expect(check(`t=${T},h=${H},v1=${v1()}`, { headers: { ...HEADERS, 'x-event-id': 'evt-2' } })).toEqual({
      ok: false,
      reason: 'mismatch',
    });
  });

  it('refuses a body changed by one byte', () => {
    expect(check(`t=${T},v0=${v0()}`, { body: BODY.replace('order-1', 'order-2') })).toEqual({
      ok: false,
      reason: 'mismatch',
    });
  });

  it('refuses a re-serialized body (the signature is over the raw bytes)', () => {
    const reserialized = JSON.stringify(JSON.parse(BODY), null, 1);
    expect(check(`t=${T},v0=${v0()}`, { body: reserialized }).ok).toBe(false);
  });

  it('refuses another secret', () => {
    expect(check(`t=${T},v0=${v0(T, BODY, 'another-secret')}`)).toEqual({ ok: false, reason: 'mismatch' });
  });

  it('refuses a body signed with a different time than the header says', () => {
    expect(check(`t=${Number(T) + 1},v0=${v0()}`)).toEqual({ ok: false, reason: 'mismatch' });
  });

  it(`refuses a signature more than ${MAX_SIGNATURE_AGE_SECONDS}s old or ahead`, () => {
    const old = String(Number(T) - MAX_SIGNATURE_AGE_SECONDS - 1);
    const ahead = String(Number(T) + MAX_SIGNATURE_AGE_SECONDS + 1);
    const edge = String(Number(T) - MAX_SIGNATURE_AGE_SECONDS);
    expect(check(`t=${old},v0=${v0(old)}`)).toEqual({ ok: false, reason: 'stale' });
    expect(check(`t=${ahead},v0=${v0(ahead)}`)).toEqual({ ok: false, reason: 'stale' });
    expect(check(`t=${edge},v0=${v0(edge)}`).ok).toBe(true);
  });

  it('checks the exact bytes received, even ones that are not valid UTF-8', () => {
    const bytes = Buffer.concat([Buffer.from('{"note":"'), Buffer.from([0xc3, 0x28]), Buffer.from('"}')]);
    const signed = crypto.createHmac('sha256', SECRET).update(`${T}.`).update(bytes).digest('hex');
    expect(check(`t=${T},v0=${signed}`, { body: bytes }).ok).toBe(true);
    // A decoded copy no longer matches: the bad byte became U+FFFD.
    expect(check(`t=${T},v0=${signed}`, { body: bytes.toString('utf8') }).ok).toBe(false);
  });

  it('accepts upper-case hex', () => {
    expect(check(`t=${T},v0=${v0().toUpperCase()}`).ok).toBe(true);
  });

  it.each([
    [''],
    ['v0=abc'],
    [`t=${T}`],
    [`t=soon,v0=${v0()}`],
    [`t=${T},v1=${v1()}`],
    [`sha256=${hmac(BODY)}`],
  ])('refuses a malformed header: %p', (header) => {
    expect(check(header)).toEqual({ ok: false, reason: 'malformed' });
  });

  it('refuses non-hex or short signatures without throwing', () => {
    expect(check(`t=${T},v0=not-hex`)).toEqual({ ok: false, reason: 'mismatch' });
    expect(check(`t=${T},v0=${v0().slice(0, 10)}`)).toEqual({ ok: false, reason: 'mismatch' });
  });
});

describe('parseSignatureHeader', () => {
  it('reads the four fields and keeps the first of a repeated one', () => {
    expect(parseSignatureHeader(`t=${T},v0=aa,h=${H},v1=bb,v0=cc`)).toEqual({ t: T, v0: 'aa', h: H, v1: 'bb' });
  });
});
