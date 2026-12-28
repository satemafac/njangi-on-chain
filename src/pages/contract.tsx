// /contract — lets a member check that this site is using the contract
// Njangi approved.
//
// Three things on one page:
//   1. the approved contract (address, version, date), from
//      src/config/approved-contracts.json;
//   2. whether THIS deployment calls it (the package id the build inlined,
//      judged by src/lib/contract-status.ts);
//   3. whether the network agrees (the server reads the lineage's upgrade
//      key, /api/contract-status).
// It also links to SuiVision, a public explorer Njangi does not run, because
// a page that only vouches for itself proves little.
//
// The page is bilingual (EN/FR) with page-local strings, like
// /legal/data-deletion. A failed chain read shows "could not check": it is
// never shown as a pass.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { getLocale, setLocale } from '../lib/i18n';
import { isLegalLocale, type LegalLocale } from '../lib/legal-acceptance';
import { SUPPORT_EMAIL, SUPPORT_MAILTO } from '../lib/constants';
import { copyToClipboard } from '../lib/copy-to-clipboard';
import {
  contractExplorerUrl,
  getSiteContractStatus,
  shortenId,
  type SiteContractStatus,
} from '../lib/contract-status';
import type { ChainCheck } from '../lib/contract-chain-check';
import { LegalFooter } from '../components/LegalFooter';
import { Seo } from '../components/Seo';
import { breadcrumbs } from '../lib/structured-data';

/** 'loading' until the browser has asked /api/contract-status. */
export type ChainView = ChainCheck['status'] | 'loading';

