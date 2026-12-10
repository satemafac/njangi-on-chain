/**
 * Join page speed on a phone. A friend opening an invite used to wait for
 * every script and a chain of chain reads (about 4–7 s on a mid phone)
 * before seeing anything but a spinner. These pin the two changes:
 *
 * - the server's read of the circle (the share card's read) is rendered in
 *   the first HTML: name, terms and, for a signed-out visitor when requests
 *   are open, how to sign in. Only what that read returned is shown;
 * - the page's own read skips the package-wide CircleCreated scan and the
 *   creation transaction when the circle has a CircleConfig, and starts the
 *   dynamic-field list with the object read.
 */

import { readFileSync } from 'fs';
import { join } from 'path';

const page = readFileSync(join(process.cwd(), 'src/pages/circle/[id]/join/index.tsx'), 'utf8');

describe('join page first paint', () => {
  it('reads the share card and the terms on the server, once', () => {
    expect(page).toContain('const details = await readInviteDetails(circleId, network, getReadingSuiClient(network));');
    expect(page).toContain('return { props: { invitePreview: details?.preview ?? null, inviteTerms: details?.terms ?? null } };');
    expect(page).toContain('return { props: { invitePreview: null, inviteTerms: null } };');
  });

  it('shows the server read while the page reads, and the spinner only without one', () => {
    expect(page).toMatch(/\{loading && invitePreview\?\.name \? \(/);
    expect(page).toMatch(/\) : loading \? \(\s*<>\s*<div className="border-b border-\[#ece4d7\] px-6 py-8 sm:px-8">\s*<span className=\{eyebrowClass\}>Join circle<\/span>/);
    // Rows appear only for what the server read; no default terms.
    expect(page).toContain('{invitePreview.contributionUsd !== null ? (');
    expect(page).toContain('{inviteTerms && inviteTerms.depositUsd !== null ? (');
    expect(page).toContain('{invitePreview.cycleLength !== null && inviteTerms && inviteTerms.cycleDay !== null ? (');
  });

  it('offers sign-in early only to a signed-out visitor, and only when requests are open', () => {
    expect(page).toContain('{inviteTerms?.requestsOpen === true && !isAuthenticated ? renderSignInSection() : null}');
    // The loaded page uses the same section.
    expect(page).toMatch(/\) : !isAuthenticated \? \(\s*renderSignInSection\(\)\s*\) : hasPendingRequest \? \(/);
  });

  it('skips the creation event scan and transaction for a circle with a config', () => {
    const configRead = page.indexOf('const configFields = await getCircleConfigFieldsFromDynamicFields(');
    const guard = page.indexOf('if (!configFields) {');
    const eventScan = page.indexOf('const circleEvents = await readAllEvents({');
    const txRead = page.indexOf('const txData = await client.getTransactionBlock({');
    expect(configRead).toBeGreaterThan(0);
    expect(guard).toBeGreaterThan(configRead);
    expect(eventScan).toBeGreaterThan(guard);
    expect(txRead).toBeGreaterThan(eventScan);
    // Still one config read, and a circle without one still stops on an unread day.
    expect(page.match(/getCircleConfigFieldsFromDynamicFields\(/g) ?? []).toHaveLength(1);
    expect(page).toContain("throw new Error('Join - no CircleConfig, and the creation transaction could not be read');");
  });

  it('starts the dynamic-field list with the object read', () => {
    const start = page.indexOf('const dynamicFieldsRead = listDynamicFields(id as string);');
    const objectRead = page.indexOf('const objectData = await readObject(');
    expect(start).toBeGreaterThan(0);
    expect(objectRead).toBeGreaterThan(start);
    expect(page).toContain('dynamicFieldsRead.catch(() => undefined);');
    expect(page).toContain('const dynamicFields = await dynamicFieldsRead;');
  });
});
