import React, { useRef, useState, useEffect, useCallback } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { Bell, ChevronRight, CirclePlus, Crown, House, LogOut, RefreshCw, ScrollText, User } from 'lucide-react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { useRouter } from 'next/router';
import type { JoinRequest } from '@/services/database-service';
import { classifyJoinRequestQueueFailure, joinRequestBellNotice } from '@/lib/join-request-access-copy';
import LocaleSwitcher from '@/components/ui/LocaleSwitcher';
import { NjangiWordmark } from '@/components/ui/CallbackStatusShell';
import { SignInProviderBadge } from '@/components/SignInProvider';
import { Button, Sheet, Skeleton } from '@/components/njangi';
import { useTranslation } from '@/hooks/useTranslation';

/**
 * The places a member goes. The same three sit in the top bar on a desktop
 * and, with the account sheet, in the phone's tab bar. A circle's own pages
 * count as Home: that is where the member came from and where "back" leads.
 */
const DESTINATIONS = [
  {
    href: '/dashboard',
    label: 'Home',
    Icon: House,
    isCurrent: (path: string) => path === '/dashboard' || path.startsWith('/circle/') || path.startsWith('/pool/'),
  },
  {
    href: '/create-circle',
    label: 'New circle',
    Icon: CirclePlus,
    isCurrent: (path: string) => path === '/create-circle',
  },
  {
    href: '/record',
    label: 'Your record',
    Icon: ScrollText,
    isCurrent: (path: string) => path === '/record' || path.startsWith('/record/'),
  },
] as const;

const barControl =
  'inline-flex h-11 items-center justify-center rounded-full text-mist-2 transition-colors hover:bg-white/10 hover:text-mist focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold';

// Billing kill switch (same one-line read as entitlement-gate's
// isBillingEnabled — inline so Next substitutes the build-time value in
// the client bundle). While false, no plan badge is shown at all.
const BILLING_ENABLED =
  (process.env.NEXT_PUBLIC_BILLING_ENABLED || 'false').toLowerCase() === 'true';

