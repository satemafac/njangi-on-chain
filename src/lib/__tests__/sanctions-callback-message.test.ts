/**
 * The callback page's words for a wallet the sanctions screen refuses.
 *
 * /api/zkLogin answers a blocked wallet with 403 and code SANCTIONS_BLOCKED
 * (sanctionsErrorBody() in src/lib/sanctions.ts). ZkLoginClient keeps that
 * code on the ZkLoginError it throws, and the callback page picks its message
 * with callbackFailureMessage. It used to fall through to "We couldn’t finish
 * signing you in", which reads as a glitch to retry. It now shows the same
 * wallet message the rest of the app uses for a blocked wallet. The screen
 * and its 403 are unchanged; so are the other failure messages.
 */
import { readFileSync } from 'fs';
import path from 'path';
import {
  callbackFailureMessage,
  SANCTIONS_BLOCKED,
  SIGNIN_FAILED_PAGE_MESSAGE,
  SIGNIN_OTHER_TAB,
  SIGNIN_OTHER_TAB_PAGE_MESSAGE,
} from '@/lib/auth-callback-outcome';
import { SANCTIONS_BLOCKED_MESSAGE } from '@/lib/sanctions-preflight';
import { ZkLoginError } from '@/services/zkLoginClient';

jest.mock('@/services/network-config', () => ({
  getCurrentNetwork: jest.fn(() => 'testnet'),
  getCurrentPackageId: jest.fn(() => '0xabc'),
  getNetworkConfig: jest.fn(() => ({ rpcUrl: 'https://rpc.invalid' })),
}));
jest.mock('@/services/circle-service', () => ({ getCircleTransactionPackageId: jest.fn() }));

const read = (file: string) => readFileSync(path.resolve(__dirname, '..', file), 'utf8');

/** What ZkLoginClient.handleCallback throws for a non-OK answer. */
const callbackError = (code: string, requireRelogin = false) =>
  new ZkLoginError(code, requireRelogin, { code, stage: 'handleCallback' });

describe('callbackFailureMessage: a wallet the sanctions screen refuses', () => {
  it('gets the wallet message the app uses elsewhere', () => {
    expect(SANCTIONS_BLOCKED_MESSAGE).toBe("This wallet can't use Njangi On-Chain.");
    expect(callbackFailureMessage(callbackError(SANCTIONS_BLOCKED))).toBe(SANCTIONS_BLOCKED_MESSAGE);
    // Even if a later change marked it "sign in again", the reason wins.
    expect(callbackFailureMessage(callbackError(SANCTIONS_BLOCKED, true))).toBe(SANCTIONS_BLOCKED_MESSAGE);
  });

  it('leaves the other messages as they were', () => {
    expect(callbackFailureMessage(callbackError(SIGNIN_OTHER_TAB))).toBe(SIGNIN_OTHER_TAB_PAGE_MESSAGE);
    expect(callbackFailureMessage(callbackError('HTTP_500'))).toBe(SIGNIN_FAILED_PAGE_MESSAGE);
    expect(callbackFailureMessage(new Error('Enoki zkp service error: 400'))).toBe(SIGNIN_FAILED_PAGE_MESSAGE);
    expect(callbackFailureMessage(null)).toBe(SIGNIN_FAILED_PAGE_MESSAGE);
  });

  it('matches the code the server sends', () => {
    expect(SANCTIONS_BLOCKED).toBe('SANCTIONS_BLOCKED');
    expect(read('sanctions.ts')).toMatch(/code: 'SANCTIONS_BLOCKED',/);
  });

  it('stays safe for the API route to import: only a module with no imports of its own', () => {
    const outcome = read('auth-callback-outcome.ts');
    expect(outcome.match(/^import .*$/gm)).toEqual(["import { SANCTIONS_BLOCKED_MESSAGE } from './sanctions-preflight';"]);
    expect(read('sanctions-preflight.ts')).not.toMatch(/^import /m);
  });
});
