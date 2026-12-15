/**
 * What the order-events webhook keeps from an event
 * (src/lib/onramp-order-events.ts): both payload shapes Coinbase documents,
 * from PROCESSING on only, one key per delivery.
 */
import { deliveryKey, isRecordedStatus, orderRecordFrom } from '../onramp-order-events';

// Synthetic values throughout: not a real order, wallet or buyer.
const WALLET = `0x${'12'.repeat(32)}`;
const REF = 'sandbox-' + 'f0'.repeat(32);

const HEADLESS = {
  orderId: 'order-1',
  eventType: 'onramp.transaction.success',
  paymentTotal: '5',
  paymentSubtotal: '4.88',
  paymentCurrency: 'USD',
  paymentMethod: 'GUEST_CHECKOUT_APPLE_PAY',
  purchaseAmount: '4.880000',
  purchaseCurrency: 'USDC',
  fees: [{ feeType: 'FEE_TYPE_EXCHANGE', feeAmount: '0.12', feeCurrency: 'USD' }],
  destinationAddress: WALLET,
  destinationNetwork: 'sui',
  status: 'ONRAMP_ORDER_STATUS_COMPLETED',
  txHash: 'digest-1',
  updatedAt: '2026-12-15T10:35:00Z',
  partnerUserRef: REF,
};

const TRANSACTION = {
  transactionId: 'tx-1',
  eventType: 'onramp.transaction.updated',
  paymentTotal: { currency: 'USD', value: '5' },
  purchaseAmount: { currency: 'USDC', value: '4.81' },
  purchaseCurrency: 'USDC',
  purchaseNetwork: 'sui',
  status: 'ONRAMP_TRANSACTION_STATUS_IN_PROGRESS',
  walletAddress: WALLET,
  completedAt: '0001-01-01T00:00:00Z',
  partnerUserRef: 'f0'.repeat(32),
};

describe('orderRecordFrom', () => {
  it('reads a Headless (Apple Pay) order event', () => {
    expect(orderRecordFrom(HEADLESS)).toEqual({
      eventType: 'onramp.transaction.success',
      orderId: 'order-1',
      status: 'ONRAMP_ORDER_STATUS_COMPLETED',
      paymentTotal: '5',
      paymentCurrency: 'USD',
      purchaseAmount: '4.880000',
      purchaseCurrency: 'USDC',
      network: 'sui',
      txHash: 'digest-1',
      destinationAddress: WALLET,
      sandbox: true,
      partnerUserRef: REF,
      updatedAt: '2026-12-15T10:35:00Z',
    });
  });

  it('reads a transaction-shaped event with { value, currency } amounts', () => {
    expect(orderRecordFrom(TRANSACTION)).toMatchObject({
      eventType: 'onramp.transaction.updated',
      orderId: 'tx-1',
      status: 'ONRAMP_TRANSACTION_STATUS_IN_PROGRESS',
      paymentTotal: '5',
      paymentCurrency: 'USD',
      purchaseAmount: '4.81',
      purchaseCurrency: 'USDC',
      network: 'sui',
      destinationAddress: WALLET,
      sandbox: false,
    });
  });

  it('takes the event type from the header when the body has none', () => {
    const body: Record<string, unknown> = { ...HEADLESS };
    delete body.eventType;
    expect(orderRecordFrom(body, 'onramp.transaction.updated')?.eventType).toBe('onramp.transaction.updated');
  });

  it.each([
    ['not an object', 'x'],
    ['an array', [HEADLESS]],
    ['null', null],
    ['an offramp event', { ...HEADLESS, eventType: 'offramp.transaction.success' }],
    ['a wallet event', { ...HEADLESS, eventType: 'wallet.activity.detected' }],
    ['no id', { ...HEADLESS, orderId: undefined }],
    ['no status', { ...HEADLESS, status: '' }],
  ])('ignores %s', (_label, body) => {
    expect(orderRecordFrom(body)).toBeNull();
  });
});

describe('isRecordedStatus', () => {
  it.each([
    ['ONRAMP_ORDER_STATUS_PROCESSING'],
    ['ONRAMP_ORDER_STATUS_COMPLETED'],
    ['ONRAMP_ORDER_STATUS_FAILED'],
    ['ONRAMP_TRANSACTION_STATUS_IN_PROGRESS'],
    ['ONRAMP_TRANSACTION_STATUS_SUCCESS'],
    ['ONRAMP_TRANSACTION_STATUS_FAILED'],
  ])('records %s (payment committed)', (status) => {
    expect(isRecordedStatus(status)).toBe(true);
  });

  it.each([
    ['ONRAMP_ORDER_STATUS_PENDING_AUTH'],
    ['ONRAMP_ORDER_STATUS_PENDING_VERIFICATION'],
    ['ONRAMP_ORDER_STATUS_PENDING_PAYMENT'],
    ['ONRAMP_TRANSACTION_STATUS_CREATED'],
    ['completed'],
    ['SOMETHING_NEW'],
  ])('does not record %s', (status) => {
    expect(isRecordedStatus(status)).toBe(false);
  });
});

describe('deliveryKey', () => {
  const record = orderRecordFrom(HEADLESS)!;

  it("uses Coinbase's event id when sent", () => {
    expect(deliveryKey(record, ' evt-9 ')).toBe('event:evt-9');
  });

  it('falls back to the order, event type and status', () => {
    expect(deliveryKey(record)).toBe('order:order-1:onramp.transaction.success:ONRAMP_ORDER_STATUS_COMPLETED');
    expect(deliveryKey(record, '')).toBe(deliveryKey(record));
  });
});
