// checkPayShortfall (pay-shortfall.ts): the round panel's check before Pay
// builds anything. The answers are shaped like readBalance's (coins plus the
// address balance as totalBalance, with the parts); synthetic values only,
// nothing reaches the network.

import { checkPayShortfall } from '@/lib/pay-shortfall';
import { DICTIONARIES } from '@/lib/i18n';

const SHARE = 5_000_000n; // 5 USDC

/** A readBalance answer: coins plus the address balance. */
const held = (coins: string, addressBalance: string | null) => async () => ({
  coinType: `0x${'ab'.repeat(32)}::usdc::USDC`,
  coinBalance: coins,
  addressBalance,
  totalBalance: (BigInt(coins) + BigInt(addressBalance ?? '0')).toString(),
  coinObjectCount: coins === '0' ? 0 : 1,
});

describe('checkPayShortfall', () => {
  it('is covered when coins alone hold the share', async () => {
    await expect(checkPayShortfall(held('5000000', '0'), SHARE)).resolves.toEqual({ kind: 'covered' });
  });

  it('counts the address balance: USDC held only there covers the share', async () => {
    await expect(checkPayShortfall(held('0', '5000000'), SHARE)).resolves.toEqual({ kind: 'covered' });
    await expect(checkPayShortfall(held('2000000', '3000000'), SHARE)).resolves.toEqual({ kind: 'covered' });
  });

  it('says how much is missing when coins plus the address balance fall short', async () => {
    await expect(checkPayShortfall(held('1000000', '1500000'), SHARE)).resolves.toEqual({
      kind: 'short',
      missing: 2_500_000n,
    });
    await expect(checkPayShortfall(held('0', '0'), SHARE)).resolves.toEqual({ kind: 'short', missing: SHARE });
  });

  it('claims no shortfall when the address balance went unreported: coins alone prove nothing', async () => {
    const coinsOnly = await checkPayShortfall(held('1000000', null), SHARE);
    expect(coinsOnly.kind).toBe('unread');
  });

  it('claims no shortfall when the balance could not be read: a failed read is not zero', async () => {
    const failure = new Error('balance read failed');
    const failed = await checkPayShortfall(() => Promise.reject(failure), SHARE);
    expect(failed).toEqual({ kind: 'unread', error: failure });

    const garbled = await checkPayShortfall(async () => ({ totalBalance: 'not a number' }), SHARE);
    expect(garbled.kind).toBe('unread');

    const empty = await checkPayShortfall(async () => undefined, SHARE);
    expect(empty.kind).toBe('unread');
  });

  it('a share of nothing is always covered', async () => {
    await expect(checkPayShortfall(held('0', '0'), 0n)).resolves.toEqual({ kind: 'covered' });
  });
});

describe('the shortfall line', () => {
  it('reads plainly in English and French, with the amount in the round’s own coin', () => {
    expect(DICTIONARIES.en['escrow.pay.shortfall']).toBe('You need {amount} more to pay your share.');
    expect(DICTIONARIES.fr['escrow.pay.shortfall']).toBe('Il vous manque {amount} pour verser votre part.');
    expect(DICTIONARIES.en['escrow.pay.addFunds']).toBe('Add funds');
    expect(DICTIONARIES.fr['escrow.pay.addFunds']).toBe('Ajouter des fonds');
  });
});
