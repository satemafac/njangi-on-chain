/**
 * Manage page: each join request shows when it was sent (NJA-4812).
 *
 * Mom-test walk W9 (2026-12-05): the API returned created_at
 * "2026-12-05T11:34:05.000Z" and "2026-12-05T11:35:16.000Z", but both rows
 * read 06:36:41 AM EST, then 06:36:58 AM EST after a re-render. created_at
 * reaches the browser as a JSON string, and the page's formatDate turned
 * anything that was not a number or a Date into `new Date()`.
 */
import {
  JOIN_REQUEST_TIME_UNKNOWN,
  formatJoinRequestTime,
  joinRequestSentAt,
} from '@/lib/join-request-time';

// The walk's two requests, as the pending-requests API serialised them.
const FIRST = '2026-12-05T11:34:05.000Z';
const SECOND = '2026-12-05T11:35:16.000Z';
const EST = { timeZone: 'America/New_York' };

describe('formatJoinRequestTime', () => {
  it("shows each request's own time, not the time of the render", () => {
    expect(formatJoinRequestTime(FIRST, EST)).toBe('Dec 5, 2026, 06:34:05 AM EST');
    expect(formatJoinRequestTime(SECOND, EST)).toBe('Dec 5, 2026, 06:35:16 AM EST');
  });

  it('gives the same answer on every render', () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date('2026-12-05T11:36:41.000Z'));
      const first = formatJoinRequestTime(FIRST, EST);
      jest.setSystemTime(new Date('2026-12-05T11:36:58.000Z'));
      expect(formatJoinRequestTime(FIRST, EST)).toBe(first);
      expect(first).not.toMatch(/06:36:/);
    } finally {
      jest.useRealTimers();
    }
  });

  it('reads a Date and epoch milliseconds as well as an ISO string', () => {
    expect(formatJoinRequestTime(new Date(FIRST), EST)).toBe('Dec 5, 2026, 06:34:05 AM EST');
    expect(formatJoinRequestTime(Date.parse(FIRST), EST)).toBe('Dec 5, 2026, 06:34:05 AM EST');
    expect(formatJoinRequestTime('2026-12-05T12:34:05+01:00', EST)).toBe(
      'Dec 5, 2026, 06:34:05 AM EST',
    );
  });

  it('formats in the zone it is given', () => {
    expect(formatJoinRequestTime(FIRST, { timeZone: 'UTC' })).toBe('Dec 5, 2026, 11:34:05 AM UTC');
  });

  it('returns null, never "now", for a missing or unreadable time', () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date('2026-12-05T11:36:41.000Z'));
      for (const value of [
        undefined,
        null,
        '',
        '   ',
        'not a date',
        '2026-13-45T99:99:99Z',
        // No zone: read as local time it could be hours off.
        '2026-12-05T11:34:05',
        '2026-12-05',
        '12',
        0,
        -1,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        new Date(Number.NaN),
        {},
        [],
        true,
      ]) {
        expect(formatJoinRequestTime(value, EST)).toBeNull();
      }
    } finally {
      jest.useRealTimers();
    }
  });

  it('has a plain word for the page to show instead', () => {
    expect(JOIN_REQUEST_TIME_UNKNOWN).toBe('Time unknown');
  });
});

describe('joinRequestSentAt', () => {
  it('returns the moment the request was sent', () => {
    expect(joinRequestSentAt(FIRST)?.toISOString()).toBe(FIRST);
    expect(joinRequestSentAt(`  ${SECOND} `)?.toISOString()).toBe(SECOND);
    expect(joinRequestSentAt('2026-12-05 11:34:05Z')?.toISOString()).toBe(FIRST);
  });

  it('does not hand back the Date it was given (a caller cannot change the row)', () => {
    const created = new Date(FIRST);
    const read = joinRequestSentAt(created);
    expect(read).not.toBe(created);
    expect(read?.getTime()).toBe(created.getTime());
  });
});
