// insufficientBalanceUserMessage (user-error-messages.ts): one plain line for
// every "not enough in the wallet" refusal. The raw refusals name the coin's
// full type, and the Sui SDK's also names the member's address; neither may
// reach a toast. Synthetic ids only; nothing here reaches the network.

import { readFileSync } from 'fs';
import { join } from 'path';
import { Transaction } from '@mysten/sui/transactions';
import { preparePaymentCoin } from '@/lib/payment-coin-builder';
import { InsufficientDepositBalanceError } from '@/lib/security-deposit-tx';
import { InsufficientCoinBalanceError } from '@/lib/v11-circle-tx';
import {
  INSUFFICIENT_BALANCE_USER_MESSAGE,
  humanizeErrorMessage,
  insufficientBalanceUserMessage,
} from '@/lib/user-error-messages';

const OWNER = `0x${'1'.repeat(64)}`;
const USDC = `0x${'ab'.repeat(32)}::usdc::USDC`;

// The three wordings, as their sources write them (pinned to the installed
// SDKs below).
const BUILDER = `Insufficient ${USDC} balance: need 5000000 but wallet holds 0.`;
const SDK_2X = `Insufficient balance of ${USDC} for owner ${OWNER}. Required: 5000000, Available: 0`;
const SDK_1X = `Not enough coins of type ${USDC} to satisfy requested balance`;

const leaksNothing = (line: string | null) => {
  expect(line).not.toBeNull();
  expect(line).not.toContain('0x');
  expect(line).not.toContain('::');
  expect(line).not.toContain(OWNER.slice(2, 12));
};

describe('insufficientBalanceUserMessage', () => {
  it.each([
    ['the payment builder', BUILDER],
    ['the 2.x SDK (address balance)', SDK_2X],
    ['the 1.x SDK (JSON-RPC fallback)', SDK_1X],
  ])('gives the plain line, with no coin type or address, for %s', (_source, raw) => {
    const line = insufficientBalanceUserMessage(new Error(raw));
    expect(line).toBe(INSUFFICIENT_BALANCE_USER_MESSAGE);
    leaksNothing(line);
    expect(insufficientBalanceUserMessage(raw)).toBe(INSUFFICIENT_BALANCE_USER_MESSAGE);
  });

  it('recognizes a refusal wrapped in another error', () => {
    const wrapped = Object.assign(new Error('build failed'), {
      cause: Object.assign(new Error('transport'), { cause: new Error(SDK_2X) }),
    });
    expect(insufficientBalanceUserMessage(wrapped)).toBe(INSUFFICIENT_BALANCE_USER_MESSAGE);
  });

  it('leaves every other error alone, including the builders\' own plain refusals', () => {
    for (const other of [
      new Error('Insufficient gas'),
      new Error('InsufficientCoinBalance in command 1'),
      new InsufficientDepositBalanceError(50_000_000n, 20_000_000n, 'USDC'),
      new InsufficientCoinBalanceError(5_000_000n, 0n, USDC),
      new Error('Something else'),
      null,
      undefined,
      42,
    ]) {
      expect(insufficientBalanceUserMessage(other)).toBeNull();
    }
  });

  it('is what humanizeErrorMessage shows for such a refusal', () => {
    expect(humanizeErrorMessage(SDK_2X)).toBe(INSUFFICIENT_BALANCE_USER_MESSAGE);
    expect(humanizeErrorMessage(BUILDER)).toBe(INSUFFICIENT_BALANCE_USER_MESSAGE);
    expect(humanizeErrorMessage('A plain sentence.')).toBe('A plain sentence.');
  });
});

describe('the wordings it recognizes are the ones the code throws', () => {
  it('the payment builder', async () => {
    const client = {
      getCoins: jest.fn().mockResolvedValue({ data: [], hasNextPage: false, nextCursor: null }),
      getBalance: jest.fn().mockResolvedValue({ coinType: USDC, totalBalance: '0', coinBalance: '0', addressBalance: '0' }),
    };
    const txb = new Transaction();
    txb.setSender(OWNER);
    const refusal = await preparePaymentCoin({
      txb,
      client: client as never,
      owner: OWNER,
      coinType: USDC,
      amount: 5_000_000n,
    }).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(Error);
    expect((refusal as Error).message).toContain(USDC);
    expect(insufficientBalanceUserMessage(refusal)).toBe(INSUFFICIENT_BALANCE_USER_MESSAGE);
  });

  // Both SDKs are read as installed: if an upgrade rewords a refusal, this
  // fails before a raw coin type or address can reach a toast.
  const sdkSource = (path: string) => readFileSync(join(process.cwd(), 'node_modules', path), 'utf8');

  it('@mysten/sui 2.x (CoinWithBalance resolver)', () => {
    expect(sdkSource('@mysten/sui-v2/dist/transactions/intents/CoinWithBalance.mjs')).toContain(
      'Insufficient balance of ${coinType} for owner ${owner}. Required: ${balance}',
    );
  });

  it('@mysten/sui 1.x (CoinWithBalance resolver)', () => {
    expect(sdkSource('@mysten/sui/dist/esm/transactions/intents/CoinWithBalance.js')).toContain(
      'Not enough coins of type ${coinType} to satisfy requested balance',
    );
  });
});

describe('where payments, deposits and sends are refused, the toast uses it', () => {
  const source = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

  it('the round panel (share payment, collect and the other round actions)', () => {
    const panel = source('src/components/CycleEscrowPanel.tsx');
    const run = panel.slice(panel.indexOf('const runWithSigner = useCallback('), panel.indexOf('const updateOpenLock'));
    const shortfall = run.indexOf('insufficientBalanceUserMessage(err) ??');
    expect(shortfall).toBeGreaterThan(-1);
    expect(shortfall).toBeLessThan(run.indexOf("t('toast.genericError'"));
  });

  it('the security deposit on the contribute page (both deposit paths and the swap-and-deposit)', () => {
    const page = source('src/pages/circle/[id]/contribute/index.tsx');
    expect(page.match(/insufficientBalanceUserMessage\(depositErr\) \?\?/g)).toHaveLength(2);
    expect(page).toContain("insufficientBalanceUserMessage(error) ??\n        (error instanceof Error ? error.message : 'One-click swap + deposit failed.');");
  });

  it('Send and Cash out (AuthContext.sendTokens)', () => {
    const auth = source('src/contexts/AuthContext.tsx');
    const send = auth.slice(auth.indexOf('const sendTokens = async'));
    expect(send).toContain('const shortfall = insufficientBalanceUserMessage(error);');
    expect(send).toContain('throw shortfall ? Object.assign(new Error(shortfall), { cause: error }) : error;');
  });
});