export const CONTRACT_PAGE_STRINGS: Record<LegalLocale, Record<string, string>> = {
  en: {
    home: 'Home',
    title: 'Check the contract',
    intro:
      'Njangi On-Chain runs on a public program on the Sui network, called a contract. Every contribution and every payout goes through it. This page shows which contract Njangi has approved, and checks that this site is using it.',
    testnetNote: 'This site runs on the Sui test network for now. Test coins have no value.',
    statusTitle: 'Status right now',
    siteOk: 'This site uses the approved contract.',
    siteBehind:
      'This site uses version {current}. Version {latest} is approved too, and this site will move to it shortly.',
    siteBad:
      'Stop. This site is NOT using an approved contract. Do not contribute, deposit or sign anything here. Tell us at {email}.',
    siteUnset: 'This copy of the site has no contract set. It is a test build, not the real site.',
    chainLoading: 'Checking the network…',
    chainOk: 'The newest contract on the network is the approved one.',
    chainBad:
      'The network shows a contract change that Njangi has not approved. Do not contribute, deposit or sign anything until this line is green again. Tell us at {email}.',
    chainUnknown: 'We could not reach the network to check just now. Reload this page in a minute.',
    addressLabel: 'Approved contract address',
    siteAddressLabel: 'Contract this site uses',
    versionLabel: 'Version',
    publishedLabel: 'Published',
    networkLabel: 'Network',
    copy: 'Copy address',
    copied: 'Copied',
    viewExplorer: 'Open on SuiVision',
    viewPublish: 'See the publish transaction',
    selfTitle: 'Check it yourself',
    selfIntro:
      'You do not have to take this page’s word for it. SuiVision is a public explorer of the Sui network. Njangi does not run it.',
    self1: 'Open the contract on SuiVision with the button above.',
    self2: 'Compare the address there with the address on this page. Every character must match.',
    self3: 'Open the publish transaction to see when this version was published, and by which address.',
    changeTitle: 'What happens when the contract changes',
    change1:
      'A contract on Sui cannot be edited. A change is always a new version with a new address. Earlier versions stay on the network.',
    change2: 'Only the holder of Njangi’s upgrade key can publish a new version of this contract.',
    change3: 'Publishing a new version does not, by itself, move anyone’s money. Circles stay where they are on the network.',
    change4:
      'Before this site uses a new version, we add it to the list on this page. The next time you sign in, we ask you to confirm before you continue.',
    change5:
      'An automatic check compares the network with this list every few minutes and alerts us if a version appears that we did not approve.',
    upgradeKeyLabel: 'Upgrade key',
    holderLabel: 'Held by',
    historyTitle: 'Every approved version',
    historyVersion: 'Version',
    historyDate: 'Published',
    historyWhat: 'What changed',
    historyAddress: 'Address',
    tagSite: 'This site',
    tagNewest: 'Newest',
    noContract: 'No contract is approved for this network yet.',
  },
  fr: {
    home: 'Accueil',
    title: 'Vérifier le contrat',
    intro:
      'Njangi On-Chain fonctionne grâce à un programme public sur le réseau Sui, appelé contrat. Chaque contribution et chaque versement passe par lui. Cette page indique quel contrat Njangi a approuvé et vérifie que ce site l’utilise.',
    testnetNote: 'Ce site fonctionne pour l’instant sur le réseau de test de Sui. Les jetons de test n’ont aucune valeur.',
    statusTitle: 'État actuel',
    siteOk: 'Ce site utilise le contrat approuvé.',
    siteBehind:
      'Ce site utilise la version {current}. La version {latest} est approuvée elle aussi, et ce site y passera sous peu.',
    siteBad:
      'Arrêtez. Ce site n’utilise PAS un contrat approuvé. Ne contribuez pas, ne déposez rien et ne signez rien ici. Prévenez-nous à {email}.',
    siteUnset: 'Cette copie du site n’a aucun contrat configuré. C’est une version de test, pas le vrai site.',
    chainLoading: 'Vérification du réseau…',
    chainOk: 'Le contrat le plus récent sur le réseau est bien le contrat approuvé.',
    chainBad:
      'Le réseau montre un changement de contrat que Njangi n’a pas approuvé. Ne contribuez pas, ne déposez rien et ne signez rien tant que cette ligne n’est pas redevenue verte. Prévenez-nous à {email}.',
    chainUnknown: 'Nous n’avons pas pu joindre le réseau pour vérifier. Rechargez cette page dans une minute.',
    addressLabel: 'Adresse du contrat approuvé',
    siteAddressLabel: 'Contrat utilisé par ce site',
    versionLabel: 'Version',
    publishedLabel: 'Publié le',
    networkLabel: 'Réseau',
    copy: 'Copier l’adresse',
    copied: 'Copié',
    viewExplorer: 'Ouvrir sur SuiVision',
    viewPublish: 'Voir la transaction de publication',
    selfTitle: 'Vérifiez vous-même',
    selfIntro:
      'Vous n’avez pas à croire cette page sur parole. SuiVision est un explorateur public du réseau Sui. Njangi ne le gère pas.',
    self1: 'Ouvrez le contrat sur SuiVision avec le bouton ci-dessus.',
    self2: 'Comparez l’adresse affichée là-bas avec celle de cette page. Chaque caractère doit correspondre.',
    self3: 'Ouvrez la transaction de publication pour voir quand cette version a été publiée, et par quelle adresse.',
    changeTitle: 'Ce qui se passe quand le contrat change',
    change1:
      'Un contrat sur Sui ne peut pas être modifié. Un changement est toujours une nouvelle version, avec une nouvelle adresse. Les versions précédentes restent sur le réseau.',
    change2: 'Seul le détenteur de la clé de mise à jour de Njangi peut publier une nouvelle version de ce contrat.',
    change3:
      'La publication d’une nouvelle version ne déplace, à elle seule, l’argent de personne. Les cercles restent où ils sont sur le réseau.',
    change4:
      'Avant que ce site n’utilise une nouvelle version, nous l’ajoutons à la liste de cette page. À votre prochaine connexion, nous vous demandons de confirmer avant de continuer.',
    change5:
      'Un contrôle automatique compare le réseau à cette liste toutes les quelques minutes et nous alerte si une version apparaît sans notre approbation.',
    upgradeKeyLabel: 'Clé de mise à jour',
    holderLabel: 'Détenue par',
    historyTitle: 'Toutes les versions approuvées',
    historyVersion: 'Version',
    historyDate: 'Publiée le',
    historyWhat: 'Ce qui a changé',
    historyAddress: 'Adresse',
    tagSite: 'Ce site',
    tagNewest: 'La plus récente',
    noContract: 'Aucun contrat n’est encore approuvé pour ce réseau.',
  },
};

