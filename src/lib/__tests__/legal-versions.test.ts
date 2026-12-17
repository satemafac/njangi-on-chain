/**
 * Legal document versions (founder decisions 3 and 7, 2026-12-16): earlier
 * versions stay available in the app (Terms §17), an upcoming release can be
 * announced before it takes effect, and from privacy 1.3.0 the member
 * confirms they have read the policy instead of accepting it.
 */

import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  CURRENT_LEGAL_VERSIONS,
  LEGAL_DOC_IDS,
  LEGAL_DOC_SOURCE_BASENAMES,
  isAcknowledgeOnly,
  parseLegalMarkdown,
  renderLegalMarkdownBody,
} from '../legal-acceptance';
import {
  EARLIER_LEGAL_VERSIONS,
  UPCOMING_LEGAL_RELEASE,
  compareLegalVersions,
  formatNoticeDate,
  getLegalVersionStatus,
  getUpcomingVersion,
  isLegalVersionString,
  isUpcomingReleaseNoticeActive,
  legalVersionPath,
  legalVersionSourcePath,
  listVersionPages,
  type UpcomingLegalRelease,
} from '../legal-versions';

const repoRoot = path.resolve(__dirname, '../../..');
const versionsDir = path.join(repoRoot, 'docs/legal-drafts/versions');

const RELEASE: UpcomingLegalRelease = {
  effectiveDate: '2027-03-15',
  versions: { terms: '1.1.0', privacy: '1.3.0' },
};

