/**
 * NJA-4814 — the dashboard's "Jump to circle" list kept saying "Inactive"
 * after the admin activated the circle.
 *
 * The card, phone row and jump list read the same circle record, which can
 * come from the saved circle list. These cover the helper that reads the
 * circles' lifecycle fields again and lays them over that record: a reading
 * replaces the saved status, and a failed read shows "Status unknown", never
 * the saved value and never "Inactive".
 */
import {
  applyLifecycleReadings,
  circleListStatus,
  lifecycleFromFields,
  readCircleLifecycles,
  type CircleLifecycleRecord,
} from '@/lib/circle-list-status';

const CIRCLE_A = '0x' + 'a'.repeat(64);
const CIRCLE_B = '0x' + 'b'.repeat(64);
const CIRCLE_C = '0x' + 'c'.repeat(64);

function objectWith(fields: Record<string, unknown>) {
  return { data: { objectId: 'x', content: { dataType: 'moveObject', type: 'pkg::njangi_circles::Circle', fields } } };
}

describe('circleListStatus', () => {
  it('labels the record as every list spot shows it', () => {
    expect(circleListStatus({ isActive: true }, 'read')).toEqual({ label: 'Active', tone: 'active' });
    expect(circleListStatus({ isActive: false }, 'read')).toEqual({ label: 'Inactive', tone: 'inactive' });
  });

  it('says "Status unknown" when the fresh read failed, whatever the saved record says', () => {
    expect(circleListStatus({ isActive: true }, 'unknown')).toEqual({ label: 'Status unknown', tone: 'unknown' });
    expect(circleListStatus({ isActive: false }, 'unknown')).toEqual({ label: 'Status unknown', tone: 'unknown' });
  });

  it('shows the list as last read while the fresh read is still out', () => {
    expect(circleListStatus({ isActive: true }, 'loading')).toEqual({ label: 'Active', tone: 'active' });
    expect(circleListStatus({ isActive: false })).toEqual({ label: 'Inactive', tone: 'inactive' });
  });
});

describe('lifecycleFromFields', () => {
  it('reads is_active, paused_after_cycle and current_cycle in the shapes the chain serves', () => {
    expect(lifecycleFromFields({ is_active: true, paused_after_cycle: false, current_cycle: '3' })).toEqual({
      isActive: true,
      isPausedAfterCycle: false,
      currentCycle: 3,
    });
    expect(lifecycleFromFields({ is_active: 'false', paused_after_cycle: 'true', current_cycle: 0 })).toEqual({
      isActive: false,
      isPausedAfterCycle: true,
      currentCycle: 0,
    });
  });

  it('gives no reading when is_active is not there to read', () => {
    expect(lifecycleFromFields({ current_cycle: '1' })).toBeNull();
    expect(lifecycleFromFields({ is_active: 'maybe' })).toBeNull();
    expect(lifecycleFromFields(null)).toBeNull();
    expect(lifecycleFromFields('fields')).toBeNull();
  });

  it('leaves the other two fields unknown, not false or zero, when they are missing', () => {
    expect(lifecycleFromFields({ is_active: true })).toEqual({
      isActive: true,
      isPausedAfterCycle: null,
      currentCycle: null,
    });
  });
});

describe('readCircleLifecycles', () => {
  it('reads every circle at once and maps a failed or unreadable one to null', async () => {
    const getObject = jest.fn(async ({ id }: { id: string }) => {
      if (id === CIRCLE_A) return objectWith({ is_active: true, paused_after_cycle: false, current_cycle: '1' });
      if (id === CIRCLE_B) throw new Error('GraphQL 503');
      return { error: { code: 'notExists' } };
    });

    const readings = await readCircleLifecycles([CIRCLE_A, CIRCLE_B, CIRCLE_C, CIRCLE_A], {
      getObject: getObject as never,
    });

    expect(getObject).toHaveBeenCalledTimes(3);
    expect(getObject).toHaveBeenCalledWith({ id: CIRCLE_A, options: { showContent: true } });
    expect(readings).toEqual({
      [CIRCLE_A]: { isActive: true, isPausedAfterCycle: false, currentCycle: 1 },
      [CIRCLE_B]: null,
      [CIRCLE_C]: null,
    });
  });

  it('issues every read in the same tick, so the reading client sends them as one batched read', () => {
    const getObject = jest.fn(() => new Promise<never>(() => undefined));
    void readCircleLifecycles([CIRCLE_A, CIRCLE_B, CIRCLE_C], { getObject: getObject as never });
    // Called synchronously, before any await: sui-read coalesces reads issued
    // in one tick into a single multiGetObjects round-trip.
    expect(getObject).toHaveBeenCalledTimes(3);
  });

  it('never throws', async () => {
    const getObject = jest.fn(async () => {
      throw new Error('every endpoint down');
    });
    await expect(readCircleLifecycles([CIRCLE_A], { getObject: getObject as never })).resolves.toEqual({
      [CIRCLE_A]: null,
    });
  });
});

describe('applyLifecycleReadings', () => {
  type Listed = CircleLifecycleRecord & { name: string };
  const savedInactive: Listed = { id: CIRCLE_A, name: 'circle A', isActive: false, isPausedAfterCycle: false, currentCycle: 1 };
  const savedActive: Listed = { id: CIRCLE_B, name: 'circle B', isActive: true, isPausedAfterCycle: false, currentCycle: 2 };

  it('replaces a saved "Inactive" with the activation the chain shows, keeping the rest of the record', () => {
    const circles = [savedInactive, savedActive];
    const next = applyLifecycleReadings(circles, {
      [CIRCLE_A]: { isActive: true, isPausedAfterCycle: false, currentCycle: 1 },
    });

    expect(next).not.toBe(circles);
    expect(next[0]).toEqual({ ...savedInactive, isActive: true });
    expect(circleListStatus(next[0]).label).toBe('Active');
    expect(next[1]).toBe(savedActive);
  });

  it('returns the same array when the reading matches, so the state update is a no-op', () => {
    const circles = [savedInactive, savedActive];
    expect(
      applyLifecycleReadings(circles, {
        [CIRCLE_A]: { isActive: false, isPausedAfterCycle: false, currentCycle: 1 },
        [CIRCLE_B]: { isActive: true, isPausedAfterCycle: null, currentCycle: null },
      }),
    ).toBe(circles);
  });

  it('leaves the record alone for a circle whose read failed, never marking it inactive', () => {
    const circles = [savedActive];
    expect(applyLifecycleReadings(circles, { [CIRCLE_B]: null })).toBe(circles);
    expect(applyLifecycleReadings(circles, {})).toBe(circles);
    // What the spots show for it comes from the failed read, not the record.
    expect(circleListStatus(circles[0], 'unknown').label).toBe('Status unknown');
  });

  it('updates a lap pause and the lap count as read', () => {
    const next = applyLifecycleReadings([savedActive], {
      [CIRCLE_B]: { isActive: true, isPausedAfterCycle: true, currentCycle: 3 },
    });
    expect(next[0]).toEqual({ ...savedActive, isPausedAfterCycle: true, currentCycle: 3 });
  });
});
