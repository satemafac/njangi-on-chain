/**
 * Opening a round restarts the organizer's away period.
 *
 * The contract's open (`njangi_cycle_escrow::open_cycle*`) is permissionless
 * and never touches the away clock, so a healthy circle whose organizer only
 * opened rounds could look abandoned. The organizer's open now chains
 * `njangi_circles::heartbeat_admin_liveness(circle, clock)` in the same
 * transaction. That call asserts sender == organizer, so only the organizer's
 * open may carry it, and it must stay sponsorable so a sponsored open stays
 * sponsored.
 *
 * Synthetic ids only. No network, RPC, wallet or database is touched.
 */
const TESTNET_PKG = '0x' + '9'.repeat(64);
process.env.NEXT_PUBLIC_TESTNET_PACKAGE_ID = TESTNET_PKG;

import { readFileSync } from 'fs';
import path from 'path';
import { Transaction } from '@mysten/sui/transactions';
import { SPONSORABLE_MOVE_FUNCTIONS, allowedMoveCallTargets } from '@/lib/gas-sponsorship';
import { judgeSponsorableKind } from '@/lib/sponsorable-kind';
import { transactionHistoryLabel } from '@/lib/transaction-history-labels';
import { organizerAwayIntroForOrganizer } from '@/lib/organizer-away-copy';
import { buildOpenCycleTx } from '@/services/cycle-escrow-service';

const repoRoot = path.resolve(__dirname, '../../..');
const read = (relative: string) => readFileSync(path.join(repoRoot, relative), 'utf8');

const ADDR = (digit: string) => '0x' + digit.repeat(64);
const CIRCLE = ADDR('d');
const USDC = `${ADDR('c')}::usdc::USDC`;
const HEARTBEAT = 'njangi_circles::heartbeat_admin_liveness';

type MoveCallCommand = {
  $kind: 'MoveCall';
  MoveCall: { package: string; module: string; function: string; arguments: unknown[] };
};

async function built(restartAwayPeriod: boolean | undefined, extra: Record<string, unknown> = {}) {
  const tx = new Transaction();
  await buildOpenCycleTx({
    network: 'testnet',
    circleId: CIRCLE,
    coinType: USDC,
    stableDecimals: 6,
    restartAwayPeriod,
    ...extra,
  } as Parameters<typeof buildOpenCycleTx>[0])(tx);
  return tx;
}

const moveCalls = (tx: Transaction) =>
  (tx.getData().commands as unknown as MoveCallCommand[])
    .filter((command) => command.$kind === 'MoveCall')
    .map((command) => command.MoveCall);

describe('the organizer’s open restarts the away period', () => {
  it('chains heartbeat_admin_liveness after the open, on the same circle and the clock', async () => {
    const tx = await built(true);
    const calls = moveCalls(tx);
    expect(calls.map((call) => `${call.module}::${call.function}`)).toEqual([
      expect.stringMatching(/^njangi_cycle_escrow::open_cycle_stable/),
      HEARTBEAT,
    ]);
    const heartbeat = calls[1];
    expect(heartbeat.package).toBe(TESTNET_PKG);
    const data = tx.getData();
    const inputIds = heartbeat.arguments.map((argument) => {
      const index = (argument as { Input: number }).Input;
      const input = data.inputs[index] as { UnresolvedObject?: { objectId: string } };
      return input.UnresolvedObject?.objectId;
    });
    expect(inputIds).toEqual([CIRCLE, '0x' + '0'.repeat(63) + '6']);
  });

  it('also chains it after a re-open that releases a refunded round', async () => {
    process.env.NEXT_PUBLIC_ESCROW_ROUND_GUARD_ENABLED = 'true';
    try {
      const tx = await built(true, { releaseEscrowId: ADDR('a'), releaseCoinType: USDC });
      const names = moveCalls(tx).map((call) => `${call.module}::${call.function}`);
      expect(names[names.length - 1]).toBe(HEARTBEAT);
    } finally {
      delete process.env.NEXT_PUBLIC_ESCROW_ROUND_GUARD_ENABLED;
    }
  });

  it('is left out unless asked for, so a member’s open never carries it', async () => {
    for (const flag of [undefined, false]) {
      const names = moveCalls(await built(flag)).map((call) => `${call.module}::${call.function}`);
      expect(names).not.toContain(HEARTBEAT);
    }
  });

  it('stays sponsorable as a Premium benefit, like the open alone', async () => {
    expect(SPONSORABLE_MOVE_FUNCTIONS).toContain(HEARTBEAT);
    const allowed = allowedMoveCallTargets(TESTNET_PKG);
    for (const flag of [true, false]) {
      const verdict = judgeSponsorableKind((await built(flag)).getData(), allowed);
      expect(verdict).toMatchObject({ sponsorable: true, sponsorshipClass: 'premium_benefit' });
    }
  });

  it('still shows as "Opened a round" in the activity list', async () => {
    const names = moveCalls(await built(true)).map((call) => `${TESTNET_PKG}::${call.module}::${call.function}`);
    expect(transactionHistoryLabel({ functions: names, eventTypes: [], direction: 'sent' })).toBe('Opened a round');
  });
});

describe('the away wording says so', () => {
  it('tells the organizer that opening a round starts the away period again', () => {
    for (const delegate of ['valid', 'none', 'invalid', 'unknown'] as const) {
      expect(organizerAwayIntroForOrganizer(60 * 24 * 60 * 60 * 1000, delegate)).toMatch(
        /opening a new round .*starts it again/,
      );
    }
  });
});

describe('the round panel asks for it only for the organizer', () => {
  it('passes restartAwayPeriod: isAdmin to the open builder', () => {
    const panel = read('src/components/CycleEscrowPanel.tsx');
    const open = panel.slice(panel.indexOf('const build = buildOpenCycleTx({'));
    const args = open.slice(0, open.indexOf('});'));
    expect(args).toContain('restartAwayPeriod: isAdmin');
    // The open is reachable only from the organizer's controls.
    expect(panel).toContain('const showAdminRoundControls = isAdmin && showAdminOpenButton;');
    expect(panel).toContain('if (!isAdmin || !showAdminOpenButton) return;');
  });
});

describe('the contract facts this relies on', () => {
  const circles = read('move/sources/njangi_circles.move');
  const escrow = read('move/sources/njangi_cycle_escrow.move');

  it('heartbeat_admin_liveness is organizer-only and restarts the clock', () => {
    const fn = circles.slice(circles.indexOf('public fun heartbeat_admin_liveness('));
    const body = fn.slice(0, fn.indexOf('\n    }\n'));
    expect(body).toContain('assert!(tx_context::sender(ctx) == circle.admin, ENotAdmin);');
    expect(body).toContain('touch_admin_heartbeat(circle, clock);');
  });

  it('only Start, a new lap and a new round restart it: no approval or setting does', () => {
    const callers = circles
      .split(/\n    (?=(?:public(?:\(package\))? )?fun )/)
      .filter((fn) => fn.includes('        touch_admin_heartbeat(circle, clock);'))
      .map((fn) => /fun (\w+)/.exec(fn)?.[1]);
    expect(callers).toEqual(['activate_circle', 'heartbeat_admin_liveness', 'resume_cycle']);
  });

  it('the open never restarts the clock by itself', () => {
    expect(escrow).not.toMatch(/touch_admin_heartbeat|heartbeat_admin_liveness/);
  });
});
