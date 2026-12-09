/**
 * After a circle stops or closes, every recorded security deposit is paid back
 * and its record set to 0; the member's deposit_paid flag is cleared with it.
 * The contribute page read that flag, so a returned deposit showed as
 * "Not Paid" with an enabled deposit button the contract refuses. The page now
 * reads the member's own deposit record (ended-circle-deposit.ts).
 * Synthetic ids only.
 */
import { readFileSync } from 'fs';
import path from 'path';
import {
  endedCircleCopy,
  readEndedCircleDeposit,
  type CircleEnding,
  type EndedDepositReader,
  type EndedDepositView,
} from '@/lib/ended-circle-deposit';

const CIRCLE = '0x' + 'c1'.repeat(32);
const ME = '0x' + 'a'.repeat(64);
const OTHER = '0x' + 'b'.repeat(64);
const PKG = '0x' + '1'.repeat(64);
const USDC = `${'2'.repeat(64)}::usdc::USDC`;
const RETURN_TX = 'ReturnTxDigest1111111111111111111111111111';

const depositKey = (member: string, objectId: string) => ({
  name: { type: `${PKG}::njangi_circles::MemberDepositKey`, value: { member, asset: [1, 2], kind: 0 } },
  objectId,
});

function reader(opts: {
  fields?: ReturnType<typeof depositKey>[];
  values?: Record<string, string>;
  listFails?: boolean;
  objectFails?: boolean;
  events?: Array<{ type: string; parsedJson: Record<string, unknown> }>;
  txFails?: boolean;
}): EndedDepositReader & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async getDynamicFields() {
      calls.push('list');
      if (opts.listFails) throw new Error('listing failed');
      return {
        data: [
          { name: { type: `${PKG}::njangi_circles::AssetPolicyKey`, value: {} }, objectId: '0xpolicy' },
          ...(opts.fields ?? []),
        ],
        hasNextPage: false,
      };
    },
    async getObject({ id }) {
      calls.push(`object:${id}`);
      if (opts.objectFails) throw new Error('object read failed');
      return { data: { content: { fields: { value: opts.values?.[id] ?? '0' } }, previousTransaction: RETURN_TX } };
    },
    async getTransactionBlock({ digest }) {
      calls.push(`tx:${digest}`);
      if (opts.txFails) throw new Error('tx read failed');
      return { timestampMs: '1765000000000', events: opts.events ?? [] };
    },
  };
}

const returnedEvent = (member = ME, circle = CIRCLE) => ({
  type: `${PKG}::njangi_circles::SecurityDepositReturned`,
  parsedJson: { circle_id: circle, member, amount: '50000', coin_type: USDC, timestamp: '1764900000000' },
});

describe('readEndedCircleDeposit', () => {
  it('a record of 0 is a returned deposit, with the amount and date from the transaction that zeroed it', async () => {
    const client = reader({ fields: [depositKey(ME, '0xmine')], events: [returnedEvent(OTHER), returnedEvent()] });
    await expect(readEndedCircleDeposit(client, CIRCLE, ME)).resolves.toEqual({
      kind: 'returned',
      amountRaw: '50000',
      coinType: USDC,
      returnedAtMs: 1764900000000,
    });
    expect(client.calls).toEqual(['list', 'object:0xmine', `tx:${RETURN_TX}`]);
  });

  it('a record above 0 is still held, and needs no transaction read', async () => {
    const client = reader({ fields: [depositKey(ME, '0xmine')], values: { '0xmine': '50000' } });
    await expect(readEndedCircleDeposit(client, CIRCLE, ME)).resolves.toEqual({ kind: 'held', amountRaw: '50000' });
    expect(client.calls).not.toContain(`tx:${RETURN_TX}`);
  });

  it('no record of the viewer\'s own is no deposit, whatever other members recorded', async () => {
    const client = reader({ fields: [depositKey(OTHER, '0xtheirs')], values: { '0xtheirs': '50000' } });
    await expect(readEndedCircleDeposit(client, CIRCLE, ME)).resolves.toEqual({ kind: 'none' });
  });

  it('still says returned when the last write to the record was a later refund run with nothing to pay', async () => {
    const client = reader({ fields: [depositKey(ME, '0xmine')], events: [] });
    await expect(readEndedCircleDeposit(client, CIRCLE, ME)).resolves.toEqual({
      kind: 'returned',
      amountRaw: null,
      coinType: null,
      returnedAtMs: null,
    });
  });

  it('an unreadable return transaction leaves only the amount and date unknown', async () => {
    const client = reader({ fields: [depositKey(ME, '0xmine')], txFails: true });
    await expect(readEndedCircleDeposit(client, CIRCLE, ME)).resolves.toMatchObject({ kind: 'returned', amountRaw: null });
  });

  it('throws when the records cannot be read: a failed read is never "no deposit"', async () => {
    await expect(readEndedCircleDeposit(reader({ listFails: true }), CIRCLE, ME)).rejects.toThrow();
    await expect(
      readEndedCircleDeposit(reader({ fields: [depositKey(ME, '0xmine')], objectFails: true }), CIRCLE, ME),
    ).rejects.toThrow();
  });

  it('follows every page of the circle\'s dynamic fields', async () => {
    const pages = [
      { data: [depositKey(OTHER, '0xtheirs')], hasNextPage: true, nextCursor: 'page-2' },
      { data: [depositKey(ME, '0xmine')], hasNextPage: false, nextCursor: null },
    ];
    const client: EndedDepositReader = {
      getDynamicFields: async ({ cursor }) => (cursor === 'page-2' ? pages[1] : pages[0]),
      getObject: async () => ({ data: { content: { fields: { value: '50000' } }, previousTransaction: null } }),
      getTransactionBlock: async () => ({}),
    };
    await expect(readEndedCircleDeposit(client, CIRCLE, ME)).resolves.toEqual({ kind: 'held', amountRaw: '50000' });
  });
});