function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? `{${name}}`));
}

export function formatContractDate(iso: string, lang: LegalLocale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

type Tone = 'good' | 'bad' | 'wait';

const TONE_CLASS: Record<Tone, string> = {
  good: 'bg-leaf-50 text-leaf-800',
  bad: 'bg-camwood-50 text-camwood-800',
  wait: 'bg-amber-50 text-amber-900',
};

const TONE_MARK: Record<Tone, string> = { good: '✓', bad: '✕', wait: '…' };

function StatusLine({ tone, testId, children }: { tone: Tone; testId: string; children: React.ReactNode }) {
  return (
    <p
      data-testid={testId}
      data-tone={tone}
      className={`flex items-start gap-3 rounded-2xl px-4 py-3.5 text-base font-semibold leading-relaxed ${TONE_CLASS[tone]}`}
    >
      <span aria-hidden="true" className="mt-px shrink-0 text-base leading-none">
        {TONE_MARK[tone]}
      </span>
      <span>{children}</span>
    </p>
  );
}

const linkClass =
  'font-semibold text-gold underline underline-offset-4 hover:text-[#f0bd5e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold';

export interface ContractCheckViewProps {
  site: SiteContractStatus;
  chain: ChainView;
  lang: LegalLocale;
  copied?: boolean;
  onCopy?: () => void;
}

/** The page body, as a pure function of the status: the tests render it directly. */
export function ContractCheckView({ site, chain, lang, copied = false, onCopy }: ContractCheckViewProps) {
  const t = CONTRACT_PAGE_STRINGS[lang];
  const { network, latest, current } = site;

  const siteTone: Tone = site.state === 'approved' ? 'good' : site.state === 'unapproved' ? 'bad' : 'wait';
  const siteText =
    site.state === 'approved'
      ? t.siteOk
      : site.state === 'behind'
        ? fill(t.siteBehind, { current: current?.version ?? '?', latest: latest?.version ?? '?' })
        : site.state === 'unapproved'
          ? fill(t.siteBad, { email: SUPPORT_EMAIL })
          : t.siteUnset;

  const chainTone: Tone = chain === 'match' ? 'good' : chain === 'mismatch' ? 'bad' : 'wait';
  const chainText =
    chain === 'match'
      ? t.chainOk
      : chain === 'mismatch'
        ? fill(t.chainBad, { email: SUPPORT_EMAIL })
        : chain === 'loading'
          ? t.chainLoading
          : t.chainUnknown;

  return (
    <>
      <h1 className="font-display text-[clamp(1.875rem,1.5rem+1.9vw,2.75rem)] font-bold leading-[1.08] tracking-tight text-mist">{t.title}</h1>
      <p className="mt-4 max-w-prose text-[17px] leading-relaxed">{t.intro}</p>
      {network === 'testnet' ? <p className="mt-2 text-base leading-relaxed text-mist-2">{t.testnetNote}</p> : null}

      <section aria-labelledby="contract-status-title" className="mt-8 rounded-2xl bg-night-tile p-5 sm:p-7">
        <h2 id="contract-status-title" className="text-[21px] font-semibold leading-tight tracking-tight text-mist">
          {t.statusTitle}
        </h2>
        <div className="mt-3 space-y-2" role="status">
          <StatusLine tone={siteTone} testId="contract-site-status">
            {siteText}
          </StatusLine>
          <StatusLine tone={chainTone} testId="contract-chain-status">
            {chainText}
          </StatusLine>
        </div>

        {site.state === 'unapproved' || chain === 'mismatch' ? (
          <p className="mt-3 text-base">
            <a href={SUPPORT_MAILTO} className={linkClass}>
              {SUPPORT_EMAIL}
            </a>
          </p>
        ) : null}

        {latest ? (
          <dl className="mt-5 space-y-4 text-base">
            <div>
              <dt className="text-[15px] text-mist-2">{t.addressLabel}</dt>
              <dd data-testid="contract-approved-address" className="mt-1 break-all font-mono text-base leading-relaxed text-mist">
                {latest.packageId}
              </dd>
              <dd className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                {onCopy ? (
                  <button type="button" onClick={onCopy} className={linkClass}>
                    {copied ? t.copied : t.copy}
                  </button>
                ) : null}
                <a
                  href={contractExplorerUrl(network, 'package', latest.packageId)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={linkClass}
                >
                  {t.viewExplorer}
                </a>
                <a
                  href={contractExplorerUrl(network, 'txblock', latest.digest)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={linkClass}
                >
                  {t.viewPublish}
                </a>
              </dd>
            </div>
            {site.state !== 'approved' && site.packageId ? (
              <div>
                <dt className="text-[15px] text-mist-2">{t.siteAddressLabel}</dt>
                <dd data-testid="contract-site-address" className="mt-1 break-all font-mono text-base leading-relaxed text-mist">
                  {site.packageId}
                </dd>
              </div>
            ) : null}
            <div className="grid grid-cols-3 gap-3">
              <div>
                <dt className="text-[15px] text-mist-2">{t.versionLabel}</dt>
                <dd className="mt-1 font-semibold text-mist">{latest.version}</dd>
              </div>
              <div>
                <dt className="text-[15px] text-mist-2">{t.publishedLabel}</dt>
                <dd className="mt-1 font-semibold text-mist">{formatContractDate(latest.publishedAt, lang)}</dd>
              </div>
              <div>
                <dt className="text-[15px] text-mist-2">{t.networkLabel}</dt>
                <dd className="mt-1 font-semibold text-mist">Sui {network}</dd>
              </div>
            </div>
          </dl>
        ) : (
          <p className="mt-4 text-base text-mist-2">{t.noContract}</p>
        )}
      </section>

      {latest ? (
        <>
          <section aria-labelledby="contract-self-title" className="mt-10 border-t border-night-line pt-8">
            <h2 id="contract-self-title" className="text-[21px] font-semibold leading-tight tracking-tight text-mist">
              {t.selfTitle}
            </h2>
            <p className="mt-2 text-base leading-relaxed text-mist-2">{t.selfIntro}</p>
            <ol className="mt-2 list-decimal space-y-1 ps-5 text-base leading-relaxed text-mist-2">
              <li>{t.self1}</li>
              <li>{t.self2}</li>
              <li>{t.self3}</li>
            </ol>
          </section>

          <section aria-labelledby="contract-change-title" className="mt-10 border-t border-night-line pt-8">
            <h2 id="contract-change-title" className="text-[21px] font-semibold leading-tight tracking-tight text-mist">
              {t.changeTitle}
            </h2>
            <ul className="mt-2 list-disc space-y-1 ps-5 text-base leading-relaxed text-mist-2">
              <li>{t.change1}</li>
              <li>{t.change2}</li>
              <li>{t.change3}</li>
              <li>{t.change4}</li>
              <li>{t.change5}</li>
            </ul>
            {site.upgradeCap && site.upgradeAuthority ? (
              <dl className="mt-3 space-y-2 text-base">
                <div>
                  <dt className="text-[15px] text-mist-2">{t.upgradeKeyLabel}</dt>
                  <dd className="mt-1">
                    <a
                      href={contractExplorerUrl(network, 'object', site.upgradeCap)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={site.upgradeCap}
                      className={`font-mono text-[15px] ${linkClass}`}
                    >
                      {shortenId(site.upgradeCap)}
                    </a>
                  </dd>
                </div>
                <div>
                  <dt className="text-[15px] text-mist-2">{t.holderLabel}</dt>
                  <dd className="mt-1">
                    <a
                      href={contractExplorerUrl(network, 'account', site.upgradeAuthority)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={site.upgradeAuthority}
                      className={`font-mono text-[15px] ${linkClass}`}
                    >
                      {shortenId(site.upgradeAuthority)}
                    </a>
                  </dd>
                </div>
              </dl>
            ) : null}
          </section>

          <section aria-labelledby="contract-history-title" className="mt-10 border-t border-night-line pt-8">
            <h2 id="contract-history-title" className="text-[21px] font-semibold leading-tight tracking-tight text-mist">
              {t.historyTitle}
            </h2>
            {/* A list, not a table: nothing to scroll sideways on a phone. */}
            <ol className="mt-3 divide-y divide-night-line border-b border-night-line">
              {[...site.versions].reverse().map((entry) => (
                <li key={entry.version} className="py-4">
                  <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-semibold text-mist">
                      <span className="font-normal text-mist-2">{t.historyVersion}</span> {entry.version}
                    </span>
                    {entry.version === latest.version ? (
                      <span className="whitespace-nowrap rounded-full bg-white/10 px-2.5 py-0.5 text-sm font-semibold text-mist">
                        {t.tagNewest}
                      </span>
                    ) : null}
                    {current && entry.version === current.version && current.version !== latest.version ? (
                      <span className="whitespace-nowrap rounded-full bg-white/10 px-2.5 py-0.5 text-sm font-semibold text-mist">
                        {t.tagSite}
                      </span>
                    ) : null}
                    <span className="ms-auto whitespace-nowrap text-[15px] text-mist-2">
                      {formatContractDate(entry.publishedAt, lang)}
                    </span>
                  </p>
                  <p className="mt-1.5 max-w-prose text-base leading-relaxed text-mist-2">{entry.summary[lang]}</p>
                  <a
                    href={contractExplorerUrl(network, 'package', entry.packageId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={entry.packageId}
                    aria-label={`${t.historyAddress}: ${entry.packageId}`}
                    className={`mt-1 inline-flex min-h-[44px] items-center font-mono text-[15px] ${linkClass}`}
                  >
                    {shortenId(entry.packageId)}
                  </a>
                </li>
              ))}
            </ol>
          </section>
        </>
      ) : null}
    </>
  );
}

export default function ContractCheckPage() {
  const router = useRouter();
  const [lang, setLang] = useState<LegalLocale>('en');
  const [chain, setChain] = useState<ChainView>('loading');
  const [copied, setCopied] = useState(false);
  const site = getSiteContractStatus();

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

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/api/contract-status');
        const body = response.ok ? ((await response.json()) as { chain?: { status?: string } }) : null;
        const status = body?.chain?.status;
        if (cancelled) return;
        // Anything but a clear answer is "could not check", never a pass.
        setChain(status === 'match' || status === 'mismatch' ? status : 'unavailable');
      } catch {
        if (!cancelled) setChain('unavailable');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const t = CONTRACT_PAGE_STRINGS[lang];

  const switchLang = (next: LegalLocale) => {
    setLang(next);
    setLocale(next);
  };

  const handleCopy = async () => {
    if (!site.latest) return;
    const outcome = await copyToClipboard(site.latest.packageId);
    if (outcome !== 'failed') {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <>
      <Seo
        title="Check the contract"
        description="See which Sui contract Njangi On-Chain has approved, check that this site is using it, and verify the address yourself on a public explorer."
        path="/contract"
        image={{ url: '/og/legal.png', alt: 'Njangi On-Chain — terms, privacy, and risk disclosure' }}
        jsonLd={[breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Check the contract' }])]}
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
          <ContractCheckView site={site} chain={chain} lang={lang} copied={copied} onCopy={handleCopy} />

          <div className="mt-12 border-t border-night-line pt-6">
            <LegalFooter tone="dark" />
          </div>
        </main>
      </div>
    </>
  );
}
