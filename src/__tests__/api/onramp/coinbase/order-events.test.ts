/**
 * POST /api/onramp/coinbase/order-events: Coinbase's CDP webhook (v2) for
 * onramp transaction events. Record only.
 *
 * Pinned here:
 * - Only a delivery signed with COINBASE_ONRAMP_EVENTS_SECRET over the raw
 *   bytes, within five minutes, is read; the older webhook's signature is not
 *   accepted.
 * - Events from PROCESSING on are logged once per delivery, with the wallet
 *   masked and the buyer reference hashed; earlier states and other event
 *   types are acknowledged without a record, so Coinbase neither retries
 *   them nor disables the subscription.
 * - The route moves no funds, signs nothing, notifies no one and calls no
 *   provider: it imports nothing that could.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import crypto from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Readable } from 'stream';
import handler, { MAX_BODY_BYTES } from '@/pages/api/onramp/coinbase/order-events';
import { __resetWebhookDedupeForTests } from '@/lib/webhook-dedupe';
import { hashForLogs } from '@/lib/onramp-logging';

type MockResponse = NextApiResponse & { statusCode: number; body: Record<string, unknown> };

const SECRET = 'whsec-test-' + 'cd'.repeat(16);
// Synthetic values: not a real order, wallet or buyer.
const WALLET = `0x${'34'.repeat(32)}`;
const REF = 'f1'.repeat(32);

function event(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    orderId: 'order-1',
    eventType: 'onramp.transaction.updated',
    paymentTotal: '5',
    paymentCurrency: 'USD',
    purchaseAmount: '4.88',
    purchaseCurrency: 'USDC',
    destinationAddress: WALLET,
    destinationNetwork: 'sui',
    status: 'ONRAMP_ORDER_STATUS_PROCESSING',
    partnerUserRef: REF,
    updatedAt: '2026-12-15T10:35:00Z',
    ...overrides,
  };
}

function sign(body: string, options: { secret?: string; t?: number } = {}): string {
  const t = String(options.t ?? Math.floor(Date.now() / 1000));
  const v0 = crypto.createHmac('sha256', options.secret ?? SECRET).update(`${t}.${body}`, 'utf8').digest('hex');
  return `t=${t},v0=${v0},h=content-type,v1=${'0'.repeat(64)}`;
}

function request(input: { body?: string; headers?: Record<string, string>; method?: string }): NextApiRequest {
  const req = Readable.from(input.body !== undefined ? [Buffer.from(input.body, 'utf8')] : []) as unknown as NextApiRequest;
  (req as { method?: string }).method = input.method ?? 'POST';
  (req as { headers: Record<string, string> }).headers = { 'content-type': 'application/json', ...input.headers };
  return req;
}

function response(): MockResponse {
  const res = { statusCode: 200, body: {} } as MockResponse;
  (res as unknown as { setHeader: unknown }).setHeader = jest.fn(() => res);
  (res as unknown as { status: unknown }).status = jest.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  (res as unknown as { json: unknown }).json = jest.fn((payload: Record<string, unknown>) => {
    res.body = payload;
    return res;
  });
  (res as unknown as { end: unknown }).end = jest.fn(() => res);
  return res;
}

async function deliver(
  body: Record<string, unknown> | string = event(),
  options: { headers?: Record<string, string>; signature?: string | null; method?: string } = {},
): Promise<MockResponse> {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const headers: Record<string, string> = { ...options.headers };
  if (options.signature !== null) headers['x-webhook-signature'] = options.signature ?? sign(raw);
  const res = response();
  await handler(request({ body: raw, headers, method: options.method }), res);
  return res;
}

/** Every structured log line the route wrote, parsed. */
function logLines(spy: jest.SpyInstance): Array<Record<string, unknown>> {
  return spy.mock.calls
    .map((call) => call[0])
    .filter((line): line is string => typeof line === 'string')
    .map((line) => {
      try {
        return JSON.parse(line) as Record<string, unknown>;
      } catch {
        return {};
      }
    });
}

let infoSpy: jest.SpyInstance;
let warnSpy: jest.SpyInstance;

beforeEach(() => {
  __resetWebhookDedupeForTests();
  process.env.COINBASE_ONRAMP_EVENTS_SECRET = SECRET;
  infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.COINBASE_ONRAMP_EVENTS_SECRET;
});

