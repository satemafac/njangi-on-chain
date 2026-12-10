/**
 * organizer-next-step.ts: the manage page's "What's next" card. One next
 * action at a time, in the order an organizer meets them, and never "done"
 * or "nothing waiting" for a value the page could not read.
 */
import { readFileSync } from 'fs';
import path from 'path';
import {
  ORGANIZER_NEXT_STEP_KEYS,
  organizerPlan,
  type OrganizerNextAction,
  type OrganizerNextStepInput,
  type OrganizerPlan,
} from '@/lib/organizer-next-step';
import { DICTIONARIES, tIn } from '@/lib/i18n';
import type { EscrowStage } from '@/lib/cycle-escrow-collect';

const ready: OrganizerNextStepInput = {
  circleIsActive: false,
  stopped: false,
  settingsLoading: false,
  settingsReadFailed: false,
  currentMembers: 3,
  maxMembers: 5,
  pendingRequests: 0,
  rotationSet: true,
  allDepositsPaid: true,
  depositsPaid: 3,
  delegate: { kind: 'not-needed' },
  delegateRequired: true,
  startHeldReason: null,
  canStart: true,
  pausedAfterLap: false,
  round: null,
  closeAvailable: true,
  closedByOrganizer: false,
};

const plan = (overrides: Partial<OrganizerNextStepInput>) => organizerPlan({ ...ready, ...overrides });

/** The English words of a title, body or label, as the card shows them. */
const en = (words: OrganizerNextAction['title'] | null | undefined): string =>
  !words ? '' : 'text' in words ? words.text : tIn('en', words.key, words.vars);

const statusOf = (result: OrganizerPlan, key: string) => result.steps.find((step) => step.key === key)?.status;

describe('before Start: one next action, in order', () => {
  it('everything ready: Start, with the Start handler', () => {
    const result = plan({});
    expect(result.next.key).toBe('start');
    expect(result.next.action?.target).toBe('start');
    expect(en(result.next.title)).toBe('Ready to start');
    expect(en(result.next.body)).toContain('its first round opens next');
    expect(result.steps.map((step) => step.key)).toEqual(['invite', 'approve', 'order', 'deposits', 'delegate', 'start']);
    expect(result.steps.map((step) => step.status)).toEqual(['done', 'done', 'done', 'done', 'done', 'current']);
  });

  it('join requests come first, counted', () => {
    const many = plan({ pendingRequests: 2, currentMembers: 1 });
    expect(many.next.key).toBe('approve');
    expect(many.next.action?.target).toBe('approvals');
    expect(en(many.next.body)).toBe('2 people asked to join. Approve or decline each request before you start.');
    expect(en(plan({ pendingRequests: 1 }).next.body)).toBe(
      '1 person asked to join. Approve or decline the request before you start.',
    );
    expect(statusOf(many, 'approve')).toBe('current');
  });

  it('then members, with the numbers', () => {
    const result = plan({ currentMembers: 1 });
    expect(result.next.key).toBe('invite');
    expect(result.next.action?.target).toBe('invite');
    expect(en(result.next.body)).toBe('A circle needs at least 3 members to start, and this one has 1. It can take up to 5.');
  });

  it('then the payout order, then the deposits, then the delegate', () => {
    expect(plan({ rotationSet: false }).next.key).toBe('order');
    const deposits = plan({ allDepositsPaid: false, depositsPaid: 2 });
    expect(deposits.next.key).toBe('deposits');
    expect(deposits.next.action?.target).toBe('members');
    expect(en(deposits.next.body)).toBe(
      '2 of 3 members have paid. Every member must pay their security deposit before you start.',
    );
    const delegate = plan({
      canStart: false,
      delegate: { kind: 'step', title: 'Choose a delegate first', body: 'Pick a member.', actionLabel: 'Choose delegate' },
    });
    expect(delegate.next.key).toBe('delegate');
    expect(en(delegate.next.title)).toBe('Choose a delegate first');
    expect(delegate.next.action).toEqual({ label: { text: 'Choose delegate' }, target: 'delegate' });
  });

  it('no delegate step in the list when the circle has no away period', () => {
    expect(plan({ delegateRequired: false }).steps.map((step) => step.key)).not.toContain('delegate');
  });

  it('a Start held for another reason says that reason, with no button', () => {
    const result = plan({ canStart: false, startHeldReason: 'Every member must confirm where this circle currently stands before it can start.' });
    expect(result.next.key).toBe('start');
    expect(en(result.next.title)).toBe('Not ready to start yet');
    expect(en(result.next.body)).toBe('Every member must confirm where this circle currently stands before it can start.');
    expect(result.next.action).toBeNull();
  });
});