describe('compareLegalVersions', () => {
  it('orders x.y.z numerically, not as text', () => {
    expect(compareLegalVersions('1.2.0', '1.3.0')).toBeLessThan(0);
    expect(compareLegalVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(compareLegalVersions('2.0.0', '1.99.99')).toBeGreaterThan(0);
    expect(compareLegalVersions('1.2.0', '1.2.0')).toBe(0);
  });

  it('recognises version strings', () => {
    expect(isLegalVersionString('1.2.0')).toBe(true);
    expect(isLegalVersionString('1.2')).toBe(false);
    expect(isLegalVersionString('v1.2.0')).toBe(false);
  });
});

describe('the version files on disk', () => {
  it('lists every earlier version oldest first, below the current one, with both languages', () => {
    for (const doc of LEGAL_DOC_IDS) {
      const earlier = EARLIER_LEGAL_VERSIONS[doc];
      expect(new Set(earlier).size).toBe(earlier.length);
      earlier.forEach((version, index) => {
        expect(isLegalVersionString(version)).toBe(true);
        expect(compareLegalVersions(version, CURRENT_LEGAL_VERSIONS[doc])).toBeLessThan(0);
        if (index > 0) expect(compareLegalVersions(earlier[index - 1], version)).toBeLessThan(0);
        for (const locale of ['en', 'fr']) {
          const file = path.join(
            repoRoot,
            legalVersionSourcePath(LEGAL_DOC_SOURCE_BASENAMES[doc], version, locale),
          );
          const render = parseLegalMarkdown(readFileSync(file, 'utf8'));
          expect(render.version).toBe(version);
          expect(render.language).toBe(locale);
          expect(render.html.length).toBeGreaterThan(1000);
        }
      });
    }
  });

  it('keeps the two earlier privacy versions members accepted', () => {
    expect(EARLIER_LEGAL_VERSIONS.privacy).toEqual(['1.0.0', '1.1.0']);
    expect(CURRENT_LEGAL_VERSIONS.privacy).toBe('1.2.0');
  });

  it('has no file that no version list points at', () => {
    const listed = new Set<string>();
    for (const { doc, version } of listVersionPages()) {
      for (const locale of ['en', 'fr']) {
        listed.add(path.basename(legalVersionSourcePath(LEGAL_DOC_SOURCE_BASENAMES[doc], version, locale)));
      }
    }
    const onDisk = readdirSync(versionsDir).filter((name) => name.endsWith('.md') && name !== 'README.md');
    expect(onDisk.sort()).toEqual([...listed].sort());
  });

  it('announces a release only with its texts in place, later than the current versions', () => {
    // Off until the mainnet notice period: nothing announced today.
    if (UPCOMING_LEGAL_RELEASE === null) {
      expect(isUpcomingReleaseNoticeActive()).toBe(false);
      return;
    }
    const release = UPCOMING_LEGAL_RELEASE as UpcomingLegalRelease;
    expect(release.effectiveDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const doc of LEGAL_DOC_IDS) {
      const version = release.versions[doc];
      if (!version) continue;
      expect(compareLegalVersions(version, CURRENT_LEGAL_VERSIONS[doc])).toBeGreaterThan(0);
      for (const locale of ['en', 'fr']) {
        const file = path.join(repoRoot, legalVersionSourcePath(LEGAL_DOC_SOURCE_BASENAMES[doc], version, locale));
        expect(parseLegalMarkdown(readFileSync(file, 'utf8')).version).toBe(version);
      }
    }
  });
});

describe('version status and paths', () => {
  it('tells current, earlier and upcoming apart, and refuses anything else', () => {
    expect(getLegalVersionStatus('privacy', '1.2.0', null)).toBe('current');
    expect(getLegalVersionStatus('privacy', '1.1.0', null)).toBe('earlier');
    expect(getLegalVersionStatus('privacy', '1.3.0', null)).toBeNull();
    expect(getLegalVersionStatus('privacy', '1.3.0', RELEASE)).toBe('upcoming');
    expect(getLegalVersionStatus('risk', '1.1.0', RELEASE)).toBeNull();
    expect(getLegalVersionStatus('terms', '../../etc/passwd', RELEASE)).toBeNull();
  });

  it('gives each non-current version a page, and the current one its usual route', () => {
    expect(listVersionPages(null)).toEqual([
      { doc: 'privacy', version: '1.0.0' },
      { doc: 'privacy', version: '1.1.0' },
    ]);
    expect(listVersionPages(RELEASE)).toEqual([
      { doc: 'terms', version: '1.1.0' },
      { doc: 'privacy', version: '1.0.0' },
      { doc: 'privacy', version: '1.1.0' },
      { doc: 'privacy', version: '1.3.0' },
    ]);
    expect(legalVersionPath('privacy', '1.1.0')).toBe('/legal/privacy/1.1.0');
    expect(legalVersionPath('privacy', CURRENT_LEGAL_VERSIONS.privacy)).toBe('/legal/privacy');
    expect(getUpcomingVersion('terms', RELEASE)).toBe('1.1.0');
    expect(getUpcomingVersion('risk', RELEASE)).toBeNull();
  });
});

describe('the advance-notice window', () => {
  it('runs until the day before the effective date, in UTC', () => {
    expect(isUpcomingReleaseNoticeActive(new Date('2027-02-13T12:00:00Z'), RELEASE)).toBe(true);
    expect(isUpcomingReleaseNoticeActive(new Date('2027-03-14T23:59:59Z'), RELEASE)).toBe(true);
    expect(isUpcomingReleaseNoticeActive(new Date('2027-03-15T00:00:00Z'), RELEASE)).toBe(false);
    expect(isUpcomingReleaseNoticeActive(new Date('2027-04-01T00:00:00Z'), RELEASE)).toBe(false);
    expect(isUpcomingReleaseNoticeActive(new Date('2027-02-13T12:00:00Z'), null)).toBe(false);
  });

  it('writes the date out in each language', () => {
    expect(formatNoticeDate('2027-03-15', 'en')).toBe('15 March 2027');
    expect(formatNoticeDate('2027-03-15', 'fr')).toBe('15 mars 2027');
    expect(formatNoticeDate('not a date', 'en')).toBe('not a date');
  });
});

describe('acknowledge-only documents', () => {
  it('asks members to confirm they have read the privacy policy from 1.3.0 on', () => {
    expect(isAcknowledgeOnly('privacy', '1.2.0')).toBe(false);
    expect(isAcknowledgeOnly('privacy', '1.3.0')).toBe(true);
    expect(isAcknowledgeOnly('privacy', '1.10.0')).toBe(true);
    expect(isAcknowledgeOnly('privacy', '2.0.0')).toBe(true);
    expect(isAcknowledgeOnly('terms', '9.9.9')).toBe(false);
    expect(isAcknowledgeOnly('risk', '9.9.9')).toBe(false);
  });

  it('changes nothing for the versions in force today', () => {
    for (const doc of LEGAL_DOC_IDS) expect(isAcknowledgeOnly(doc)).toBe(false);
  });
});

describe('links in legal markdown', () => {
  it('renders https and mailto links, opening web pages in a new tab', () => {
    expect(renderLegalMarkdownBody('See [their policy](https://www.coinbase.com/legal/privacy).')).toBe(
      '<p>See <a href="https://www.coinbase.com/legal/privacy" target="_blank" rel="noopener noreferrer">their policy</a>.</p>',
    );
    expect(renderLegalMarkdownBody('Write to [us](mailto:privacy@example.com).')).toBe(
      '<p>Write to <a href="mailto:privacy@example.com">us</a>.</p>',
    );
  });

  it('leaves any other scheme as text, and cannot be used to break out of the attribute', () => {
    expect(renderLegalMarkdownBody('[x](javascript:alert(1))')).not.toContain('<a');
    expect(renderLegalMarkdownBody('[x](http://example.com)')).not.toContain('<a');
    const html = renderLegalMarkdownBody('[x](https://a.example/"onmouseover="alert(1))');
    expect(html).not.toMatch(/onmouseover="/);
    expect(html).not.toContain('href="https://a.example/"');
  });

  it('keeps [CONFIRM] markers as text', () => {
    expect(renderLegalMarkdownBody('Contact [CONFIRM: privacy@<production domain>].')).toBe(
      '<p>Contact [CONFIRM: privacy@&lt;production domain&gt;].</p>',
    );
  });
});
