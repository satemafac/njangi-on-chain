/**
 * /api/sponsor/prepare reads which sponsorship rule applies (money back, or
 * a Premium benefit) from the Move calls in the kind bytes, and hands it to
 * the resolver. The client's `action` label is never the input: a collect
 * labelled as a share is still money back, and a share labelled as a
 * collect is still a Premium benefit. Everything around it is unchanged:
 * the Enoki allowlist, the fail-closed wallet screen, and a decline that
 * leaves the member paying their own gas.
 *
 * Synthetic ids only; the resolver, screen and Enoki are mocked.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { Transaction } from '@mysten/sui/transactions';
import { toBase64 } from '@mysten/sui/utils';
import handler from '@/pages/api/sponsor/prepare';
import { getZkLoginSessionAccount } from '@/lib/zklogin-session-registry';
import { resolveEscrowSponsorship } from '@/lib/gas-sponsorship-eligibility';
import { reservePendingSponsorship } from '@/lib/gas-sponsorship';
import { isPostgresConfigured } from '@/lib/pg-pool';
import { screenAddress } from '@/lib/sanctions';

const PKG = '0x' + '11'.repeat(32);
const ESCROW_ID = '0x' + 'ee'.repeat(32);
const CIRCLE_ID = '0x' + 'ce'.repeat(32);
const USER = '0x' + 'bb'.repeat(32);
const CLOCK = '0x0000000000000000000000000000000000000000000000000000000000000006';
const USDC = `${'0x' + 'cc'.repeat(32)}::usdc::USDC`;
const ALLOWED = [
  `${'0x' + '11'.repeat(32)}::njangi_cycle_escrow::finalize_and_redeem`,
  `${'0x' + '11'.repeat(32)}::njangi_cycle_escrow::advance_circle_after_claim`,
  `${'0x' + '11'.repeat(32)}::njangi_cycle_escrow::contribute`,
];

jest.mock('@/lib/zklogin-session-registry', () => ({ getZkLoginSessionAccount: jest.fn() }));
jest.mock('@/lib/gas-sponsorship-eligibility', () => ({ resolveEscrowSponsorship: jest.fn() }));
jest.mock('@/lib/gas-sponsorship', () => ({
  allowedMoveCallTargets: jest.fn(() => [
    `${'0x' + '11'.repeat(32)}::njangi_cycle_escrow::finalize_and_redeem`,
    `${'0x' + '11'.repeat(32)}::njangi_cycle_escrow::advance_circle_after_claim`,
    `${'0x' + '11'.repeat(32)}::njangi_cycle_escrow::contribute`,
  ]),
  reservePendingSponsorship: jest.fn(),
  purgeExpiredSponsorships: jest.fn(),
}));
jest.mock('@/lib/pg-pool', () => ({ isPostgresConfigured: jest.fn() }));
jest.mock('@/services/network-config', () => ({
  getCurrentNetwork: jest.fn(() => 'testnet'),
  getNetworkConfig: jest.fn(() => ({
    packageId: '0x' + '11'.repeat(32),
    enoki: { apiKey: 'enoki_test_key' },
  })),
}));
jest.mock('@/lib/sanctions', () => ({
  screenAddress: jest.fn(),
  sanctionsErrorBody: jest.fn(() => ({
    success: false,
    error: 'SANCTIONS_BLOCKED',
    code: 'SANCTIONS_BLOCKED',
    message: 'blocked',
  })),
}));

const createSponsoredTransaction = jest.fn();
jest.mock('@mysten/enoki', () => ({
  EnokiClient: jest.fn().mockImplementation(() => ({
    createSponsoredTransaction: (...args: unknown[]) => createSponsoredTransaction(...args),
  })),
}));

const mockedSession = getZkLoginSessionAccount as jest.MockedFunction<typeof getZkLoginSessionAccount>;
const mockedResolve = resolveEscrowSponsorship as jest.MockedFunction<typeof resolveEscrowSponsorship>;
const mockedReserve = reservePendingSponsorship as jest.MockedFunction<typeof reservePendingSponsorship>;
const mockedPgConfigured = isPostgresConfigured as jest.MockedFunction<typeof isPostgresConfigured>;
const mockedScreen = screenAddress as jest.MockedFunction<typeof screenAddress>;

const shared = (tx: Transaction, objectId: string, mutable = true) =>
  tx.sharedObjectRef({ objectId, initialSharedVersion: 1, mutable });

/** The one-step collect as the app builds it: finalize_and_redeem + the rotation advance. */
function collect(tx: Transaction) {
  tx.moveCall({
    target: `${PKG}::njangi_cycle_escrow::finalize_and_redeem`,
    typeArguments: [USDC],
    arguments: [shared(tx, ESCROW_ID), shared(tx, CLOCK, false)],
  });
  tx.moveCall({
    target: `${PKG}::njangi_cycle_escrow::advance_circle_after_claim`,
    typeArguments: [USDC],
    arguments: [shared(tx, CIRCLE_ID), shared(tx, ESCROW_ID), shared(tx, CLOCK, false)],
  });
}

