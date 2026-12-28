// /restricted — landing page for the embargoed-jurisdiction geo-block
// (src/middleware.ts; program details in docs/sanctions-program.md).
// Static and dependency-free on purpose: it must render for a blocked
// visitor without touching auth, RPC, or the database.

import React from 'react';
import { Seo } from '../components/Seo';
import { AuthScreen, BrandRing } from '../components/ui/CallbackStatusShell';
import { ButtonLink } from '../components/njangi';

export default function Restricted() {
  return (
    <>
      {/* noindex/nofollow already applied by _app via isNoindexRoute(); stated
          here too so the intent is visible at the page that needs it. */}
      <Seo title="Not available in your region" noindex nofollow />
      <AuthScreen>
        <BrandRing filled={0} className="w-28 opacity-60" />
        <h1 className="mt-6 font-display text-[2rem] font-bold leading-[1.1] tracking-tight">
          Njangi On-Chain isn&apos;t available in your region
        </h1>
        <p className="mt-3 text-[17px] leading-relaxed text-mist-2">
          Legal restrictions prevent us from offering the app where you are
          connecting from. Informational pages remain available.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <ButtonLink href="/learn" tone="quiet" onNight>
            How a njangi works
          </ButtonLink>
          <ButtonLink href="/faq" tone="quiet" onNight>
            Questions and answers
          </ButtonLink>
        </div>
      </AuthScreen>
    </>
  );
}
