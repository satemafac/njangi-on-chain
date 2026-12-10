/**
 * Sign-out ends the server session, from every way of signing out.
 *
 * AuthContext.logout clears the browser's state first (the stored account
 * and the tab's signer), then calls endServerSession, and redirects only once
 * that call has settled. endServerSession never throws and has a timeout
 * (src/lib/__tests__/end-server-session.test.ts), so the redirect always
 * follows. The idle sign-out goes through the same logout.
 */

import { readFileSync } from 'fs';
import { join } from 'path';

const auth = readFileSync(join(process.cwd(), 'src/contexts/AuthContext.tsx'), 'utf8');

function body(start: string): string {
  const from = auth.indexOf(start);
  expect(from).toBeGreaterThan(-1);
  return auth.slice(from, auth.indexOf('\n  };', from));
}

describe('AuthContext sign-out', () => {
  const logout = body('const logout = () => {');

  it('clears the browser state before it calls the server', () => {
    const serverCall = logout.indexOf('endServerSession()');
    expect(serverCall).toBeGreaterThan(-1);
    for (const local of [
      "localStorage.removeItem('account')",
      "localStorage.removeItem('isAuthenticated')",
      "localStorage.removeItem('userAddress')",
      'clearSignerSession()',
      'setIsAuthenticated(false)',
    ]) {
      const at = logout.indexOf(local);
      expect(at).toBeGreaterThan(-1);
      expect(at).toBeLessThan(serverCall);
    }
  });

  it('redirects once the server call has settled, whatever its answer', () => {
    expect(logout).toMatch(
      /void endServerSession\(\)\.finally\(\(\) => \{\s+window\.location\.href = baseUrl;\s+\}\);/,
    );
    // No other redirect that could leave before the call is made.
    expect(logout.match(/window\.location\.href/g)).toHaveLength(1);
  });

  it('the idle sign-out uses the same logout', () => {
    expect(body('const handleAutoLogout = () => {')).toContain('logout();');
  });
});
