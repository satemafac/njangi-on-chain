// pending-join-requests.ts — The reader of a circle's pending join-request
// queue (GET /api/join-requests/pending/[circleId]), shared by the manage page
// and the dashboard, and the organizer's "N people asked to join: review"
// prompt built from what it read.
//
// A queue that could not be read is not an empty queue. Every failure (a
// refused or failed answer, a malformed body, a network error) is returned as
// { ok: false }, never as []. The prompt is shown only for a queue that was
// read and holds at least one request; a failed read shows no prompt, never
// "0 requests".

import {
  classifyJoinRequestQueueFailure,
  type JoinRequestQueueFailure,
} from './join-request-access-copy';

/**
 * One read of a circle's pending queue. `status` is the HTTP status of a
 * refused or failed answer, classified as the navbar bell classifies it, and
 * null when no answer could be read at all (a network error or a malformed
 * body).
 */
export type PendingJoinRequestsReading<T = unknown> =
  | { ok: true; requests: T[] }
  | { ok: false; failure: JoinRequestQueueFailure; status: number | null };

export interface PendingQueueResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type PendingQueueFetch = (url: string) => Promise<PendingQueueResponse>;

function unreadable<T>(): PendingJoinRequestsReading<T> {
  return { ok: false, failure: 'unreadable', status: null };
}

/**
 * Reads a circle's pending join requests. Only a 2xx whose body carries
 * `success: true` and an array `data` is an answer. Anything else, a thrown
 * fetch included, comes back as { ok: false }; it never throws and never
 * returns an empty list for a failure.
 */
export async function readPendingJoinRequests<T = unknown>(
  circleId: string,
  fetchImpl: PendingQueueFetch = fetch,
): Promise<PendingJoinRequestsReading<T>> {
  try {
    const response = await fetchImpl(`/api/join-requests/pending/${circleId}`);
    if (!response.ok) {
      return {
        ok: false,
        failure: classifyJoinRequestQueueFailure(response.status),
        status: response.status,
      };
    }
    const body = (await response.json()) as { success?: unknown; data?: unknown } | null;
    if (body && body.success === true && Array.isArray(body.data)) {
      return { ok: true, requests: body.data as T[] };
    }
    return unreadable<T>();
  } catch {
    return unreadable<T>();
  }
}

export interface JoinRequestPrompt {
  /** How many people asked to join: always at least 1. */
  count: number;
  /** The approvals on the circle's manage page. */
  href: string;
}

/**
 * The organizer's prompt for one circle, or null when there is nothing to
 * show: not the organizer, no reading yet, a read that failed, or an empty
 * queue. A failed read is never turned into a count.
 */
export function joinRequestPromptFor(
  circleId: string,
  isOrganizer: boolean | null | undefined,
  reading: PendingJoinRequestsReading | null | undefined,
): JoinRequestPrompt | null {
  if (isOrganizer !== true || !reading || !reading.ok || reading.requests.length === 0) {
    return null;
  }
  return { count: reading.requests.length, href: `/circle/${circleId}/manage#approvals` };
}

/** "2 people asked to join: review" / "1 person asked to join: review". */
export function joinRequestPromptText(count: number): string {
  return `${count} ${count === 1 ? 'person' : 'people'} asked to join: review`;
}

export interface CircleJoinRequestPrompt extends JoinRequestPrompt {
  circleId: string;
  circleName: string;
}

/** The round-prompt strip's join-request prompts, one per circle at most. */
export function joinRequestPromptsFor(
  circles: ReadonlyArray<{ id: string; name: string; isAdmin?: boolean | null }>,
  readings: Readonly<Record<string, PendingJoinRequestsReading | undefined>>,
): CircleJoinRequestPrompt[] {
  const prompts: CircleJoinRequestPrompt[] = [];
  const shown = new Set<string>();
  for (const circle of circles) {
    if (shown.has(circle.id)) continue;
    const prompt = joinRequestPromptFor(circle.id, circle.isAdmin, readings[circle.id]);
    if (!prompt) continue;
    shown.add(circle.id);
    prompts.push({ circleId: circle.id, circleName: circle.name, ...prompt });
  }
  return prompts;
}
