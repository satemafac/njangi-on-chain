// /record/s/[token] — the read-only view behind a share link.
//
// Rendered for visitors with no account: a landlord, a cooperative, an
// organizer deciding whether to admit someone. It must therefore be
// self-explanatory and carry its own verification path, since the reader
// has no reason to trust us.
//
// noindex: a share link is a private disclosure the member chose to make
// to one recipient, not a public page.

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { Button, Notice, Screen, Skeleton, StageHeader } from '@/components/njangi';
import { CircleRecordView } from '@/components/CircleRecordView';
import { Seo } from '@/components/Seo';
import { useTranslation } from '@/hooks/useTranslation';
import type { CircleRecord } from '@/lib/circle-record';

export default function SharedRecordPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const token = Array.isArray(router.query.token)
    ? router.query.token[0]
    : router.query.token;

  const [record, setRecord] = useState<CircleRecord | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>(
    'loading',
  );

  const load = useCallback(async (t: string) => {
    setState('loading');
    try {
      const res = await fetch(`/api/record/shared/${encodeURIComponent(t)}`);
      if (res.status === 404) {
        setState('missing');
        return;
      }
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setState('error');
        return;
      }
      setRecord(data.record as CircleRecord);
      setState('ready');
    } catch {
      setState('error');
    }
  }, []);

  useEffect(() => {
    if (!router.isReady || !token) return;
    void load(token);
  }, [router.isReady, token, load]);

  return (
    <>
      <Seo
        title="Savings circle record"
        description="A savings circle participation record, shared by the person it belongs to."
        noindex
        nofollow
      />
      {state === 'loading' ? (
        <Screen
          stage={
            <>
              <p className="sr-only" role="status">Loading…</p>
              <Skeleton onNight className="h-10 w-56" />
              <Skeleton onNight className="mt-4 h-5 w-72 max-w-full" />
            </>
          }
        >
          <div className="space-y-4">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-3/4" />
          </div>
        </Screen>
      ) : state === 'missing' ? (
        // Unknown, expired and revoked all land here — the API does not
        // distinguish them, so neither can this page.
        <Screen stage={<StageHeader title={t('record.shared.missingTitle')} />}>
          <p className="max-w-prose text-[17px] leading-relaxed text-soot-2">
            {t('record.shared.missingBody')}
          </p>
        </Screen>
      ) : state === 'error' || !record ? (
        <Screen stage={<StageHeader title={t('record.title')} />}>
          <Notice
            tone="attention"
            role="alert"
            action={
              token ? (
                <Button tone="ink" size="sm" onClick={() => void load(token)}>
                  {t('record.page.retry')}
                </Button>
              ) : undefined
            }
          >
            <p>{t('record.shared.loadFailed')}</p>
          </Notice>
        </Screen>
      ) : (
        <main className="min-h-screen bg-paper pb-16 text-soot print:pb-0">
          <CircleRecordView
            record={record}
            headerNote={t('record.sharedNote')}
          />
        </main>
      )}
    </>
  );
}
