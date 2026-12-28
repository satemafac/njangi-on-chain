/**
 * The home page's stop-vote wording: a circle with a stop proposed must not
 * read "Active" under "You are up to date in every circle". The reading
 * follows the circle page (parseRecoveryStatus + getRecoveryProposalUiState),
 * and a read that failed is 'unreadable', never "no vote".
 */

jest.mock('@/services/network-config', () => ({
  ...jest.requireActual('@/services/network-config'),
  getGraphqlUrlForNetwork: () => '',
}));

import type { SuiClient } from '@mysten/sui/client';
import {
  STOP_VOTE_ANCHOR,
  circlesToReadForStopVote,
  readCircleStopVote,
  stopVoteFromConfig,
  stopVoteHref,
  stopVotePending,
  stopVotePromptsFor,
  stopVoteRowStatus,
  stopVoteUnreadableIds,
  type StopVoteReading,
} from '@/lib/dashboard-stop-vote';

const CIRCLE = '0x' + 'd'.repeat(64);
const CONFIG = '0x' + 'c0'.repeat(32);
const ME = '0x' + 'a'.repeat(64);
const OTHER = '0x' + 'b'.repeat(64);
const THIRD = '0x' + 'e'.repeat(64);
const NOW = 1_800_000_000_000;

const SETTINGS = { contribution_amount: '1', security_deposit: '1', cycle_length: '0', max_members: '3' };

function proposal(over: Record<string, unknown> = {}) {
  return {
    type: '0x1::njangi_config::RecoveryProposal',
    fields: {
      proposer: OTHER,
      created_at: String(NOW - 1000),
      deadline: String(NOW + 60_000),
      passed_at: null,
      yes_votes: '1',
      no_votes: '0',
      majority_threshold: '2',
      eligible_voters: [ME, OTHER, THIRD],
      votes: [{ type: 'x', fields: { voter: OTHER, approved: true, voted_at: String(NOW - 500) } }],
      ...over,
    },
  };
}

const config = (state: unknown, recoveryProposal: unknown = null) => ({
  ...SETTINGS,
  recovery_state: state,
  recovery_proposal: recoveryProposal,
});

describe('stopVoteFromConfig', () => {
  it('reads no vote when nothing is proposed', () => {
    expect(stopVoteFromConfig(config('0'), ME, NOW)).toEqual({ status: 'none' });
    expect(stopVoteFromConfig(config(0), ME, NOW)).toEqual({ status: 'none' });
  });

  it('reads an open vote this member can still vote in', () => {
    expect(stopVoteFromConfig(config('1', proposal()), ME, NOW)).toEqual({ status: 'open', viewer: 'can-vote' });
  });

  it('matches the address whatever its letter case', () => {
    expect(stopVoteFromConfig(config('1', proposal()), ME.toUpperCase().replace('0X', '0x'), NOW)).toEqual({
      status: 'open',
      viewer: 'can-vote',
    });
  });

  it('says so when this member has voted', () => {
    expect(stopVoteFromConfig(config('1', proposal()), OTHER, NOW)).toEqual({ status: 'open', viewer: 'voted' });
  });

  it('does not ask someone outside the vote to vote', () => {
    const outsider = '0x' + 'f'.repeat(64);
    expect(stopVoteFromConfig(config('1', proposal()), outsider, NOW)).toEqual({ status: 'open', viewer: 'not-voting' });
    expect(stopVoteFromConfig(config('1', proposal()), null, NOW)).toEqual({ status: 'open', viewer: 'not-voting' });
  });

  it('reads a passed vote from the majority or from passed_at, while the circle is not stopped', () => {
    expect(stopVoteFromConfig(config('1', proposal({ yes_votes: '2' })), ME, NOW)).toEqual({ status: 'passed' });
    expect(stopVoteFromConfig(config('1', proposal({ passed_at: String(NOW - 10) })), ME, NOW)).toEqual({
      status: 'passed',
    });
    // Passed stays passed after the deadline.
    expect(
      stopVoteFromConfig(config('1', proposal({ yes_votes: '2', deadline: String(NOW - 1) })), ME, NOW),
    ).toEqual({ status: 'passed' });
  });

  it('asks nothing for a vote that ran out without a majority', () => {
    expect(stopVoteFromConfig(config('1', proposal({ deadline: String(NOW - 1) })), ME, NOW)).toEqual({
      status: 'none',
    });
  });

  it('leaves a stopped circle to the list, which already says it ended', () => {
    expect(stopVoteFromConfig(config('2', proposal({ yes_votes: '2' })), ME, NOW)).toEqual({ status: 'none' });
    expect(stopVoteFromConfig(config('3'), ME, NOW)).toEqual({ status: 'none' });
  });

  it('never reads "no vote" from a state it cannot read', () => {
    expect(stopVoteFromConfig(config('garbage'), ME, NOW)).toEqual({ status: 'unreadable' });
    expect(stopVoteFromConfig(config(undefined), ME, NOW)).toEqual({ status: 'unreadable' });
    expect(stopVoteFromConfig({}, ME, NOW)).toEqual({ status: 'unreadable' });
    // Proposed, but the proposal did not parse.
    expect(stopVoteFromConfig(config('1', null), ME, NOW)).toEqual({ status: 'unreadable' });
    expect(stopVoteFromConfig(config('1', { fields: { nothing: true } }), ME, NOW)).toEqual({ status: 'unreadable' });
  });

  it('reads no vote for a circle whose config predates recovery, or that has no config', () => {
    expect(stopVoteFromConfig({ ...SETTINGS }, ME, NOW)).toEqual({ status: 'none' });
    expect(stopVoteFromConfig(null, ME, NOW)).toEqual({ status: 'none' });
  });
});

