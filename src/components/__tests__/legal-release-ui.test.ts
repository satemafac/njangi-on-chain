/**
 * The release mechanics for the mainnet legal documents, all inactive until
 * the release (founder decisions 3, 7 and 10, 2026-12-16):
 * - earlier versions have their own pages (Terms §17);
 * - the privacy row says "I have read" from privacy 1.3.0;
 * - the privacy contact shows in the footer and the Apple Pay checkout only
 *   once NEXT_PUBLIC_PRIVACY_EMAIL is set;
 * - the advance-notice banner shows only while a release is announced.
 */

jest.mock('next/font/local', () => () => ({ className: 'font-test' }));
jest.mock('next/router', () => ({
  useRouter: () => ({
    isReady: false,
    query: {},
    pathname: '/legal/[doc]',
    replace: jest.fn(),
  }),
}));

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LegalFooter } from '../LegalFooter';
import { LEGAL_MODAL_UI_STRINGS } from '../LegalAcceptanceModal';
import { LegalUpdateNotice, LegalUpdateNoticeBanner } from '../LegalUpdateNotice';
import { ApplePayCheckout } from '../ApplePayCheckout';
import { CHECKOUT_COPY } from '@/lib/apple-pay-checkout';
import { getPrivacyEmail } from '@/lib/constants';
import LegalVersionPage, {
  getStaticPaths as getVersionPaths,
  getStaticProps as getVersionProps,
} from '../../pages/legal/[doc]/[version]';
import LegalDocPage, { getStaticProps as getCurrentProps } from '../../pages/legal/[doc]';

const ORIGINAL_ENV = { ...process.env };
const WALLET = '0x' + 'ab'.repeat(32);

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

