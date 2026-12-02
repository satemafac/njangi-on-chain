/**
 * NJA-4441 — "Open this round" must be disabled while the panel's read failed.
 *
 * CycleEscrowPanel keeps `loadError` for a read that failed: refresh's catch
 * sets it and nulls the summary, and with no summary the stage resolver
 * answers 'no-round-open' — the SAME stage as a circle with no round. The
 * panel says so (escrow.loadFailed: "We couldn't reach the network to check
 * this round. It may already be open") and the automatic open waits on
 * `loadError`, but the admin's button is gated by `openControlDisabled`,
 * which never consults it. A failed read is not "no round": the enabled
 * button can open a duplicate round (the 2026-08-30 incident shape).
 *
 * Jest runs node-only `.test.ts` files (no jsdom; `.tsx` is not collected),
 * so nothing is rendered. Instead the ONE expression every open control binds
 * to `disabled=` is lifted out of the source and evaluated with the panel's
 * own `isOpenRoundLocked`, so what is proved is the disabling itself — not
 * that the word `loadError` appears somewhere. No network module is imported
 * or touched: the lock helpers are pure and the panel is read as text.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  beginOpenRound,
  IDLE_OPEN_ROUND_LOCK,
  isOpenRoundLocked,
  type OpenRoundLock,
} from '../../lib/cycle-open-round-lock';

const panel = readFileSync(join(process.cwd(), 'src/components/CycleEscrowPanel.tsx'), 'utf8');

interface GateInputs {
  isReady: boolean;
  openLock: OpenRoundLock;
  circleIsActive: boolean;
  loadError: boolean;
  loading: boolean;
}

/** Signed in, no open in flight, circle active, read finished. */
const readyToOpen: GateInputs = {
  isReady: true,
  openLock: IDLE_OPEN_ROUND_LOCK,
  circleIsActive: true,
  loading: false,
  loadError: false,
};

/**
 * The gate exactly as the panel defines it (`const openControlDisabled =
 * <expr>;`), evaluated with the identifiers it may read. The result is what
 * each `disabled={openControlDisabled}` button receives for those inputs.
 */
function loadOpenControlGate(): (inputs: GateInputs) => boolean {
  const match = panel.match(/const openControlDisabled\s*=\s*([\s\S]*?);\s*\n/);
  expect(match).not.toBeNull();
  const expr = (match as RegExpMatchArray)[1];
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, no-new-func
  const evaluate = new Function(
    'isReady',
    'openLock',
    'circleIsActive',
    'loadError',
    'loading',
    'stage',
    'isOpenRoundLocked',
    'useMemo',
    `return Boolean(${expr});`,
  );
  return (inputs) =>
    evaluate(
      inputs.isReady,
      inputs.openLock,
      inputs.circleIsActive,
      inputs.loadError,
      inputs.loading,
      'no-round-open',
      isOpenRoundLocked,
      (compute: () => unknown) => compute(),
    ) as boolean;
}

describe('CycleEscrowPanel "Open this round" while the round read failed (NJA-4441)', () => {
  it('binds the one gate to the button shown under the notice that this round could not be checked', () => {
    // The no-round-open block: the notice that the read failed, then the
    // admin's open button, disabled by openControlDisabled and nothing else.
    expect(panel).toMatch(
      /loadError\s*\?\s*t\('escrow\.loadFailed'\)[\s\S]{0,600}onClick=\{onStartRound\}\s+disabled=\{openControlDisabled\}[\s\S]{0,400}openControlLabel\(t\('escrow\.openRound'\)\)/,
    );
    // Every open control shares it (no-round-open, refunded, open-next-round).
    expect((panel.match(/disabled=\{openControlDisabled\}/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it('is disabled while loadError is set, and it is loadError that disables it', () => {
    const disabled = loadOpenControlGate();
    // Every other condition for opening is met: offered.
    expect(disabled({ ...readyToOpen, loadError: false })).toBe(false);
    // The read failed. The notice above the button says the round "may
    // already be open" — a failed read is not "no round", and the control
    // must not be offered until a read answers.
    expect(disabled({ ...readyToOpen, loadError: true })).toBe(true);
  });

  it('is enabled again once a later read succeeds, with the gates it had before', () => {
    // refresh() clears the flag before every read and only a failed read sets it.
    expect(panel).toMatch(
      /const refresh = useCallback\(async \(\) => \{\s*setLoading\(true\);\s*setLoadError\(false\);/,
    );
    expect(panel).toMatch(/catch \(err\) \{[\s\S]{0,300}setLoadError\(true\);/);
    const disabled = loadOpenControlGate();
    expect(disabled({ ...readyToOpen, loadError: false })).toBe(false);
    expect(disabled({ ...readyToOpen, isReady: false })).toBe(true);
    expect(disabled({ ...readyToOpen, circleIsActive: false })).toBe(true);
    expect(disabled({ ...readyToOpen, openLock: beginOpenRound(null) })).toBe(true);
  });

  it('the automatic open still waits while loadError is set', () => {
    const start = panel.indexOf('if (!autoOpenWhenReady) return;');
    expect(start).toBeGreaterThan(-1);
    const fire = panel.indexOf('void onStartRound();', start);
    expect(fire).toBeGreaterThan(start);
    expect(panel.slice(start, fire)).toMatch(/if \(loadError\) return;/);
  });
});
