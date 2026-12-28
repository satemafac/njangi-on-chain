// LegalFooter — compact legal link row (Terms, Privacy, Risk Disclosure,
// Data Deletion, Contract check, and the privacy contact once
// NEXT_PUBLIC_PRIVACY_EMAIL is set) shared by the landing footer and the
// /legal and /contract pages.

import Link from 'next/link';
import { getPrivacyEmail } from '../lib/constants';

const LEGAL_FOOTER_LINKS: Array<{ href: string; label: string }> = [
  { href: '/legal/terms', label: 'Terms' },
  { href: '/legal/privacy', label: 'Privacy' },
  { href: '/legal/risk', label: 'Risk Disclosure' },
  { href: '/legal/data-deletion', label: 'Data Deletion' },
  { href: '/contract', label: 'Contract check' },
];

export function LegalFooter({
  className,
  tone = 'light',
}: {
  className?: string;
  /** 'dark' for black surfaces (the landing): hover lightens instead of
   *  darkening, which on black would make the link vanish. */
  tone?: 'light' | 'dark';
}) {
  const dark = tone === 'dark';
  const privacyEmail = getPrivacyEmail();
  return (
    <nav
      aria-label="Legal"
      className={`flex flex-wrap items-center gap-x-5 gap-y-2 leading-relaxed ${
        dark ? 'text-mist-3' : 'text-[15px] text-soot-3'
      } ${className ?? ''}`}
    >
      {LEGAL_FOOTER_LINKS.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className={`underline-offset-4 transition-colors hover:underline ${
            dark ? 'hover:text-mist' : 'hover:text-[#111827]'
          }`}
        >
          {link.label}
        </Link>
      ))}
      {privacyEmail ? (
        <a
          href={`mailto:${privacyEmail}`}
          data-testid="legal-footer-privacy-email"
          className={`underline-offset-4 transition-colors hover:underline ${
            dark ? 'hover:text-mist' : 'hover:text-[#111827]'
          }`}
        >
          Privacy contact: {privacyEmail}
        </a>
      ) : null}
    </nav>
  );
}

export default LegalFooter;
