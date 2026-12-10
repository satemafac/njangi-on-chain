// money-press.ts — a money button press that is never silent.
//
// "Pay my share" awaited a verification lookup before it set its busy
// state, with nothing around it: a slow lookup showed no "Paying…", and one
// that threw was an unhandled rejection with no message (walk 3, F15).
// pressWithBusy shows busy first, runs every step inside one try, tells the
// member when a step fails, and always clears busy at the end.

export async function pressWithBusy(steps: {
  /** Show the button as busy ("Paying…"). Runs before anything is awaited. */
  start: () => void;
  /** Everything the press does, lookups included. */
  run: () => Promise<void>;
  /** Tell the member what went wrong (a toast). */
  fail: (error: unknown) => void;
  /** Clear the busy state, whatever happened. */
  finish: () => void;
}): Promise<void> {
  steps.start();
  try {
    await steps.run();
  } catch (error) {
    steps.fail(error);
  } finally {
    steps.finish();
  }
}

/**
 * The money buttons in the round panel, and the line each one shows beside
 * it when this tab has no signer. The button stays off (it cannot sign),
 * but it no longer just dims: the line says what to do. The panel's
 * sign-in hint above stays as it is.
 */
export const SIGN_IN_AGAIN_KEYS = {
  pay: 'escrow.signInTo.pay',
  collect: 'escrow.signInTo.collect',
  sendBack: 'escrow.signInTo.sendBack',
  cancel: 'escrow.signInTo.cancel',
  advance: 'escrow.signInTo.advance',
  open: 'escrow.signInTo.open',
} as const;

export type MoneyButton = keyof typeof SIGN_IN_AGAIN_KEYS;

/**
 * The same lines when this tab's signer belongs to another account than the
 * page shows (a sign-in in another tab; src/lib/signer-account.ts): signing
 * in again here is what lets this account act.
 */
export const SIGN_IN_AS_THIS_ACCOUNT_KEYS: Record<MoneyButton, string> = {
  pay: 'escrow.signInAs.pay',
  collect: 'escrow.signInAs.collect',
  sendBack: 'escrow.signInAs.sendBack',
  cancel: 'escrow.signInAs.cancel',
  advance: 'escrow.signInAs.advance',
  open: 'escrow.signInAs.open',
};
