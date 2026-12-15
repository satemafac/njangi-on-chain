// onramp-order-events.ts: what the order-events webhook keeps from one of
// Coinbase's onramp transaction events.
//
// The webhook only records. It never moves funds, signs, notifies anyone or
// calls Coinbase: the USDC goes from Coinbase straight to the member's own
// wallet, and Add funds sees it arrive from the wallet's balance.
//
// Coinbase's advice is to record an order from PROCESSING on, once the
// buyer committed payment. Earlier states (verification, awaiting payment)
// and orders abandoned before payment are left out: they never send a
// final event.

/** Event types this webhook reads; any other type is acknowledged and dropped. */
export const ONRAMP_EVENT_TYPES = [
  'onramp.transaction.created',
  'onramp.transaction.updated',
  'onramp.transaction.success',
  'onramp.transaction.failed',
] as const;

/**
 * Statuses from PROCESSING on, for Headless orders (ONRAMP_ORDER_STATUS_*)
 * and for the transaction-shaped events (ONRAMP_TRANSACTION_STATUS_*).
 */
const RECORDED_STATUSES = new Set([
  'ONRAMP_ORDER_STATUS_PROCESSING',
  'ONRAMP_ORDER_STATUS_COMPLETED',
  'ONRAMP_ORDER_STATUS_FAILED',
  'ONRAMP_TRANSACTION_STATUS_IN_PROGRESS',
  'ONRAMP_TRANSACTION_STATUS_SUCCESS',
  'ONRAMP_TRANSACTION_STATUS_FAILED',
]);

/** One event, as the webhook keeps it. No raw reference or full address. */
export interface OnrampOrderRecord {
  eventType: string;
  orderId: string;
  status: string;
  paymentTotal?: string;
  paymentCurrency?: string;
  purchaseAmount?: string;
  purchaseCurrency?: string;
  network?: string;
  txHash?: string;
  /** The wallet Coinbase sends to; logged masked only. */
  destinationAddress?: string;
  /** Sandbox orders carry Coinbase's "sandbox-" reference prefix. */
  sandbox: boolean;
  /** The buyer reference, kept only to be hashed for logs. */
  partnerUserRef?: string;
  updatedAt?: string;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** "12.5" or { value: "12.5", currency: "USD" } → its value and currency. */
function amount(value: unknown): { value?: string; currency?: string } {
  if (typeof value === 'string' || typeof value === 'number') return { value: String(value) };
  if (value && typeof value === 'object') {
    const { value: v, currency } = value as { value?: unknown; currency?: unknown };
    return { value: text(typeof v === 'number' ? String(v) : v), currency: text(currency) };
  }
  return {};
}

/**
 * The record for one event body, or null when it is not an onramp event
 * with an id and a status. Reads both payload shapes Coinbase documents:
 * Headless orders (orderId, flat amounts, destinationAddress) and
 * transactions (transactionId, { value, currency } amounts, walletAddress).
 */
export function orderRecordFrom(body: unknown, headerEventType?: string): OnrampOrderRecord | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const event = body as Record<string, unknown>;
  const eventType = text(event.eventType) ?? text(headerEventType);
  if (!eventType || !(ONRAMP_EVENT_TYPES as readonly string[]).includes(eventType)) return null;
  const orderId = text(event.orderId) ?? text(event.transactionId);
  const status = text(event.status);
  if (!orderId || !status) return null;

  const paymentTotal = amount(event.paymentTotal);
  const purchaseAmount = amount(event.purchaseAmount);
  const partnerUserRef = text(event.partnerUserRef);
  return {
    eventType,
    orderId,
    status,
    paymentTotal: paymentTotal.value,
    paymentCurrency: text(event.paymentCurrency) ?? paymentTotal.currency,
    purchaseAmount: purchaseAmount.value,
    purchaseCurrency: text(event.purchaseCurrency) ?? purchaseAmount.currency,
    network: text(event.destinationNetwork) ?? text(event.purchaseNetwork),
    txHash: text(event.txHash),
    destinationAddress: text(event.destinationAddress) ?? text(event.walletAddress),
    sandbox: partnerUserRef?.startsWith('sandbox-') ?? false,
    partnerUserRef,
    updatedAt: text(event.updatedAt) ?? text(event.completedAt),
  };
}

/** Whether the event is past the buyer's payment commitment (PROCESSING on). */
export function isRecordedStatus(status: string): boolean {
  return RECORDED_STATUSES.has(status);
}

/**
 * The idempotency key for one delivery: Coinbase's event id header when
 * sent, else the order, its event type and its status.
 */
export function deliveryKey(record: OnrampOrderRecord, headerEventId?: string): string {
  const id = text(headerEventId);
  return id ? `event:${id}` : `order:${record.orderId}:${record.eventType}:${record.status}`;
}