// renderToStaticMarkup escapes apostrophes.
const html = (element: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(element).replace(/&#x27;/g, "'");

describe('the privacy checkbox wording', () => {
  it('keeps "I have read and accept" for every version in force today', () => {
    expect(LEGAL_MODAL_UI_STRINGS.en.checkboxLabel('privacy', '1.2.0')).toBe(
      'I have read and accept the Privacy Policy (v1.2.0).',
    );
    expect(LEGAL_MODAL_UI_STRINGS.fr.checkboxLabel('privacy', '1.2.0')).toBe(
      "J'ai lu et j'accepte la Politique de Confidentialité (v1.2.0).",
    );
  });

  it('says "I have read" for privacy 1.3.0, and still "accept" for the Terms', () => {
    expect(LEGAL_MODAL_UI_STRINGS.en.checkboxLabel('privacy', '1.3.0')).toBe(
      'I have read the Privacy Policy (v1.3.0).',
    );
    expect(LEGAL_MODAL_UI_STRINGS.fr.checkboxLabel('privacy', '1.3.0')).toBe(
      "J'ai lu la Politique de Confidentialité (v1.3.0).",
    );
    expect(LEGAL_MODAL_UI_STRINGS.en.checkboxLabel('terms', '1.1.0')).toBe(
      'I have read and accept the Terms of Service (v1.1.0).',
    );
  });
});

describe('the privacy contact', () => {
  it('is hidden until NEXT_PUBLIC_PRIVACY_EMAIL is set, with no fallback', () => {
    delete process.env.NEXT_PUBLIC_PRIVACY_EMAIL;
    expect(getPrivacyEmail()).toBeNull();
    expect(html(createElement(LegalFooter))).not.toContain('mailto:');
    expect(html(createElement(ApplePayCheckout, { walletAddress: WALLET }))).not.toContain(
      CHECKOUT_COPY.privacyContact,
    );
  });

  it('ignores a value that is not an email address', () => {
    for (const bad of ['', '   ', 'privacy', 'privacy@', 'a b@example.com', '<x>@example.com']) {
      process.env.NEXT_PUBLIC_PRIVACY_EMAIL = bad;
      expect(getPrivacyEmail()).toBeNull();
    }
  });

  it('shows in the footer and right after the checkout data notice once set', () => {
    process.env.NEXT_PUBLIC_PRIVACY_EMAIL = ' privacy@njangionchain.com ';
    expect(getPrivacyEmail()).toBe('privacy@njangionchain.com');

    expect(html(createElement(LegalFooter))).toContain(
      'href="mailto:privacy@njangionchain.com"',
    );

    const checkout = html(createElement(ApplePayCheckout, { walletAddress: WALLET }));
    const notice = checkout.indexOf(CHECKOUT_COPY.dataNotice);
    const contact = checkout.indexOf(CHECKOUT_COPY.privacyContact);
    expect(notice).toBeGreaterThan(-1);
    expect(contact).toBeGreaterThan(notice);
    expect(contact).toBeLessThan(checkout.indexOf('id="apple-pay-amount"'));
    expect(checkout).toContain('href="mailto:privacy@njangionchain.com"');
  });
});

describe('the advance-notice banner', () => {
  const release = { effectiveDate: '2027-03-15', versions: { terms: '1.1.0', privacy: '1.3.0' } };

  it('renders nothing on the server, so it never flashes before the browser decides', () => {
    expect(
      html(createElement(LegalUpdateNotice, { release, now: new Date('2027-02-13T00:00:00Z') })),
    ).toBe('');
    expect(html(createElement(LegalUpdateNotice))).toBe('');
  });

  it('names the date and links each new version, in English and French', () => {
    const en = html(createElement(LegalUpdateNoticeBanner, { release, lang: 'en', onDismiss: () => {} }));
    expect(en).toContain('Our legal documents change on 15 March 2027.');
    expect(en).toContain('href="/legal/terms/1.1.0?lang=en"');
    expect(en).toContain('href="/legal/privacy/1.3.0?lang=en"');
    expect(en).not.toContain('/legal/risk');
    expect(en).toContain('>Dismiss<');

    const fr = html(createElement(LegalUpdateNoticeBanner, { release, lang: 'fr', onDismiss: () => {} }));
    expect(fr).toContain('Nos documents juridiques changent le 15 mars 2027.');
    expect(fr).toContain('href="/legal/privacy/1.3.0?lang=fr"');
  });
});

describe('the version pages', () => {
  it('builds a page for each earlier privacy version, and none for the current one', async () => {
    const { paths } = await getVersionPaths({});
    expect(paths).toEqual([
      { params: { doc: 'privacy', version: '1.0.0' } },
      { params: { doc: 'privacy', version: '1.1.0' } },
    ]);
    await expect(getVersionProps({ params: { doc: 'privacy', version: '1.2.0' } })).resolves.toEqual({
      notFound: true,
    });
    await expect(getVersionProps({ params: { doc: 'terms', version: '0.9.0' } })).resolves.toEqual({
      notFound: true,
    });
  });

  it('shows an earlier version as earlier, with a way back to the current one', async () => {
    const result = await getVersionProps({ params: { doc: 'privacy', version: '1.1.0' } });
    if (!('props' in result)) throw new Error('expected props');
    const props = result.props as Parameters<typeof LegalVersionPage>[0];
    expect(props.status).toBe('earlier');
    expect(props.renders.en.version).toBe('1.1.0');
    expect(props.renders.fr.version).toBe('1.1.0');

    const page = html(createElement(LegalVersionPage, props));
    expect(page).toContain(
      'This is an earlier version (1.1.0). It has been replaced by the current version (1.2.0).',
    );
    expect(page).toContain('href="/legal/privacy?lang=en"');
    // The draft banner stays on every version until counsel signs off.
    expect(page).toContain('This document is a draft pending review by qualified counsel.');
    expect(page).toContain('href="/legal/privacy/1.0.0?lang=en"');
  });

  it('lists the earlier versions under the current policy', async () => {
    const result = await getCurrentProps({ params: { doc: 'privacy' } });
    if (!('props' in result)) throw new Error('expected props');
    const page = html(createElement(LegalDocPage, result.props as Parameters<typeof LegalDocPage>[0]));
    expect(page).toContain('Earlier versions:');
    expect(page).toContain('href="/legal/privacy/1.0.0?lang=en"');
    expect(page).toContain('href="/legal/privacy/1.1.0?lang=en"');
    expect(page).not.toContain('data-testid="legal-version-notice"');
    expect(page).not.toContain('data-testid="legal-upcoming-notice"');
  });

  it('lists no earlier versions for a document that has none', async () => {
    const result = await getCurrentProps({ params: { doc: 'terms' } });
    if (!('props' in result)) throw new Error('expected props');
    const page = html(createElement(LegalDocPage, result.props as Parameters<typeof LegalDocPage>[0]));
    expect(page).not.toContain('Earlier versions:');
  });
});
