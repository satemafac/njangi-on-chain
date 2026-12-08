// progressive-circle-load.ts — The dashboard's first load, one circle at a
// time (NJA-4877).
//
// The dashboard finds a user's circles from three sources: the membership
// receipts they hold, the circle events (CircleCreated / MemberJoined), and
// the circle events in their own transactions. It used to wait for every
// source, every wallet lookup and every circle read before it showed a single
// circle, so an organizer with 31 circles saw "0 circles" for 30-55 s after
// signing in.
//
// This module lets the page show each circle as soon as it is read:
//  - addEventLeads / addReceiptLead turn what a source found into the circles
//    to show, by the rule the full load uses, so the early cards and the final
//    list are built from the same leads;
//  - createProgressiveCircleReads reads each circle once, the moment a source
//    names it, and hands the circles read to the page: the load's first circle
//    on its own as soon as it is read, then the rest of each source's circles
//    together (one list update per source, not one per circle);
//  - oncePerKey shares one read per key between the early cards and the full
//    load, so a circle is not read twice.
//
// The early cards are a preview of the full load, never a replacement for it.
// The page still runs the full load, which decides the final list, keeps the
// rules for a load that partly failed, and is the only result it saves. A
// circle that could not be read is simply not shown early: it is never shown
// as gone, empty or zero.

/** A circle event as the read layer returns it (JSON-RPC's shape). */
export interface CircleEventLike {
  type?: unknown;
  parsedJson?: unknown;
  timestampMs?: unknown;
  id?: { txDigest?: unknown } | null;
}

/** What the dashboard knows about one of the user's circles before reading it. */
export interface CircleLead<TEventData = unknown> {
  /** true for a circle the user created (a CircleCreated event); a join or a receipt says false. */
  isAdmin: boolean;
  /** The event's parsedJson; undefined for a circle known only by its receipt. */
  eventData: TEventData | undefined;
  createdAt?: number;
  transactionDigest?: string;
}

export interface CircleLeads<TEventData = unknown> {
  /**
   * Every circle the sources named, including one whose only event says the
   * user left it: such a circle is known (so a receipt for it is not checked
   * again) but has no lead and is not shown.
   */
  circleIds: Set<string>;
  /** The circles to show, with what their events say. */
  leads: Map<string, CircleLead<TEventData>>;
}

/** MemberJoined's member_status values (njangi_members). */
export const MEMBER_STATUS = {
  ACTIVE: 0,
  PENDING: 1,
  SUSPENDED: 2,
  EXITED: 3,
} as const;

/**
 * Whether a MemberJoined event shows the circle on the member's dashboard: an
 * active or pending member, or an event from a deployment that did not record
 * a status. A suspended or exited member's join does not.
 */
export function isDiscoverableMemberStatus(memberStatus: unknown): boolean {
  return (
    memberStatus == null ||
    memberStatus === MEMBER_STATUS.ACTIVE ||
    memberStatus === MEMBER_STATUS.PENDING
  );
}

export function emptyCircleLeads<TEventData = unknown>(): CircleLeads<TEventData> {
  return { circleIds: new Set(), leads: new Map() };
}

function circleIdOf(parsedJson: unknown): string | null {
  if (typeof parsedJson !== 'object' || parsedJson === null) return null;
  const circleId = (parsedJson as { circle_id?: unknown }).circle_id;
  return typeof circleId === 'string' && circleId !== '' ? circleId : null;
}

function leadFrom<TEventData>(event: CircleEventLike, isAdmin: boolean): CircleLead<TEventData> {
  const txDigest = event.id?.txDigest;
  return {
    isAdmin,
    eventData: event.parsedJson as TEventData,
    createdAt: event.timestampMs ? Number(event.timestampMs) : undefined,
    transactionDigest: typeof txDigest === 'string' ? txDigest : undefined,
  };
}

/**
 * Adds what `events` say to `leads`, in order, and returns `leads`. A
 * CircleCreated event makes the circle an admin lead (a later one replaces an
 * earlier one); a MemberJoined event names the circle, and makes it a member
 * lead only when the circle has no lead yet and the member is active or
 * pending. Any other event is ignored. The events are the ones already
 * filtered to this user (admin or member is the user).
 */
export function addEventLeads<TEventData = unknown>(
  leads: CircleLeads<TEventData>,
  events: Iterable<CircleEventLike>,
): CircleLeads<TEventData> {
  for (const event of events) {
    const type = typeof event?.type === 'string' ? event.type : '';
    if (!type || !event.parsedJson) continue;
    const circleId = circleIdOf(event.parsedJson);
    if (circleId === null) continue;
    if (type.includes('CircleCreated')) {
      leads.circleIds.add(circleId);
      leads.leads.set(circleId, leadFrom<TEventData>(event, true));
    } else if (type.includes('MemberJoined')) {
      leads.circleIds.add(circleId);
      const status = (event.parsedJson as { member_status?: unknown }).member_status;
      if (!leads.leads.has(circleId) && isDiscoverableMemberStatus(status)) {
        leads.leads.set(circleId, leadFrom<TEventData>(event, false));
      }
    }
  }
  return leads;
}

