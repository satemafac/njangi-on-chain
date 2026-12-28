import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, Check, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { LoginButton } from '../components/LoginButton';
import { useTranslation } from '../hooks/useTranslation';
import { isNetworkSwitchEnabled } from '../config/feature-flags';
import { getCurrentNetwork, getNetworkConfig, setCurrentNetwork } from '../services/network-config';
import { SUPPORT_MAILTO } from '../lib/constants';
import {
  clearPostLoginDestination,
  rememberPostLoginDestination,
} from '../lib/post-login-redirect';
import { webApplication, website } from '../lib/structured-data';
import { Seo } from '../components/Seo';
import { WovenBand, buttonClass } from '../components/njangi';
import LandingHeader from '../components/landing/LandingHeader';
import HeroStage from '../components/landing/HeroStage';
import CircleExample from '../components/landing/CircleExample';
import NamesLight from '../components/landing/NamesLight';
import { CIRCLE_NAMES } from '../components/landing/globe-circles';
import SiteFooter from '../components/landing/SiteFooter';
import { sansFont, serifFont } from '../components/landing/fonts';
import {
  ChevronLink,
  FaqList,
  bandClass,
  focusRing,
  goldButtonClass,
  quietButtonClass,
  sectionBodyClass,
  sectionTitleClass,
} from '../components/landing/ui';

declare global {
  interface Window {
    CURRENT_NETWORK_CONFIG?: {
      rpcUrl: string;
      packageId: string;
      usdcAddress: string;
      networkName: string;
      enoki: {
        apiKey: string | undefined;
        baseUrl: string;
        graphqlUrl: string;
      };
    };
  }
}

// What changes when a circle moves off the notebook, and what does not. The
// tradition is the incumbent and it works: this names only the two things
// that break it, one person holding the cash and one person holding the
// record. The escrow line is legally reviewed wording (see
// src/__tests__/copy/landing-self-custody-leftovers.test.ts).
const COMPARISON_CARDS = [
  {
    title: 'A notebook and a treasurer',
    highlight: false,
    items: [
      'One person holds the cash for the whole circle',
      'The record is one notebook, or one chat thread',
      'A dispute comes down to memory and seniority',
    ],
  },
  {
    title: 'Njangi On-Chain',
    highlight: true,
    items: [
      "Contributions held by the circle's escrow contract until the member whose turn it is collects them",
      'The order of turns and every payment on a record each member can check',
      'Family at home and abroad in the same circle',
    ],
  },
];

// FAQ copy is resolved via i18n (EN/FR) at render time; ids drive accordion state.
const FAQ_ITEMS = [
  { id: 'what-is-njangi', questionKey: 'landing.faq.q1', answerKey: 'landing.faq.a1' },
  { id: 'why-onchain', questionKey: 'landing.faq.q2', answerKey: 'landing.faq.a2' },
  { id: 'do-i-need-crypto', questionKey: 'landing.faq.q3', answerKey: 'landing.faq.a3' },
  { id: 'network-switching', questionKey: 'landing.faq.q4', answerKey: 'landing.faq.a4' },
];

