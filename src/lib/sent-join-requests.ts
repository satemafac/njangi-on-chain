// sent-join-requests.ts — the join requests this browser sent, so the
// dashboard can tell when one was answered (NJA-4877).
//
// The dashboard trusts its saved circle list for 10 minutes. A member whose
// request was approved inside that window did not see the new circle, with
// nothing to say why: the list on screen predated the approval. The join page
// now remembers each request it sent, or found pending. When the dashboard
// shows its saved list, it asks the server about each remembered request
// whose circle the list doesn't show (GET /api/join-requests/check: a
// database read, no chain reads). The organizer approves on chain before the
// request is marked answered, so an answered request means the saved list may
// predate it, and the dashboard reads the list again, once. A request still
// pending shows as waiting for the organizer. A check that fails is not an
// answer and changes nothing.

import { readJoinRequestCheck } from './join-request-access-copy';

export interface SentJoinRequest {
  circleId: string;
  circleName: string | null;
  sentAt: number;
}

/** pending: still with the organizer; answered: approved or declined; unknown: the check failed. */
export type SentJoinRequestCheck = 'pending' | 'answered' | 'unknown';

/** A request older than this is dropped: the dashboard stops asking about it. */
export const SENT_JOIN_REQUEST_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** The newest requests kept per account and network. */
export const SENT_JOIN_REQUESTS_KEPT = 10;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function sentJoinRequestsKey(network: string, userAddress: string): string {
  return `njangi.sentJoinRequests.${network}.${userAddress.toLowerCase()}`;
}

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function isSentJoinRequest(value: unknown): value is SentJoinRequest {
  const entry = value as Partial<SentJoinRequest> | null;
  return (
    !!entry &&
    typeof entry.circleId === 'string' &&
    entry.circleId.length > 0 &&
    (entry.circleName === null || typeof entry.circleName === 'string') &&
    typeof entry.sentAt === 'number' &&
    Number.isFinite(entry.sentAt)
  );
}

export function readSentJoinRequests(
  storage: Store,
  network: string,
  userAddress: string,
  now: number = Date.now(),
): SentJoinRequest[] {
  try {
    const saved = storage.getItem(sentJoinRequestsKey(network, userAddress));
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];
    const kept: SentJoinRequest[] = [];
    for (const entry of parsed) {
      if (!isSentJoinRequest(entry)) continue;
      if (now - entry.sentAt > SENT_JOIN_REQUEST_MAX_AGE_MS) continue;
      if (kept.some((other) => sameId(other.circleId, entry.circleId))) continue;
      kept.push(entry);
    }
    return kept;
  } catch {
    return [];
  }
}

function writeSentJoinRequests(storage: Store, network: string, userAddress: string, requests: SentJoinRequest[]) {
  const key = sentJoinRequestsKey(network, userAddress);
  try {
    if (requests.length === 0) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(requests));
  } catch {
    // Storage full or blocked: the dashboard falls back to its 10-minute list.
  }
}

/** Remembers a request this browser sent or found pending; a known one keeps its time. */
export function rememberSentJoinRequest(
  storage: Store,
  network: string,
  userAddress: string,
  request: { circleId: string; circleName?: string | null },
  now: number = Date.now(),
): void {
  if (!request.circleId || !userAddress) return;
  const saved = readSentJoinRequests(storage, network, userAddress, now);
  const known = saved.find((entry) => sameId(entry.circleId, request.circleId));
  const others = saved.filter((entry) => entry !== known);
  const entry: SentJoinRequest = {
    circleId: request.circleId,
    circleName: request.circleName || known?.circleName || null,
    sentAt: known?.sentAt ?? now,
  };
  writeSentJoinRequests(storage, network, userAddress, [entry, ...others].slice(0, SENT_JOIN_REQUESTS_KEPT));
}

export function forgetSentJoinRequests(
  storage: Store,
  network: string,
  userAddress: string,
  circleIds: readonly string[],
  now: number = Date.now(),
): void {
  if (circleIds.length === 0) return;
  const saved = readSentJoinRequests(storage, network, userAddress, now);
  const left = saved.filter((entry) => !circleIds.some((id) => sameId(id, entry.circleId)));
  if (left.length !== saved.length) writeSentJoinRequests(storage, network, userAddress, left);
}

/** The requests whose circle the list doesn't show. */
export function unlistedSentJoinRequests(
  requests: readonly SentJoinRequest[],
  listedIds: readonly string[],
): SentJoinRequest[] {
  return requests.filter((request) => !listedIds.some((id) => sameId(id, request.circleId)));
}

/** Asks the server whether a request is still pending. A failed check is 'unknown', never an answer. */
export async function checkSentJoinRequest(
  fetchImpl: typeof fetch,
  circleId: string,
  userAddress: string,
): Promise<SentJoinRequestCheck> {
  try {
    const response = await fetchImpl(
      `/api/join-requests/check?circleId=${encodeURIComponent(circleId)}&userAddress=${encodeURIComponent(userAddress)}`,
    );
    const body = await response.json().catch(() => null);
    const check = readJoinRequestCheck(response.status, body);
    if (!check.ok) return 'unknown';
    return check.hasPendingRequest ? 'pending' : 'answered';
  } catch {
    return 'unknown';
  }
}

export function sentJoinRequestText(request: Pick<SentJoinRequest, 'circleName'>): string {
  const circle = request.circleName ? `“${request.circleName}”` : 'a circle';
  return `Request sent to join ${circle}. Waiting for the organizer to approve it.`;
}
