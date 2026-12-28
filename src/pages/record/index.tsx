// /record — the member's own participation record: view, print, export,
// and create an expiring share link.
//
// Free for the member at every tier. Charging someone for their own
// history is indefensible and would contradict the pricing promise that
// the core mechanics are never behind a paywall.

import { useCallback, useEffect, useState } from 'react';
import { copyToClipboard, manualCopyMessage } from '@/lib/copy-to-clipboard';
import { Download, Link2, Printer, Trash2 } from 'lucide-react';
import { Button, ButtonLink, Notice, Screen, Skeleton, StageHeader } from '@/components/njangi';
import toast from 'react-hot-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useTranslation } from '@/hooks/useTranslation';
import { CircleRecordView } from '@/components/CircleRecordView';
import type { CircleRecord } from '@/lib/circle-record';
import type { MemberBadge } from '@/lib/member-badges';
import type { Testimonial } from '@/lib/testimonials';

interface ShareLink {
  token: string;
  createdAtMs: number;
  expiresAtMs: number;
}

const TTL_CHOICES = [7, 30, 90];

export default function RecordPage() {
  const { t, locale } = useTranslation();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const [record, setRecord] = useState<CircleRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [creating, setCreating] = useState(false);
  const [ttlDays, setTtlDays] = useState(30);
  const [badges, setBadges] = useState<MemberBadge[]>([]);
  const [stories, setStories] = useState<Testimonial[]>([]);

  const loadRecord = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const res = await fetch('/api/record');
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFailed(true);
        return;
      }
      setRecord(data.record as CircleRecord);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLinks = useCallback(async () => {
    try {
      const res = await fetch('/api/record/share');
      const data = await res.json();
      if (res.ok && data?.success) setLinks(data.links ?? []);
    } catch {
      // Non-fatal: the record itself still renders.
    }
  }, []);

  // Badges and stories are the member's own, session-bound, and shown only
  // here (never on a shared view). Both are non-fatal if unavailable.
  const loadBadges = useCallback(async () => {
    try {
      const res = await fetch('/api/me/badges');
      const data = await res.json();
      if (res.ok && data?.success) setBadges(data.badges ?? []);
    } catch {
      // Non-fatal.
    }
  }, []);

  const loadStories = useCallback(async () => {
    try {
      const res = await fetch('/api/testimonials');
      const data = await res.json();
      if (res.ok && data?.success) setStories(data.testimonials ?? []);
    } catch {
      // Non-fatal.
    }
  }, []);

  const withdrawStory = useCallback(
    async (id: number) => {
      const res = await fetch('/api/testimonials', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (res.ok) {
        toast.success(t('record.stories.withdrawn'));
        await loadStories();
      } else {
        toast.error(t('record.stories.withdrawFailed'));
      }
    },
    [loadStories, t],
  );

  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    void loadRecord();
    void loadLinks();
    void loadBadges();
    void loadStories();
  }, [authLoading, isAuthenticated, loadRecord, loadLinks, loadBadges, loadStories]);

  const createLink = useCallback(async () => {
    setCreating(true);
    try {
      const res = await fetch('/api/record/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttlDays }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        toast.error(t('record.share.createFailed'));
        return;
      }
      await loadLinks();
      const url = `${window.location.origin}/record/s/${data.link.token}`;
      try {
        if ((await copyToClipboard(url)) === 'failed') {
          toast.error(manualCopyMessage('link', url), { duration: 12000 });
          return;
        }
        toast.success(t('record.share.createdCopied'));
      } catch {
        toast.success(t('record.share.created'));
      }
    } finally {
      setCreating(false);
    }
  }, [ttlDays, loadLinks, t]);

  const revokeLink = useCallback(
    async (token: string) => {
      const res = await fetch('/api/record/share', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (res.ok) {
        toast.success(t('record.share.revoked'));
        await loadLinks();
      } else {
        toast.error(t('record.share.revokeFailed'));
      }
    },
    [loadLinks, t],
  );

  const downloadJson = useCallback(() => {
    if (!record) return;
    const blob = new Blob([JSON.stringify(record, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `circle-record-${record.address.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [record]);

  if (!authLoading && !isAuthenticated) {
    return (
      <Screen stage={<StageHeader title={t('record.page.signedOutTitle')} />} width="normal">
        <p className="max-w-prose text-[17px] leading-relaxed text-soot-2">
          {t('record.page.signedOutBody')}
        </p>
        <div className="mt-6">
          <ButtonLink href="/" tone="gold" className="w-full sm:w-auto">
            {t('record.page.signedOutCta')}
          </ButtonLink>
        </div>
      </Screen>
    );
  }

  if (loading || authLoading) {
    return (
      <Screen
        stage={
          <>
            <p className="sr-only" role="status">{t('record.page.loading')}</p>
            <Skeleton onNight className="h-10 w-56" />
            <Skeleton onNight className="mt-4 h-5 w-72 max-w-full" />
            <div className="mt-7 grid grid-cols-2 gap-6 sm:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} onNight className="h-14 w-full" />
              ))}
            </div>
          </>
        }
      >
        <div className="space-y-4">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-3/4" />
        </div>
      </Screen>
    );
  }

  if (failed || !record) {
    return (
      <Screen stage={<StageHeader title={t('record.title')} />}>
        <Notice
          tone="attention"
          role="alert"
          action={
            <Button tone="ink" size="sm" onClick={() => void loadRecord()}>
              {t('record.page.retry')}
            </Button>
          }
        >
          <p>{t('record.page.loadFailed')}</p>
        </Notice>
      </Screen>
    );
  }

  const liveStories = stories.filter((s) => s.status !== 'withdrawn');

  return (
    <main className="min-h-screen bg-paper pb-[calc(var(--tabbar)+3rem)] text-soot print:pb-0">
      <CircleRecordView record={record} badges={badges} />

      <div className="mx-auto w-full max-w-3xl px-5 sm:px-8 print:hidden">
        <section className="mt-10 border-t border-paper-line pt-8">
          <h2 className="text-[21px] font-semibold leading-tight tracking-tight">
            {t('record.share.heading')}
          </h2>
          <p className="mt-2 max-w-prose text-base leading-relaxed text-soot-2">
            {t('record.share.blurb')}
          </p>

          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <label className="flex items-center gap-3 text-base text-soot-2" htmlFor="ttl">
              <span className="shrink-0">{t('record.share.lasts')}</span>
              <select
                id="ttl"
                value={ttlDays}
                onChange={(e) => setTtlDays(Number(e.target.value))}
                className="min-h-[52px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-base text-soot focus:border-soot focus:outline-none focus-visible:ring-2 focus-visible:ring-gold sm:flex-none"
              >
                {TTL_CHOICES.map((d) => (
                  <option key={d} value={d}>
                    {t('record.share.days', { n: d })}
                  </option>
                ))}
              </select>
            </label>
            <Button
              tone="gold"
              onClick={() => void createLink()}
              busy={creating}
              icon={<Link2 aria-hidden className="h-5 w-5" />}
            >
              {t('record.share.create')}
            </Button>
          </div>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <Button tone="quiet" onClick={() => window.print()} icon={<Printer aria-hidden className="h-5 w-5" />}>
              {t('record.share.print')}
            </Button>
            <Button tone="quiet" onClick={downloadJson} icon={<Download aria-hidden className="h-5 w-5" />}>
              {t('record.share.download')}
            </Button>
          </div>

          {links.length > 0 ? (
            <ul className="mt-6 divide-y divide-paper-line border-y border-paper-line">
              {links.map((l) => (
                <li key={l.token} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                  <span className="min-w-0">
                    <span className="block break-all font-mono text-[15px] text-soot" dir="ltr">
                      /record/s/{l.token.slice(0, 12)}…
                    </span>
                    <span className="block text-[15px] text-soot-2">
                      {t('record.share.until', { date: new Date(l.expiresAtMs).toLocaleDateString(locale) })}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void revokeLink(l.token)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-2 text-[15px] font-semibold text-camwood-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                  >
                    <Trash2 aria-hidden className="h-4 w-4" />
                    {t('record.share.revoke')}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        {liveStories.length > 0 ? (
          <section className="mt-10 border-t border-paper-line pt-8">
            <h2 className="text-[21px] font-semibold leading-tight tracking-tight">
              {t('record.stories.heading')}
            </h2>
            <p className="mt-2 max-w-prose text-base leading-relaxed text-soot-2">
              {t('record.stories.blurb')}
            </p>
            <ul className="mt-4 divide-y divide-paper-line border-y border-paper-line">
              {liveStories.map((s) => (
                <li key={s.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-3">
                  <span className="min-w-0 flex-1 text-base leading-relaxed text-soot">
                    “{s.quote}”
                    <span className="ms-2 text-[15px] text-soot-2">
                      {t(`record.stories.status.${s.status}`)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void withdrawStory(s.id)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-2 text-[15px] font-semibold text-camwood-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                  >
                    <Trash2 aria-hidden className="h-4 w-4" />
                    {t('record.stories.withdraw')}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </main>
  );
}