export default function Home() {
  const router = useRouter();
  const { account } = useAuth();
  const { t } = useTranslation();

  const [isAuthDialogOpen, setIsAuthDialogOpen] = useState(false);
  const [openFaqItems, setOpenFaqItems] = useState<Record<string, boolean>>({});

  const [signupEmail, setSignupEmail] = useState('');
  const [isSignupLoading, setIsSignupLoading] = useState(false);
  const [signupMessage, setSignupMessage] = useState('');
  const [showSignupSuccess, setShowSignupSuccess] = useState(false);

  const NETWORK_CONFIG = useMemo(() => {
    const testnet = getNetworkConfig('testnet');
    const mainnet = getNetworkConfig('mainnet');

    return {
      testnet: {
        rpcUrl: testnet.rpcUrl,
        packageId: testnet.packageId,
        usdcAddress: testnet.coinTypes.USDC,
        networkName: 'Testnet',
        enoki: {
          // The Enoki private key is server-only (used solely by
          // /api/zkLogin). The browser config carries an empty key so it is
          // never inlined into the client bundle.
          apiKey: '',
          baseUrl: 'https://api.enoki.mystenlabs.com/v1',
          graphqlUrl: testnet.graphqlUrl,
        },
      },
      mainnet: {
        rpcUrl: mainnet.rpcUrl,
        packageId: mainnet.packageId,
        usdcAddress: mainnet.coinTypes.USDC,
        networkName: 'Mainnet',
        enoki: {
          // Server-only key — see the testnet note; never exposed client-side.
          apiKey: '',
          baseUrl: 'https://api.enoki.mystenlabs.com/v1',
          graphqlUrl: mainnet.graphqlUrl,
        },
      },
    };
  }, []);

  const [network, setNetwork] = useState<'testnet' | 'mainnet'>('testnet');
  const [isNetworkSwitchModalOpen, setIsNetworkSwitchModalOpen] = useState(false);
  const [pendingNetwork, setPendingNetwork] = useState<'testnet' | 'mainnet' | null>(null);

  const toggleFaqItem = (id: string) => {
    setOpenFaqItems((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const switchNetwork = useCallback((newNetwork: 'testnet' | 'mainnet') => {
    // Not offered while NEXT_PUBLIC_NETWORK_SWITCH_ENABLED is off (LandingHeader
    // hides the control); refuse before the confirmation opens.
    if (!isNetworkSwitchEnabled()) {
      console.warn(`Network switch to ${newNetwork} refused: NEXT_PUBLIC_NETWORK_SWITCH_ENABLED is off.`);
      return;
    }
    setPendingNetwork(newNetwork);
    setIsNetworkSwitchModalOpen(true);
  }, []);

  const confirmNetworkSwitch = useCallback(() => {
    if (!pendingNetwork) return;

    const config = NETWORK_CONFIG[pendingNetwork];

    setNetwork(pendingNetwork);

    if (typeof window !== 'undefined') {
      localStorage.setItem('sui-network', pendingNetwork);
    }

    setCurrentNetwork(pendingNetwork);

    if (typeof window !== 'undefined') {
      window.CURRENT_NETWORK_CONFIG = config;
    }

    if (typeof window !== 'undefined') {
      const zkLoginKeys = Object.keys(localStorage).filter(
        (key) => key.includes('zklogin') || key.includes('enoki')
      );
      zkLoginKeys.forEach((key) => localStorage.removeItem(key));
    }

    setIsNetworkSwitchModalOpen(false);
    setPendingNetwork(null);

    setTimeout(() => {
      window.location.reload();
    }, 500);
  }, [NETWORK_CONFIG, pendingNetwork]);

  const cancelNetworkSwitch = useCallback(() => {
    setIsNetworkSwitchModalOpen(false);
    setPendingNetwork(null);
  }, []);

  const handleMainnetSignup = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!signupEmail.trim()) {
      setSignupMessage('Please enter your email address');
      return;
    }

    setIsSignupLoading(true);
    setSignupMessage('');

    try {
      // No address in the body: the server takes it from the sign-in
      // session cookie, which a same-origin fetch sends by default.
      const response = await fetch('/api/mainnet-signup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: signupEmail.trim(),
          signupSource: 'homepage',
        }),
      });

      const data = await response.json();

      if (data.success) {
        setSignupMessage(data.message || 'Successfully signed up.');
        setShowSignupSuccess(true);
        setSignupEmail('');

        setTimeout(() => {
          setShowSignupSuccess(false);
          setSignupMessage('');
        }, 5000);
      } else {
        setSignupMessage(data.message || 'Failed to sign up. Please try again.');
      }
    } catch (error) {
      console.error('Error signing up for mainnet:', error);
      setSignupMessage('Network error. Please try again.');
    } finally {
      setIsSignupLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      // While NEXT_PUBLIC_NETWORK_SWITCH_ENABLED is off the deployment's
      // NEXT_PUBLIC_SUI_NETWORK is the only network: a stored 'sui-network' is
      // ignored (product rule) and left in place for when the flag is on.
      if (!isNetworkSwitchEnabled()) {
        const configured = getCurrentNetwork();
        setNetwork(configured);
        window.CURRENT_NETWORK_CONFIG = NETWORK_CONFIG[configured];
        return;
      }

      const savedNetwork = localStorage.getItem('sui-network') as
        | 'testnet'
        | 'mainnet'
        | null;

      if (savedNetwork && savedNetwork !== network && NETWORK_CONFIG[savedNetwork]) {
        const config = NETWORK_CONFIG[savedNetwork];
        setNetwork(savedNetwork);
        setCurrentNetwork(savedNetwork);
        window.CURRENT_NETWORK_CONFIG = config;
        console.log(`Loaded network preference: ${savedNetwork}`);
      } else {
        setCurrentNetwork(network);
        window.CURRENT_NETWORK_CONFIG = NETWORK_CONFIG[network];
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.CURRENT_NETWORK_CONFIG = NETWORK_CONFIG[network];
    }
  }, [NETWORK_CONFIG, network]);

  useEffect(() => {
    const { returnUrl } = router.query;
    if (returnUrl && typeof returnUrl === 'string') {
      const decodedUrl = decodeURIComponent(returnUrl);
      if (decodedUrl.startsWith('/')) {
        localStorage.setItem('redirectAfterLogin', decodedUrl);
        console.log('Stored redirect URL:', decodedUrl);
      }
    }
  }, [router.query]);

  useEffect(() => {
    if (account) {
      const redirectUrl = localStorage.getItem('redirectAfterLogin');
      if (redirectUrl) {
        localStorage.removeItem('redirectAfterLogin');
        console.log('Redirecting to stored URL:', redirectUrl);
        router.push(redirectUrl);
      } else {
        router.push('/dashboard');
      }
    }
  }, [account, router]);

  const openSignIn = (intent: 'login' | 'start') => {
    if (intent === 'start') {
      // "Start a circle" means start a circle: the OAuth callback honours
      // this and skips the dashboard detour.
      rememberPostLoginDestination('/create-circle');
    } else {
      // A plain login lands on the dashboard: drop any "start a circle"
      // intent left by an earlier click.
      clearPostLoginDestination();
    }
    setIsAuthDialogOpen(true);
  };

  const scrollToHow = (e: React.MouseEvent<HTMLAnchorElement>) => {
    const target = document.getElementById('how');
    if (!target) return;
    e.preventDefault();
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    history.replaceState(null, '', '#how');
  };

  // The network question only makes sense where the switch is offered.
  const faqItems = FAQ_ITEMS.filter(
    (item) => item.id !== 'network-switching' || isNetworkSwitchEnabled()
  );

  // Both sheets: from the bottom edge on a phone, where a thumb reaches the
  // choices, and a centred panel from `sm` up. Same geometry as the app's Sheet.
  const sheetClass = `apple ${sansFont.variable} sheet-up fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-[28px] bg-night-tile p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-mist shadow-2xl focus:outline-none sm:inset-0 sm:m-auto sm:h-fit sm:max-h-[86dvh] sm:max-w-[30rem] sm:rounded-[28px] sm:p-8`;
  const sheetScrimClass = 'sheet-scrim fixed inset-0 z-50 bg-night/70';
  const sheetCloseClass = `absolute end-3 top-3 flex h-11 w-11 items-center justify-center rounded-full text-mist-2 transition-colors duration-200 hover:bg-white/10 hover:text-mist ${focusRing}`;
  const sheetTitleClass = 'font-display text-[26px] font-semibold leading-tight text-mist';
  const rowTitleClass = 'text-[19px] font-semibold leading-snug text-mist';
  const rowBodyClass = 'mt-2 text-[16px] leading-7 text-mist-2';

  return (
    <>
      {/* Title stays under 60 characters so Google stops truncating it, and
          leads with the brand so the site-name line has a clean signal. The
          description is deliberately concrete and names the traditions people
          actually search for — the previous one was abstract enough that Google
          discarded it and substituted its own snippet from the page's FAQ.

          The JSON-LD graph adds WebSite, which is Google's documented source
          for the site-name line above a result. With no WebSite node it falls
          back to the bare domain, which is why the SERP read
          "njangionchain.com". webApplication()'s publisher and Organization's
          logo now resolve by @id to a single square, opaque render — the old
          value pointed at njangi-on-chain-logo.png, a 2464x1536 transparent
          canvas whose mark occupies only 1054x1070, declared as 512x512. */}
      <Seo
        title="Njangi On-Chain — Rotating Savings Circles for the Diaspora"
        titleAbsolute
        description="Njangi, tontine, susu, esusu — the rotating savings circle your community already runs, now with each contribution held by the circle's escrow contract until the member whose turn it is collects it. No treasurer, no seed phrase."
        path="/"
        ogTitle="Njangi On-Chain — savings circles for the global diaspora"
        ogDescription="The rotating savings circle your community already trusts — njangi, esusu, tontine — now on a schedule, with each contribution held by the circle's escrow contract until the member whose turn it is collects it. No treasurer. No seed phrase."
        themeColor="#000000"
        jsonLd={[website(), webApplication()]}
      />

      <Head>
        {/* Not SEO: tell the browser this page is dark and paint html/body
            black, so iOS Safari tints the status bar / top safe-area to match
            instead of sampling the (globally white) body background. Scoped
            to the landing via next/head, so light app pages keep theirs. */}
        <meta name="color-scheme" content="dark" />
        <style>{`html,body{background-color:#0F0C09!important}`}</style>
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Njangi On-Chain" />
      </Head>

      <div className={`${sansFont.variable} apple relative min-h-screen overflow-x-clip bg-night text-mist`}>
        {/* Skip link — first focusable element for keyboard users */}
        <a
          href="#main"
          className="sr-only rounded-full focus:not-sr-only focus:fixed focus:start-4 focus:top-3 focus:z-[60] focus:bg-gold focus:px-4 focus:py-2 focus:text-[15px] focus:font-semibold focus:text-soot"
        >
          Skip to content
        </a>

        <Dialog.Root open={isNetworkSwitchModalOpen} onOpenChange={setIsNetworkSwitchModalOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className={sheetScrimClass} />
            <Dialog.Content className={sheetClass}>
              <div className="pe-10">
                <Dialog.Title className={sheetTitleClass}>
                  {t('landing.networkSwitchTitle', {
                    network: pendingNetwork ? NETWORK_CONFIG[pendingNetwork].networkName : '',
                  })}
                </Dialog.Title>
                <Dialog.Description className="mt-3 text-[16px] leading-7 text-mist-2">
                  {t('landing.networkSwitchBody')}
                </Dialog.Description>
              </div>

              <div className="mt-6 rounded-2xl bg-night-raised p-5">
                <ul className="space-y-2.5 text-[15px] leading-6 text-mist-2">
                  <li className="flex gap-2.5">
                    <Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-gold" />
                    Generate a different wallet address for the same account.
                  </li>
                  <li className="flex gap-2.5">
                    <Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-gold" />
                    Require a fresh sign-in before continuing.
                  </li>
                  <li className="flex gap-2.5">
                    <Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-gold" />
                    Show circles and balances from the selected network only.
                  </li>
                </ul>
                <p className="mt-4 text-[15px] font-medium leading-6 text-gold">
                  The wallet you use on{' '}
                  {pendingNetwork
                    ? NETWORK_CONFIG[pendingNetwork].networkName.toLowerCase()
                    : 'the selected network'}{' '}
                  is separate from the other environment.
                </p>
              </div>

              <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button type="button" onClick={cancelNetworkSwitch} className={quietButtonClass}>
                  {t('landing.networkSwitchStay')}
                </button>
                <button type="button" onClick={confirmNetworkSwitch} className={goldButtonClass}>
                  {t('landing.networkSwitchConfirm', {
                    network: pendingNetwork ? NETWORK_CONFIG[pendingNetwork].networkName : '',
                  })}
                </button>
              </div>

              <Dialog.Close asChild>
                <button type="button" onClick={cancelNetworkSwitch} className={sheetCloseClass}>
                  <X aria-hidden className="h-5 w-5" />
                  <span className="sr-only">Close</span>
                </button>
              </Dialog.Close>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

        <Dialog.Root open={isAuthDialogOpen} onOpenChange={setIsAuthDialogOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className={sheetScrimClass} />
            <Dialog.Content className={sheetClass}>
              <div className="pe-10">
                <Dialog.Title className={sheetTitleClass}>{t('landing.signInTitle')}</Dialog.Title>
                <Dialog.Description className="mt-3 text-[16px] leading-7 text-mist-2">
                  {t('landing.signInBody')}
                </Dialog.Description>
              </div>

              <div className="mt-6">
                {/* Stacked, full-width: one choice per row. */}
                <LoginButton variant="landing" className="sm:!grid-cols-1" />
              </div>

              <ul className="mt-6 space-y-2 text-[15px] leading-6 text-mist-2">
                <li className="flex items-start gap-2">
                  <Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-gold" />
                  {t('landing.noSeedPhrase')}
                </li>
                <li className="flex items-start gap-2">
                  <Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-gold" />
                  {t('landing.builtForCircles')}
                </li>
              </ul>

              <Dialog.Close asChild>
                <button type="button" className={sheetCloseClass}>
                  <X aria-hidden className="h-5 w-5" />
                  <span className="sr-only">Close sign-in options</span>
                </button>
              </Dialog.Close>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

        <LandingHeader
          signedIn={!!account}
          network={network}
          onSwitchNetwork={switchNetwork}
          onLogin={() => openSignIn('login')}
          t={t}
        />

        <main id="main">
          {/* ============ THE STAGE: what it is, over the globe of circles ============ */}
          <HeroStage
            globeStrings={{
              alsoCalled: t('landing.globe.alsoCalled'),
              nearby: t('landing.globe.nearby'),
              readMore: t('landing.globe.readMore'),
              hintHover: t('landing.globe.hintHover'),
              hintTouch: t('landing.globe.hintTouch'),
            }}
          >
            <section
              aria-labelledby="hero-title"
              className="mx-auto flex h-full max-w-[1100px] flex-col items-center px-5 pt-[calc(60px+6svh)] text-center sm:px-8 md:pt-[calc(60px+9svh)]"
            >
              <p className="text-[15px] font-semibold leading-6 text-gold sm:text-[16px]">
                {t('landing.eyebrow')}
              </p>
              <span className="sr-only">{t('landing.heritageAlso')}</span>
              <h1
                id="hero-title"
                className="mt-3 max-w-[26ch] text-balance font-display font-semibold leading-[1.08] text-mist"
                style={{ fontSize: 'clamp(1.875rem, 1.3rem + 2.6vw, 3.25rem)' }}
              >
                {t('landing.heroTitle')}
              </h1>

              <div className="mt-7 flex flex-col items-center gap-x-7 gap-y-2 sm:flex-row">
                {account ? (
                  <Link href="/dashboard" className={goldButtonClass}>
                    {t('nav.openDashboard')}
                    <ArrowRight aria-hidden className="h-5 w-5 rtl:rotate-180" />
                  </Link>
                ) : (
                  <button type="button" onClick={() => openSignIn('start')} className={goldButtonClass}>
                    {t('landing.heroPrimaryCta')}
                  </button>
                )}
                <ChevronLink href="#how" onClick={scrollToHow} className="justify-center">
                  {t('landing.exploreHowItWorks')}
                </ChevronLink>
              </div>
              <p className="mt-3 max-w-[34rem] text-balance text-[15px] leading-6 text-mist-3">
                {t('landing.heroCtaReassure')}
              </p>
              <p className="mt-4 flex max-w-[34rem] items-start gap-2.5 text-start text-[15px] leading-6 text-mist-2">
                <span aria-hidden className="mt-[0.5em] h-2 w-2 shrink-0 rounded-full bg-gold" />
                {t('landing.testnetNote')}
              </p>
            </section>
          </HeroStage>

          {/* ============ One circle going round, step by step ============ */}
          <div className={`${bandClass} grid items-center gap-x-16 gap-y-8 py-12 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:py-24`}>
            <p className="max-w-[38rem] text-[17px] leading-7 text-mist-2 lg:text-[19px] lg:leading-8">
              {t('landing.heroSubtitle')}
            </p>
            <div id="how" className="scroll-mt-[72px] md:mx-auto md:w-full md:max-w-[560px] md:rounded-[28px] md:bg-night-tile md:p-8 lg:max-w-none">
              <CircleExample />
            </div>
          </div>

          <section aria-labelledby="terms-title" className={`${bandClass} py-12 md:py-24`}>
            <h2 id="terms-title" className={sectionTitleClass}>
              What you owe, and what protects you
            </h2>
            <div className="mt-8 grid gap-x-16 gap-y-10 md:mt-12 md:grid-cols-2">
              <div>
                <h3 className="text-[16px] font-semibold text-gold">What you owe</h3>
                <dl className="mt-3 border-b border-night-line">
                  <div className="border-t border-night-line py-5">
                    <dt className={rowTitleClass}>Your share, every round but your own</dt>
                    <dd className={rowBodyClass}>
                      The amount your circle agreed. On your turn you pay nothing and collect the
                      pot.
                    </dd>
                  </div>
                  <div className="border-t border-night-line py-5">
                    <dt className={rowTitleClass}>A security deposit, once</dt>
                    <dd className={rowBodyClass}>
                      You post it before the circle starts. It comes back to you when the circle
                      closes, or if the members vote to stop it.
                    </dd>
                  </div>
                  <div className="border-t border-night-line py-5">
                    <dt className={rowTitleClass}>The risk you take</dt>
                    <dd className={rowBodyClass}>
                      If a member stops paying, the round waits. Nothing in the app can force a
                      payment, so a payout can be late or may not happen. Save with people you
                      already trust.{' '}
                      <Link
                        href="/legal/risk"
                        className={`rounded font-medium text-mist underline decoration-white/40 underline-offset-4 hover:decoration-mist ${focusRing}`}
                      >
                        Read the risk disclosure
                      </Link>
                    </dd>
                  </div>
                </dl>
              </div>

              <div>
                <h3 className="text-[16px] font-semibold text-gold">What protects you</h3>
                <dl className="mt-3 border-b border-night-line">
                  <div className="border-t border-night-line py-5">
                    <dt className={rowTitleClass}>{t('landing.feature.selfCustody.title')}</dt>
                    <dd className={rowBodyClass}>
                      {t('landing.feature.selfCustody.body')}
                      <span className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
                        <span className="text-[15px] text-mist-3">
                          {t('landing.proof.custodyLabel')}:{' '}
                          <span className="font-semibold text-mist">{t('landing.proof.custodyValue')}</span>
                        </span>
                        <ChevronLink href="/faq#security-&-trust" className="!text-[16px]">
                          {t('landing.faq.fullFaqLink')}
                        </ChevronLink>
                      </span>
                    </dd>
                  </div>
                  <div className="border-t border-night-line py-5">
                    <dt className={rowTitleClass}>Members can vote to stop the circle</dt>
                    <dd className={rowBodyClass}>
                      Stopping early goes to a member vote, and a stopped circle returns each
                      member&apos;s security deposit.
                    </dd>
                  </div>
                  <div className="border-t border-night-line py-5">
                    <dt className={rowTitleClass}>{t('landing.feature.sharedVisibility.title')}</dt>
                    <dd className={rowBodyClass}>{t('landing.feature.sharedVisibility.body')}</dd>
                  </div>
                </dl>
              </div>
            </div>
          </section>

          {/* ============ WHAT CHANGES, WHAT STAYS ============ */}
          <section aria-labelledby="change-title" className="border-t border-night-line">
            <div className={`${bandClass} py-12 md:py-24`}>
              <h2 id="change-title" className={sectionTitleClass}>
                The same circle. Two things change.
              </h2>
              <p className={sectionBodyClass}>
                Who is in it, how much, and whose turn: your circle still decides all of that. What
                changes is who holds the cash, and who keeps the record.
              </p>
              <div className="mt-8 grid gap-4 md:mt-12 md:grid-cols-2 md:gap-5">
                {COMPARISON_CARDS.map((card) => (
                  <div
                    key={card.title}
                    className={`rounded-2xl p-6 sm:p-8 ${
                      card.highlight ? 'bg-night-tile' : 'border border-night-line'
                    }`}
                  >
                    <h3 className={`text-[19px] font-semibold ${card.highlight ? 'text-gold' : 'text-mist-2'}`}>
                      {card.title}
                    </h3>
                    <ul className="mt-4 space-y-3">
                      {card.items.map((item) => (
                        <li
                          key={item}
                          className={`flex items-start gap-3 text-[16px] leading-6 ${
                            card.highlight ? 'text-mist' : 'text-mist-2'
                          }`}
                        >
                          {card.highlight ? (
                            <Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-gold" />
                          ) : (
                            <span aria-hidden className="mt-[0.6em] h-1.5 w-1.5 shrink-0 rounded-full bg-mist-4" />
                          )}
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* ============ SIGNING IN, AND WHAT IT COSTS ============ */}
          <section aria-label="Signing in and cost" className="border-t border-night-line">
            <div className={`${bandClass} grid gap-x-16 gap-y-12 py-14 md:grid-cols-2 md:py-24`}>
              <div>
                <h2 className={sectionTitleClass}>Sign in with the account you already have</h2>
                <p className={sectionBodyClass}>{t('landing.signInBody')}</p>
                <p className="mt-3 flex items-start gap-2 text-[16px] leading-6 text-mist-2">
                  <Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-gold" />
                  {t('landing.noSeedPhrase')}
                </p>
                {!account && (
                  <button
                    type="button"
                    onClick={() => openSignIn('login')}
                    className={`${buttonClass({ tone: 'quiet', onNight: true })} mt-6 w-full sm:w-auto`}
                  >
                    {t('nav.login')}
                  </button>
                )}
              </div>
              <div>
                <h2 className={sectionTitleClass}>What it costs</h2>
                <p className={sectionBodyClass}>
                  Njangi On-Chain charges nothing to run a circle, and we take no cut of
                  contributions or payouts. Each payment carries a small network fee, usually a few
                  cents, that goes to the network, not to us. Bigger circles and WhatsApp updates
                  are part of Premium, which the organizer pays for.
                </p>
                <ChevronLink href="/pricing" className="mt-4">
                  See pricing
                </ChevronLink>
              </div>
            </div>
          </section>

          {/* ============ ONE TRADITION, MANY NAMES ============ */}
          <section aria-labelledby="names-title" className="border-t border-night-line">
            <div className={`${bandClass} py-12 md:py-24`}>
              <h2 id="names-title" className={sectionTitleClass}>
                {t('landing.tradition.title')}
              </h2>
              <NamesLight
                names={CIRCLE_NAMES}
                highlight="Njangi"
                serifClassName={serifFont.className}
                className="mt-8"
              />
              <ChevronLink href="/learn" className="mt-6">
                {t('landing.faq.learnLink')}
              </ChevronLink>
            </div>
          </section>

          {/* ============ QUESTIONS ============ */}
          <section aria-labelledby="faq-title" className="border-t border-night-line">
            <div className={`${bandClass} py-12 md:py-24`}>
              <div className="mx-auto max-w-[860px]">
                <h2 id="faq-title" className={sectionTitleClass}>
                  {t('landing.faq.title')}
                </h2>
                <div className="mt-8">
                  <FaqList
                    items={faqItems.map((item) => ({
                      id: item.id,
                      question: t(item.questionKey),
                      answer: t(item.answerKey),
                    }))}
                    open={openFaqItems}
                    onToggle={toggleFaqItem}
                  />
                </div>
                <ChevronLink href="/faq" className="mt-5">
                  {t('landing.faq.fullFaqLink')}
                </ChevronLink>
              </div>
            </div>
          </section>

          {/* ============ MAINNET RELEASE LIST ============ */}
          <section id="launch" aria-labelledby="launch-title" className={`${bandClass} scroll-mt-16 pb-16 md:pb-24`}>
            <div className="rounded-[28px] bg-night-tile px-6 py-10 sm:px-12 md:py-14">
              <div className="mx-auto max-w-[40rem]">
                <p className="text-[16px] font-semibold text-gold">{t('landing.launch.eyebrow')}</p>
                <h2 id="launch-title" className={`${sectionTitleClass} mt-2`}>
                  {t('landing.launch.title')}
                </h2>
                <p className={sectionBodyClass}>{t('landing.launch.body')}</p>

                <form onSubmit={handleMainnetSignup} className="mt-7 flex flex-col gap-3 sm:flex-row">
                  <label htmlFor="mainnet-email" className="sr-only">
                    {t('landing.launch.emailPlaceholder')}
                  </label>
                  <input
                    id="mainnet-email"
                    type="email"
                    autoComplete="email"
                    placeholder={t('landing.launch.emailPlaceholder')}
                    value={signupEmail}
                    onChange={(e) => setSignupEmail(e.target.value)}
                    required
                    disabled={isSignupLoading}
                    className="min-h-[52px] w-full min-w-0 rounded-full border border-white/25 bg-night px-6 text-[17px] text-mist outline-none transition-shadow duration-200 placeholder:text-mist-3 focus:border-gold focus:ring-2 focus:ring-gold/80 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:flex-1"
                  />
                  <button
                    type="submit"
                    disabled={isSignupLoading}
                    className={`${lightButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
                  >
                    {isSignupLoading ? t('landing.launch.signingUp') : t('landing.launch.notifyButton')}
                  </button>
                </form>

                {/* Space is held for the answer so the page does not jump. */}
                <div role="status" aria-live="polite" className="mt-3 min-h-[28px]">
                  {signupMessage && (
                    <p
                      className={`inline-flex items-start gap-2 text-[15px] font-medium leading-6 ${
                        showSignupSuccess ? 'text-leaf-300' : 'text-camwood-300'
                      }`}
                    >
                      {showSignupSuccess && <Check aria-hidden className="mt-1 h-4 w-4 shrink-0" />}
                      {signupMessage}
                    </p>
                  )}
                </div>

                <p className="mt-1 text-[15px] leading-6 text-mist-3">{t('landing.launch.disclaimer')}</p>
              </div>
            </div>
          </section>
        </main>

        <SiteFooter
          links={[
            { href: '/learn', label: t('nav.learn') },
            { href: '/faq', label: t('nav.faq') },
            { href: '/pricing', label: t('pricing.breadcrumbPricing') },
            { href: 'https://x.com/njangi_on_chain', label: 'X', external: true },
            { href: 'https://www.instagram.com/njangionchain', label: 'Instagram', external: true },
            { href: SUPPORT_MAILTO, label: 'Email' },
          ]}
          rights={t('landing.footer.rights', { year: new Date().getFullYear() })}
        />
      </div>
    </>
  );
}

/** Secondary filled button on the night canvas: light, so gold stays the one next step. */
const lightButtonClass = `inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-mist px-6 py-2 text-center text-[17px] font-semibold leading-tight text-soot transition-[background-color,transform] duration-150 hover:bg-white active:scale-[0.98] ${focusRing}`;
