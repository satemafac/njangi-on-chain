// CircleRecordView — the presentational half of Circle Record, shared by
// the member's own page and the read-only shared view.
//
// COPY DISCIPLINE (this is a compliance boundary, not a style choice):
//
//   * No score, rating, tier or grade appears anywhere. Facts only.
//   * No NEGATIVE claim is ever rendered. We show what completed; we never
//     assert that someone missed anything, because a false accusation is
//     the worst bug this feature could ship.
//   * The page says in plain words that this is not a credit report, so a
//     recipient cannot mistake it for one.
//   * Object ids are shown so the reader can verify against the public
//     ledger instead of trusting our rendering.

import { useTranslation } from '@/hooks/useTranslation';
import { WovenBand } from '@/components/njangi/WovenBand';
import type { CircleRecord } from '@/lib/circle-record';
import type { MemberBadge } from '@/lib/member-badges';

function formatDate(ms: number | null | undefined, locale: string): string {
  if (!ms || ms <= 0) return '—';
  // App locale, not browser locale — otherwise a French page renders
  // English dates and reads half-translated.
  return new Date(ms).toLocaleDateString(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function shorten(id: string): string {
  return id.length <= 18 ? id : `${id.slice(0, 10)}…${id.slice(-6)}`;
}

function explorerUrl(id: string, network: string): string {
  return `https://suiexplorer.com/object/${id}?network=${network}`;
}

export interface CircleRecordViewProps {
  record: CircleRecord;
  /** Shown on the member's own page; hidden on a shared view. */
  headerNote?: string;
  /**
   * Facts about the member's own history (e.g. Founding Circle). Passed
   * ONLY by the member's own page; the shared view never receives them,
   * and they are deliberately not part of the CircleRecord object so a
   * share link cannot carry them. A badge is a fact, never a grade.
   */
  badges?: MemberBadge[];
}

export function CircleRecordView({ record, headerNote, badges }: CircleRecordViewProps) {
  const { t, locale } = useTranslation();
  const { summary, circles } = record;
  const hasHistory = circles.length > 0;
  const circleNameById = new Map(circles.map((c) => [c.circleId.toLowerCase(), c.circleName]));

  const summaryItems: { label: string; value: string | number }[] = [
    { label: t('record.summary.circlesJoined'), value: summary.circlesJoined },
    { label: t('record.summary.payoutsReceived'), value: summary.payoutsReceived },
    { label: t('record.summary.completedRounds'), value: summary.completedRoundsAcrossCircles },
    {
      label: t('record.summary.memberSince'),
      value: summary.earliestJoinedAtMs
        ? new Date(summary.earliestJoinedAtMs).getFullYear().toString()
        : '—',
    },
  ];

  return (
    <article className="w-full">
      {/* The head of the statement: whose it is, when it was drawn up, the four counts. */}
      <div className="bg-night text-mist print:bg-white print:text-black">
        <header className="mx-auto w-full max-w-3xl px-5 pb-8 pt-6 sm:px-8 sm:pb-10 sm:pt-8">
          <h1 className="font-display text-[clamp(1.875rem,1.5rem+1.9vw,2.75rem)] font-bold leading-[1.08] tracking-tight">
            {t('record.title')}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-mist-2 print:text-black">
            {t('record.generated', { date: formatDate(record.generatedAtMs, locale), network: record.network })}
          </p>
          <p
            className="mt-2 break-all font-mono text-[15px] leading-relaxed text-mist-2 print:text-black"
            dir="ltr"
            title={record.address}
          >
            {record.address}
          </p>
          {headerNote ? (
            <p className="mt-4 max-w-prose text-[17px] leading-relaxed text-mist print:text-black">{headerNote}</p>
          ) : null}

          {/* Summary. Every figure here is provable from the object ids below. */}
          <dl className="mt-7 grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-4">
            {summaryItems.map((item) => (
              <SummaryFigure key={item.label} label={item.label} value={item.value} />
            ))}
          </dl>
        </header>
        <WovenBand className="print:hidden" />
      </div>

      <div className="mx-auto w-full max-w-3xl px-5 pt-8 sm:px-8 sm:pt-10">
        {/* The sentence that gives every number above its meaning. Without it
            "completed rounds" is just a count; with it, it is evidence. */}
        <p className="rounded-2xl bg-leaf-50 px-4 py-3.5 text-base leading-relaxed text-leaf-800 print:border print:border-black print:bg-white print:text-black">
          {t('record.fullFundingNote')}
        </p>

        {badges && badges.length > 0 ? (
          <section className="mt-10">
            <h2 className="text-[21px] font-semibold leading-tight tracking-tight text-soot">
              {t('record.badges.heading')}
            </h2>
            <ul className="mt-4 space-y-3">
              {badges.map((b) => (
                <li key={b.id} className="rounded-2xl bg-amber-50 px-4 py-3.5">
                  <p className="text-[17px] font-semibold text-soot">
                    {t('record.badges.foundingCircle.title')}
                  </p>
                  <p className="mt-1 text-base leading-relaxed text-soot-2">
                    {t('record.badges.foundingCircle.body', {
                      circle:
                        circleNameById.get(b.circleId.toLowerCase()) ??
                        t('record.circle.untitled'),
                      date: formatDate(b.awardedAtMs, locale),
                    })}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[15px] leading-relaxed text-soot-2">
              {t('record.badges.note')}
            </p>
          </section>
        ) : null}

        <section className="mt-10">
          <h2 className="text-[21px] font-semibold leading-tight tracking-tight text-soot">
            {t('record.circles.heading')}
          </h2>

          {!hasHistory ? (
            <p className="mt-4 max-w-prose text-base leading-relaxed text-soot-2">
              {t('record.circles.empty')}
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-paper-line border-b border-paper-line">
              {circles.map((c) => (
                <li key={c.circleId} className="break-inside-avoid py-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <h3 className="text-[19px] font-semibold text-soot [overflow-wrap:anywhere]">
                      {c.circleName || t('record.circle.untitled')}
                    </h3>
                    <span className="text-[15px] text-soot-2">
                      {t('record.circle.joined', { date: formatDate(c.joinedAtMs, locale) })}
                    </span>
                  </div>

                  <dl className="mt-3">
                    <Fact label={t('record.circle.completedRounds')} value={String(c.completedRounds)} />
                    <Fact
                      label={t('record.circle.members')}
                      value={c.memberCount != null ? String(c.memberCount) : '—'}
                    />
                    <Fact
                      label={t('record.circle.yourTurn')}
                      value={
                        c.rotationPosition != null
                          ? `#${c.rotationPosition}`
                          : t('record.circle.turnNotSet')
                      }
                    />
                    <Fact
                      label={t('record.circle.payout')}
                      value={
                        c.payoutRound != null
                          ? t('record.circle.payoutReceived', { round: c.payoutRound })
                          : t('record.circle.payoutNotYet')
                      }
                    />
                    {c.onTime && c.onTime.recorded > 0 ? (
                      // Rendered ONLY when on-chain timestamps exist for this
                      // member. Absence of the row is absence of data, never a
                      // claim — see CircleOnTime in circle-record.ts.
                      <Fact
                        label={t('record.circle.onTime')}
                        value={t('record.circle.onTimeValue', {
                          onTime: c.onTime.onTime,
                          recorded: c.onTime.recorded,
                        })}
                      />
                    ) : null}
                  </dl>

                  <a
                    href={explorerUrl(c.circleId, record.network)}
                    target="_blank"
                    rel="noopener noreferrer"
                    dir="ltr"
                    className="mt-2 inline-flex min-h-[44px] items-center break-all font-mono text-sm text-ndop-700 underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                  >
                    {shorten(c.circleId)}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <footer className="mt-8 space-y-3">
          <p className="max-w-prose text-[15px] leading-relaxed text-soot-2">
            <strong className="text-soot">{t('record.verify.title')}</strong>{' '}
            {t('record.verify.body')}
          </p>
          <p className="max-w-prose text-[15px] leading-relaxed text-soot-2">
            {t('record.disclaimer')}
          </p>
        </footer>
      </div>
    </article>
  );
}

function SummaryFigure({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="mt-1 text-[15px] leading-snug text-mist-2 print:text-black">{label}</dt>
      <dd className="font-display text-[2rem] font-bold leading-none tabular-nums">{value}</dd>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-5 py-2">
      <dt className="text-base text-soot-2">{label}</dt>
      <dd className="min-w-0 text-end text-base font-semibold text-soot [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

export default CircleRecordView;