describe('a value that did not read is never "done"', () => {
  it('join requests not read yet: checking, and Start can still be next', () => {
    const result = plan({ pendingRequests: 'checking' });
    expect(statusOf(result, 'approve')).toBe('checking');
    expect(result.next.key).toBe('start');
  });

  it('join requests that failed: the card says it could not check, with a retry', () => {
    const result = plan({ pendingRequests: 'failed' });
    expect(result.next.tone).toBe('unknown');
    expect(en(result.next.title)).toBe('Couldn’t check the join requests');
    expect(result.next.action?.target).toBe('retry-requests');
  });

  it('delegate settings unread or loading', () => {
    const unread = plan({
      canStart: false,
      delegate: { kind: 'unread', title: 'We couldn’t check your delegate settings', body: 'Try again.', retryLabel: 'Retry' },
    });
    expect(unread.next.tone).toBe('unknown');
    expect(unread.next.action?.target).toBe('retry-settings');
    expect(statusOf(unread, 'delegate')).toBe('current');
    const checking = plan({ canStart: false, delegate: { kind: 'checking', text: 'Checking your delegate settings…' } });
    expect(checking.next.key).toBe('checking');
    expect(checking.next.action).toBeNull();
  });

  it('whether it was stopped did not read: never "not started", never a step list', () => {
    const failed = plan({ stopped: null, settingsReadFailed: true });
    expect(failed.steps).toEqual([]);
    expect(failed.next.tone).toBe('unknown');
    expect(failed.next.action?.target).toBe('retry-settings');
    const loading = plan({ stopped: null, settingsLoading: true });
    expect(loading.steps).toEqual([]);
    expect(en(loading.next.title)).toBe('Checking where this circle stands…');
  });
});

describe('a stopped or closed circle', () => {
  it('says it is no longer running and points at the safety section', () => {
    const stopped = plan({ stopped: true });
    expect(stopped.steps).toEqual([]);
    expect(stopped.next.tone).toBe('ended');
    expect(stopped.next.action?.target).toBe('safety');
    expect(en(stopped.next.body)).toBe('This circle was stopped, so no new round can be opened.');
    expect(en(plan({ stopped: true, closedByOrganizer: true }).next.body)).toBe(
      'You closed this circle, so no new round can be opened.',
    );
  });
});

