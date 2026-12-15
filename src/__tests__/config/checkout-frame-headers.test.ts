/**
 * The Apple Pay checkout frames Coinbase's page (https://pay.coinbase.com)
 * with allow="payment". Pinned here: the site's own headers keep allowing
 * both, so a later tightening cannot break the checkout unnoticed.
 * - frame-src, in the CSP and its report-only copy, allows Coinbase's origin.
 * - No Permissions-Policy or Feature-Policy header turns `payment` off.
 */
import path from 'path';

type Header = { key: string; value: string };
type HeaderRule = { source: string; headers: Header[] };

const COINBASE_PAY_ORIGIN = 'https://pay.coinbase.com';

async function siteHeaders(): Promise<Header[]> {
  // Loading the config logs a Sentry deprecation notice; it is not under test.
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const config = require(path.join(process.cwd(), 'next.config.js')) as {
    headers: () => Promise<HeaderRule[]>;
  };
  const rules = await config.headers();
  return rules.filter((rule) => rule.source === '/(.*)').flatMap((rule) => rule.headers);
}

afterEach(() => {
  jest.restoreAllMocks();
});

function directive(policy: string, name: string): string[] | null {
  for (const part of policy.split(';')) {
    const [directiveName, ...sources] = part.trim().split(/\s+/);
    if (directiveName === name) return sources;
  }
  return null;
}

function allowsFrame(sources: string[]): boolean {
  return sources.some(
    (source) => source === '*' || source === 'https:' || source === COINBASE_PAY_ORIGIN || source === 'https://*.coinbase.com',
  );
}

it("lets every page frame Coinbase's checkout (frame-src)", async () => {
  const headers = await siteHeaders();
  const policies = headers.filter((h) => /^content-security-policy(-report-only)?$/i.test(h.key));
  expect(policies.length).toBeGreaterThan(0);
  for (const policy of policies) {
    const frameSrc = directive(policy.value, 'frame-src') ?? directive(policy.value, 'child-src') ?? directive(policy.value, 'default-src');
    expect(frameSrc).not.toBeNull();
    expect(allowsFrame(frameSrc as string[])).toBe(true);
  }
});

it('never turns payment off for framed pages (Permissions-Policy)', async () => {
  const headers = await siteHeaders();
  for (const header of headers.filter((h) => /^(permissions|feature)-policy$/i.test(h.key))) {
    const payment = header.value.split(/[,;]/).map((part) => part.trim()).find((part) => part.startsWith('payment'));
    if (payment === undefined) continue;
    expect(payment).toMatch(new RegExp(`\\*|"${COINBASE_PAY_ORIGIN.replace(/[.]/g, '\\.')}"`));
  }
});