export const Navbar: React.FC = () => {
  const { logout, account } = useAuth();
  const { t } = useTranslation();
  const router = useRouter();
  const [showNotifications, setShowNotifications] = useState(false);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const [pendingRequests, setPendingRequests] = useState<JoinRequest[]>([]);
  const [loading, setLoading] = useState(false);
  // Phones: one sheet at a time, opened from the top bar's bell or the tab bar.
  const [sheet, setSheet] = useState<'none' | 'notifications' | 'account'>('none');
  const [lastFetchTime, setLastFetchTime] = useState<number>(0);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [billingPlan, setBillingPlan] = useState<'free' | 'premium' | null>(null);

  // Debounce mechanism to prevent infinite loops
  const FETCH_DEBOUNCE_MS = 5000; // 5 seconds minimum between fetches
  const MAX_RETRIES = 3;
  const retryCount = useRef(0);

  // Fetch pending requests with debounce and error handling
  const fetchPendingRequests = useCallback(async (options: { force?: boolean } = {}) => {
    if (!account) return;

    // Debounce: prevent too frequent calls. A manual Retry is never
    // debounced: it would leave the panel unchanged, as if nothing happened.
    const now = Date.now();
    if (!options.force && now - lastFetchTime < FETCH_DEBOUNCE_MS) {
      return;
    }

    // Prevent infinite retries
    if (retryCount.current >= MAX_RETRIES) {
      setFetchError('Max retries reached. Please refresh the page.');
      return;
    }
    
    try {
      setLoading(true);
      // fetchError keeps the last poll's outcome until this one settles, so
      // the bell's "couldn't load" mark doesn't flicker off on every poll.
      setLastFetchTime(now);
      
      
      
      // Get only admin circles from localStorage
      const storedCircles = localStorage.getItem('adminCircles');
      let adminCircleIds: string[] = [];
      
      if (storedCircles) {
        try {
          adminCircleIds = JSON.parse(storedCircles);
        } catch (e) {
          console.error('[Navbar] Error parsing stored admin circles:', e);
        }
      }
      
      
      // Only fetch requests for circles where the user is an admin
      const allRequests: JoinRequest[] = [];
      // The pending route answers only a live admin session. A 401 means
      // that session lapsed: say so instead of showing an empty bell. A 403
      // (no longer this circle's admin) or 404 (circle gone) is skipped
      // quietly. Any other failure (a 5xx such as the 503 for an unreadable
      // join-request store, a network error, a malformed answer) is a queue
      // we couldn't read: it is counted, never shown as "no requests".
      let signInExpired = false;
      let unreadableCircles = 0;

      // If we have admin circles to check, use them
      if (adminCircleIds.length > 0) {
        for (const circleId of adminCircleIds) {
          try {
            
            const apiUrl = `/api/join-requests/pending/${circleId}`;
            
            const response = await fetch(apiUrl, {
              // Add timeout to prevent hanging requests
              signal: AbortSignal.timeout(10000) // 10 second timeout
            });
            
            if (!response.ok) {
              console.error(`[Navbar] Error response from API for circle ${circleId}:`, response.status, response.statusText);
              const failure = classifyJoinRequestQueueFailure(response.status);
              if (failure === 'signed-out') signInExpired = true;
              if (failure === 'unreadable') unreadableCircles++;
              continue;
            }
            
            const data = await response.json();
            
            if (data.success && Array.isArray(data.data)) {
              allRequests.push(...data.data);
            } else {
              console.error(`[Navbar] Invalid response format for circle ${circleId}:`, data);
              unreadableCircles++;
            }
          } catch (error) {
            console.error(`[Navbar] Failed to fetch requests for circle ${circleId}:`, error);
            retryCount.current++;
            unreadableCircles++;
            
          }
        }
      } 
      // Fallback approach: Try to use the circle ID from the URL ONLY if we're on a circle management page
      else if (router.pathname.includes('/circle') && router.pathname.includes('/manage') && router.query.id && typeof router.query.id === 'string') {
        const circleId = router.query.id;
        try {
          const apiUrl = `/api/join-requests/pending/${circleId}`;
            
          const response = await fetch(apiUrl, {
            signal: AbortSignal.timeout(10000) // 10 second timeout
          });
          
          if (!response.ok) {
            console.error(`[Navbar] Error response from API for circle ${circleId}:`, response.status, response.statusText);
            const failure = classifyJoinRequestQueueFailure(response.status);
            if (failure === 'signed-out') signInExpired = true;
            if (failure === 'unreadable') unreadableCircles++;
          } else {
            const data = await response.json();
            
            if (data.success && Array.isArray(data.data)) {
              allRequests.push(...data.data);
            } else {
              console.error(`[Navbar] Invalid response format for circle ${circleId}:`, data);
              unreadableCircles++;
            }
          }
        } catch (error) {
          console.error(`[Navbar] Failed to fetch requests for circle ${circleId}:`, error);
          retryCount.current++;
          unreadableCircles++;
        }
      }
      
      // Sort by request date, newest first
      allRequests.sort((a, b) => {
        const dateA = new Date(a.created_at || 0).getTime();
        const dateB = new Date(b.created_at || 0).getTime();
        return dateB - dateA;
      });
      
      setPendingRequests(allRequests);
      setFetchError(
        joinRequestBellNotice({
          requestsFound: allRequests.length,
          unreadableCircles,
          signInExpired,
        }),
      );

      // Reset retry count on successful fetch
      retryCount.current = 0;
      
    } catch (error) {
      console.error('[Navbar] Failed to fetch pending requests:', error);
      retryCount.current++;
      setFetchError('Failed to fetch notifications');
    } finally {
      setLoading(false);
    }
  }, [account, router.query.id, router.pathname, lastFetchTime]);

  // Reset retry count when account changes
  useEffect(() => {
    retryCount.current = 0;
    setFetchError(null);
  }, [account]);

  // Plan badge (Free/Premium) — only when billing is enabled. Resolved via
  // the session-authenticated /api/billing/status endpoint; hidden on any
  // failure (the badge is informational, server gates stay authoritative).
  useEffect(() => {
    if (!BILLING_ENABLED || !account) {
      setBillingPlan(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/api/billing/status', {
          method: 'GET',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) return;
        const body = await response.json();
        if (!cancelled && body?.success) {
          setBillingPlan(body.data?.plan === 'premium' ? 'premium' : 'free');
        }
      } catch {
        /* keep badge hidden */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [account]);

  useEffect(() => {
    // Only fetch if we have an account and haven't hit max retries
    if (account && retryCount.current < MAX_RETRIES) {
      fetchPendingRequests();
      
      // Set up interval to fetch pending requests every 60 seconds (instead of every minute to reduce load)
      const interval = setInterval(() => {
        if (retryCount.current < MAX_RETRIES) {
          fetchPendingRequests();
        }
      }, 60000);
      
      return () => clearInterval(interval);
    }
  }, [fetchPendingRequests, account]);

  // Handle clicking outside notifications panel
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notificationsRef.current && !notificationsRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Close the sheets and the desktop panel when the route changes
  useEffect(() => {
    setSheet('none');
    setShowNotifications(false);
  }, [router.asPath]);

  // The phone tab bar covers the bottom edge: globals.css turns this
  // attribute into --tabbar (phones only) so pages and toasts make room.
  const hasAccount = Boolean(account);
  useEffect(() => {
    if (!hasAccount) return;
    document.body.dataset.tabbar = '1';
    return () => {
      delete document.body.dataset.tabbar;
    };
  }, [hasAccount]);

  const retryRequests = () => {
    retryCount.current = 0;
    fetchPendingRequests({ force: true });
  };

  const path = router.pathname;
  const requestCount = pendingRequests.length;
  // What the bell says to a screen reader: the count, or that it could not be read.
  const bellLabel = requestCount > 0
    ? `${t('nav.notifications')}: ${requestCount} join ${requestCount === 1 ? 'request' : 'requests'}`
    : fetchError
      ? `${t('nav.notifications')}: ${fetchError}`
      : t('nav.notifications');

  const bellBadge = requestCount > 0 ? (
    <span aria-hidden className="absolute end-0.5 top-0.5 inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-camwood-600 px-1 text-xs font-bold leading-none text-white ring-2 ring-night">
      {requestCount}
    </span>
  ) : fetchError ? (
    // No count to show because the queues couldn't be read: a
    // bare bell would read as "nobody has asked to join".
    <span
      aria-hidden
      className="absolute end-0.5 top-0.5 inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-gold px-1 text-xs font-bold leading-none text-soot ring-2 ring-night"
      title={fetchError}
    >
      !
    </span>
  ) : null;

  const refreshButton = (
    <button
      type="button"
      onClick={() => fetchPendingRequests()}
      disabled={loading}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-soot-2 transition-colors hover:bg-paper-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:opacity-40"
      title="Refresh notifications"
    >
      <RefreshCw aria-hidden className={`h-[18px] w-[18px] ${loading ? 'animate-spin' : ''}`} />
      <span className="sr-only">Refresh notifications</span>
    </button>
  );

  /** The join requests, for the desktop panel and the phone sheet alike. */
  const requestList = (close: () => void) =>
    loading ? (
      <div role="status" className="space-y-3 py-2">
        <span className="sr-only">Loading notifications...</span>
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-5 w-1/2" />
      </div>
    ) : fetchError && requestCount === 0 ? (
      <div className="py-2">
        <p className="text-base leading-relaxed text-camwood-700">{fetchError}</p>
        <Button tone="quiet" size="sm" className="mt-3" onClick={retryRequests}>
          Retry
        </Button>
      </div>
    ) : requestCount > 0 ? (
      <div>
        {fetchError && (
          // Some circles answered and some couldn't be read:
          // list what we have and say the list is partial.
          <div className="mb-2 flex items-center justify-between gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-[15px] leading-snug text-amber-900">
            <span>{fetchError}</span>
            <Button tone="quiet" size="sm" className="shrink-0" onClick={retryRequests}>
              Retry
            </Button>
          </div>
        )}
        <ul className="divide-y divide-paper-line">
          {pendingRequests.map((request) => (
            <li key={`${request.circle_id}-${request.user_address}`} className="py-4 first:pt-1">
              <p className="text-base leading-snug [overflow-wrap:anywhere]">
                <span className="font-semibold">{request.user_name}</span> wants to join{' '}
                <span className="font-semibold">{request.circle_name}</span>
              </p>
              <p className="mt-1 text-sm text-soot-3">
                {new Date(request.created_at || 0).toLocaleDateString('en-US', {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                })}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <Button
                  tone="ink"
                  size="sm"
                  onClick={() => {
                    router.push(`/circle/${request.circle_id}/manage`);
                    close();
                  }}
                >
                  Review
                </Button>
                <Button
                  tone="text"
                  size="sm"
                  onClick={() => {
                    router.push(`/circle/${request.circle_id}`);
                    close();
                  }}
                >
                  Open the circle
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    ) : (
      <p className="py-2 text-base text-soot-2">No pending join requests</p>
    );

  const avatar = (size: string) =>
    account?.picture ? (
      <Image
        src={account.picture}
        alt=""
        width={48}
        height={48}
        className={`${size} rounded-full object-cover`}
        priority={true}
        onError={() => {
          console.error('Error loading profile picture');
        }}
      />
    ) : (
      <span className={`${size} flex items-center justify-center rounded-full bg-night-raised text-mist`}>
        <User aria-hidden className="h-[18px] w-[18px]" />
      </span>
    );

  return (
    <>
      <a
        href="#content"
        className="sr-only rounded-full focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[60] focus:bg-gold focus:px-4 focus:py-2 focus:text-[15px] focus:font-semibold focus:text-soot"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 bg-night text-mist">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-8">
          <div className="flex min-w-0 items-center gap-6">
            <NjangiWordmark href="/dashboard" />

            {account && (
              <nav aria-label="Main" className="hidden md:block">
                <ul className="flex items-center gap-1">
                  {DESTINATIONS.map(({ href, label, isCurrent }) => {
                    const current = isCurrent(path);
                    return (
                      <li key={href}>
                        <Link
                          href={href}
                          aria-current={current ? 'page' : undefined}
                          className={`relative inline-flex h-11 items-center rounded-full px-3.5 text-[15px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold ${
                            current ? 'font-semibold text-mist' : 'font-medium text-mist-2 hover:bg-white/10 hover:text-mist'
                          }`}
                        >
                          {label}
                          {current && <span aria-hidden className="absolute inset-x-3.5 bottom-1 h-0.5 rounded-full bg-gold" />}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </nav>
            )}
          </div>

          {account && (
            <button
              type="button"
              onClick={() => setSheet('notifications')}
              className={`${barControl} relative -me-1.5 w-11 md:hidden`}
            >
              <Bell aria-hidden className={`h-[22px] w-[22px] ${loading ? 'animate-pulse' : ''}`} />
              {bellBadge}
              <span className="sr-only">{bellLabel}</span>
            </button>
          )}

          {account && (
            <div className="hidden items-center gap-1.5 md:flex">
              {billingPlan && (
                <Link
                  href="/pricing"
                  title={
                    billingPlan === 'premium'
                      ? 'Premium plan — manage your subscription'
                      : 'Free plan — see Premium features'
                  }
                  className={`me-1 inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold ${
                    billingPlan === 'premium'
                      ? 'bg-gold/15 text-gold hover:bg-gold/25'
                      : 'bg-white/10 text-mist-2 hover:bg-white/15 hover:text-mist'
                  }`}
                >
                  {billingPlan === 'premium' && (
                    <Crown className="h-4 w-4" aria-hidden="true" />
                  )}
                  {billingPlan === 'premium' ? t('nav.premium') : t('nav.freePlan')}
                </Link>
              )}

              <LocaleSwitcher variant="glass" />

              <div className="relative" ref={notificationsRef}>
                <button
                  type="button"
                  onClick={() => setShowNotifications(!showNotifications)}
                  aria-expanded={showNotifications}
                  className={`${barControl} relative w-11`}
                >
                  <Bell aria-hidden className={`h-5 w-5 ${loading ? 'animate-pulse' : ''}`} />
                  {bellBadge}
                  <span className="sr-only">{bellLabel}</span>
                </button>

                {showNotifications && (
                  <div className="absolute end-0 z-50 mt-2 w-96 overflow-hidden rounded-2xl bg-paper text-soot shadow-2xl ring-1 ring-paper-line">
                    <div className="flex items-start justify-between gap-3 px-5 pb-2 pt-4">
                      <div>
                        <h2 className="text-[19px] font-semibold leading-tight">{t('nav.notifications')}</h2>
                        <p className="mt-0.5 text-[15px] text-soot-2">Join requests for your circles</p>
                      </div>
                      {refreshButton}
                    </div>
                    <div className="max-h-96 overflow-y-auto px-5 pb-4">
                      {requestList(() => setShowNotifications(false))}
                    </div>
                  </div>
                )}
              </div>

              <Tooltip.Provider>
                <Tooltip.Root>
                  <Tooltip.Trigger asChild>
                    <button
                      type="button"
                      className="flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                      onClick={() => router.push('/dashboard')}
                    >
                      {avatar('h-9 w-9')}
                      <span className="sr-only">{account.name || 'My Profile'}</span>
                    </button>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      className="z-50 rounded-xl bg-night-raised px-3 py-2 text-sm text-mist shadow-xl"
                      sideOffset={5}
                    >
                      {account.name || 'My Profile'}
                      <SignInProviderBadge variant="inline" className="mt-1" />
                      <Tooltip.Arrow className="fill-night-raised" />
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              </Tooltip.Provider>

              <button type="button" onClick={logout} className={`${barControl} gap-2 px-3.5 text-[15px] font-medium`}>
                <LogOut aria-hidden className="h-[18px] w-[18px] rtl:rotate-180" />
                {t('nav.signOut')}
              </button>
            </div>
          )}
        </div>
      </header>

      {account && (
        <>
          {/* Phones: the same destinations under the thumb. 64px tall plus the
              home-indicator inset, which is what --tabbar reserves. */}
          <nav
            aria-label="Main"
            className="fixed inset-x-0 bottom-0 z-40 border-t border-night-line bg-night pb-[env(safe-area-inset-bottom)] text-mist md:hidden"
          >
            <ul className="mx-auto grid h-16 max-w-lg grid-cols-4">
              {DESTINATIONS.map(({ href, label, Icon, isCurrent }) => {
                const current = isCurrent(path);
                return (
                  <li key={href} className="min-w-0">
                    <Link
                      href={href}
                      aria-current={current ? 'page' : undefined}
                      className="group flex h-full flex-col items-center justify-center gap-1 focus-visible:outline-none"
                    >
                      <span
                        className={`flex h-7 w-14 items-center justify-center rounded-full transition-colors group-focus-visible:ring-2 group-focus-visible:ring-gold ${
                          current ? 'bg-gold text-soot' : 'text-mist-2 group-active:bg-white/10'
                        }`}
                      >
                        <Icon aria-hidden className="h-[22px] w-[22px]" strokeWidth={current ? 2.4 : 1.9} />
                      </span>
                      <span className={`max-w-full truncate px-1 text-[14px] leading-none ${current ? 'font-bold text-mist' : 'font-medium text-mist-2'}`}>
                        {label}
                      </span>
                    </Link>
                  </li>
                );
              })}
              <li className="min-w-0">
                <button
                  type="button"
                  onClick={() => setSheet('account')}
                  aria-haspopup="dialog"
                  aria-expanded={sheet === 'account'}
                  className="group flex h-full w-full flex-col items-center justify-center gap-1 focus-visible:outline-none"
                >
                  <span
                    className={`flex h-7 w-14 items-center justify-center rounded-full transition-colors group-focus-visible:ring-2 group-focus-visible:ring-gold ${
                      sheet === 'account' ? 'bg-gold' : 'group-active:bg-white/10'
                    }`}
                  >
                    {avatar('h-6 w-6')}
                  </span>
                  <span className={`max-w-full truncate px-1 text-[14px] leading-none ${sheet === 'account' ? 'font-bold text-mist' : 'font-medium text-mist-2'}`}>
                    Account
                  </span>
                </button>
              </li>
            </ul>
          </nav>

          <Sheet
            open={sheet === 'notifications'}
            onClose={() => setSheet('none')}
            title={t('nav.notifications')}
            description="Join requests for your circles"
          >
            {requestList(() => setSheet('none'))}
            {!(fetchError && requestCount === 0) && !loading && (
              <Button tone="text" size="sm" className="mt-2" onClick={() => fetchPendingRequests()}>
                Refresh
              </Button>
            )}
          </Sheet>

          <Sheet
            open={sheet === 'account'}
            onClose={() => setSheet('none')}
            title={account.name || 'My Account'}
            footer={
              <Button tone="quiet" full icon={<LogOut aria-hidden className="h-[18px] w-[18px] rtl:rotate-180" />} onClick={logout}>
                {t('nav.signOut')}
              </Button>
            }
          >
            <SignInProviderBadge className="mb-4" />

            <div className="divide-y divide-paper-line border-y border-paper-line">
              <button
                type="button"
                className="flex min-h-[56px] w-full items-center justify-between gap-4 py-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                onClick={() => {
                  if (!requestCount && fetchError) retryRequests();
                  setSheet('notifications');
                }}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Bell aria-hidden className="h-5 w-5 shrink-0 text-soot-2" />
                  <span className="min-w-0">
                    <span className="block text-[17px] font-semibold">{t('nav.notifications')}</span>
                    <span className={`block text-[15px] ${!requestCount && fetchError ? 'font-medium text-amber-800' : requestCount ? 'font-semibold text-soot' : 'text-soot-2'}`}>
                      {requestCount
                        ? `${requestCount} new`
                        : fetchError
                          ? "Couldn't load. Tap to retry"
                          : 'None'}
                    </span>
                  </span>
                </span>
                <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-soot-3 rtl:rotate-180" />
              </button>

              {billingPlan && (
                <Link
                  href="/pricing"
                  className="flex min-h-[56px] w-full items-center justify-between gap-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                >
                  <span className="flex items-center gap-3 text-[17px] font-semibold">
                    <Crown aria-hidden className={`h-5 w-5 ${billingPlan === 'premium' ? 'text-amber-700' : 'text-soot-2'}`} />
                    Your plan
                  </span>
                  <span className="flex items-center gap-1.5 text-base text-soot-2">
                    <span className={billingPlan === 'premium' ? 'font-semibold text-soot' : ''}>
                      {billingPlan === 'premium' ? 'Premium' : 'Free'}
                    </span>
                    <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-soot-3 rtl:rotate-180" />
                  </span>
                </Link>
              )}
            </div>

            <h3 className="mb-3 mt-6 text-[17px] font-semibold">Language</h3>
            <LocaleSwitcher variant="list" />
          </Sheet>
        </>
      )}
    </>
  );
};
