import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { getPooledSuiClient } from '@/services/sui-rpc-failover';
import { getNetworkConfig } from '@/services/network-config';
import type { NetworkType } from '@/services/whatsapp-registry-service';
import {
  findGoalPoolsForMember,
  readGoalPoolState,
  type GoalRole,
  type MemberGoalPool,
  type GoalPoolState,
} from '@/lib/goal-pool-discovery';
import { Button, ButtonLink, Notice } from '@/components/njangi';
import { resolveSupportedCoin, UNSUPPORTED_COIN_LABEL, type SupportedCoin } from '@/lib/supported-coins';

interface Props {
  userAddress: string | null;
  network: NetworkType;
  /**
   * Where a new goal is started; leave it out while new goals are switched
   * off. Goals that already exist are listed either way.
   */
  startHref?: string;
}

// Only the person who starts a goal needs Premium, and only while billing is on.
const BILLING_ENABLED =
  (process.env.NEXT_PUBLIC_BILLING_ENABLED || 'false').toLowerCase() === 'true';

// Lightweight client-side cache so the section paints instantly on the next
// dashboard mount. Sui stays the source of truth — this is a localStorage
// memo of read results (no Postgres mirror of chain state), revalidated in
// the background on every mount.
const CACHE_VERSION = 'v2'; // v2: goals carry the member's roles
const CACHE_TTL_MS = 5 * 60 * 1000;

interface CachedPools {
  version: string;
  timestamp: number;
  summaries: MemberGoalPool[];
  states: Record<string, GoalPoolState | null>;
}

function cacheKey(network: NetworkType, address: string): string {
  return `njangi_goalpools_${CACHE_VERSION}_${network}_${address.toLowerCase()}`;
}

function readCache(network: NetworkType, address: string): CachedPools | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(cacheKey(network, address));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedPools;
    if (parsed.version !== CACHE_VERSION) return null;
    if (Date.now() - parsed.timestamp > CACHE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(
  network: NetworkType,
  address: string,
  summaries: MemberGoalPool[],
  states: Record<string, GoalPoolState | null>,
): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: CachedPools = { version: CACHE_VERSION, timestamp: Date.now(), summaries, states };
    window.localStorage.setItem(cacheKey(network, address), JSON.stringify(payload));
  } catch {
    /* quota / serialization issues are non-fatal — the chain read still works */
  }
}

function fmt(base: string | bigint, decimals: number): string {
  try {
    const n = Number(BigInt(base)) / 10 ** decimals;
    return n.toLocaleString(undefined, { maximumFractionDigits: decimals >= 9 ? 4 : 2 });
  } catch {
    return '0';
  }
}

// By exact type; any other coin used to read as "USDC, 6 decimals".
function amountIn(coin: SupportedCoin | null, base: string | bigint): string {
  return coin ? `${fmt(base, coin.decimals)} ${coin.symbol}` : UNSUPPORTED_COIN_LABEL;
}

function safeBig(value: string | undefined): bigint {
  try {
    return BigInt(value ?? '0');
  } catch {
    return BigInt(0);
  }
}

interface PoolView {
  poolId: string;
  name: string;
  goalKind: 'amount' | 'date';
  percent: number;
  achieved: boolean;
  primaryLabel: string;
  secondaryLabel: string;
  status: 'released' | 'cancelled' | 'verify' | 'active';
  roles: string;
}

