// /legal/data-deletion — Real data-deletion request flow replacing the stale
// public/data-deletion.html mailto form. Submits to
// POST /api/legal/data-deletion-request, which records the request in the
// deletion_requests Postgres table.
//
// What deletion can and cannot do mirrors the Privacy Policy (Section 9):
// off-chain rows are deleted / cryptographically erased; on-chain data is
// permanent and unaffected. Wallet access is unaffected too: Enoki supplies
// the zkLogin salt at every sign-in, so no row we delete derives an address.

import { useEffect, useState } from 'react';
import { buttonClass } from '@/components/njangi/Button';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { getLocale, setLocale } from '../../lib/i18n';
import { isLegalLocale, type LegalLocale } from '../../lib/legal-acceptance';
import { LegalFooter } from '../../components/LegalFooter';
import { Seo } from '../../components/Seo';
import { breadcrumbs } from '../../lib/structured-data';

const SUI_ADDRESS_RE = /^0x[a-fA-F0-9]{1,64}$/;

const STRINGS: Record<LegalLocale, Record<string, string>> = {
  en: {
    home: 'Home',
    title: 'Data Deletion Request',
    intro:
      'Use this form to ask us to delete the personal data we hold about you off-chain (OAuth identifiers, email, sign-in sessions, WhatsApp routing data, join requests, preferences). We verify each request before acting on it and respond within the legally required time.',
    chainTitle: 'What deletion cannot do',
    chainBody:
      'Data on the public Sui blockchain — your wallet address, circle membership, and transaction history — is permanent and cannot be deleted by us or anyone else. Deletion severs the link between that address and the identity data we hold. Records we must keep by law (e.g. billing and legal-acceptance records) are retained.',
    walletTitle: 'Your wallet keeps working',
    walletBody:
      'We do not keep the salt that determines your wallet address beyond your sign-in session: our zkLogin provider, Enoki, supplies it each time you sign in. Deleting your data therefore does not change your address or lock you out of it, and it does not move, freeze, or withdraw any funds. If you sign in again later with the same social account, you reach the same wallet.',
    emailLabel: 'Account email address',
    emailPlaceholder: 'The email of the Google / Facebook / Apple account you sign in with',
    addressLabel: 'Sui wallet address (optional)',
    addressPlaceholder: '0x…',
    detailsLabel: 'Additional details (optional)',
    detailsPlaceholder: 'Anything that helps us identify your data, or specific items to delete.',
    confirmLabel:
      'I understand that on-chain data cannot be deleted and that records you must keep by law are retained, and I want to proceed.',
    submit: 'Submit deletion request',
    submitting: 'Submitting…',
    successTitle: 'Request received',
    successBody:
      'We have recorded your deletion request. We will verify that it comes from the account holder and follow up at the email you provided.',
    alreadyPending:
      'A deletion request for this email is already pending. No new request was created — we will follow up on the existing one.',
    errorGeneric: 'Something went wrong. Please try again in a moment.',
    errorRateLimited: 'Too many requests. Please wait a moment and try again.',
    errorEmail: 'Please enter a valid email address.',
    errorAddress: 'That does not look like a valid Sui address (0x…).',
    errorConfirm: 'Please confirm you understand what deletion does before submitting.',
  },
  fr: {
    home: 'Accueil',
    title: 'Demande de suppression des données',
    intro:
      "Utilisez ce formulaire pour nous demander de supprimer les données personnelles que nous détenons hors chaîne (identifiants OAuth, courriel, sessions de connexion, données d'acheminement WhatsApp, demandes d'adhésion, préférences). Nous vérifions chaque demande avant d'agir et répondons dans le délai légal.",
    chainTitle: 'Ce que la suppression ne peut pas faire',
    chainBody:
      "Les données sur la blockchain publique Sui — votre adresse, votre appartenance aux cercles et votre historique de transactions — sont permanentes et ne peuvent être supprimées par personne. La suppression rompt le lien entre cette adresse et les données d'identité que nous détenons. Les registres que la loi nous impose de conserver (facturation, acceptations juridiques) sont conservés.",
    walletTitle: 'Votre portefeuille continue de fonctionner',
    walletBody:
      "Nous ne conservons pas, au-delà de votre session de connexion, le sel qui détermine l'adresse de votre portefeuille : notre prestataire zkLogin, Enoki, le fournit à chaque connexion. La suppression de vos données ne modifie donc pas votre adresse, ne vous en bloque pas l'accès, et ne déplace, ne gèle ni ne retire aucun fonds. Si vous vous reconnectez plus tard avec le même compte social, vous retrouvez le même portefeuille.",
    emailLabel: 'Adresse courriel du compte',
    emailPlaceholder: 'Le courriel du compte Google / Facebook / Apple utilisé pour vous connecter',
    addressLabel: 'Adresse de portefeuille Sui (facultatif)',
    addressPlaceholder: '0x…',
    detailsLabel: 'Précisions (facultatif)',
    detailsPlaceholder: 'Tout élément qui nous aide à identifier vos données, ou les éléments précis à supprimer.',
    confirmLabel:
      "Je comprends que les données sur la chaîne ne peuvent pas être supprimées et que les registres que vous devez conserver en vertu de la loi sont maintenus, et je souhaite continuer.",
    submit: 'Envoyer la demande de suppression',
    submitting: 'Envoi…',
    successTitle: 'Demande reçue',
    successBody:
      "Votre demande de suppression a été enregistrée. Nous vérifierons qu'elle provient du titulaire du compte et vous répondrons à l'adresse indiquée.",
    alreadyPending:
      'Une demande de suppression pour ce courriel est déjà en cours. Aucune nouvelle demande créée — nous donnerons suite à la demande existante.',
    errorGeneric: "Une erreur s'est produite. Veuillez réessayer dans un instant.",
    errorRateLimited: 'Trop de requêtes. Veuillez patienter un instant puis réessayer.',
    errorEmail: 'Veuillez saisir une adresse courriel valide.',
    errorAddress: "Cette adresse ne ressemble pas à une adresse Sui valide (0x…).",
    errorConfirm: 'Veuillez confirmer que vous comprenez les effets de la suppression avant d’envoyer.',
  },
};

