// ended-circle-deposit.ts — what happened to a member's security deposit in a
// circle that has ended (stopped, or closed by its organizer).
//
// After the stop, `refund_asset<T>` (or the member's own `claim_own_refund<T>`)
// pays each recorded deposit back to the member it is recorded for and sets
// that member's record (`MemberDepositKey { member, asset, kind }`, a dynamic
// field on the circle) to 0. The record stays, so:
//   - a record of 0: the deposit was sent back to the member;
//   - a record above 0: it is still in the circle's wallet;
//   - no record: the member never posted one (in a circle with pinned terms,
//     where every deposit is such a record).
// Every return emits `SecurityDepositReturned { member, amount, coin_type,
// timestamp }`, in the transaction that zeroed the record: the record's
// previous transaction, read for the amount and the date. That transaction
// may instead be a later refund run that found nothing left to pay (it writes
// the 0 again); then the amount and date are unknown, and the deposit is still
// "sent back".
//
// The member's deposit_paid flag is no help here: the return clears it, so a
// returned deposit read as "Not Paid" and the page asked for it again.

import { normalizeSuiAddress } from '@mysten/sui/utils';

export type EndedCircleDeposit =
  /** The record is 0: paid back to the member. Amount and date when the return transaction showed them. */
  | { kind: 'returned'; amountRaw: string | null; coinType: string | null; returnedAtMs: number | null }
  /** Still recorded in the circle's wallet, in base units. */
  | { kind: 'held'; amountRaw: string }
  /** No deposit record for this member. */
  | { kind: 'none' };

interface DynamicFieldListing {
  data: Array<{ name?: { type?: unknown; value?: unknown } | null; objectId: string }>;
  hasNextPage?: boolean;
  nextCursor?: string | null;
}

interface ObjectAnswer {
  data?: {
    content?: unknown;
    previousTransaction?: string | null;
  } | null;
}

interface TransactionAnswer {
  timestampMs?: string | number | null;
  events?: Array<{ type?: string; parsedJson?: unknown; timestampMs?: string | number | null }> | null;
}

export interface EndedDepositReader {
  getDynamicFields(args: { parentId: string; cursor?: string | null }): Promise<DynamicFieldListing>;
  getObject(args: {
    id: string;
    options: { showContent: boolean; showPreviousTransaction: boolean };
  }): Promise<ObjectAnswer>;
  getTransactionBlock(args: { digest: string; options: { showEvents: boolean } }): Promise<TransactionAnswer>;
}

const MAX_PAGES = 50;

function sameAddress(a: unknown, b: string): boolean {
  if (typeof a !== 'string' || !a) return false;
  try {
    return normalizeSuiAddress(a) === normalizeSuiAddress(b);
  } catch {
    return false;
  }
}

function recordValue(answer: ObjectAnswer, fieldId: string): bigint {
  const content = answer.data?.content as { fields?: { value?: unknown } } | undefined;
  const raw = content?.fields?.value;
  if (typeof raw === 'string' && /^\d+$/.test(raw)) return BigInt(raw);
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) return BigInt(raw);
  throw new Error(`Deposit record ${fieldId} has no readable amount`);
}

