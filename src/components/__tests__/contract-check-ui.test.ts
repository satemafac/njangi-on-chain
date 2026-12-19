/**
 * What a member sees: the /contract page in each state, and the two dialogs
 * of the contract-change gate.
 *
 * The rule the page must never break: only a clear answer is green. A site
 * on a contract that is not approved, a chain that disagrees, and a chain
 * that could not be read each say so in words, and none of them reads as a
 * pass.
 */

jest.mock('next/font/local', () => () => ({ className: 'font-test' }));
let mockPathname = '/dashboard';
jest.mock('next/router', () => ({
  useRouter: () => ({ isReady: false, query: {}, pathname: mockPathname, replace: jest.fn() }),
}));

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import approvedContractsJson from '@/config/approved-contracts.json';
import { DICTIONARIES, setLocale } from '@/lib/i18n';
import { resolveSiteContractStatus } from '@/lib/contract-status';
import { SUPPORT_EMAIL } from '@/lib/constants';
import {
  ContractChangedModal,
  ContractStopModal,
  isContractGateExemptPath,
} from '../ContractChangeGate';
import { LegalFooter } from '../LegalFooter';
import ContractCheckPage, {
  CONTRACT_PAGE_STRINGS,
  ContractCheckView,
  formatContractDate,
  type ChainView,
} from '../../pages/contract';
import { SITE_ROUTES, isNoindexRoute } from '@/lib/seo-routes';
import {
  latestApprovedVersion,
  type ApprovedContractsManifest,
  type NetworkManifest,
} from '../../../scripts/lib/contract-guard';

const manifest = approvedContractsJson as unknown as ApprovedContractsManifest;
const testnet = manifest.networks.testnet as NetworkManifest;
const latest = latestApprovedVersion(testnet)!;
const previous = testnet.versions[testnet.versions.length - 2];
const STRANGER = '0x' + 'ab'.repeat(32);