function clientWith(fields: Record<string, unknown>, opts: { fail?: 'fields' | 'object' } = {}) {
  const getDynamicFields = jest.fn(async () => {
    if (opts.fail === 'fields') throw new Error('429');
    return {
      data: [{ objectId: CONFIG, objectType: '0x1::njangi_circles::CircleConfig', name: { type: 'x', value: 'circle_config' } }],
      hasNextPage: false,
      nextCursor: null,
    };
  });
  const getObject = jest.fn(async () => {
    if (opts.fail === 'object') throw new Error('timeout');
    return { data: { objectId: CONFIG, content: { dataType: 'moveObject', fields: { value: { fields } } } } };
  });
  return { getDynamicFields, getObject } as unknown as SuiClient;
}

describe('readCircleStopVote', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it('reads an open vote from the circle config', async () => {
    const client = clientWith(config('1', proposal({ deadline: String(Date.now() + 60_000) })));
    await expect(readCircleStopVote(CIRCLE, 'testnet', ME, undefined, client)).resolves.toEqual({
      status: 'open',
      viewer: 'can-vote',
    });
  });

  it('is unreadable, never "none", when either read fails', async () => {
    for (const fail of ['fields', 'object'] as const) {
      const client = clientWith(config('0'), { fail });
      await expect(readCircleStopVote(CIRCLE, 'testnet', ME, undefined, client)).resolves.toEqual({
        status: 'unreadable',
      });
    }
  });

  it('runs the read through the attempts it is given', async () => {
    const client = clientWith(config('0'));
    let calls = 0;
    const attempts = <T,>(read: () => Promise<T>) => {
      calls += 1;
      return read();
    };
    await expect(readCircleStopVote(CIRCLE, 'testnet', ME, attempts, client)).resolves.toEqual({ status: 'none' });
    expect(calls).toBe(1);
  });
});

describe('circlesToReadForStopVote', () => {
  it('reads running and not-started circles, and skips the ones already over', () => {
    expect(
      circlesToReadForStopVote([
        { id: 'active', isActive: true, currentCycle: 2 },
        { id: 'active', isActive: true, currentCycle: 2 },
        { id: 'new', isActive: false, currentCycle: 0, stopped: false },
        { id: 'checking', isActive: false, currentCycle: 0, stopped: 'pending' },
        { id: 'ended', isActive: false, currentCycle: 3 },
        { id: 'stopped-early', isActive: false, currentCycle: 0, stopped: true },
      ]),
    ).toEqual(['active', 'new', 'checking']);
  });
});

describe('what the row and the stage say', () => {
  const readings: Record<string, StopVoteReading> = {
    a: { status: 'open', viewer: 'can-vote' },
    b: { status: 'passed' },
    c: { status: 'none' },
    d: { status: 'unreadable' },
    f: { status: 'open', viewer: 'voted' },
    g: { status: 'open', viewer: 'not-voting' },
  };
  const circles = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ id, name: `Circle ${id.toUpperCase()}` }));

  it('links to the vote controls on the circle page', () => {
    expect(STOP_VOTE_ANCHOR).toBe('stop-vote');
    expect(stopVoteHref('0xabc')).toBe('/circle/0xabc#stop-vote');
  });

  it('labels the row only for a vote that was read as open or passed', () => {
    expect(stopVoteRowStatus('a', readings.a)?.label).toBe('Stop vote open');
    expect(stopVoteRowStatus('a', readings.a)?.action).toEqual({ label: 'See the vote', href: '/circle/a#stop-vote' });
    expect(stopVoteRowStatus('b', readings.b)?.label).toBe('Stop vote passed');
    expect(stopVoteRowStatus('f', readings.f)?.summary).toContain('You have voted');
    expect(stopVoteRowStatus('c', readings.c)).toBeNull();
    expect(stopVoteRowStatus('d', readings.d)).toBeNull();
    expect(stopVoteRowStatus('e', undefined)).toBeNull();
  });

  it('prompts on the stage for open and passed votes only, in list order', () => {
    const prompts = stopVotePromptsFor(circles, readings);
    expect(prompts.map((p) => [p.circleId, p.kind])).toEqual([
      ['a', 'open'],
      ['b', 'passed'],
      ['f', 'open'],
      ['g', 'open'],
    ]);
    expect(prompts[0]).toMatchObject({
      title: 'A vote to stop Circle A is open',
      body: 'See what it means and vote.',
      href: '/circle/a#stop-vote',
    });
    expect(prompts[1].title).toBe('The vote to stop Circle B passed');
    // Someone who has voted, or has no vote, is not told to vote.
    expect(prompts[2].body).toBe('You have voted. See where it stands.');
    expect(prompts[3].body).toBe('See what it means.');
  });

  it('counts unreadable and unread circles apart from "no vote"', () => {
    const ids = circles.map((c) => c.id);
    expect(stopVoteUnreadableIds(ids, readings)).toEqual(['d']);
    expect(stopVotePending(ids, readings)).toBe(true);
    expect(stopVotePending(['a', 'b', 'c', 'd'], readings)).toBe(false);
    expect(stopVotePending([], readings)).toBe(false);
  });

  it('uses no words the product does not say', () => {
    const text = JSON.stringify([
      stopVotePromptsFor(circles, readings),
      ['a', 'b', 'f', 'g'].map((id) => stopVoteRowStatus(id, readings[id])),
    ]);
    expect(text).not.toMatch(/admin|wallet|on-chain|escrow|token|gas|—/i);
  });
});
