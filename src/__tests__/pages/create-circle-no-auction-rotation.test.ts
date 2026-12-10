/**
 * Create circle form: no "Rotation Style" / "Auction-based" choice.
 *
 * The form offered, under More settings, a "Rotation Style" select with
 * "Fixed Order" and "Auction-based" ("Members can bid for earlier
 * positions"). Picking it sent `rotation_style: 1`. The contract stores that
 * byte in the circle config and never reads it: the payout order comes from
 * the rotation order alone, and the auction entry points abort since v11. So
 * the option promised bidding that could not happen.
 *
 * Now the form has no such control and every circle is created with
 * `rotation_style: 0`. The wire field stays: create_circle_with_asset takes
 * it. A draft saved with `rotationStyle: 'auction-based'` still restores
 * (the restore keeps any extra key) and still creates with 0, because no code
 * on the page reads a rotation style from the form any more.
 *
 * Source-text assertions, as in create-circle-penalty-rules.test.ts: jest runs
 * `testEnvironment: 'node'` and cannot mount the page. readFileSync throws if
 * a file is missing, so a failed read cannot pass as "no control".
 */
import { readFileSync } from 'fs';
import path from 'path';

const PAGE = path.resolve(__dirname, '../../pages/create-circle.tsx');
const TYPES = path.resolve(__dirname, '../../types/circle.ts');

/** Comments explaining the rule must not trip it. */
const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const page = stripComments(readFileSync(PAGE, 'utf8'));

function builderBody(): string {
  const start = page.indexOf('const prepareCircleCreationData = (');
  const end = page.indexOf('\n};', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return page.slice(start, end);
}

describe('create-circle form: no auction rotation style', () => {
  it('is reading the create form, its builder and its draft restore', () => {
    expect(page).toContain('const prepareCircleCreationData = (');
    expect(page).toContain("const savedFormData = sessionStorage.getItem('createCircleFormData');");
    expect(page).toContain("t('create.moreSettings')");
  });

  it('renders no Rotation Style or Auction-based control', () => {
    expect(page).not.toMatch(/Rotation Style/i);
    expect(page).not.toMatch(/Auction-based/i);
    expect(page).not.toContain('auction-based');
    expect(page).not.toMatch(/bid for earlier positions/i);
  });

  it('creates every circle with rotation_style 0', () => {
    expect(page).toMatch(/const FIXED_ROTATION_STYLE = 0;/);
    const body = builderBody();
    expect(body).toContain('rotation_style: FIXED_ROTATION_STYLE,');
    expect(body.match(/rotation_style:/g)).toHaveLength(1);
  });

  it('a restored draft carrying rotationStyle "auction-based" still creates with 0', () => {
    // The restore parses the saved form as is, so a draft from before this
    // change loads with its extra key. Nothing on the page reads that key:
    // no form field, no default, no builder branch, so the wire value is the
    // constant above whatever the draft carried.
    expect(page).toContain('const parsed = JSON.parse(savedFormData) as CircleFormData;');
    expect(page).not.toMatch(/rotationStyle/);
    expect(page).not.toMatch(/RotationStyle/);
    expect(builderBody()).not.toMatch(/formData\.rotation/);
  });

  it('keeps the wire field the contract needs, and only the two circle types', () => {
    expect(page).toContain('rotation_style: contractData.rotation_style,');
    const map = page.slice(page.indexOf('const CYCLE_TYPE_MAP = {'), page.indexOf('} as const;', page.indexOf('const CYCLE_TYPE_MAP = {')));
    expect(map).toContain('rotational: 0,');
    expect(map).toContain("'smart-goal': 1,");
    expect(map).not.toMatch(/auction/);
  });
});

describe('src/types/circle.ts', () => {
  it('has no auction rotation style', () => {
    const types = stripComments(readFileSync(TYPES, 'utf8'));
    expect(types).toContain('export interface CircleFormData {');
    expect(types).not.toMatch(/RotationStyle|rotationStyle|auction-based/);
  });
});
