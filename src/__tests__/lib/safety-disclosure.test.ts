/**
 * safety-disclosure.ts: the safety cards (away period, delegate, emergency
 * stop) in full only when they matter, one line otherwise, and a read that
 * failed never shown as "nothing needs you".
 */
import { readFileSync } from 'fs';
import path from 'path';
import { SAFETY_SUMMARY_KEYS, safetyView, type SafetyViewInput } from '@/lib/safety-disclosure';
import { DICTIONARIES, tIn } from '@/lib/i18n';

const calm: SafetyViewInput = {
  statusKnown: true,
  readFailed: false,
  rawState: 0,
  proposalPhase: null,
  refundsStarted: false,
  awayPeriodOver: false,
};
const view = (overrides: Partial<SafetyViewInput>) => safetyView({ ...calm, ...overrides });

describe('one line while nothing needs anyone', () => {
  it('a running circle (or one not started yet) with no vote and time left', () => {
    expect(view({})).toEqual({ kind: 'quiet' });
  });

  it('a vote that failed is over and needs nothing', () => {
    expect(view({ proposalPhase: 'failed' })).toEqual({ kind: 'quiet' });
  });
});

describe('in full whenever it matters', () => {
  it('a stop vote open, by its phase or by the circle state alone', () => {
    expect(view({ proposalPhase: 'pending', rawState: 1 })).toEqual({ kind: 'full', reason: 'vote-open' });
    expect(view({ rawState: 1 })).toEqual({ kind: 'full', reason: 'vote-open' });
    expect(view({ proposalPhase: 'passed', rawState: 1 })).toEqual({ kind: 'full', reason: 'vote-open' });
    expect(view({ proposalPhase: 'passed' })).toEqual({ kind: 'full', reason: 'vote-passed' });
  });

  it('a stopped circle, its refunds running, or refunded', () => {
    expect(view({ rawState: 2 })).toEqual({ kind: 'full', reason: 'stopped' });
    expect(view({ rawState: 2, refundsStarted: true })).toEqual({ kind: 'full', reason: 'refunds-running' });
    expect(view({ refundsStarted: true })).toEqual({ kind: 'full', reason: 'refunds-running' });
    expect(view({ rawState: 3 })).toEqual({ kind: 'full', reason: 'refunded' });
  });

  it('the organizer’s away period has run out', () => {
    expect(view({ awayPeriodOver: true })).toEqual({ kind: 'full', reason: 'away-period-over' });
  });

  it('a state this app does not know: in full, claiming nothing', () => {
    expect(view({ rawState: 7 })).toEqual({ kind: 'full', reason: 'state-unknown' });
  });

  it('what a read found still shows in full when a later refresh failed', () => {
    expect(view({ rawState: 2, readFailed: true }).kind).toBe('full');
    expect(view({ rawState: 1, readFailed: true }).kind).toBe('full');
  });
});

describe('a read that did not land is never "nothing needs you"', () => {
  it('failed: unread, even over an older calm snapshot', () => {
    expect(view({ readFailed: true })).toEqual({ kind: 'unread' });
    expect(view({ readFailed: true, statusKnown: false, rawState: null })).toEqual({ kind: 'unread' });
  });

  it('not back yet: checking', () => {
    expect(view({ statusKnown: false, rawState: null })).toEqual({ kind: 'checking' });
    expect(view({ rawState: null })).toEqual({ kind: 'checking' });
  });
});

describe('words', () => {
  it('every summary key has English and French', () => {
    for (const key of SAFETY_SUMMARY_KEYS) {
      expect(DICTIONARIES.en[key]).toEqual(expect.any(String));
      expect(DICTIONARIES.fr[key]).toEqual(expect.any(String));
    }
  });

  it('the calm line says only what the stop does, and the failed line says it couldn’t check', () => {
    expect(tIn('en', 'safety.summary.quiet')).toBe(
      'Nothing needs you here. If something goes wrong, the circle can be stopped, and security deposits go back to the members who paid them.',
    );
    expect(tIn('en', 'safety.summary.unread')).toMatch(/^We couldn’t check/);
    expect(tIn('en', 'safety.summary.unread')).not.toMatch(/nothing needs you/i);
  });
});

describe('the pages (source text)', () => {
  const stripComments = (source: string): string =>
    source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const read = (relative: string) =>
    stripComments(readFileSync(path.resolve(__dirname, '../..', relative), 'utf8'));
  const circlePage = read('pages/circle/[id]/index.tsx');
  const manage = read('pages/circle/[id]/manage/index.tsx');

  it('circle page: the view from the chain read, a failed or missing read counted as failed', () => {
    expect(circlePage).toContain('const circleSafetyView = safetyView({');
    expect(circlePage).toContain(
      'readFailed: recoveryStatusReadFailed || (!loadingRecoveryStatus && recoveryStatus === null),',
    );
    expect(circlePage).toContain('awayPeriodOver: autoReleaseUi.ready,');
    const refresh = circlePage.slice(circlePage.indexOf('const fetchRecoveryStatus = useCallback'));
    const body = refresh.slice(0, refresh.indexOf('}, [id]);'));
    expect(body).toMatch(/catch \(error\) \{[\s\S]*setRecoveryStatusReadFailed\(true\);/);
    expect(body).toContain('setRecoveryStatusReadFailed(false);');
  });

  it('circle page: the cards open in full, or on request only from the calm line', () => {
    expect(circlePage).toContain(
      "const safetyCardsOpen = circleSafetyView.kind === 'full' || (circleSafetyView.kind === 'quiet' && safetyExpanded);",
    );
    expect(circlePage).toContain('{safetyCardsOpen ? (\n                  <div id="circle-safety-cards">');
    // The section shows for every state now, so a failed read is never hidden.
    expect(circlePage).toContain("{(circleSafetyView.kind !== 'full' || shouldShowRecoverySection) && (");
  });

  it('manage page: the same rule, and choosing a delegate opens the cards (the picker is inside)', () => {
    expect(manage).toContain('const manageSafetyView = safetyView({');
    expect(manage).toContain('readFailed: recoveryStatusError,');
    expect(manage).toContain('awayPeriodOver: autoReleaseReady,');
    expect(manage).toContain(
      "const safetyCardsOpen = manageSafetyView.kind === 'full' || safetyExpanded || isEditingRecoveryDelegate;",
    );
    const card = manage.slice(manage.indexOf("setManageSectionRef('recovery', element)"));
    expect(card.indexOf('<SafetySummary')).toBeGreaterThan(-1);
    expect(card.indexOf('<SafetySummary')).toBeLessThan(card.indexOf('{safetyCardsOpen ? ('));
    expect(card.indexOf('{safetyCardsOpen ? (')).toBeLessThan(card.indexOf('id="manage-recovery-delegate"'));
  });
});