/** A USDC share from the member's own coin. */
function share(tx: Transaction) {
  const coin = tx.objectRef({ objectId: '0x' + '33'.repeat(32), version: '1', digest: '1'.repeat(32) });
  const [part] = tx.splitCoins(coin, [tx.pure.u64(100_000)]);
  tx.moveCall({
    target: `${PKG}::njangi_cycle_escrow::contribute`,
    typeArguments: [USDC],
    arguments: [shared(tx, ESCROW_ID), part],
  });
}

async function kindBytes(fill: (tx: Transaction) => void): Promise<string> {
  const tx = new Transaction();
  fill(tx);
  return toBase64(await tx.build({ onlyTransactionKind: true }));
}

type MockRes = NextApiResponse & { statusCode: number; body: Record<string, unknown> };

function createRes(): MockRes {
  const res = {
    statusCode: 0,
    body: {} as Record<string, unknown>,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: Record<string, unknown>) {
      this.body = payload;
      return this;
    },
    setHeader() {
      return this;
    },
  };
  return res as unknown as MockRes;
}

const createReq = (body: unknown): NextApiRequest =>
  ({
    method: 'POST',
    headers: { 'x-vercel-ip-country': 'US' },
    body,
    cookies: { 'session-id': 'sess' },
  }) as unknown as NextApiRequest;

async function prepare(action: string, fill: (tx: Transaction) => void): Promise<MockRes> {
  const res = createRes();
  await handler(
    createReq({ action, kindBytes: await kindBytes(fill), context: { escrowId: ESCROW_ID, coinType: USDC } }),
    res,
  );
  return res;
}

describe('/api/sponsor/prepare reads the sponsorship class from the kind', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'info').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockedSession.mockResolvedValue({ sub: 'sub-1', userAddr: USER } as never);
    mockedPgConfigured.mockReturnValue(true);
    mockedReserve.mockResolvedValue(true);
    createSponsoredTransaction.mockResolvedValue({ bytes: 'AAAA', digest: 'dig-1' });
    mockedResolve.mockResolvedValue({ sponsor: true, reason: 'eligible', circleId: CIRCLE_ID } as never);
    mockedScreen.mockResolvedValue({ blocked: false, listVersion: 'test-list' });
  });

  it('a collect is money back, even when the client calls it a share', async () => {
    const res = await prepare('payRoundShare', collect);
    expect(res.body.sponsored).toBe(true);
    expect(mockedResolve).toHaveBeenCalledWith(
      expect.objectContaining({ sponsorshipClass: 'money_back', network: 'testnet', escrowId: ESCROW_ID }),
    );
  });

  it('a share is a Premium benefit, even when the client calls it a collect', async () => {
    await prepare('collectPayout', share);
    expect(mockedResolve).toHaveBeenCalledWith(
      expect.objectContaining({ sponsorshipClass: 'premium_benefit' }),
    );
  });

  it('a collect with a share mixed in gets the stricter rule', async () => {
    await prepare('collectPayout', (tx) => {
      collect(tx);
      share(tx);
    });
    expect(mockedResolve).toHaveBeenCalledWith(
      expect.objectContaining({ sponsorshipClass: 'premium_benefit' }),
    );
  });

  it('money back still passes the fail-closed wallet screen and the Enoki allowlist', async () => {
    await prepare('collectPayout', collect);
    expect(mockedScreen).toHaveBeenCalledWith(USER, 'gas_sponsorship', { failClosed: true });
    expect(createSponsoredTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ allowedMoveCallTargets: ALLOWED, allowedAddresses: [USER] }),
    );
  });

  it('a sanctions hit refuses money-back sponsorship as it refuses any other', async () => {
    mockedScreen.mockResolvedValue({ blocked: true, reason: 'match' } as never);
    const res = await prepare('collectPayout', collect);
    expect(res.statusCode).toBe(403);
    expect(createSponsoredTransaction).not.toHaveBeenCalled();
  });

  it('a decline for money back leaves the member paying their own gas, as a 200', async () => {
    mockedResolve.mockResolvedValue({ sponsor: false, reason: 'user_daily_cap', circleId: CIRCLE_ID } as never);
    const res = await prepare('collectPayout', collect);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ sponsored: false, reason: 'user_daily_cap' });
    expect(createSponsoredTransaction).not.toHaveBeenCalled();
  });

  it('an Enoki error for money back falls back to self-paid gas', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    createSponsoredTransaction.mockRejectedValue(new Error('enoki down'));
    const res = await prepare('collectPayout', collect);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ sponsored: false, reason: 'sponsor_error' });
  });
});