describe('a running circle', () => {
  const running = (stage: EscrowStage | null, roundNo: number | null = 4, overrides: Partial<OrganizerNextStepInput> = {}) =>
    plan({ circleIsActive: true, round: stage ? { stage, roundNo } : null, ...overrides });

  it('lists Started, the round, the end of the lap and the close', () => {
    const result = running('in-progress');
    expect(result.steps.map((step) => step.key)).toEqual(['start', 'round', 'lap', 'close']);
    expect(result.steps.map((step) => tIn('en', step.labelKey, step.vars))).toEqual([
      'Started',
      'Round 4',
      'End of the lap',
      'Close the circle',
    ]);
    expect(running('in-progress', 4, { closeAvailable: false }).steps.map((step) => step.key)).not.toContain('close');
  });

  it('says what the round needs, by stage, naming the round when it can', () => {
    expect(en(running('no-round-open').next.title)).toBe('Open the next round');
    expect(running('no-round-open').next.action?.target).toBe('rounds');
    expect(en(running('in-progress').next.title)).toBe('Round 4: members are paying');
    expect(en(running('in-progress', null).next.title)).toBe('Members are paying this round');
    expect(en(running('stalled').next.title)).toBe('Round 4 is overdue');
    expect(en(running('full-waiting-for-claim').next.title)).toBe('Round 4: the pot is full');
    expect(en(running('claim-expired').next.title)).toBe('Round 4: the time to collect ran out');
    expect(en(running('refunded').next.title)).toBe('Round 4: the shares went back');
    expect(running('refunded').next.action?.target).toBe('rounds');
    expect(en(running('completed').next.title)).toBe('Round 4 is done');
  });

  it('while the round is loading, says it is checking, with no button', () => {
    for (const result of [running(null), running('loading')]) {
      expect(result.next.key).toBe('checking');
      expect(result.next.action).toBeNull();
    }
  });

  it('at the end of a lap: start the next lap or close, whatever the round says', () => {
    const lap = running('completed', 4, { pausedAfterLap: true });
    expect(lap.next.key).toBe('lap');
    expect(lap.next.action?.target).toBe('lap');
    expect(en(lap.next.body)).toBe(
      'Everyone has been paid once. Start the next lap when everyone is ready, or close the circle.',
    );
    expect(en(running('completed', 4, { pausedAfterLap: true, closeAvailable: false }).next.body)).toBe(
      'Everyone has been paid once. Start the next lap when everyone is ready.',
    );
    expect(statusOf(lap, 'lap')).toBe('current');
    expect(statusOf(lap, 'round')).toBe('done');
  });
});

describe('words', () => {
  /** Every plan the inputs above can make, to collect the keys they use. */
  const variations: OrganizerNextStepInput[] = [
    ready,
    { ...ready, pendingRequests: 2 },
    { ...ready, pendingRequests: 1 },
    { ...ready, pendingRequests: 'failed' },
    { ...ready, currentMembers: 1 },
    { ...ready, rotationSet: false },
    { ...ready, allDepositsPaid: false },
    { ...ready, canStart: false },
    { ...ready, stopped: true },
    { ...ready, stopped: true, closedByOrganizer: true },
    { ...ready, stopped: null, settingsReadFailed: true },
    { ...ready, stopped: null },
    ...(['no-round-open', 'in-progress', 'stalled', 'full-waiting-for-claim', 'claim-expired', 'refunded', 'completed', 'loading'] as const)
      .flatMap((stage) => [
        { ...ready, circleIsActive: true, round: { stage, roundNo: 2 } },
        { ...ready, circleIsActive: true, round: { stage, roundNo: null } },
      ]),
    { ...ready, circleIsActive: true, pausedAfterLap: true },
    { ...ready, circleIsActive: true, pausedAfterLap: true, closeAvailable: false },
  ];

  it('every key the card can use is listed and has English and French', () => {
    const used = new Set<string>(['organizer.next.heading']);
    const keyOf = (words: { key: string } | { text: string } | null | undefined) => {
      if (words && 'key' in words) used.add(words.key);
    };
    for (const input of variations) {
      const result = organizerPlan(input);
      keyOf(result.next.title);
      keyOf(result.next.body);
      keyOf(result.next.action?.label);
      for (const step of result.steps) {
        used.add(step.labelKey);
        used.add(`organizer.step.status.${step.status}`);
      }
    }
    for (const key of Array.from(used)) expect(ORGANIZER_NEXT_STEP_KEYS).toContain(key);
    for (const key of ORGANIZER_NEXT_STEP_KEYS) {
      expect(DICTIONARIES.en[key]).toEqual(expect.any(String));
      expect(DICTIONARIES.fr[key]).toEqual(expect.any(String));
    }
  });

  it('French keeps every placeholder English has', () => {
    for (const key of ORGANIZER_NEXT_STEP_KEYS) {
      const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
      expect(holes(DICTIONARIES.fr[key])).toEqual(holes(DICTIONARIES.en[key]));
    }
  });

  it('the manage page section words have English and French', () => {
    for (const key of [
      'manage.header.eyebrow',
      'manage.jump.eyebrow',
      'manage.rounds.eyebrow',
      'manage.rounds.title',
      'manage.rounds.intro',
      'manage.start.eyebrow',
      'manage.start.intro',
      'manage.tile.actions.running',
      'manage.tile.actions.setup',
    ]) {
      expect(DICTIONARIES.en[key]).toEqual(expect.any(String));
      expect(DICTIONARIES.fr[key]).toEqual(expect.any(String));
    }
  });
});