// renderToStaticMarkup escapes apostrophes.
const html = (element: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(element).replace(/&#x27;/g, "'");

const view = (packageId: string, chain: ChainView, lang: 'en' | 'fr' = 'en', network: 'testnet' | 'mainnet' = 'testnet') =>
  html(createElement(ContractCheckView, { site: resolveSiteContractStatus(manifest, network, packageId), chain, lang }));

const tone = (markup: string, testId: string) =>
  new RegExp(`data-testid="${testId}" data-tone="(\\w+)"`).exec(markup)?.[1];

afterEach(() => {
  setLocale('en');
  mockPathname = '/dashboard';
});

describe('/contract', () => {
  it('is green on both lines only when the site and the chain both match', () => {
    const markup = view(latest.packageId, 'match');
    expect(tone(markup, 'contract-site-status')).toBe('good');
    expect(tone(markup, 'contract-chain-status')).toBe('good');
    expect(markup).toContain(CONTRACT_PAGE_STRINGS.en.siteOk);
    expect(markup).toContain(CONTRACT_PAGE_STRINGS.en.chainOk);
  });

  it('shows the approved address in full, with explorer links for the package and its publish transaction', () => {
    const markup = view(latest.packageId, 'match');
    expect(markup).toContain(`data-testid="contract-approved-address"`);
    expect(markup).toContain(`>${latest.packageId}</dd>`);
    expect(markup).toContain(`https://testnet.suivision.xyz/package/${latest.packageId}`);
    expect(markup).toContain(`https://testnet.suivision.xyz/txblock/${latest.digest}`);
    expect(markup).toContain(`https://testnet.suivision.xyz/object/${testnet.upgradeCap}`);
    expect(markup).toContain(`https://testnet.suivision.xyz/account/${testnet.upgradeAuthority}`);
    expect(markup).toContain(formatContractDate(latest.publishedAt, 'en'));
  });

  it('lists every approved version, newest first, each with what changed', () => {
    const markup = view(latest.packageId, 'match');
    const positions = testnet.versions.map((entry) => markup.indexOf(entry.summary.en));
    expect(positions.every((position) => position > 0)).toBe(true);
    expect([...positions].reverse()).toEqual([...positions].sort((a, b) => a - b));
  });

  it('says so, in amber, when the site is on an older approved version', () => {
    const markup = view(previous.packageId, 'match');
    expect(tone(markup, 'contract-site-status')).toBe('wait');
    expect(markup).toContain(`This site uses version ${previous.version}. Version ${latest.version} is approved too`);
    expect(markup).toContain('data-testid="contract-site-address"');
    expect(markup).toContain(`>${previous.packageId}</dd>`);
  });

  it('tells the member to stop, in red, when the site is not on an approved contract', () => {
    const markup = view(STRANGER, 'match');
    expect(tone(markup, 'contract-site-status')).toBe('bad');
    expect(markup).toContain('Stop. This site is NOT using an approved contract.');
    expect(markup).toContain(`mailto:${SUPPORT_EMAIL}`);
    expect(markup).toContain(`>${STRANGER}</dd>`);
    expect(markup).not.toContain(CONTRACT_PAGE_STRINGS.en.siteOk);
  });

  it('tells the member to stop, in red, when the chain shows a change that is not approved', () => {
    const markup = view(latest.packageId, 'mismatch');
    expect(tone(markup, 'contract-chain-status')).toBe('bad');
    expect(markup).toContain('The network shows a contract change that Njangi has not approved.');
    expect(markup).not.toContain(CONTRACT_PAGE_STRINGS.en.chainOk);
  });

  it.each<ChainView>(['unavailable', 'loading'])('never shows a chain that is "%s" as a pass', (chain) => {
    const markup = view(latest.packageId, chain);
    expect(tone(markup, 'contract-chain-status')).toBe('wait');
    expect(markup).not.toContain(CONTRACT_PAGE_STRINGS.en.chainOk);
    expect(markup).toContain(chain === 'loading' ? CONTRACT_PAGE_STRINGS.en.chainLoading : CONTRACT_PAGE_STRINGS.en.chainUnknown);
  });

  it('says the test network is a test network, and only there', () => {
    expect(view(latest.packageId, 'match')).toContain(CONTRACT_PAGE_STRINGS.en.testnetNote);
    expect(view(latest.packageId, 'match', 'en', 'mainnet')).not.toContain(CONTRACT_PAGE_STRINGS.en.testnetNote);
  });

  it('shows a network with nothing approved as red, with no address to trust', () => {
    const markup = view(latest.packageId, 'unavailable', 'en', 'mainnet');
    expect(tone(markup, 'contract-site-status')).toBe('bad');
    expect(markup).toContain(CONTRACT_PAGE_STRINGS.en.noContract);
    expect(markup).not.toContain('contract-approved-address');
  });

  it('renders in French, with the French summaries', () => {
    const markup = view(latest.packageId, 'match', 'fr');
    expect(markup).toContain('Vérifier le contrat');
    expect(markup).toContain(CONTRACT_PAGE_STRINGS.fr.siteOk);
    expect(markup).toContain(latest.summary.fr);
    expect(markup).toContain(formatContractDate(latest.publishedAt, 'fr'));
    expect(markup).not.toContain(CONTRACT_PAGE_STRINGS.en.selfTitle);
  });

  it('has the same strings in both languages, with the same placeholders', () => {
    const { en, fr } = CONTRACT_PAGE_STRINGS;
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
    const holes = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    for (const key of Object.keys(en)) {
      expect({ key, holes: holes(fr[key]) }).toEqual({ key, holes: holes(en[key]) });
      expect(fr[key].trim()).not.toBe('');
    }
  });

  it('renders as a whole page before the browser has asked the server anything', () => {
    const markup = html(createElement(ContractCheckPage));
    expect(markup).toContain('Check the contract');
    expect(markup).toContain(CONTRACT_PAGE_STRINGS.en.chainLoading);
    expect(markup).toContain('href="/contract"');
  });

  it('is a public page: in the sitemap, indexable, and linked from the footer', () => {
    expect(SITE_ROUTES).toContainEqual(expect.objectContaining({ path: '/contract', page: 'contract' }));
    expect(isNoindexRoute('/contract')).toBe(false);
    expect(html(createElement(LegalFooter))).toContain('<a class="underline-offset-4 transition-colors hover:underline hover:text-[#111827]" href="/contract">Contract check</a>');
  });
});

describe('the contract-change dialogs', () => {
  it('names the version, the date and what changed, and links to the check page', () => {
    const markup = html(createElement(ContractChangedModal, { version: latest, onConfirm: () => undefined }));
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain(`this site moved to version ${latest.version} of the Njangi contract`);
    expect(markup).toContain(formatContractDate(latest.publishedAt, 'en'));
    expect(markup).toContain(latest.summary.en);
    expect(markup).toContain('href="/contract"');
    expect(markup).toContain(`Continue with version ${latest.version}`);
    expect(markup).toContain(`title="${latest.packageId}"`);
  });

  it('follows the app language', () => {
    setLocale('fr');
    const markup = html(createElement(ContractChangedModal, { version: latest, onConfirm: () => undefined }));
    expect(markup).toContain('Le contrat de Njangi a une nouvelle version');
    expect(markup).toContain(latest.summary.fr);
    expect(markup).toContain(`Continuer avec la version ${latest.version}`);
  });

  it('offers no way past the stop dialog in production, only a way to reach us', () => {
    const markup = html(createElement(ContractStopModal, {}));
    expect(markup).toContain('Stop: this site failed its contract check');
    expect(markup).toContain('Do not contribute, deposit or sign anything here.');
    expect(markup).toContain(`mailto:${SUPPORT_EMAIL}`);
    expect(markup).not.toContain('<button type="button" class="w-full');
    expect(markup).not.toContain(DICTIONARIES.en['contractGate.stopDismissDev']);
  });

  it('can be dismissed in a test build', () => {
    const markup = html(createElement(ContractStopModal, { onDismiss: () => undefined }));
    expect(markup).toContain(DICTIONARIES.en['contractGate.stopDismissDev']);
  });

  it('leaves claim, refund and recovery pages reachable while a confirmation is pending', () => {
    for (const pathname of ['/circle/[id]', '/circle/[id]/manage', '/auth/callback', '/legal/[doc]', '/contract']) {
      expect({ pathname, exempt: isContractGateExemptPath('changed', pathname) }).toEqual({ pathname, exempt: true });
    }
    for (const pathname of ['/dashboard', '/create-circle', '/circle/[id]/contribute', '/circle/[id]/join']) {
      expect({ pathname, exempt: isContractGateExemptPath('changed', pathname) }).toEqual({ pathname, exempt: false });
    }
  });

  it('covers the circle pages too when the contract is not approved: nothing should be signed', () => {
    for (const pathname of ['/dashboard', '/circle/[id]', '/circle/[id]/manage', '/circle/[id]/contribute']) {
      expect({ pathname, exempt: isContractGateExemptPath('stop', pathname) }).toEqual({ pathname, exempt: false });
    }
    for (const pathname of ['/contract', '/legal/[doc]', '/auth/callback']) {
      expect({ pathname, exempt: isContractGateExemptPath('stop', pathname) }).toEqual({ pathname, exempt: true });
    }
  });
});
