// NJA-5693: the picker offers what offeredRampProviders allows (Coinbase, to a
// US member only), so MoonPay and Transak never appear and everyone else
// reaches the no-provider state with Add funds. A Coinbase region refusal is
// shown by the launcher itself, not as "All providers are temporarily
// unavailable".

import { readFileSync } from 'fs';
import { join } from 'path';

const SOURCE = readFileSync(join(process.cwd(), 'src/components/RampPicker.tsx'), 'utf8');

it('builds its provider list from offeredRampProviders, not the full geo ordering', () => {
  expect(SOURCE).toMatch(
    /const ordered = useMemo\(\s*\(\) => offeredRampProviders\(effectiveCountry, flags\),/,
  );
  expect(SOURCE).not.toMatch(/orderedEnabledProviders\(/);
});

it('treats a Coinbase region refusal as user-side, not an outage', () => {
  expect(SOURCE).toMatch(
    /const NON_OUTAGE_COINBASE_CODES = new Set\(\[[^\]]*'UNSUPPORTED_REGION'[^\]]*\]\)/,
  );
});
