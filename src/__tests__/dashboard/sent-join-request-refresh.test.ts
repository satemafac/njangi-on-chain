// Source guards for the just-approved member's missing circle (NJA-4877):
// the dashboard trusted its saved list for 10 minutes, so a request approved
// inside that window left the new circle off with nothing to say why.

import fs from 'fs';
import path from 'path';

const ROOT = path.join(__dirname, '..', '..');
const DASHBOARD = fs.readFileSync(path.join(ROOT, 'pages', 'dashboard.tsx'), 'utf8');
const HOOK = fs.readFileSync(path.join(ROOT, 'hooks', 'useSentJoinRequests.ts'), 'utf8');
const JOIN = fs.readFileSync(path.join(ROOT, 'pages', 'circle', '[id]', 'join', 'index.tsx'), 'utf8');

describe('dashboard: a join request answered after the saved list (NJA-4877)', () => {
  it('marks the list as the saved one at both places that skip the load, and clears it when a load runs', () => {
    expect(
      DASHBOARD.match(
        /circlesShownFromFreshCache\.current = true;\s*console\.log\('Using fresh cached data, skipping fetch'\);/g,
      )?.length,
    ).toBe(2);
    expect(DASHBOARD).toMatch(
      /This load reads the list[^\n]*\n[^\n]*\n\s*circlesShownFromFreshCache\.current = false;\s*\n\s*\/\/ If we have cached data but it's stale/,
    );
  });

  it('reads the list again once, only while the saved list is on screen', () => {
    const effect = DASHBOARD.slice(
      DASHBOARD.indexOf('const sentJoinRequests = useSentJoinRequests('),
      DASHBOARD.indexOf('}, [sentJoinRequests.answered]);'),
    );
    expect(effect).toMatch(
      /if \(sentJoinRequests\.answered\.length === 0 \|\| !circlesShownFromFreshCache\.current\) return;\s*circlesShownFromFreshCache\.current = false;/,
    );
    expect(effect).toMatch(/setIsBackgroundRefreshing\(true\);\s*void fetchUserCircles\(true\);/);
  });

  it('shows each request still pending as waiting, linked to its invite page', () => {
    expect(DASHBOARD).toMatch(/sentJoinRequests\.waiting\.map\(\(request\) =>/);
    expect(DASHBOARD).toMatch(/href=\{`\/circle\/\$\{request\.circleId\}\/join`\}/);
    expect(DASHBOARD).toMatch(/\{sentJoinRequestText\(request\)\}/);
  });

  it('asks about each unlisted request once per account, and forgets answered and listed ones', () => {
    expect(HOOK).toMatch(/\}, \[key, network, userAddress\]\);/);
    expect(HOOK).toMatch(/checkSentJoinRequest\(window\.fetch\.bind\(window\)/);
    expect(HOOK).toMatch(/forgetSentJoinRequests\(window\.localStorage, network, userAddress, answered\);/);
    expect(HOOK).toMatch(/forgetSentJoinRequests\(window\.localStorage, network, userAddress, shown\);/);
    // An unknown check is neither waiting nor answered.
    expect(HOOK).toMatch(/check === 'answered'/);
    expect(HOOK).toMatch(/check === 'pending'/);
    expect(HOOK).not.toMatch(/check === 'unknown'/);
  });
});

describe('join page: remembers the request it sent or found pending (NJA-4877)', () => {
  it('remembers on a sent request and on a pending answer, never on a failed check', () => {
    expect(JOIN).toMatch(/setHasPendingRequest\(true\);\s*rememberJoinRequest\(\);/);
    expect(JOIN).toMatch(/if \(check\.hasPendingRequest\) rememberJoinRequest\(\);/);
    expect(JOIN.match(/rememberJoinRequest\(\);/g)?.length).toBe(2);
    expect(JOIN).toMatch(/rememberSentJoinRequest\(window\.localStorage, getCurrentNetwork\(\), userAddress,/);
  });
});
