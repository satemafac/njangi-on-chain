// dashboard-stop-vote.ts — a vote to stop a circle, as the home page shows it.
//
// A circle with a stop PROPOSED (CircleConfig recovery_state 1) used to read
// "Active" on the home page, under "You are up to date in every circle": a
// member who had to vote, or who could now stop the circle and get their
// security deposit back, got no prompt. The circle page reads the vote from
// the circle's CircleConfig (recovery-liveness.ts parseRecoveryStatus) and
// decides open / passed / ran out with getRecoveryProposalUiState
// (recovery-ui.ts). This file makes the same read and the same decision for
// the home page's rows and its stage.
//
// Doctrine (shared with circle-recovery-state.ts): a read that FAILED is
// 'unreadable', never "no vote". An unreadable circle gets no vote wording;
// the page counts it with the circles it could not check.
//
// Read-only: nothing here signs or builds a transaction.

import type { SuiClient } from '@mysten/sui/client';
import type { NetworkType } from '@/config/public-env';
import { getCircleConfigFields } from './circle-config';
import { configPredatesRecovery, parseRecoveryStateValue } from './circle-recovery-state';
import type { ReadAttempts } from './circle-reading-limiter';
import { getReadingSuiClient } from './reading-sui-client';
import { parseRecoveryStatus } from './recovery-liveness';
import { getRecoveryProposalUiState } from './recovery-ui';

/** The anchor of the vote controls on the circle page. */
export const STOP_VOTE_ANCHOR = 'stop-vote';

/** Where this member stands in an open vote. */
export type StopVoteViewer = 'can-vote' | 'voted' | 'not-voting';

export type StopVoteReading =
  /** Read, and no vote is waiting: none proposed, one that ran out, or the circle already stopped. */
  | { status: 'none' }
  /** A vote is open and has not reached its majority. */
  | { status: 'open'; viewer: StopVoteViewer }
  /** The vote passed and the circle has not been stopped yet. */
  | { status: 'passed' }
  /** The read failed or did not parse: unknown, never "no vote". */
  | { status: 'unreadable' };

const NONE: StopVoteReading = { status: 'none' };
const UNREADABLE: StopVoteReading = { status: 'unreadable' };

/**
 * The stop vote of a circle from its CircleConfig fields, as the circle page
 * decides it. `configFields` null means the circle's complete field list has
 * no CircleConfig (circle-config.ts getCircleConfigFields): no recovery
 * exists for it, so no vote does.
 */
export function stopVoteFromConfig(
  configFields: Record<string, unknown> | null,
  userAddress: string | null | undefined,
  now: number = Date.now(),
): StopVoteReading {
  if (configFields === null) return NONE;
  const rawState = parseRecoveryStateValue(configFields);
  if (rawState === null) {
    // A config from before recovery existed cannot hold a vote.
    return configPredatesRecovery(configFields) ? NONE : UNREADABLE;
  }
  // 0: nothing proposed. 2, 3: stopped; the list already says the circle ended.
  if (rawState !== 1) return NONE;
  const proposal = parseRecoveryStatus(configFields)?.proposal ?? null;
  // Proposed, but the proposal itself did not parse: open, passed or ran out
  // cannot be told apart.
  if (!proposal) return UNREADABLE;
  const ui = getRecoveryProposalUiState({ proposal, userAddress, now });
  if (ui.isPassed) return { status: 'passed' };
  // Ran out without a majority: it blocks nothing and asks nothing.
  if (ui.isFailed) return NONE;
  return {
    status: 'open',
    viewer: ui.canVote ? 'can-vote' : ui.currentUserVote ? 'voted' : 'not-voting',
  };
}

const readOnce: ReadAttempts = (read) => read();

/**
 * Read `circleId`'s stop vote. Never throws: a failed read is 'unreadable'.
 * `attempts` paces and retries the read with the page's other per-circle
 * readings (circle-reading-limiter.ts).
 */
export async function readCircleStopVote(
  circleId: string,
  network: NetworkType,
  userAddress: string | null | undefined,
  attempts: ReadAttempts = readOnce,
  client?: SuiClient,
): Promise<StopVoteReading> {
  try {
    const rpcClient = client ?? getReadingSuiClient(network);
    const fields = await attempts(() => getCircleConfigFields(rpcClient, circleId, { network }));
    return stopVoteFromConfig(fields, userAddress);
  } catch (error) {
    console.warn('[dashboard-stop-vote] could not read the stop vote for', circleId, error);
    return UNREADABLE;
  }
}

