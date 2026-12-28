// AddressDriftModal — shown when signing in produced a different Sui
// address than this identity has used before.
//
// This is a rare, frightening, and entirely-our-fault situation: the user
// did nothing wrong, and their funds are at an address this sign-in can no
// longer reach. The copy therefore does three things and nothing else:
// says plainly what happened, shows the previous address so it is not lost,
// and points at support. It never blames the user, never says "salt", and
// never promises recovery we cannot deliver.
//
// Copy lives in the shared i18n dictionary (drift.* keys, EN + FR; other
// locales fall back to EN per the house policy in i18n-key-parity.test.ts).
// The EN/FR toggle drives the GLOBAL locale so the rest of the app follows.
//
// On the shared Sheet, like every other dialog, so this reads as part of the
// app, not an error page. It closes only by its own button: a tap outside
// must not dismiss something this important unread.

import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { isLegalGateExemptPath } from '../lib/legal-acceptance';
import { useTranslation } from '@/hooks/useTranslation';
import { Button, Notice, Sheet } from '@/components/njangi';

function shortenAddress(addr: string): string {
  if (!addr || addr.length <= 20) return addr;
  return `${addr.slice(0, 10)}…${addr.slice(-8)}`;
}

export interface AddressDriftModalProps {
  currentAddress: string;
  previousAddresses: string[];
  onDismiss: () => void;
}

export function AddressDriftModal({
  currentAddress,
  previousAddresses,
  onDismiss,
}: AddressDriftModalProps) {
  const { t, locale, setLocale } = useTranslation();

  const address = (addr: string) => (
    <span className="break-all font-mono text-[15px]" title={addr}>
      {shortenAddress(addr)}
    </span>
  );

  return (
    <Sheet
      open
      onClose={onDismiss}
      dismissible={false}
      title={t('drift.title')}
      footer={
        <Button tone="ink" full onClick={onDismiss}>
          {t('drift.dismiss')}
        </Button>
      }
    >
      <div
        className="mb-4 inline-flex rounded-full bg-paper-sunk p-1 text-[15px] font-semibold"
        role="group"
        aria-label={t('drift.languageLabel')}
      >
        {(['en', 'fr'] as const).map((code) => (
          <button
            key={code}
            type="button"
            onClick={() => setLocale(code)}
            aria-pressed={locale === code}
            className={`min-h-[44px] min-w-[52px] rounded-full px-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold ${
              locale === code ? 'bg-soot text-paper' : 'text-soot-2 hover:text-soot'
            }`}
          >
            {code.toUpperCase()}
          </button>
        ))}
      </div>

      <p className="text-[17px] leading-relaxed">{t('drift.intro')}</p>

      <dl className="my-5 divide-y divide-paper-line border-y border-paper-line">
        {previousAddresses.map((addr) => (
          <div key={addr} className="py-3">
            <dt className="text-base text-soot-2">{t('drift.previousLabel')}</dt>
            <dd className="mt-0.5 font-semibold">{address(addr)}</dd>
          </div>
        ))}
        <div className="py-3">
          <dt className="text-base text-soot-2">{t('drift.currentLabel')}</dt>
          <dd className="mt-0.5 font-semibold">{address(currentAddress)}</dd>
        </div>
      </dl>

      <p className="text-base leading-relaxed text-soot-2">{t('drift.whatNow')}</p>
      <p className="mt-2 text-base leading-relaxed text-soot-2">{t('drift.reassure')}</p>

      <div className="mt-5 space-y-3">
        <Notice tone="done">{t('drift.canStill')}</Notice>
        <Notice tone="attention">{t('drift.cannotYet')}</Notice>
      </div>

      <p className="mt-5 text-base font-semibold leading-relaxed">{t('drift.support')}</p>
    </Sheet>
  );
}

export interface AddressDriftGateProps {
  /** True once the user is authenticated (login or session restore). */
  active: boolean;
}

/**
 * Polls the drift status once per authenticated session and raises the
 * modal if the identity has drifted.
 *
 * Mounted inside AuthProvider, NOT on /auth/callback: the callback page only
 * covers a fresh login, while the provider also covers localStorage session
 * restore — and a drifted user who closes the tab and returns must still see
 * this.
 */
export function AddressDriftGate({ active }: AddressDriftGateProps) {
  const router = useRouter();
  const [drift, setDrift] = useState<{
    currentAddress: string;
    previousAddresses: string[];
  } | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!active) {
      setDrift(null);
      setDismissed(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/auth/address-drift');
        if (!res.ok) {
          // 401 = no server-verified session (e.g. expired cookie after a
          // localStorage-only restore). Nothing to bind a status to; the
          // gate re-runs on the next real login.
          return;
        }
        const data = await res.json();
        if (cancelled || !data?.success || !data.drifted) return;
        setDrift({
          currentAddress: String(data.currentAddress ?? ''),
          previousAddresses: Array.isArray(data.previousAddresses)
            ? data.previousAddresses.map(String)
            : [],
        });
      } catch {
        // Network hiccup: fail open for this read. The server-side gates on
        // circle join requests, ramp sessions and WhatsApp linking still
        // refuse those commitments. Circle creation and contributions have
        // no server gate, so for them a missed interstitial is a missed
        // warning.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active]);

  if (!active || !drift || dismissed) {
    return null;
  }

  // Reuses the legal gate's exempt set deliberately rather than defining a
  // second one. The rule is identical — fund access (claim, refund,
  // recovery, withdraw) is never blocked, while the entry actions that
  // create a new commitment (join, contribute) are — and keeping one
  // implementation means the two gates cannot quietly diverge.
  if (isLegalGateExemptPath(router.pathname)) {
    return null;
  }

  return (
    <AddressDriftModal
      currentAddress={drift.currentAddress}
      previousAddresses={drift.previousAddresses}
      onDismiss={() => setDismissed(true)}
    />
  );
}

export default AddressDriftModal;