/**
 * Adds a circle known only by a membership receipt that was checked against
 * the circle's live members (the receipt survives a removal, so it is a hint,
 * never proof). Its lead is a member placeholder: the card recomputes the
 * admin flag from the circle it reads.
 */
export function addReceiptLead<TEventData = unknown>(leads: CircleLeads<TEventData>, circleId: string): void {
  leads.circleIds.add(circleId);
  if (!leads.leads.has(circleId)) {
    leads.leads.set(circleId, { isAdmin: false, eventData: undefined });
  }
}

/**
 * A key for one circle read with one lead: the same circle read with a lead
 * from another event (another digest or time) is a different read, since the
 * card takes its creation details from the event.
 */
export function circleLeadKey(circleId: string, lead: CircleLead): string {
  return [
    circleId,
    lead.isAdmin ? 'admin' : 'member',
    lead.eventData === undefined ? 'no-event' : 'event',
    lead.transactionDigest ?? '',
    lead.createdAt ?? '',
  ].join('|');
}

/**
 * `run`, called at most once per `keyOf(...args)`: later calls with the same
 * key get the first call's promise, whether it resolved or failed (a failed
 * read is not retried within one load, as the load reads each circle once).
 * A `run` that throws instead of rejecting counts as a failed call.
 */
export function oncePerKey<A extends unknown[], T>(
  keyOf: (...args: A) => string,
  run: (...args: A) => Promise<T>,
): (...args: A) => Promise<T> {
  const started = new Map<string, Promise<T>>();
  return (...args: A) => {
    const key = keyOf(...args);
    const existing = started.get(key);
    if (existing) return existing;
    let promise: Promise<T>;
    try {
      promise = run(...args);
    } catch (error) {
      promise = Promise.reject(error);
    }
    started.set(key, promise);
    return promise;
  };
}

export interface ProgressiveCircleReadsOptions<TLead, TCircle> {
  /**
   * Reads one circle's card. Null when there is nothing to show: the circle
   * is gone, or could not be read (the full load decides which and says so).
   */
  read: (circleId: string, lead: TLead) => Promise<TCircle | null>;
  /**
   * Receives the circles read: the load's first circle on its own as soon as
   * it is read, then the rest of each offer's circles together once that
   * offer's reads have all settled. Never called after close().
   */
  show: (circles: TCircle[]) => void;
  /** Told about a read that threw (it is not shown). */
  onReadError?: (circleId: string, error: unknown) => void;
}

export interface ProgressiveCircleReads<TLead> {
  /**
   * Starts reading every circle in `leads` that no earlier offer named, all at
   * once. Resolves once this offer's reads have settled and its circles were
   * handed to show(); it never rejects.
   */
  offer(leads: Iterable<readonly [string, TLead]>): Promise<void>;
  /** Stops handing circles to show(): the full load took over, or a new load started. */
  close(): void;
  /** How many circles were handed to show() so far. */
  readonly shownCount: number;
  readonly closed: boolean;
}

export function createProgressiveCircleReads<TLead, TCircle>(
  options: ProgressiveCircleReadsOptions<TLead, TCircle>,
): ProgressiveCircleReads<TLead> {
  const offered = new Set<string>();
  let closed = false;
  let shownCount = 0;

  const show = (circles: TCircle[]) => {
    if (closed || circles.length === 0) return;
    shownCount += circles.length;
    options.show(circles);
  };

  return {
    get shownCount() {
      return shownCount;
    },
    get closed() {
      return closed;
    },
    close() {
      closed = true;
    },
    async offer(leads) {
      if (closed) return;
      const pending: TCircle[] = [];
      const reads: Array<Promise<void>> = [];
      for (const [circleId, lead] of leads) {
        if (offered.has(circleId)) continue;
        offered.add(circleId);
        reads.push(
          (async () => {
            let circle: TCircle | null;
            try {
              circle = await options.read(circleId, lead);
            } catch (error) {
              options.onReadError?.(circleId, error);
              return;
            }
            if (circle === null || closed) return;
            // The load's first circle goes out the moment it is read.
            if (shownCount === 0) show([circle]);
            else pending.push(circle);
          })(),
        );
      }
      await Promise.all(reads);
      show(pending);
    },
  };
}

/**
 * `shown` with `found` laid over it: a circle already shown is replaced in
 * place by its fresh read, a new one is added at the end. Nothing is removed:
 * only the full load decides that a circle is no longer the user's.
 */
/**
 * Whether `found` holds a circle `shown` does not: an early card the list
 * did not already hold. Until a finished load confirms it, a list with one
 * is not the user's circles, so a load that stops after adding it says so.
 */
export function addsNewCircles<T extends { id: string }>(shown: readonly T[], found: readonly T[]): boolean {
  if (found.length === 0) return false;
  const shownIds = new Set(shown.map((circle) => circle.id));
  return found.some((circle) => !shownIds.has(circle.id));
}

export function mergeCirclesById<T extends { id: string }>(shown: readonly T[], found: readonly T[]): T[] {
  if (found.length === 0) return shown as T[];
  const fresh = new Map(found.map((circle) => [circle.id, circle]));
  const merged = shown.map((circle) => {
    const replacement = fresh.get(circle.id);
    if (replacement) fresh.delete(circle.id);
    return replacement ?? circle;
  });
  return [...merged, ...fresh.values()];
}