describe('signature', () => {
  it('records a correctly signed event', async () => {
    const res = await deliver();
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, recorded: true, duplicate: false });
  });

  it('accepts the deprecated X-Hook0-Signature header', async () => {
    const raw = JSON.stringify(event());
    const res = await deliver(raw, { signature: null, headers: { 'x-hook0-signature': sign(raw) } });
    expect(res.statusCode).toBe(200);
  });

  it('answers 503 while the secret is not configured', async () => {
    delete process.env.COINBASE_ONRAMP_EVENTS_SECRET;
    const res = await deliver();
    expect(res.statusCode).toBe(503);
    expect(res.body.error).toBe('WEBHOOK_SECRET_MISSING');
  });

  it('refuses a delivery with no signature', async () => {
    const res = await deliver(event(), { signature: null });
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe('SIGNATURE_REQUIRED');
  });

  it('refuses another secret, a changed body, and a stale signature', async () => {
    const raw = JSON.stringify(event());
    expect((await deliver(raw, { signature: sign(raw, { secret: 'other' }) })).statusCode).toBe(401);
    expect((await deliver(raw.replace('order-1', 'order-2'), { signature: sign(raw) })).statusCode).toBe(401);
    const old = Math.floor(Date.now() / 1000) - 10 * 60;
    const stale = await deliver(raw, { signature: sign(raw, { t: old }) });
    expect(stale.statusCode).toBe(401);
    expect(stale.body.error).toBe('INVALID_SIGNATURE');
  });

  it("does not accept the older webhook's body-only signature", async () => {
    const raw = JSON.stringify(event());
    const legacy = `sha256=${crypto.createHmac('sha256', SECRET).update(raw).digest('hex')}`;
    expect((await deliver(raw, { signature: legacy })).statusCode).toBe(401);
    expect((await deliver(raw, { signature: null, headers: { 'x-cc-webhook-signature': legacy } })).statusCode).toBe(401);
  });

  it('refuses anything but POST', async () => {
    const res = await deliver(event(), { method: 'GET' });
    expect(res.statusCode).toBe(405);
  });

  it('refuses a body over the size cap', async () => {
    const raw = JSON.stringify(event({ padding: 'x'.repeat(MAX_BODY_BYTES) }));
    const res = await deliver(raw);
    expect(res.statusCode).toBe(413);
  });

  it('refuses a signed body that is not JSON', async () => {
    const res = await deliver('not json');
    expect(res.statusCode).toBe(400);
  });
});

describe('what is recorded', () => {
  it('logs the order once, with the wallet masked and the buyer reference hashed', async () => {
    await deliver(event({ txHash: 'digest-1' }));
    const line = logLines(infoSpy).find((l) => l.event === 'order_event_recorded');
    expect(line).toBeDefined();
    const text = JSON.stringify(line);
    expect(text).toContain('order-1');
    expect(text).toContain('ONRAMP_ORDER_STATUS_PROCESSING');
    expect(text).toContain('digest-1');
    expect(text).toContain(hashForLogs(REF));
    expect(text).not.toContain(WALLET);
    expect(text).not.toContain(REF);
  });

  it('marks a repeated delivery as a duplicate and does not record it again', async () => {
    const headers = { 'x-event-id': 'evt-1' };
    const first = await deliver(event(), { headers });
    const again = await deliver(event(), { headers });
    expect(first.body).toEqual({ ok: true, recorded: true, duplicate: false });
    expect(again.body).toEqual({ ok: true, recorded: false, duplicate: true });
  });

  it('records each status change of the same order', async () => {
    expect((await deliver(event())).body.recorded).toBe(true);
    expect(
      (await deliver(event({ eventType: 'onramp.transaction.success', status: 'ONRAMP_ORDER_STATUS_COMPLETED' }))).body
        .recorded,
    ).toBe(true);
  });

  it.each([
    ['ONRAMP_ORDER_STATUS_PENDING_VERIFICATION', 'onramp.transaction.updated'],
    ['ONRAMP_ORDER_STATUS_PENDING_PAYMENT', 'onramp.transaction.created'],
  ])('acknowledges %s without a record (before payment)', async (status, eventType) => {
    const res = await deliver(event({ status, eventType }));
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, recorded: false, duplicate: false });
    expect(logLines(infoSpy).some((l) => l.event === 'order_event_recorded')).toBe(false);
  });

  it('acknowledges other signed event types without a record, so Coinbase does not retry', async () => {
    const res = await deliver(event({ eventType: 'offramp.transaction.success' }));
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, recorded: false, duplicate: false });
  });

  it('flags an order that is not USDC on Sui', async () => {
    await deliver(event({ destinationNetwork: 'base' }));
    expect(logLines(warnSpy).some((l) => l.event === 'order_event_unexpected_asset')).toBe(true);
  });
});

describe('record only', () => {
  const SOURCE = readFileSync(join(process.cwd(), 'src/pages/api/onramp/coinbase/order-events.ts'), 'utf8');

  it('imports nothing that could move funds, sign, notify or call a provider', () => {
    const imports = [...SOURCE.matchAll(/from '([^']+)'/g)].map((m) => m[1]).sort();
    expect(imports).toEqual([
      '@/lib/cdp-webhook-signature',
      '@/lib/onramp-logging',
      '@/lib/onramp-order-events',
      '@/lib/webhook-dedupe',
      '@/services/coinbase-onramp-service',
      'next',
    ]);
    expect(SOURCE).toMatch(/import \{ maskWalletAddress \} from '@\/services\/coinbase-onramp-service';/);
    expect(SOURCE).not.toMatch(/\bfetch\(|CoinbaseOnrampService|handleRampKycEvent|whatsapp/i);
  });
});
