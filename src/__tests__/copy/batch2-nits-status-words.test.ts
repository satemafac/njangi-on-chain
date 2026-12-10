/**
 * Three status-word fixes from the batch-2 review.
 *
 * 1. A circle stopped before Start is not "Not started yet". is_active off
 *    and current_cycle 0 hold for both, so the label needs the stop state:
 *    "Not started yet" only when it reads not stopped. An unread stop state
 *    is never "not stopped" (Manage and contribute: "Checking…" or
 *    "Couldn’t check"; the dashboard list: "Status unknown").
 * 2. The round panel no longer uses "Circle admin": its comment said it did,
 *    and the unused escrow.member.circleAdmin key sat in every locale.
 * 3. A round past its collect window: the recipient no longer reads
 *    "Receiving payout" (round panel rows and Manage's member list), and a
 *    refunded round's "Payments received" tile says where the shares went
 *    instead of "0 / 2".
 *
 * Behaviour where the code is a plain function; source text where it is a
 * page or the panel, which Jest (node, no renderer) cannot mount.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { circleLifecycleLabel } from '@/lib/circle-lifecycle-label';
import { listedCircleStatus } from '@/lib/circle-list-status';
import { DICTIONARIES } from '@/lib/i18n';

const read = (relative: string) =>
  readFileSync(path.resolve(__dirname, '../..', relative), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const panel = read('components/CycleEscrowPanel.tsx');
const manage = read('pages/circle/[id]/manage/index.tsx');

describe('1. a circle stopped before Start', () => {
  const notStarted = { isActive: false, pausedAfterCycle: false, currentCycle: 0 } as const;

  it('Manage and contribute: "Not started yet" only when the stop state reads not stopped', () => {
    expect(circleLifecycleLabel({ ...notStarted, stopped: false })).toBe('Not started yet');
    expect(circleLifecycleLabel({ ...notStarted, stopped: true })).toBe('Stopped');
    expect(circleLifecycleLabel({ ...notStarted, stopped: true, closedByOrganizer: true })).toBe(
      'Closed by the organizer',
    );
  });

  it('Manage and contribute: an unread stop state is checking or unknown, never "Not started yet"', () => {
    expect(circleLifecycleLabel({ ...notStarted, stopped: null, checking: true })).toBe('Checking…');
    expect(circleLifecycleLabel({ ...notStarted, stopped: null })).toBe('Couldn’t check');
    expect(circleLifecycleLabel({ ...notStarted })).toBe('Couldn’t check');
  });

  it('the dashboard list: stopped, failed and pending reads, carried on the record', () => {
    const listed = { isActive: false, currentCycle: 0 };
    expect(listedCircleStatus({ ...listed, stopped: true }, 'read')).toEqual({ label: 'Stopped', tone: 'inactive' });
    expect(listedCircleStatus({ ...listed, stopped: null }, 'read')).toEqual({ label: 'Status unknown', tone: 'unknown' });
    expect(listedCircleStatus({ ...listed, stopped: 'pending' }, 'read')).toEqual({ label: 'Checking…', tone: 'unknown' });
    expect(listedCircleStatus({ ...listed, stopped: false }, 'read')).toEqual({ label: 'Not started yet', tone: 'inactive' });
    // A record without a stop reading behaves as before.
    expect(listedCircleStatus(listed, 'read')).toEqual({ label: 'Not started yet', tone: 'inactive' });
    // A failed lifecycle read still wins, and a stop reading never touches a running or ended circle.
    expect(listedCircleStatus({ ...listed, stopped: false }, 'unknown').label).toBe('Status unknown');
    expect(listedCircleStatus({ isActive: true, currentCycle: 2, stopped: true }, 'read').label).toBe('Active');
    expect(listedCircleStatus({ isActive: false, currentCycle: 3, stopped: true }, 'read').label).toBe('Ended');
  });

  it('the dashboard reads the stop state onto the records every list spot already shows', () => {
    const dashboard = read('pages/dashboard.tsx');
    expect(dashboard).toContain("import { useListedCircleStops } from '@/hooks/useListedCircleStops';");
    const lifecycle = dashboard.indexOf('const liveLifecycle = useLiveCircleLifecycle(circles, setCircles, network);');
    expect(lifecycle).toBeGreaterThan(-1);
    expect(dashboard.indexOf('useListedCircleStops(circles, setCircles, network);')).toBeGreaterThan(lifecycle);
    expect(dashboard).toMatch(/stopped\?: ListedCircleStop;/);
    // The phone sheet shows the list's own record, so it carries the reading too.
    expect(dashboard).toContain('circles.find((circle) => circle.id === selectedMobileCircleSnapshot.id)');
  });
});

describe('2. no "Circle admin" left in the round panel', () => {
  it('the key is gone from every locale', () => {
    const locales = Object.keys(DICTIONARIES) as (keyof typeof DICTIONARIES)[];
    expect(locales.length).toBeGreaterThanOrEqual(2);
    for (const locale of locales) {
      expect(Object.prototype.hasOwnProperty.call(DICTIONARIES[locale], 'escrow.member.circleAdmin')).toBe(false);
    }
  });

  it('the panel and Manage no longer say the admin row reads "Circle admin"', () => {
    const rawPanel = readFileSync(path.resolve(__dirname, '../../components/CycleEscrowPanel.tsx'), 'utf8');
    const rawManage = readFileSync(path.resolve(__dirname, '../../pages/circle/[id]/manage/index.tsx'), 'utf8');
    expect(rawPanel).not.toContain('"Circle admin"');
    expect(rawManage).not.toContain('admin\'s address "Circle admin"');
  });
});

describe('3. a round past its collect window, and a refunded one', () => {
  it('has the words in English and French', () => {
    expect(DICTIONARIES.en['escrow.status.payoutExpired']).toBe('Payout expired');
    expect(DICTIONARIES.fr['escrow.status.payoutExpired']).toBe('Versement expiré');
    expect(DICTIONARIES.en['escrow.paymentsReceived.refunded']).toBe(
      'Every contribution went back to the member who paid it.',
    );
    expect(DICTIONARIES.fr['escrow.paymentsReceived.refunded']).toBe(
      "Chaque versement est revenu au membre qui l'avait fait.",
    );
  });

  it('the round panel: the recipient\'s row says the payout expired once the window closed', () => {
    expect(panel).toContain("const payoutExpired = member.isRecipient && stage === 'claim-expired';");
    const status = panel.slice(panel.indexOf('const statusText = member.isRecipient'));
    expect(status.slice(0, status.indexOf(';'))).toMatch(
      /payoutExpired\s+\? t\('escrow\.status\.payoutExpired'\)\s+: t\('escrow\.status\.receiving'\)/,
    );
  });

  it('the round panel: a refunded round says where the shares went, not "0 / 2"', () => {
    const tile = panel.slice(panel.indexOf("{t('escrow.paymentsReceived')}"), panel.indexOf('{progressLabel}</p>'));
    expect(tile).toContain("{stage === 'refunded' ? (");
    expect(tile.indexOf("t('escrow.paymentsReceived.refunded')")).toBeLessThan(tile.indexOf('{paidSoFar} / {totalRequired}'));
  });

  it('Manage: labels the recipient from the panel\'s own read of the round, with no read of its own', () => {
    expect(panel).toContain('onRoundStageChange?.({ stage, recipient });');
    expect(manage).toContain('onRoundStageChange={setPanelRound}');
    expect(manage).toMatch(/panelRound\?\.stage === 'claim-expired' &&/);
    const recipient = manage.slice(manage.indexOf('if (currentRecipient === member.address) {'));
    expect(recipient.indexOf("label: 'Payout expired',")).toBeGreaterThan(-1);
    expect(recipient.indexOf("label: 'Payout expired',")).toBeLessThan(recipient.indexOf('label: `Receiving payout`,'));
    expect(manage).toMatch(/payoutExpiredFor\(member\.address\)\s+\? 'Payout expired'\s+: `Receiving payout \(lap/);
  });
});
