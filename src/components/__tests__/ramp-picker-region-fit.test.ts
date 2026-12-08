// NJA-4877: inside the contribute page's narrow card on a 375 px phone, the
// picker's Region select (sized by its longest region name) ran 34 px past the
// card's edge. The row may now shrink: the label is capped at its container's
// width and the select gives up width instead of overflowing. Wide screens
// look the same, because there the select's own width already fits.

import { readFileSync } from 'fs';
import { join } from 'path';

const SOURCE = readFileSync(join(process.cwd(), 'src/components/RampPicker.tsx'), 'utf8');

it('caps the Region row at its container and keeps the word whole', () => {
  expect(SOURCE).toMatch(
    /<label className="flex min-w-0 max-w-full items-center gap-2 text-xs text-gray-500">\s*<span className="shrink-0 font-medium">Region<\/span>/,
  );
});

it('lets the select shrink instead of running past the card', () => {
  expect(SOURCE).toMatch(/className="min-w-0 max-w-full rounded-md border[^"]*"\s*data-testid="ramp-picker-region"/);
});
