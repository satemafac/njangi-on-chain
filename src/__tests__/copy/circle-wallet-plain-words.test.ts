/**
 * "The circle's wallet", not "custody wallet", where members and organizers
 * read it.
 *
 * Six spots said "custody wallet" (or "Custody wallet information"): the
 * manage page's balances card, its close-the-circle and stop-the-circle
 * toasts, and the swap form's toast, step 2 note and destination label. Each
 * error line says the wallet couldn't be loaded or hasn't loaded: that is
 * what the app knows when its read came back empty, never that anything is
 * missing on chain.
 *
 * Source-text assertions because jest runs `testEnvironment: 'node'` and
 * matches only `.test.ts`: no jsdom, and `.tsx` files are not tests.
 */
import { readFileSync } from 'fs';
import path from 'path';
import { extractUserFacingText } from '../../../scripts/lib/copy-guard';

const root = path.resolve(__dirname, '../../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

const MANAGE = 'src/pages/circle/[id]/manage/index.tsx';
const SWAP = 'src/components/SimplifiedSwapUI.tsx';

const manage = read(MANAGE);
const swap = read(SWAP);

const between = (text: string, from: string, to: string): string => {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start + from.length);
  return start >= 0 && end > start ? text.slice(start, end) : '';
};

const visible = (file: string, source: string): string[] =>
  extractUserFacingText(file, source).map((segment) => segment.text);

const LOAD_ERROR = "The circle's wallet couldn't be loaded. Refresh and try again.";

// Each spot, found by the code around it (not by its words), with the
// line it must now say.
const spots: Array<[string, string, string, string]> = [
  [
    'manage, balances card',
    MANAGE,
    between(manage, '{!circle.custody?.walletId ? (', '<div className="space-y-4 sm:space-y-5">'),
    '<p>The circle&rsquo;s wallet hasn&rsquo;t loaded. Refresh if this persists.</p>',
  ],
  [
    'manage, close-the-circle toast',
    MANAGE,
    between(manage, 'const handleCompleteCircle = async () => {', 'const closeWalletId = circle.custody.walletId;'),
    `toast.error(${JSON.stringify(LOAD_ERROR)});`,
  ],
  [
    'manage, stop-the-circle toast',
    MANAGE,
    between(manage, 'const handleExecuteRecovery = async () => {', 'const recoveryWalletId = circle.custody.walletId;'),
    `toast.error(${JSON.stringify(LOAD_ERROR)});`,
  ],
  [
    'swap form, deposit toast',
    SWAP,
    between(swap, 'if (!walletId) {', "console.error('Missing walletId for deposit');"),
    `toast.error(${JSON.stringify(LOAD_ERROR)}, { id: 'deposit-step' });`,
  ],
  [
    'swap form, step 2 note',
    SWAP,
    between(swap, "{transactionStep === 'deposit' && (", "{transactionStep === 'deposit' && ("),
    "<span>Step 2: Pay the swapped USDC into the circle as {currentDepositPaid ? 'your contribution' : 'your security deposit'}.</span>",
  ],
  [
    'swap form, destination label',
    SWAP,
    between(swap, '<span>Destination:</span>', '</div>'),
    '<span className="font-semibold text-soot">The circle&apos;s wallet</span>',
  ],
];

describe("the circle's wallet, in plain words", () => {
  it.each(spots)('%s: found, says the new line', (name, _file, region, line) => {
    expect([name, region.length > 0]).toEqual([name, true]);
    expect([name, region.includes(line)]).toEqual([name, true]);
  });

  it.each(spots)('%s: no "custody" in what it shows', (name, file, region) => {
    const hits = visible(file, region).filter((text) => /custody/i.test(text));
    expect([name, hits]).toEqual([name, []]);
  });

  it('the swap form shows no "custody" anywhere', () => {
    expect(visible(SWAP, swap).filter((text) => /custody/i.test(text))).toEqual([]);
  });

  it('error lines say the wallet did not load, never that it is missing', () => {
    for (const source of [manage, swap]) {
      expect(source).not.toMatch(/wallet (?:ID )?(?:information )?(?:is )?not available|wallet information is unavailable|wallet couldn't be found/i);
    }
  });
});