type SubmitState =
  | { kind: 'idle' }
  | { kind: 'submitting' }
  | { kind: 'success'; alreadyPending: boolean }
  | { kind: 'error'; message: string };

export default function DataDeletionPage() {
  const router = useRouter();
  const [lang, setLang] = useState<LegalLocale>('en');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [details, setDetails] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [state, setState] = useState<SubmitState>({ kind: 'idle' });

  useEffect(() => {
    if (!router.isReady) return;
    const queryLang = router.query.lang;
    if (isLegalLocale(queryLang)) {
      setLang(queryLang);
      return;
    }
    const appLocale = getLocale();
    if (isLegalLocale(appLocale)) {
      setLang(appLocale);
    }
  }, [router.isReady, router.query.lang]);

  const t = STRINGS[lang];

  const switchLang = (next: LegalLocale) => {
    setLang(next);
    setLocale(next);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (state.kind === 'submitting') return;

    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setState({ kind: 'error', message: t.errorEmail });
      return;
    }
    const trimmedAddress = address.trim();
    if (trimmedAddress && !SUI_ADDRESS_RE.test(trimmedAddress)) {
      setState({ kind: 'error', message: t.errorAddress });
      return;
    }
    if (!confirmed) {
      setState({ kind: 'error', message: t.errorConfirm });
      return;
    }

    setState({ kind: 'submitting' });
    try {
      const response = await fetch('/api/legal/data-deletion-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: trimmedEmail,
          userAddress: trimmedAddress || undefined,
          details: details.trim() || undefined,
          locale: lang,
          website: honeypot || undefined,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        success?: boolean;
        alreadyPending?: boolean;
      } | null;

      if (response.status === 429) {
        setState({ kind: 'error', message: t.errorRateLimited });
        return;
      }
      if (!response.ok || !payload?.success) {
        setState({ kind: 'error', message: t.errorGeneric });
        return;
      }
      setState({ kind: 'success', alreadyPending: Boolean(payload.alreadyPending) });
    } catch {
      setState({ kind: 'error', message: t.errorGeneric });
    }
  };

  const inputClass =
    'w-full rounded-xl border border-night-line bg-night-raised px-3.5 py-3 text-[17px] text-mist placeholder:text-mist-3 focus:border-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold';

  return (
    <>
      <Seo
        title="Data Deletion Request"
        description="Request deletion of the personal data Njangi On-Chain holds about you off-chain. On-chain data is permanent and cannot be deleted."
        path="/legal/data-deletion"
        image={{ url: '/og/legal.png', alt: 'Njangi On-Chain — terms, privacy, and risk disclosure' }}
        jsonLd={[
          breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Data Deletion Request' }]),
        ]}
      />

      <div className={`min-h-screen bg-night text-[17px] text-mist-2`}>
        <header className="border-b border-night-line">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8">
            <nav className="flex items-center gap-4 text-base">
              <Link href="/" className="inline-flex min-h-[44px] items-center font-semibold text-mist hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold">
                {t.home}
              </Link>
              <span className="inline-flex min-h-[44px] items-center rounded-full bg-white/10 px-4 font-semibold text-mist">
                {t.title}
              </span>
            </nav>
            <div
              className="inline-flex overflow-hidden rounded-full border border-white/25 text-[15px] font-semibold"
              role="group"
              aria-label="Language"
            >
              {(['en', 'fr'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => switchLang(code)}
                  aria-pressed={lang === code}
                  className={
                    lang === code
                      ? 'min-h-[44px] min-w-[48px] bg-mist px-3 text-night focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold'
                      : 'min-h-[44px] min-w-[48px] px-3 text-mist-2 hover:text-mist focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold'
                  }
                >
                  {code.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-3xl px-5 py-10 sm:px-8 sm:py-14" lang={lang}>
          <h1 className="font-display text-[clamp(1.875rem,1.5rem+1.9vw,2.75rem)] font-bold leading-[1.08] tracking-tight text-mist">{t.title}</h1>
          <p className="mt-4 max-w-prose text-[17px] leading-relaxed">{t.intro}</p>

          <div className="mt-10 border-t border-night-line pt-8">
            <h2 className="text-[21px] font-semibold leading-tight tracking-tight text-mist">{t.chainTitle}</h2>
            <p className="mt-2 text-base leading-relaxed text-mist-2">{t.chainBody}</p>
          </div>

          <div className="mt-10 border-t border-night-line pt-8">
            <h2 className="text-[21px] font-semibold leading-tight tracking-tight text-mist">{t.walletTitle}</h2>
            <p className="mt-2 text-base leading-relaxed text-mist-2">{t.walletBody}</p>
          </div>

          {state.kind === 'success' ? (
            <div
              role="status"
              className="mt-8 rounded-2xl bg-leaf-50 p-6 text-leaf-800"
            >
              <h2 className="text-base font-semibold">{t.successTitle}</h2>
              <p className="mt-2 text-base leading-relaxed">
                {state.alreadyPending ? t.alreadyPending : t.successBody}
              </p>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="mt-8 rounded-2xl bg-night-tile p-5 sm:p-7"
              noValidate
            >
              <div className="grid gap-5">
                <div>
                  <label htmlFor="deletion-email" className="mb-1.5 block text-base font-semibold text-mist">
                    {t.emailLabel}
                  </label>
                  <input
                    id="deletion-email"
                    type="email"
                    required
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={t.emailPlaceholder}
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="deletion-address" className="mb-1.5 block text-base font-semibold text-mist">
                    {t.addressLabel}
                  </label>
                  <input
                    id="deletion-address"
                    type="text"
                    maxLength={66}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder={t.addressPlaceholder}
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="deletion-details" className="mb-1.5 block text-base font-semibold text-mist">
                    {t.detailsLabel}
                  </label>
                  <textarea
                    id="deletion-details"
                    rows={4}
                    maxLength={1000}
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                    placeholder={t.detailsPlaceholder}
                    className={`${inputClass} resize-y`}
                  />
                </div>

                {/* Honeypot — hidden from real users; bots fill it. */}
                <div className="hidden" aria-hidden="true">
                  <label htmlFor="deletion-website">Website</label>
                  <input
                    id="deletion-website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={honeypot}
                    onChange={(e) => setHoneypot(e.target.value)}
                  />
                </div>

                <label className="flex items-start gap-3 text-base leading-relaxed">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                    className="mt-1 h-5 w-5 shrink-0 rounded accent-gold"
                  />
                  <span>{t.confirmLabel}</span>
                </label>

                {state.kind === 'error' && (
                  <p role="alert" className="rounded-2xl bg-camwood-50 px-4 py-3 text-base text-camwood-800">
                    {state.message}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={state.kind === 'submitting'}
                  className={buttonClass({ tone: 'gold', onNight: true })}
                >
                  {state.kind === 'submitting' ? t.submitting : t.submit}
                </button>
              </div>
            </form>
          )}

          <div className="mt-12 border-t border-night-line pt-6">
            <LegalFooter tone="dark" />
          </div>
        </main>
      </div>
    </>
  );
}