function buildView(
  summary: MemberGoalPool,
  state: GoalPoolState | null,
  network: NetworkType,
  // The amounts could not be read: say so, never "0" and never "Loading" for good.
  amountsUnread = false,
): PoolView {
  const coin = resolveSupportedCoin(summary.assetType || state?.coinType || '', network);
  const now = Date.now();
  const target = safeBig(summary.targetAmount);
  const total = safeBig(state?.totalRaised);
  const targetMs = Number(summary.targetDateMs);
  const openedMs = summary.openedAtMs;
  // Mirror the on-chain unified rule: a goal can have an amount, a date, or both.
  const hasAmount = target > BigInt(0);
  const hasReleaseDate = targetMs > 0;
  const isDate = !hasAmount && hasReleaseDate; // pure-date pots fill by elapsed time

  const released = !!state?.released;
  const cancelled = !!state?.cancelled;
  const goalMet = (hasAmount && total >= target) || (hasReleaseDate && now >= targetMs);

  let percent: number;
  if (released) {
    percent = 100;
  } else if (hasAmount) {
    percent = Math.min(100, Number((total * BigInt(10000)) / target) / 100);
  } else if (hasReleaseDate && targetMs > openedMs) {
    percent = Math.min(100, Math.max(0, ((now - openedMs) / (targetMs - openedMs)) * 100));
  } else {
    percent = 0;
  }

  const status: PoolView['status'] = released
    ? 'released'
    : cancelled
      ? 'cancelled'
      : summary.requiresAttestation
        ? 'verify'
        : 'active';

  const pending = amountsUnread ? "Couldn't check the amount" : 'Checking the amount…';
  const dateShort = hasReleaseDate ? new Date(targetMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
  // Progress as "X of Y" once the amount is read; the goal alone until then.
  const primaryLabel = hasAmount
    ? state && coin
      ? `${fmt(total, coin.decimals)} of ${amountIn(coin, target)}`
      : `Goal ${amountIn(coin, target)}`
    : `By ${new Date(targetMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  const secondaryLabel = released
    ? summary.roles.includes('receiver')
      ? 'Paid out to you'
      : 'Paid out to the receiver'
    : cancelled
      ? 'Refunds are open'
      : !state
        ? pending
        : hasAmount
          ? hasReleaseDate
            ? `by ${dateShort}`
            : ''
          : `${amountIn(coin, total)} in the pot`;

  return {
    poolId: summary.poolId,
    name: summary.name || 'Shared goal',
    goalKind: isDate ? 'date' : 'amount',
    percent,
    achieved: released || (goalMet && !cancelled),
    primaryLabel,
    secondaryLabel,
    status,
    roles: summary.roles.map((role) => ROLE_LABEL[role]).join(' · '),
  };
}

const ROLE_LABEL: Record<GoalRole, string> = {
  organizer: 'You opened it',
  receiver: 'You receive the pot',
  contributor: 'You chipped in',
};

const STATUS_BADGE: Record<Exclude<PoolView['status'], 'active'>, { label: string }> = {
  released: { label: 'Paid out' },
  cancelled: { label: 'Cancelled' },
  verify: { label: 'Verification' },
};

// The status filter shows only when there are more goals than this.
const FILTERS_FROM = 6;

type PoolFilter = 'all' | 'active' | 'released' | 'cancelled';
const FILTERS: { key: PoolFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'released', label: 'Paid out' },
  { key: 'cancelled', label: 'Cancelled' },
];
function matchesFilter(view: PoolView, filter: PoolFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'released') return view.status === 'released';
  if (filter === 'cancelled') return view.status === 'cancelled';
  return view.status === 'active' || view.status === 'verify'; // 'active' = still open
}

/**
 * "Your shared goals": a dashboard section that lists the non-rotating goals
 * the signed-in user opened, chipped in to or receives, one row each, like
 * the circles above it; a row links to the goal's own page. With `startHref`
 * it always shows, because it is also where a new goal is started; without it,
 * it renders nothing when the user has no pools.
 */
export default function GoalPoolsSection({ userAddress, network, startHref }: Props) {
  const [summaries, setSummaries] = useState<MemberGoalPool[]>([]);
  const [states, setStates] = useState<Record<string, GoalPoolState | null>>({});
  // `known` flips true once we've resolved at least one source (cache or chain),
  // so we can keep the section hidden until we actually know there are pools.
  const [known, setKnown] = useState(false);
  const [filter, setFilter] = useState<PoolFilter>('all');
  // A read that failed is not "no goals": 'discovery' = the list itself could
  // not be checked, 'amounts' = the list is fresh but a goal's amounts are not.
  const [failure, setFailure] = useState<'none' | 'discovery' | 'amounts'>('none');
  const [checking, setChecking] = useState(false);
  // Bumping this re-runs the same discovery below ("Try again").
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const client = useMemo(
    () => getPooledSuiClient({ network, rpcUrl: getNetworkConfig(network).rpcUrl }),
    [network],
  );

  useEffect(() => {
    if (!userAddress) {
      setSummaries([]);
      setStates({});
      setKnown(true);
      setFailure('none');
      return;
    }

    let active = true;
    let discoveryDone = false;
    setChecking(true);

    // 1) Seed instantly from cache (lazy/cached, mirroring how circles load).
    const cached = readCache(network, userAddress);
    if (cached) {
      setSummaries(cached.summaries);
      setStates(cached.states);
      setKnown(true);
    }

    // 2) Revalidate against the chain in the background.
    void (async () => {
      const discovered = await findGoalPoolsForMember(client, network, userAddress);
      if (!active) return;
      discoveryDone = true;
      setSummaries(discovered);
      setKnown(true);

      if (discovered.length === 0) {
        setStates({});
        writeCache(network, userAddress, discovered, {});
        setFailure('none');
        setChecking(false);
        return;
      }

      // Lazy-load each pool's live state (totalRaised / released / cancelled).
      const entries = await Promise.all(
        discovered.map(async (s): Promise<[string, GoalPoolState | null]> => {
          try {
            return [s.poolId, await readGoalPoolState(s.poolId, network, client)];
          } catch (err) {
            // Rethrow so the caller's handler keeps the CACHED state for
            // this pool. Returning null here rendered the pot as
            // "0 pooled" with 0% progress — a money figure invented from a
            // failed read — and then persisted that zero to cache.
            console.warn('[GoalPoolsSection] pool state read failed', s.poolId, err);
            throw err;
          }
        }),
      );
      if (!active) return;
      const nextStates = Object.fromEntries(entries) as Record<string, GoalPoolState | null>;
      setStates(nextStates);
      writeCache(network, userAddress, discovered, nextStates);
      setFailure('none');
      setChecking(false);
    })().catch((err) => {
      // Revalidation failed. Keep whatever the cache seeded — showing a
      // stale-but-real pot beats overwriting it with a fabricated zero,
      // and beats an unhandled rejection.
      console.warn('[GoalPoolsSection] revalidation failed; keeping cached pools', err);
      if (!active) return;
      // Say so. Rendering nothing here read as "you have no shared goals".
      setFailure(discoveryDone ? 'amounts' : 'discovery');
      setKnown(true);
      setChecking(false);
    });

    return () => {
      active = false;
    };
  }, [userAddress, network, client, attempt]);

  // Keep the section out of the layout entirely until we know there are pools:
  // avoids an empty-flash for the (common) zero-pool case. A check that FAILED
  // is not that case, so it falls through to the notice below.
  // With somewhere to start one, the section is there from the first paint.
  if (!userAddress) return null;
  if (!startHref && (!known || (summaries.length === 0 && failure === 'none'))) return null;

  const unchecked =
    failure === 'none' ? null : (
      <Notice
        tone="info"
        role="status"
        action={
          <Button tone="quiet" size="sm" onClick={retry} disabled={checking} busy={checking}>
            Try again
          </Button>
        }
      >
        <p>
          {failure === 'discovery'
            ? "We couldn't check your shared goals just now. Nothing has changed with them."
            : "We couldn't check the amounts in your shared goals just now. Nothing has changed with them."}
        </p>
      </Notice>
    );

  const views = summaries.map((s) =>
    buildView(
      s,
      states[s.poolId] ?? null,
      network,
      // A read that came back empty is a failed check too, not one still running.
      failure !== 'none' || (s.poolId in states && states[s.poolId] === null),
    ),
  );
  const counts: Record<PoolFilter, number> = {
    all: views.length,
    active: views.filter((v) => matchesFilter(v, 'active')).length,
    released: views.filter((v) => matchesFilter(v, 'released')).length,
    cancelled: views.filter((v) => matchesFilter(v, 'cancelled')).length,
  };
  const filtered = views.filter((v) => matchesFilter(v, filter));

  return (
    <section id="goals" aria-labelledby="goals-heading" className="scroll-mt-24 border-t border-paper-line py-8">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="goals-heading" className="text-[21px] font-semibold leading-tight tracking-tight text-soot">
          Your shared goals
        </h2>
        {startHref ? (
          <ButtonLink href={startHref} size="sm" tone="ink" icon={<Plus aria-hidden className="h-[18px] w-[18px]" />}>
            Start a shared goal
          </ButtonLink>
        ) : null}
      </div>
      {views.length > 0 ? (
        <p className="mt-2.5 max-w-prose text-base leading-relaxed text-soot-2">
          Shared goals you opened, chipped in to, or receive the pot from. Open one to pay in, pay it out, or take a refund.
        </p>
      ) : failure === 'none' ? (
        <p className="mt-2.5 max-w-prose text-base leading-relaxed text-soot-2">
          {known ? (
            <>
              Friends chip in any amount toward one target or date, and one person receives the pot. No turns and no
              security deposit.
              {BILLING_ENABLED ? ' Starting one is part of Premium; chipping in is not.' : null}
            </>
          ) : (
            'Checking your shared goals…'
          )}
        </p>
      ) : null}
      {unchecked ? <div className="mt-4">{unchecked}</div> : null}

      {/* Status filter: only once the list is long enough to need one. */}
      {views.length > FILTERS_FROM ? (
        <div className="-mx-1 mt-3 flex max-w-full gap-2 overflow-x-auto px-1 py-1" role="tablist" aria-label="Filter shared goals by status">
          {FILTERS.map(({ key, label }) => {
            const isActive = filter === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setFilter(key)}
                className={`min-h-[44px] whitespace-nowrap rounded-full px-4 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold ${
                  isActive ? 'bg-soot text-paper' : 'bg-paper-sunk text-soot-2 hover:text-soot'
                }`}
              >
                {label} ({counts[key]})
              </button>
            );
          })}
        </div>
      ) : null}

      {views.length === 0 ? null : filtered.length === 0 ? (
        <p className="py-6 text-base text-soot-2">
          No {filter === 'all' ? '' : `${FILTERS.find((f) => f.key === filter)?.label.toLowerCase()} `}shared goals.
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-paper-line">
          {filtered.map((view) => {
            const badge = view.status === 'active' ? null : STATUS_BADGE[view.status];
            return (
              <li key={view.poolId}>
                <Link
                  href={`/pool/${view.poolId}`}
                  aria-label={`Open shared goal ${view.name}`}
                  className="-mx-2 flex items-center gap-3.5 rounded-2xl px-2 py-3.5 hover:bg-paper-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold sm:gap-4"
                >
                  <GoalMeter percent={view.percent} achieved={view.achieved} muted={view.status === 'cancelled'} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 truncate text-[17px] font-semibold leading-snug text-soot">{view.name}</span>
                      {badge ? (
                        <span className="shrink-0 rounded-full bg-paper-sunk px-2.5 py-0.5 text-sm font-medium text-soot-2">
                          {badge.label}
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block text-[15px] leading-snug text-soot-2 [overflow-wrap:anywhere]">
                      <span className="font-medium text-soot">{view.primaryLabel}</span>
                      {view.secondaryLabel ? <span aria-hidden> · </span> : null}
                      {view.secondaryLabel}
                    </span>
                    <span className="mt-0.5 block text-[15px] leading-snug text-soot-2">{view.roles}</span>
                  </span>
                  <svg className="h-5 w-5 shrink-0 text-soot-3 rtl:rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * A goal's avatar, the size of a circle's ring in the list above it: one pot,
 * gold up to how far the goal has come. The words beside it say the amounts;
 * this is the same fact as a picture, so it is hidden from screen readers.
 */
function GoalMeter({ percent, achieved, muted }: { percent: number; achieved: boolean; muted: boolean }) {
  const p = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const r = 22;
  const length = 2 * Math.PI * r;
  return (
    <span aria-hidden className="relative block h-14 w-14 shrink-0">
      <svg viewBox="0 0 56 56" className="h-full w-full -rotate-90">
        <circle cx="28" cy="28" r={r} fill="none" stroke="#EBE1CF" strokeWidth="6" />
        {p > 0 && (
          <circle
            cx="28"
            cy="28"
            r={r}
            fill="none"
            stroke={muted ? '#857963' : '#DFA236'}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={`${(p / 100) * length} ${length}`}
          />
        )}
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold text-soot">
        {achieved && !muted ? '✓' : `${Math.round(p)}%`}
      </span>
    </span>
  );
}
