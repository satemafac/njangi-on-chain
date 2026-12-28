/**
 * The round panel, Send and Cash out when this tab's signer is another account
 * than the page shows.
 *
 * The hook side is in use-zklogin-signer-other-account.test.ts: on a mismatch
 * it is not ready and reports the SHOWN account as `userAddress`. Here:
 * - the panel's status reads the hook's `userAddress` first, so it now names
 *   the person the header names;
 * - each money button's line says "… as this account" on a mismatch, and
 *   keeps #254's "Sign in again to …" with no signer;
 * - AuthContext publishes the shown account and never sends from another one
 *   (Send and Cash out both go through sendTokens);
 * - the comparison never writes localStorage.
 * The panel is too large to render without a React renderer, so its wiring is
 * read from source, beside the hook's behaviour tests. Addresses are synthetic.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { DICTIONARIES } from '@/lib/i18n';
import { SIGN_IN_AGAIN_KEYS, SIGN_IN_AS_THIS_ACCOUNT_KEYS, type MoneyButton } from '@/lib/money-press';
import {
  getShownAccount,
  onShownAccountChange,
  publishShownAccount,
  shortAccount,
  signerIsAnotherAccount,
} from '@/lib/signer-account';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const panel = read('src/components/CycleEscrowPanel.tsx');
const auth = read('src/contexts/AuthContext.tsx');

describe('the round panel on a mismatch', () => {
  it('reads the pause reason from the hook it already uses', () => {
    const hook = panel.indexOf('const { isReady, userAddress, recheckSigner, signAndExecute } = useZkLoginSigner();');
    const reason = panel.indexOf('const signerPause = signerPauseReason({ isReady, userAddress });');
    expect(hook).toBeGreaterThan(-1);
    expect(reason).toBeGreaterThan(hook);
  });

  it('describes the shown account: the status reads the hook address first', () => {
    expect(panel).toContain("const statusViewer = (userAddress ?? viewerAddress ?? '').toLowerCase();");
    // The buttons read the same viewer: the hook's address first, then the
    // signed-in viewer the page passed, so a tab with no signer never offers
    // the collector a pay button for their own round.
    expect(panel).toContain("const roundViewer = (userAddress ?? viewerAddress ?? '').toLowerCase();");
    expect(panel).toContain('const userHasPaid = !!roundViewer &&');
    expect(panel).toContain('const isUserRecipient = !!roundViewer && !!recipient &&');
  });

  it('says "as this account" by each money button, and keeps #254\'s line with no signer', () => {
    const helper = panel.slice(panel.indexOf('const signInAgainLine = (button: MoneyButton) =>'));
    const body = helper.slice(0, helper.indexOf(') : null;'));
    expect(body).toContain("signerPause === 'other-account' ? (");
    expect(body.indexOf('{t(SIGN_IN_AS_THIS_ACCOUNT_KEYS[button])}')).toBeLessThan(
      body.indexOf('{t(SIGN_IN_AGAIN_KEYS[button])}'),
    );
  });

  it('has the lines in English and French', () => {
    const en: Record<MoneyButton, string> = {
      pay: 'Sign in again to pay your share as this account.',
      collect: 'Sign in again to collect your payout as this account.',
      sendBack: 'Sign in again to send the contributions back as this account.',
      cancel: 'Sign in again to cancel the round and send the shares back as this account.',
      advance: 'Sign in again to move the circle on to the next member as this account.',
      open: 'Sign in again to open the round as this account.',
    };
    for (const button of Object.keys(SIGN_IN_AGAIN_KEYS) as MoneyButton[]) {
      expect(DICTIONARIES.en[SIGN_IN_AS_THIS_ACCOUNT_KEYS[button]]).toBe(en[button]);
      expect(DICTIONARIES.fr[SIGN_IN_AS_THIS_ACCOUNT_KEYS[button]]).toMatch(/^Reconnectez-vous avec ce compte pour /);
    }
  });
});

describe('AuthContext', () => {
  it('publishes the account the page shows, outside the restore', () => {
    expect(auth).toMatch(/useEffect\(\(\) => \{\s+publishShownAccount\(userAddress\);\s+\}, \[userAddress\]\);/);
    const restore = auth.slice(
      auth.indexOf('// Load saved authentication state on mount'),
      auth.indexOf('// Persist state changes to localStorage'),
    );
    expect(restore.indexOf('publishShownAccount')).toBeGreaterThan(restore.indexOf('}, [zkLogin]);'));
  });

  it('never sends from a signer that is not the account shown (Send and Cash out)', () => {
    const send = auth.slice(auth.indexOf('const sendTokens = async'));
    const check = send.indexOf('if (signerIsAnotherAccount(signerSession.userAddress, userAddress)) {');
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(send.indexOf('signAndExecuteWithZkLogin('));
    expect(send).toContain('throw new Error(SEND_OTHER_ACCOUNT_MESSAGE);');
  });
});

describe('signer-account', () => {
  afterEach(() => publishShownAccount(null));

  it('a mismatch is two present addresses that differ, in any letter case', () => {
    const a = `0x${'aa'.repeat(32)}`;
    const b = `0x${'bb'.repeat(32)}`;
    expect(signerIsAnotherAccount(a, b)).toBe(true);
    expect(signerIsAnotherAccount(a, a.toUpperCase().replace('0X', '0x'))).toBe(false);
    expect(signerIsAnotherAccount(a, null)).toBe(false);
    expect(signerIsAnotherAccount(null, b)).toBe(false);
    expect(signerIsAnotherAccount(a, '')).toBe(false);
  });

  it('tells listeners when the shown account changes, and only then', () => {
    const heard = jest.fn();
    const stop = onShownAccountChange(heard);
    publishShownAccount('0xone');
    publishShownAccount('0xone');
    publishShownAccount('');
    expect(getShownAccount()).toBeNull();
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    publishShownAccount('0xtwo');
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('shortens an address for a sentence', () => {
    expect(shortAccount(`0x${'CC'.repeat(32)}`)).toBe('0xcccccc…cccc');
  });

  it('nothing on the mismatch path writes localStorage', () => {
    for (const path of ['src/lib/signer-account.ts', 'src/components/SignedInElsewhereBanner.tsx']) {
      expect(read(path)).not.toMatch(/localStorage\./);
    }
  });
});
