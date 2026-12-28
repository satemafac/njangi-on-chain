import '@/styles/globals.css';
import type { AppProps } from 'next/app';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { AuthProvider } from '../contexts/AuthContext';
import { Seo } from '@/components/Seo';
import { isNoindexRoute } from '@/lib/seo-routes';
import { organization } from '@/lib/structured-data';
import { ActivityDetector } from '@/components/ActivityDetector';
import { IdleWarningModal } from '@/components/IdleWarningModal';
import { useAuth } from '@/contexts/AuthContext';
import { Navbar } from '@/components/ui/Navbar';
import { SignedInElsewhereBanner } from '@/components/SignedInElsewhereBanner';
import { LegalUpdateNotice } from '@/components/LegalUpdateNotice';
import LocaleDirSync from '@/components/LocaleDirSync';
import { Toaster } from 'react-hot-toast';
import { Analytics } from '@vercel/analytics/next';
import { displayFontStack, textFontStack } from '@/lib/brand-fonts';
import { useSameUrlNavigationRecovery } from '@/hooks/useSameUrlNavigationRecovery';

function AppContent({ Component, pageProps }: AppProps) {
  const { isAuthenticated } = useAuth();
  // router.pathname is the route *pattern* ("/circle/[id]/goals"), not asPath —
  // stable during SSR and it never leaks a circle id into the decision.
  const { pathname } = useRouter();
  const blocked = isNoindexRoute(pathname);

  return (
    <ActivityDetector>
      <Head>
        {/* Deliberately UNKEYED. next/head's own defaultHead() ships an unkeyed
            viewport tag; a keyed one here would bypass the name-category dedup
            and render both. Unkeyed means ours collapses with theirs. */}
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>
      {/* Sitewide head defaults. This belongs in _app and NOT in _document:
          _app's <Head> is next/head's, so it shares the dedup pass with each
          page's <Seo> and page tags cleanly override it. _document's <Head> is
          next/document's, which has no dedup against next/head output at all —
          which is why SEO tags there duplicated every page's and had to be
          removed. Any page rendering its own <Seo> overrides everything here. */}
      <Seo noindex={blocked} nofollow={blocked} siteJsonLd={[organization()]} />
      <LocaleDirSync />
      {isAuthenticated && (
        <>
          <Navbar />
          {/* Once for the whole app: this tab's signer is another account than
              the one shown (src/lib/signer-account.ts). */}
          <SignedInElsewhereBanner />
          {/* Advance notice of new legal versions; renders nothing while no
              release is announced (src/lib/legal-versions.ts). */}
          <LegalUpdateNotice />
          <IdleWarningModal />
        </>
      )}
      <Component {...pageProps} />
      {/* Toasts in the system's own terms: an ink pill on paper, leaf for done,
          camwood for failed. They sit above the phone tab bar (--tabbar is 0
          where it is not shown) and clear of the home indicator. */}
      <Toaster
        position="bottom-center"
        reverseOrder={false}
        containerStyle={{
          bottom: 'calc(var(--tabbar, 0px) + 16px)',
          left: 16,
          right: 16,
        }}
        toastOptions={{
          duration: 5000,
          style: {
            background: '#1A150F',
            color: '#F8F1E4',
            borderRadius: '20px',
            boxShadow: '0 16px 40px -18px rgba(15, 12, 9, 0.55)',
            padding: '12px 16px',
            maxWidth: '26rem',
            fontSize: '16px',
            fontWeight: 500,
            lineHeight: '1.4',
          },
          success: {
            duration: 3000,
            iconTheme: {
              primary: '#86BC8E',
              secondary: '#1A150F',
            },
          },
          error: {
            duration: 6000,
            iconTheme: {
              primary: '#E1937C',
              secondary: '#1A150F',
            },
          }
        }}
      />
      <Analytics />
    </ActivityDetector>
  );
}

// No MoonPayProvider here. It used to wrap every page, but nothing consumed
// it: the MoonPay flow is the signed-URL launcher (MoonPayLauncher). It
// injected MoonPay's SDK script into every page view, and when an ad blocker
// or the network stopped that script its rejection went unhandled (Sentry
// JAVASCRIPT-NEXTJS-2). It was also a `next/dynamic` component swapped in
// after mount, so every page rendered, went blank while the chunk loaded, and
// remounted from scratch.
export default function App(props: AppProps) {
  useSameUrlNavigationRecovery();

  return (
    <AuthProvider>
      {/* On :root, not a wrapper: dialogs and toasts render outside this tree. */}
      <style jsx global>{`
        :root {
          --font-display: ${displayFontStack};
          --font-text: ${textFontStack};
        }
      `}</style>
      <AppContent {...props} />
    </AuthProvider>
  );
}
