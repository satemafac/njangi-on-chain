// member-deposit-prompt.ts — The reader of the signed-in member's own
// security deposit (deposit_paid in the circle's members table, read as the
// contribute page reads it) and the dashboard's "Pay your <amount> security
// deposit" prompt built from what it read and from the circle's pinned
// deposit terms (circle-coin-terms.ts), shared by the circle card and the
// round-prompt strip.
//
// The prompt is only for a circle that has never started (not active,
// current_cycle 0: circleStartedFromFields, the rule readCircleStarted uses),
// read from the same circle object as the members table. A circle that
// started, stopped or finished reads 'started' and shows no prompt, even when
// deposit_paid is false (deposits are returned when a circle stops).
//
// A deposit state that could not be read is not an unpaid deposit. Every
// failure (a circle or members table that did not read, a started state or a
// member entry that did not parse, any thrown read) is returned as
// 'unreadable', never as 'unpaid'. The prompt is shown only for a deposit
// confirmed unpaid whose amount and coin were read from the circle's own
// pinned terms, the ones the contribute page charges; anything else shows no
// prompt, never an amount built on zero. The prompt only reads and links to
// the contribute page: it builds, signs and sends nothing.

import {
  isDynamicFieldMissingResponse,
  isGoneObjectResponse,
  readDynamicFieldObject,
  readObject,
} from './sui-read';
import type { CircleCoinTerms } from './circle-coin-terms';
import { circleStartedFromFields } from './cycle-escrow-discovery';
import type { ReadAttempts } from './circle-reading-limiter';

/**
 * One read of a member's security deposit in one circle. 'started' when the
 * circle has started (active, or current_cycle 1 or more): its deposit is not
 * read. 'not-member' only when the members table answered that the address
 * has no entry.
 */
export type MemberDepositReading =
  | { status: 'paid' }
  | { status: 'unpaid' }
  | { status: 'not-member' }
  | { status: 'started' }
  | { status: 'unreadable' };

function unreadable(): MemberDepositReading {
  return { status: 'unreadable' };
}

const readOnce: ReadAttempts = (read) => read();

/**
 * Reads whether `memberAddress` has paid its security deposit in circle
 * `circleId`, for a circle that has never started. The started state comes
 * from the same circle read: a started circle is 'started', one whose state
 * does not parse is 'unreadable'. Only a members-table entry whose
 * deposit_paid is a boolean is an answer, and only a confirmed absence is
 * 'not-member'. Anything else, a thrown read included, comes back as
 * 'unreadable'; it never throws. `attempts` may run the reads again before a
 * thrown one counts (the dashboard passes the circle-reading limiter's `run`,
 * NJA-4877); an answer that does not parse is returned at once, never retried.
 * The default runs them once.
 */
export async function readMemberDeposit(
  circleId: string,
  memberAddress: string,
  attempts: ReadAttempts = readOnce,
): Promise<MemberDepositReading> {
  try {
    return await attempts(() => readDepositOnce(circleId, memberAddress));
  } catch (error) {
    console.warn('[member-deposit-prompt] could not read the deposit state', { circleId, error });
    return unreadable();
  }
}

/** One attempt: the circle, then its members-table entry. A failed read throws. */
async function readDepositOnce(circleId: string, memberAddress: string): Promise<MemberDepositReading> {
  const circleObject = await readObject(circleId, { showContent: true });
  if (isGoneObjectResponse(circleObject)) return unreadable();
  const circleContent = circleObject.data?.content;
  if (!circleContent || !('fields' in circleContent)) return unreadable();
  const circleFields = circleContent.fields as {
    members?: { fields?: { id?: { id?: unknown } } };
  } & Record<string, unknown>;
  const started = circleStartedFromFields(circleFields);
  if (started === 'unknown') return unreadable();
  if (started === 'started') return { status: 'started' };
  const membersTableId = circleFields.members?.fields?.id?.id;
  if (typeof membersTableId !== 'string' || membersTableId === '') return unreadable();

  const memberField = await readDynamicFieldObject(membersTableId, {
    type: 'address',
    value: memberAddress,
  });
  if (isDynamicFieldMissingResponse(memberField)) return { status: 'not-member' };
  const memberContent = memberField.data?.content;
  if (!memberContent || !('fields' in memberContent)) return unreadable();
  const memberFields = memberContent.fields as {
    value?: { fields?: { deposit_paid?: unknown } };
  };
  const depositPaid = memberFields.value?.fields?.deposit_paid;
  if (depositPaid === true) return { status: 'paid' };
  if (depositPaid === false) return { status: 'unpaid' };
  return unreadable();
}

export interface MemberDepositPrompt {
  /** The step and the amount only, e.g. "Pay your 0.05 USDC security deposit". */
  label: string;
  /** The circle's contribute page, where the deposit is paid. */
  href: string;
}

/** "Pay your 0.05 USDC security deposit": the step and the amount only. */
export function memberDepositPromptText(depositLabel: string): string {
  return `Pay your ${depositLabel} security deposit`;
}

/**
 * The member's prompt for one circle, or null when there is nothing to show:
 * the organizer or a role that is not known, no reading yet, a circle that
 * has started, a deposit that is paid, not this member's or could not be
 * read, or terms that are
 * loading, unpinned, unknown or in a coin the app does not support. Nothing
 * here is turned into "unpaid" or into an amount the circle did not pin.
 */
export function memberDepositPromptFor(
  circleId: string,
  isAdmin: boolean | null | undefined,
  deposit: MemberDepositReading | null | undefined,
  terms: CircleCoinTerms | null | undefined,
): MemberDepositPrompt | null {
  if (isAdmin !== false) return null;
  if (!deposit || deposit.status !== 'unpaid') return null;
  if (!terms || terms.status !== 'pinned') return null;
  const depositLabel = terms.depositLabel;
  if (typeof depositLabel !== 'string' || depositLabel.trim() === '') return null;
  return { label: memberDepositPromptText(depositLabel), href: `/circle/${circleId}/contribute` };
}

export interface CircleMemberDepositPrompt extends MemberDepositPrompt {
  circleId: string;
  circleName: string;
}

/**
 * The round-prompt strip's deposit prompts, one per circle at most, from the
 * member's deposit readings and the circles' pinned terms as read.
 */
export function memberDepositPromptsFor(
  circles: ReadonlyArray<{ id: string; name: string; isAdmin?: boolean | null }>,
  deposits: Readonly<Record<string, MemberDepositReading | undefined>>,
  termsById: Readonly<Record<string, CircleCoinTerms | undefined>>,
): CircleMemberDepositPrompt[] {
  const prompts: CircleMemberDepositPrompt[] = [];
  const shown = new Set<string>();
  for (const circle of circles) {
    if (shown.has(circle.id)) continue;
    const prompt = memberDepositPromptFor(circle.id, circle.isAdmin, deposits[circle.id], termsById[circle.id]);
    if (!prompt) continue;
    shown.add(circle.id);
    prompts.push({ circleId: circle.id, circleName: circle.name, ...prompt });
  }
  return prompts;
}
