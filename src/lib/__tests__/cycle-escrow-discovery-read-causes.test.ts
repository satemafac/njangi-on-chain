// NJA-4877 (re-walk R4b): a failed discovery read is still `unknown` (or a
// null verdict), but the error behind it is kept, and the errors discovery
// throws because of it carry it as their cause. In a browser that cause is
// what tells a hidden rate limit apart, so a page can wait it out.
import fs from 'fs';
import path from 'path';
import type { SuiClient } from '@mysten/sui/client';
import {
  causeOfFailedRead,
  readCircleEscrowHistory,
  readCircleOpenRound,
  verifyCycleEscrowForCircle,
} from '../cycle-escrow-discovery';

const CIRCLE = `0x${'c1'.repeat(32)}`;
const ESCROW = `0x${'e1'.repeat(32)}`;

const throwing = (error: Error) =>
  ({
    getDynamicFieldObject: jest.fn(async () => {
      throw error;
    }),
    getObject: jest.fn(async () => {
      throw error;
    }),
  }) as unknown as SuiClient;

describe('discovery keeps the error behind a failed read (NJA-4877)', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('the escrow history, the open-round marker and an escrow check each keep it', async () => {
    const refused = new TypeError('Failed to fetch');
    const history = await readCircleEscrowHistory(throwing(refused), CIRCLE);
    expect(history).toEqual({ kind: 'unknown' });
    expect(causeOfFailedRead(history)).toBe(refused);

    const marker = await readCircleOpenRound(throwing(refused), CIRCLE);
    expect(marker).toEqual({ kind: 'unknown' });
    expect(causeOfFailedRead(marker)).toBe(refused);

    const verified = await verifyCycleEscrowForCircle(throwing(refused), ESCROW, CIRCLE, 'testnet');
    expect(verified).toEqual({ verdict: null });
    expect(causeOfFailedRead(verified)).toBe(refused);
  });

  it('an unknown that no thrown read caused has no cause', async () => {
    const odd = { getDynamicFieldObject: jest.fn(async () => ({ error: { code: 'unknown' } })) } as unknown as SuiClient;
    expect(causeOfFailedRead(await readCircleOpenRound(odd, CIRCLE))).toBeUndefined();
    expect(causeOfFailedRead(null)).toBeUndefined();
  });

  it('the errors thrown because of a failed read carry its cause', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'cycle-escrow-discovery.ts'), 'utf8');
    expect(source).toMatch(/Could not read the open-round marker[^`]*`,\s*\{ cause: causeOfFailedRead\(marker\) \},/);
    expect(source).toMatch(/that the open-round marker of \$\{circleId\} names\.`,\s*\{ cause: causeOfFailedRead\(verified\) \},/);
    expect(source).toMatch(/no CycleEscrowOpened event was found in the scan window\.`,\s*\{ cause: historyFailure \},/);
    expect(source).toMatch(/historyUnknown = true;\s*historyFailure = causeOfFailedRead\(verified\);/);
  });
});

describe('the current round is read through the circle-reading limiter (NJA-4877)', () => {
  it('useCurrentRounds hands its reads the limiter', () => {
    const hook = fs.readFileSync(path.join(__dirname, '..', '..', 'hooks', 'useCurrentRounds.ts'), 'utf8');
    expect(hook).toMatch(/readCurrentRound\(network, id, getReadingSuiClient\(network\), circleReadings\.run\)/);
    expect(hook).toContain("import { circleReadings } from '@/lib/circle-reading-limiter';");
  });
});
