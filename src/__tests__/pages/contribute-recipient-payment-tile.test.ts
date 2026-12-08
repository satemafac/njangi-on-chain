/**
 * W15 follow-up: the phone Payment tile on the contribute page showed
 * "Share: 0.10 USDC" under the recipient's own status. The recipient pays
 * nothing into their own round, so for them the tile shows no amount line;
 * every other member keeps "Share: …" (or "Deposit: …" before the deposit).
 *
 * The page is too large to mount here (jest runs in node with no .tsx
 * rendering), so this guard reads its source with comments stripped. The
 * status itself comes from the round panel (round-member-status.ts).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const PAGE = stripComments(
  readFileSync(join(process.cwd(), 'src/pages/circle/[id]/contribute/index.tsx'), 'utf8'),
);

describe("contribute page: the recipient's phone Payment tile shows no share", () => {
  it('has no amount line for the recipient once the deposit is paid', () => {
    expect(PAGE).toMatch(
      /const mobilePaymentAmountLabel: string \| null = !circle \|\| depositStatusUnreadable\s*\? 'Unavailable'\s*: userDepositPaid && roundStatus === 'recipient'\s*\? null\s*: `\$\{!userDepositPaid \? 'Deposit' : 'Share'\}: \$\{/,
    );
  });

  it('renders the line only when there is one', () => {
    expect(PAGE).toMatch(
      /\{mobilePaymentAmountLabel && \(\s*<p className="mt-1 text-xs text-slate-500">\{mobilePaymentAmountLabel\}<\/p>\s*\)\}/,
    );
    expect(PAGE.match(/\{mobilePaymentAmountLabel\}/g)).toHaveLength(1);
  });

  it('keeps the share line for everyone else: only the recipient status removes it', () => {
    expect(PAGE.match(/roundStatus === 'recipient'/g)).toHaveLength(1);
  });
});
