/**
 * Manage page: the payout-order editor shows members' names (NJA-4813).
 *
 * The rule is unit-tested in src/__tests__/lib/rotation-member-label.test.ts.
 * These checks pin the wiring: the editor labels each row with
 * rotationMemberLabel, and the manage page hands it the same name map the
 * round panel gets (memberNameMap, read from the circle's join requests).
 *
 * Source-text assertions because jest runs `testEnvironment: 'node'` with
 * `testMatch: ['**\/__tests__\/**\/*.test.ts']`: no jsdom and `.tsx` is not
 * matched. Same technique as circle-page-own-coin-amounts.test.ts.
 */
import { readFileSync } from 'fs';
import path from 'path';

/** Comments explain the rule; they must not trip it. */
const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const list = stripComments(
  readFileSync(path.resolve(__dirname, '../../components/RotationOrderList.tsx'), 'utf8'),
);
const page = stripComments(
  readFileSync(path.resolve(__dirname, '../../pages/circle/[id]/manage/index.tsx'), 'utf8'),
);

describe('payout-order editor: names (NJA-4813)', () => {
  it('labels each row with rotationMemberLabel, from the names it is given', () => {
    expect(list).toMatch(/import \{ rotationMemberLabel \} from '@\/lib\/rotation-member-label'/);
    expect(list).toMatch(/rotationMemberLabel\(member\.address, memberNames, shortenAddress\)/);
    expect(list).toMatch(/\{label\.primary\}/);
    expect(list).toMatch(/\{label\.secondary &&/);
  });

  it('no longer prints the bare short address as the row title', () => {
    expect(list).not.toMatch(/\{shortenAddress\(member\.address\)\}/);
  });

  it('passes the names down to every row', () => {
    expect(list).toMatch(/<SortableMember[\s\S]*?memberNames=\{memberNames\}[\s\S]*?\/>/);
  });

  it('still saves the order as addresses, never as the labels shown', () => {
    const save = /const handleSave = \(\) => \{([\s\S]*?)\n  \};/.exec(list);
    expect(save).not.toBeNull();
    expect(save?.[1]).toMatch(/memberList\.map\(member => member\.address\)/);
    expect(save?.[1]).toMatch(/onSaveOrder\(newOrderAddresses\)/);
    expect(save?.[1]).not.toMatch(/label|memberNames/);
  });

  it("is fed the manage page's memberNameMap", () => {
    const usage = /<RotationOrderList([\s\S]*?)\/>/.exec(page);
    expect(usage).not.toBeNull();
    expect(usage?.[1]).toMatch(/memberNames=\{memberNameMap\}/);
  });
});
