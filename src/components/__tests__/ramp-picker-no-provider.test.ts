// NJA-4877: the ramp picker with no provider to offer said "No fiat on-ramp
// is currently available for your region. Please fund this wallet from
// another exchange." — jargon, and no way on. It now says it in plain words
// and, where the page passes onAddFunds, offers the exchange-transfer sheet.

import { readFileSync } from 'fs';
import { join } from 'path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ADD_FUNDS_FROM_EXCHANGE_LABEL, NO_RAMP_AVAILABLE_TEXT, NoRampAvailable } from '../RampPicker';

const SOURCE = readFileSync(join(process.cwd(), 'src/components/RampPicker.tsx'), 'utf8');

it('says buying is not available, in plain words, and points to an exchange', () => {
  expect(NO_RAMP_AVAILABLE_TEXT).toBe(
    "Buying crypto here isn't available right now. You can add funds to this wallet from an exchange instead.",
  );
  for (const text of [NO_RAMP_AVAILABLE_TEXT, ADD_FUNDS_FROM_EXCHANGE_LABEL]) {
    expect(text).not.toMatch(/fiat|on-?ramp|provider|region/i);
  }
});

it('offers "Add funds from an exchange" when the page can open that sheet', () => {
  const html = renderToStaticMarkup(createElement(NoRampAvailable, { onAddFunds: () => {} }));
  expect(html).toContain('Buying crypto here isn&#x27;t available right now.');
  expect(html).toContain(`>${ADD_FUNDS_FROM_EXCHANGE_LABEL}</button>`);
});

it('shows the words alone when the page has no such sheet', () => {
  const html = renderToStaticMarkup(createElement(NoRampAvailable, {}));
  expect(html).toContain('Buying crypto here isn&#x27;t available right now.');
  expect(html).not.toContain('<button');
});

it('is what the picker shows with no provider, and the old words are gone', () => {
  expect(SOURCE).toMatch(
    /if \(ordered\.length === 0\) \{[\s\S]{0,200}<NoRampAvailable onAddFunds=\{onAddFunds\}>\{regionSelect\}<\/NoRampAvailable>/,
  );
  expect(SOURCE).not.toMatch(/No fiat on-ramp/);
});