describe('the manage page (source text)', () => {
  const stripComments = (source: string): string =>
    source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const read = (relative: string) => readFileSync(path.resolve(__dirname, '../..', relative), 'utf8');
  const page = stripComments(read('pages/circle/[id]/manage/index.tsx'));
  const panel = stripComments(read('components/CycleEscrowPanel.tsx'));
  const between = (start: string, end: string, within = page) => {
    const from = within.indexOf(start);
    expect(from).toBeGreaterThan(-1);
    return within.slice(from, within.indexOf(end, from + start.length));
  };

  it('shows the card to the organizer, at the top', () => {
    expect(page).toContain(
      '{organizerNextPlan && userAddress && circle.admin === userAddress ? (\n' +
        '                    <OrganizerNextStepCard plan={organizerNextPlan} onAction={handleOrganizerAction} />',
    );
    expect(page.indexOf('<OrganizerNextStepCard')).toBeLessThan(page.indexOf("scrollToManageSection('overview')"));
  });

  it('feeds it the values Start and the round panel use, unread kept unread', () => {
    const inputs = between('const organizerNextPlan = circle', ': null;');
    expect(inputs).toContain('stopped: recoveryStopped,');
    expect(inputs).toContain('canStart: canActivate,');
    expect(inputs).toContain('startHeldReason: startBlockedLine,');
    expect(inputs).toMatch(/pendingRequests: pendingRequestsError\s*\?\s*'failed'\s*:\s*!pendingRequestsChecked\s*\?\s*'checking'/);
    expect(inputs).toContain('round: panelRound ? { stage: panelRound.stage, roundNo: panelRoundNo } : null,');
    expect(page).toContain('onRoundLabelChange={setPanelRoundNo}');
    expect(panel).toContain('onRoundLabelChange?.(roundLabel);');
  });

  it('its buttons only scroll, retry a read, or call the control’s own handler', () => {
    const handler = between('const handleOrganizerAction = (target: OrganizerActionTarget) => {', '\n  };');
    expect(handler).toContain("case 'start':\n        void handleActivateCircle();");
    expect(handler).toContain('void fetchPendingRequests();');
    expect(handler).toContain('void fetchRecoveryStatus();');
    expect(handler).toContain('followDelegateStartStep(delegateStartStep)');
    expect(handler).not.toMatch(/signAndExecute|Transaction\(|moveCall|executeTransaction/);
  });

  it('the requests read marks its answer, success or failure', () => {
    const fetch = between('const fetchPendingRequests = useCallback', '}, [id]);');
    expect(fetch.match(/setPendingRequestsChecked\(true\);/g)).toHaveLength(2);
  });

  it('drops the admin-console words', () => {
    expect(page).not.toContain('lifecycle handle');
    expect(page).not.toContain('Core admin actions');
    expect(page).not.toMatch(/>\s*Operations\s*</);
    expect(page).not.toMatch(/>\s*Circle Admin\s*</);
    expect(page).not.toMatch(/>\s*Round controls\s*</);
    expect(page).not.toContain('Open admin controls');
  });

  it('the Start card shows only before the circle runs', () => {
    const area = between('{!circle.isActive ? (\n                <div className={sectionCardClass} ref={(element) => setManageSectionRef(\'actions\', element)}>', '<CircleRoutingSettings');
    expect(area).toContain('onClick={handleActivateCircle}');
  });
});