function timestampOf(value: unknown): number | null {
  const ms = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : NaN;
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

/**
 * The member's deposit in an ended circle, from the circle's own records.
 * Throws when the records cannot be read: "couldn't check", never "none".
 * A failed read of the return transaction only leaves its amount and date
 * unknown.
 */
export async function readEndedCircleDeposit(
  client: EndedDepositReader,
  circleId: string,
  member: string,
): Promise<EndedCircleDeposit> {
  const recordIds: string[] = [];
  let cursor: string | null = null;
  for (let page = 0; ; page += 1) {
    if (page >= MAX_PAGES) throw new Error(`Circle ${circleId} has more dynamic fields than this read follows`);
    const listing: DynamicFieldListing = await client.getDynamicFields({ parentId: circleId, cursor });
    for (const field of listing.data) {
      const type = field.name?.type;
      const value = field.name?.value as { member?: unknown } | undefined;
      if (
        typeof type === 'string'
        && type.endsWith('::njangi_circles::MemberDepositKey')
        && sameAddress(value?.member, member)
      ) {
        recordIds.push(field.objectId);
      }
    }
    if (!listing.hasNextPage) break;
    if (!listing.nextCursor || listing.nextCursor === cursor) {
      throw new Error(`Circle ${circleId}: a next page of dynamic fields without a new cursor`);
    }
    cursor = listing.nextCursor;
  }

  if (recordIds.length === 0) return { kind: 'none' };

  const records = await Promise.all(
    recordIds.map(async (id) => {
      const answer = await client.getObject({ id, options: { showContent: true, showPreviousTransaction: true } });
      return { amount: recordValue(answer, id), previousTransaction: answer.data?.previousTransaction ?? null };
    }),
  );

  const held = records.reduce((sum, record) => sum + record.amount, 0n);
  if (held > 0n) return { kind: 'held', amountRaw: held.toString() };

  // Every record is 0. With one record (one coin, as every circle today), its
  // last write is the return; read the amount and date from it.
  const digest = records.length === 1 ? records[0].previousTransaction : null;
  if (!digest) return { kind: 'returned', amountRaw: null, coinType: null, returnedAtMs: null };
  try {
    const tx = await client.getTransactionBlock({ digest, options: { showEvents: true } });
    const event = (tx.events ?? []).find((candidate) => {
      const parsed = candidate.parsedJson as { member?: unknown; circle_id?: unknown } | undefined;
      return (
        typeof candidate.type === 'string'
        && candidate.type.endsWith('::njangi_circles::SecurityDepositReturned')
        && sameAddress(parsed?.member, member)
        && sameAddress(parsed?.circle_id, circleId)
      );
    });
    if (!event) return { kind: 'returned', amountRaw: null, coinType: null, returnedAtMs: null };
    const parsed = event.parsedJson as { amount?: unknown; coin_type?: unknown; timestamp?: unknown };
    const amount = typeof parsed.amount === 'string' || typeof parsed.amount === 'number' ? String(parsed.amount) : null;
    return {
      kind: 'returned',
      amountRaw: amount && /^\d+$/.test(amount) && amount !== '0' ? amount : null,
      coinType: typeof parsed.coin_type === 'string' ? parsed.coin_type : null,
      returnedAtMs: timestampOf(parsed.timestamp) ?? timestampOf(event.timestampMs) ?? timestampOf(tx.timestampMs),
    };
  } catch (error) {
    console.warn('[ended-circle-deposit] return transaction unreadable; amount and date unknown:', error);
    return { kind: 'returned', amountRaw: null, coinType: null, returnedAtMs: null };
  }
}

/** How the circle ended, from its close record (readCircleCompletion), as the circle page reads it. */
export type CircleEnding =
  | { kind: 'closed-by-organizer'; completedAtMs: number; cycleNo: number }
  | { kind: 'stopped' }
  /** Still reading, or the close record could not be read. */
  | { kind: 'unknown' };

export type EndedDepositView =
  | { status: 'loading' }
  /** The records could not be read. */
  | { status: 'unreadable' }
  /** The circle has no pinned terms (or they did not read): no record to go by. */
  | { status: 'not-recorded' }
  | { status: 'read'; deposit: EndedCircleDeposit };

export interface EndedCircleCopy {
  heading: string;
  /** How the circle ended, when known. */
  ending: string | null;
  /** What happened to the viewer's security deposit. */
  deposit: string;
  /** The short deposit state, for the Deposit Status tile. */
  depositLabel: string;
  /** The same, standing alone in the page's header tags. */
  depositTag: string;
  tone: 'done' | 'waiting' | 'unknown';
  /** Offer "Try again" (the read failed). */
  retry: boolean;
  /** Point to the circle page, where the member can get the deposit back. */
  showCollectLink: boolean;
}

/**
 * The ended-circle card's words. `formatAmount` turns base units of a coin
 * type (null: the circle's own coin) into "0.05 USDC", or null when it cannot.
 */
export function endedCircleCopy(input: {
  ending: CircleEnding;
  view: EndedDepositView;
  formatAmount: (amountRaw: string, coinType: string | null) => string | null;
  formatDate: (ms: number) => string;
}): EndedCircleCopy {
  const { ending, view, formatAmount, formatDate } = input;
  const endingLine =
    ending.kind === 'closed-by-organizer'
      ? `The organizer closed it on ${formatDate(ending.completedAtMs)} after lap ${ending.cycleNo}. No new round can be opened.`
      : ending.kind === 'stopped'
        ? 'It was stopped, so no new round can be opened.'
        : null;
  const base = { heading: 'This circle has ended', ending: endingLine, retry: false, showCollectLink: false };

  if (view.status === 'loading') {
    return { ...base, deposit: 'Checking your security deposit…', depositLabel: 'Checking', depositTag: 'Checking deposit', tone: 'unknown' };
  }
  if (view.status === 'unreadable') {
    return {
      ...base,
      deposit: "We couldn't check whether your security deposit was sent back. Try again in a moment.",
      depositLabel: "Couldn't check",
      depositTag: 'Deposit status unknown',
      tone: 'unknown',
      retry: true,
    };
  }
  if (view.status === 'not-recorded') {
    return {
      ...base,
      deposit: "We couldn't check your security deposit for this circle.",
      depositLabel: "Couldn't check",
      depositTag: 'Deposit status unknown',
      tone: 'unknown',
    };
  }

  const { deposit } = view;
  if (deposit.kind === 'returned') {
    const amount = deposit.amountRaw ? formatAmount(deposit.amountRaw, deposit.coinType) : null;
    const when = deposit.returnedAtMs !== null ? ` on ${formatDate(deposit.returnedAtMs)}` : '';
    return {
      ...base,
      deposit: `Your ${amount ? `${amount} ` : ''}security deposit was sent back to your wallet${when}.`,
      depositLabel: 'Returned',
      depositTag: 'Deposit returned',
      tone: 'done',
    };
  }
  if (deposit.kind === 'held') {
    const amount = formatAmount(deposit.amountRaw, null);
    return {
      ...base,
      deposit: `Your ${amount ? `${amount} ` : ''}security deposit is still in the circle's wallet. You can get it back from the circle's page.`,
      depositLabel: 'Not returned yet',
      depositTag: 'Deposit not returned yet',
      tone: 'waiting',
      showCollectLink: true,
    };
  }
  return {
    ...base,
    deposit: 'You had no security deposit in this circle, so there is nothing to send back.',
    depositLabel: 'No deposit',
    depositTag: 'No deposit',
    tone: 'done',
  };
}
