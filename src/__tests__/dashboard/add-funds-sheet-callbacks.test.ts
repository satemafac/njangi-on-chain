/**
 * NJA-4877: the Add funds sheet (ReceiveFundsModal) restarts its balance poll
 * whenever its pollBalance or onArrived changes identity. The dashboard passed
 * an inline onArrived, so every dashboard render while the sheet was open
 * started a fresh pair of balance reads. Both callbacks now keep one identity
 * per wallet, as on the contribute page (contribute-funding-without-ramps).
 *
 * The page is too large to mount here, so these guards read its source.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const SOURCE = readFileSync(join(process.cwd(), 'src/pages/dashboard.tsx'), 'utf8');
const MODAL = readFileSync(join(process.cwd(), 'src/components/ReceiveFundsModal.tsx'), 'utf8');

describe('dashboard Add funds sheet callbacks', () => {
  it('the sheet restarts its poll when either callback changes (why identity matters)', () => {
    expect(MODAL).toMatch(/\}, \[isOpen, pollBalance, onArrived\]\);/);
  });

  it('keeps pollBalance and onArrived to one identity per wallet', () => {
    expect(SOURCE).toMatch(/const pollFundingBalances = useCallback\(async \(\): Promise<FundingBalances> => \{[\s\S]{0,900}\}, \[userAddress\]\);/);
    expect(SOURCE).toMatch(/const handleFundsArrived = useCallback\(\(\) => \{\s*void fetchBalance\(\);\s*\}, \[fetchBalance\]\);/);
    expect(SOURCE).toMatch(/const fetchBalance = useCallback\(async \(showFailureToast: boolean = false\) => \{/);
  });

  it('hands the sheet those callbacks, not an inline arrow', () => {
    expect(SOURCE).toMatch(/pollBalance=\{pollFundingBalances\}\s*onArrived=\{handleFundsArrived\}\s*\/>/);
    expect(SOURCE).not.toMatch(/onArrived=\{\(\) =>/);
  });
});