describe('endedCircleCopy', () => {
  const formatAmount = (raw: string) => `${Number(raw) / 1_000_000} USDC`;
  const formatDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const closed: CircleEnding = { kind: 'closed-by-organizer', completedAtMs: Date.UTC(2026, 11, 4), cycleNo: 1 };
  const copy = (view: EndedDepositView, ending: CircleEnding = closed) =>
    endedCircleCopy({ ending, view, formatAmount, formatDate });

  it('says the deposit was sent back, with its amount and date', () => {
    const result = copy({
      status: 'read',
      deposit: { kind: 'returned', amountRaw: '50000', coinType: USDC, returnedAtMs: Date.UTC(2026, 11, 5) },
    });
    expect(result.heading).toBe('This circle has ended');
    expect(result.ending).toBe('The organizer closed it on 2026-12-04 after lap 1. No new round can be opened.');
    expect(result.deposit).toBe('Your 0.05 USDC security deposit was sent back to your wallet on 2026-12-05.');
    expect(result).toMatchObject({ depositLabel: 'Returned', depositTag: 'Deposit returned', tone: 'done' });
  });

  it('still says it was sent back when the amount and date did not read', () => {
    const result = copy({ status: 'read', deposit: { kind: 'returned', amountRaw: null, coinType: null, returnedAtMs: null } });
    expect(result.deposit).toBe('Your security deposit was sent back to your wallet.');
  });

  it('a stop that was not the organizer\'s close says only that it was stopped', () => {
    expect(copy({ status: 'loading' }, { kind: 'stopped' }).ending).toBe('It was stopped, so no new round can be opened.');
    expect(copy({ status: 'loading' }, { kind: 'unknown' }).ending).toBeNull();
  });

  it('a deposit still held points to the circle page, where the member can get it back', () => {
    const result = copy({ status: 'read', deposit: { kind: 'held', amountRaw: '50000' } });
    expect(result.deposit).toBe(
      "Your 0.05 USDC security deposit is still in the circle's wallet. You can get it back from the circle's page.",
    );
    expect(result).toMatchObject({ depositLabel: 'Not returned yet', tone: 'waiting', showCollectLink: true });
  });

  it('a failed read says it could not check and offers a retry', () => {
    const result = copy({ status: 'unreadable' });
    expect(result.deposit).toMatch(/couldn't check whether your security deposit was sent back/);
    expect(result).toMatchObject({ depositLabel: "Couldn't check", tone: 'unknown', retry: true });
  });

  it('no deposit record: nothing to send back', () => {
    expect(copy({ status: 'read', deposit: { kind: 'none' } }).deposit).toBe(
      'You had no security deposit in this circle, so there is nothing to send back.',
    );
  });

  it('never asks for a deposit or calls it unpaid', () => {
    const views: EndedDepositView[] = [
      { status: 'loading' },
      { status: 'unreadable' },
      { status: 'not-recorded' },
      { status: 'read', deposit: { kind: 'none' } },
      { status: 'read', deposit: { kind: 'held', amountRaw: '50000' } },
      { status: 'read', deposit: { kind: 'returned', amountRaw: '50000', coinType: USDC, returnedAtMs: 1 } },
    ];
    for (const view of views) {
      const text = JSON.stringify(copy(view));
      expect(text).not.toMatch(/required|not paid|pay your/i);
    }
  });
});

describe('the contribute page on an ended circle', () => {
  const root = path.resolve(__dirname, '../../..');
  const page = readFileSync(path.join(root, 'src/pages/circle/[id]/contribute/index.tsx'), 'utf8');
  const panel = readFileSync(path.join(root, 'src/components/CycleEscrowPanel.tsx'), 'utf8');
  const between = (text: string, from: string, to: string) => {
    const start = text.indexOf(from);
    const end = text.indexOf(to, start + from.length);
    return start >= 0 && end > start ? text.slice(start, end) : '';
  };

  it('reads the stop from the circle and the deposit from its records', () => {
    expect(page).toContain('const circleEnded = circle?.stopped === true;');
    expect(page).toContain('readEndedCircleDeposit(client as unknown as EndedDepositReader, id, userAddress)');
    expect(page).toContain('readCircleCompletion(client, id)');
  });

  it('shows the ended card before any deposit or payment control', () => {
    const top = between(page, 'const renderContributionOptions = () => {', 'if (depositStatusUnreadable) {');
    expect(top).toContain('if (endedCopy) {');
    expect(top).toContain('{endedCopy.deposit}');
    expect(top).not.toMatch(/Security Deposit|Pay Your|onClick=\{handle/);
  });

  it('the header and the Deposit Status tile come from the ended copy, never "Deposit required" or "Not Paid"', () => {
    expect(between(page, 'const paymentStatusLabel = endedCopy', ': depositStatusUnreadable')).toContain('endedCopy.depositTag');
    const tile = between(page, '<p className={sectionEyebrowClass}>Deposit Status</p>', ') : fetchingBalance ? (');
    expect(tile).toContain('{endedCopy.depositLabel}');
  });

  it('the round panel hides only a settled round, and only when the circle has ended', () => {
    expect(page).toContain('hideSettledRound={circleEnded}');
    const guard = between(panel, 'if (\n    hideSettledRound', 'return null;');
    expect(guard).toContain('!loadError');
    expect(guard).toContain("stage === 'completed' || stage === 'refunded' || stage === 'no-round-open'");
    expect(guard).not.toMatch(/claim-expired|stalled|full-waiting-for-claim|in-progress/);
  });
});