/**
 * The listed circles a vote could be waiting in: every circle the list does
 * not already show as over. A circle that is not active after it started has
 * ended, and one read as stopped before Start is stopped; neither is read.
 */
export function circlesToReadForStopVote(
  circles: readonly {
    id: string;
    isActive: boolean;
    currentCycle?: number | null;
    stopped?: boolean | null | 'pending';
  }[],
): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const circle of circles) {
    if (seen.has(circle.id)) continue;
    seen.add(circle.id);
    if (!circle.isActive && typeof circle.currentCycle === 'number' && circle.currentCycle > 0) continue;
    if (!circle.isActive && circle.stopped === true) continue;
    ids.push(circle.id);
  }
  return ids;
}

export function stopVoteHref(circleId: string): string {
  return `/circle/${circleId}#${STOP_VOTE_ANCHOR}`;
}

export interface StopVoteRowStatus {
  label: 'Stop vote open' | 'Stop vote passed';
  /** The row's one sentence under the status. */
  summary: string;
  /** The row's button when no money step outranks it. */
  action: { label: string; href: string };
}

/**
 * What a circle's row says while a vote is open or has passed; null for
 * every other reading (none, unreadable, not read yet), which leaves the
 * row as it was.
 */
export function stopVoteRowStatus(
  circleId: string,
  reading: StopVoteReading | undefined,
): StopVoteRowStatus | null {
  if (!reading) return null;
  if (reading.status === 'open') {
    return {
      label: 'Stop vote open',
      summary:
        reading.viewer === 'can-vote'
          ? 'Members are voting on stopping this circle. Your vote is still open.'
          : reading.viewer === 'voted'
            ? 'Members are voting on stopping this circle. You have voted.'
            : 'Members are voting on stopping this circle.',
      action: { label: 'See the vote', href: stopVoteHref(circleId) },
    };
  }
  if (reading.status === 'passed') {
    return {
      label: 'Stop vote passed',
      summary: 'Any member can now stop the circle and start the refunds.',
      action: { label: 'See what is next', href: stopVoteHref(circleId) },
    };
  }
  return null;
}

/** One line of the home page's stage about a stop vote. */
export interface StopVotePrompt {
  circleId: string;
  kind: 'open' | 'passed';
  title: string;
  body: string;
  action: string;
  href: string;
}

/**
 * The stage's prompts, one per listed circle whose vote was read as open or
 * passed, in the list's order. A circle whose vote could not be read, or is
 * not read yet, has no entry: it is never shown as "no vote" here, and the
 * page counts it separately (stopVoteUnreadableIds).
 */
export function stopVotePromptsFor(
  circles: readonly { id: string; name: string }[],
  readings: Readonly<Record<string, StopVoteReading | undefined>>,
): StopVotePrompt[] {
  const prompts: StopVotePrompt[] = [];
  const seen = new Set<string>();
  for (const circle of circles) {
    if (seen.has(circle.id)) continue;
    seen.add(circle.id);
    const reading = readings[circle.id];
    if (!reading) continue;
    const name = circle.name.trim() || 'your circle';
    if (reading.status === 'open') {
      prompts.push({
        circleId: circle.id,
        kind: 'open',
        title: `A vote to stop ${name} is open`,
        body:
          reading.viewer === 'can-vote'
            ? 'See what it means and vote.'
            : reading.viewer === 'voted'
              ? 'You have voted. See where it stands.'
              : 'See what it means.',
        action: reading.viewer === 'can-vote' ? 'See the vote' : 'Open the circle',
        href: stopVoteHref(circle.id),
      });
    } else if (reading.status === 'passed') {
      prompts.push({
        circleId: circle.id,
        kind: 'passed',
        title: `The vote to stop ${name} passed`,
        body: 'Any member can now stop the circle and start the refunds of security deposits.',
        action: 'Open the circle',
        href: stopVoteHref(circle.id),
      });
    }
  }
  return prompts;
}

/** The ids, of `circleIds`, whose stop vote could not be read. */
export function stopVoteUnreadableIds(
  circleIds: readonly string[],
  readings: Readonly<Record<string, StopVoteReading | undefined>>,
): string[] {
  return circleIds.filter((id) => readings[id]?.status === 'unreadable');
}

/** True while any of `circleIds` has no reading yet. */
export function stopVotePending(
  circleIds: readonly string[],
  readings: Readonly<Record<string, StopVoteReading | undefined>>,
): boolean {
  return circleIds.some((id) => !readings[id]);
}
