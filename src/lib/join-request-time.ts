// join-request-time.ts — When a join request was sent, as the manage page's
// approvals list shows it (NJA-4812).
//
// The list used to print `formatDate(request.created_at || new Date())`.
// `created_at` reaches the browser as JSON, so it is an ISO string, never a
// Date; formatDate turned anything that was not a number or a Date into
// `new Date()`. Every row showed the time the page rendered, and the time
// moved on every re-render (mom-test walk W9, 2026-12-05: requests sent at
// 11:34:05Z and 11:35:16Z both read 06:36:41 AM EST, then 06:36:58 AM EST).
//
// Each row now shows its own `created_at`. A time that is missing or cannot
// be read with certainty is reported as null, and the page says "Time
// unknown"; it is never replaced by the current time.

/** What the page shows when a request's time is missing or unreadable. */
export const JOIN_REQUEST_TIME_UNKNOWN = 'Time unknown';

// An ISO 8601 date-time that names its zone: "2026-12-05T11:34:05.000Z" or
// "…+01:00". JSON.stringify writes Dates this way. A date-time without a zone
// is not taken: read as local time it could be hours off.
const ISO_DATE_TIME_WITH_ZONE =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

/**
 * The moment a join request was sent, from its `created_at` as the API
 * returned it: an ISO string with a zone, epoch milliseconds, or a Date.
 * Null when it is missing or cannot be read.
 */
export function joinRequestSentAt(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? new Date(value.getTime()) : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? new Date(value) : null;
  }
  if (typeof value === 'string') {
    const text = value.trim();
    if (!ISO_DATE_TIME_WITH_ZONE.test(text)) return null;
    const ms = Date.parse(text.replace(' ', 'T'));
    return Number.isFinite(ms) ? new Date(ms) : null;
  }
  return null;
}

export interface JoinRequestTimeFormat {
  /** Defaults to 'en-US', as the rest of the manage page. */
  locale?: string;
  /** Defaults to the viewer's own time zone. */
  timeZone?: string;
}

/**
 * The request's own time, e.g. "Dec 5, 2026, 06:34:05 AM EST" (the format
 * the manage page uses for dates), or null when it is missing or unreadable.
 */
export function formatJoinRequestTime(
  value: unknown,
  { locale = 'en-US', timeZone }: JoinRequestTimeFormat = {},
): string | null {
  const sentAt = joinRequestSentAt(value);
  if (!sentAt) return null;
  return sentAt.toLocaleDateString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
    ...(timeZone ? { timeZone } : {}),
  });
}
