/**
 * Handler-level tests for GET /api/cron/sanctions-refresh: the screen-log
 * retention step runs only when switched on, only after the refresh and the
 * retro-sweep, and a failure is reported without hiding what succeeded.
 *
 * Lives in lib/__tests__ (not next to the route): files under src/pages are
 * compiled as routes by Next, so test files must stay out.
 */

jest.mock('../pg-pool', () => ({
  isPostgresConfigured: () => true,
}));
jest.mock('../cycle-finalized-cron', () => ({
  acquireCycleFinalizedLease: jest.fn(),
  releaseCycleFinalizedLease: jest.fn(async () => undefined),
}));
jest.mock('../sanctions', () => ({
  ...jest.requireActual('../sanctions'),
  refreshSanctionsList: jest.fn(),
  retroSweepRecentScreens: jest.fn(),
  purgeExpiredScreenRows: jest.fn(),
}));

import type { NextApiRequest, NextApiResponse } from 'next';
import handler from '../../pages/api/cron/sanctions-refresh';
import {
  acquireCycleFinalizedLease,
  releaseCycleFinalizedLease,
} from '../cycle-finalized-cron';
import {
  purgeExpiredScreenRows,
  refreshSanctionsList,
  retroSweepRecentScreens,
} from '../sanctions';

const acquireMock = acquireCycleFinalizedLease as jest.Mock;
const releaseMock = releaseCycleFinalizedLease as jest.Mock;
const refreshMock = refreshSanctionsList as jest.Mock;
const sweepMock = retroSweepRecentScreens as jest.Mock;
const purgeMock = purgeExpiredScreenRows as jest.Mock;

const SECRET = 'test-cron-secret';
const ORIGINAL_ENV = { ...process.env };

interface FakeRes {
  statusCode: number;
  body: unknown;
  setHeader: jest.Mock;
  status: (code: number) => FakeRes;
  json: (payload: unknown) => FakeRes;
}

function makeRes(): FakeRes {
  const res = { statusCode: 0, body: undefined as unknown, setHeader: jest.fn() } as FakeRes;
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload: unknown) => {
    res.body = payload;
    return res;
  };
  return res;
}

async function run(): Promise<FakeRes> {
  const res = makeRes();
  const req = {
    method: 'GET',
    headers: { authorization: `Bearer ${SECRET}` },
  } as unknown as NextApiRequest;
  await handler(req, res as unknown as NextApiResponse);
  return res;
}

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV, CRON_SECRET: SECRET };
  delete process.env.SANCTIONS_LOG_RETENTION_ENABLED;
  jest.spyOn(console, 'error').mockImplementation(() => {});
  acquireMock.mockReset().mockResolvedValue('lease-token');
  releaseMock.mockReset().mockResolvedValue(undefined);
  refreshMock.mockReset().mockResolvedValue({ listVersion: 'v1', count: 450, skipped: false });
  sweepMock.mockReset().mockResolvedValue({ hits: 0 });
  purgeMock.mockReset().mockResolvedValue({ purged: 7 });
});

afterAll(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe('sanctions-refresh cron: screen-log retention', () => {
  it('does not purge while the switch is off', async () => {
    const res = await run();

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ ok: true, retroSweepHits: 0, retention: 'off' });
    expect(purgeMock).not.toHaveBeenCalled();
  });

  it('purges after the refresh and the retro-sweep when switched on', async () => {
    process.env.SANCTIONS_LOG_RETENTION_ENABLED = 'true';

    const res = await run();

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ ok: true, listVersion: 'v1', retentionPurged: 7 });
    expect(purgeMock).toHaveBeenCalledTimes(1);
    expect(purgeMock).toHaveBeenCalledWith();
    const sweepOrder = sweepMock.mock.invocationCallOrder[0];
    expect(purgeMock.mock.invocationCallOrder[0]).toBeGreaterThan(sweepOrder);
    expect(releaseMock).toHaveBeenCalledWith('sanctions-refresh', 'lease-token');
  });

  it('never purges when the refresh or the sweep fails', async () => {
    process.env.SANCTIONS_LOG_RETENTION_ENABLED = 'true';
    sweepMock.mockRejectedValue(new Error('db down'));

    const res = await run();

    expect(res.statusCode).toBe(500);
    expect(purgeMock).not.toHaveBeenCalled();
  });

  it('answers 500 with the refresh results when the purge fails', async () => {
    process.env.SANCTIONS_LOG_RETENTION_ENABLED = 'true';
    purgeMock.mockRejectedValue(new Error('relation "sanctions_screen_daily_counts" does not exist'));

    const res = await run();

    expect(res.statusCode).toBe(500);
    expect(res.body).toMatchObject({
      ok: false,
      listVersion: 'v1',
      addressCount: 450,
      error: 'screen-log retention failed',
    });
    expect(releaseMock).toHaveBeenCalledWith('sanctions-refresh', 'lease-token');
  });
});
