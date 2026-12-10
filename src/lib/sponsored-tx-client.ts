// sponsored-tx-client.ts — browser half of the sponsored-transaction protocol.
//
// Gas sponsorship used to run entirely on the server: it built the kind, asked
// Enoki to sponsor, THEN minted the user's zkLogin signature from the ephemeral
// key it held, and submitted. Enoki only ever supplied the gas coin — the user
// signature came from us, so the sponsored path was exactly as custodial as the
// self-paid one.
//
// Now the signature is produced here. The server can refuse to sponsor (benign:
// the caller falls back to self-paid gas) but it cannot produce a signature,
// because it has no key.
//
// The load-bearing part is `assertSponsoredMatchesKind`. The sponsor hands back
// full transaction bytes for us to sign. If we signed whatever came back, the
// server would have regained an arbitrary-signing oracle by a longer route and
// the entire exercise would be void. So we re-derive the transaction kind from
// the returned bytes and require it to be byte-identical to what we built, with
// the sender pinned to our own address. Gas data (and the expiration that
// comes with it) is the only permitted delta — that is the sponsor's entire
// job. The bytes are read with Sui's full TransactionData schema
// (sponsored-tx-data.ts): the sponsor's address-balance gas uses an expiration
// @mysten/sui 1.x cannot parse.

import { Transaction } from '@mysten/sui/transactions';
import { toBase64, fromBase64 } from '@mysten/sui/utils';
import type { SuiClient } from '@mysten/sui/client';
import { checkSponsoredTransactionBytes, SponsoredBytesRejected } from './sponsored-tx-data';
import {
  loadSignerSession,
  signTransactionBytes,
  type ClientSignerSession,
} from './zklogin-client-signer';
import { kindUsesGasCoin } from './sponsorable-kind';
import { usesAddressBalanceIntent } from './address-balance';
import { txTransportFor } from './tx-transport';

export interface SponsorPrepareResponse {
  sponsored: boolean;
  reason?: string;
  bytes?: string;
  digest?: string;
}

export interface SponsoredExecuteResult {
  digest: string;
  sponsored: boolean;
  /**
   * The executed effects, when the chain returned them. A transaction that
   * landed can still have FAILED (a Move abort is committed and charged), and
   * this is where that shows; see tx-effects-status.ts.
   */
  effects?: unknown;
}

/**
 * Verify that sponsored bytes differ from what we built ONLY by gas data.
 *
 * Throws rather than returning false: a mismatch means the sponsor tried to
 * have us sign something we did not construct, which is a security event, not
 * a routine "sponsorship unavailable". Callers catch and fall back to
 * self-paid, so a false positive degrades cost rather than breaking the user —
 * but it must be logged loudly, because a comparator that is too strict looks
 * exactly like sponsorship quietly never working. trySponsoredExecute reports
 * every refusal to Sentry for that reason.
 *
 * Reads the bytes without the network: the kind is serialized again from the
 * parsed TransactionData and compared byte for byte (sponsored-tx-data.ts).
 * `_client` is no longer used and stays only for existing callers.
 */
export async function assertSponsoredMatchesKind(
  sponsoredBytes: Uint8Array,
  expectedKindBytes: Uint8Array,
  expectedSender: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- kept so existing callers compile
  _client?: SuiClient,
): Promise<void> {
  checkSponsoredTransactionBytes(sponsoredBytes, expectedKindBytes, expectedSender);
}

/**
 * Tell Sentry the sponsor's bytes were refused before signing. Kept apart from
 * the sponsor declining (console.info only): a decline is policy, a refusal is
 * either tampering or a verifier that can no longer read honest bytes, and the
 * second one stayed invisible for two months. No address or bytes are sent.
 */
async function reportRefusedSponsorBytes(action: string, err: unknown): Promise<void> {
  const reason = err instanceof SponsoredBytesRejected ? err.reason : 'unexpected';
  const detail = err instanceof SponsoredBytesRejected
    ? err.detail ?? null
    : err instanceof Error
      ? err.name
      : null;
  try {
    const Sentry = await import('@sentry/nextjs');
    Sentry.captureMessage('Sponsored transaction refused before signing; paying own gas', {
      level: 'error',
      tags: { feature: 'gas-sponsorship', sponsorship_outcome: 'verify_refused', reason, action },
      extra: { detail },
    });
  } catch {
    // Reporting never stands between the member and the self-paid fallback.
  }
}

/**
 * Ask the chain whether a digest already landed.
 *
 * Used only on ambiguous execute failures. The sponsored digest is fixed when
 * Enoki builds the transaction, so "did this get submitted?" is answerable
 * rather than a guess — and the answer decides between reporting success and
 * letting the caller sign a duplicate that would charge the member twice.
 *
 * Returns null when it did not land (or cannot be confirmed), which sends the
 * caller down the self-paid path as before.
 */
async function landedAlready(
  client: SuiClient,
  digest: string,
  cause: unknown,
): Promise<SponsoredExecuteResult | null> {
  try {
    const landed = await txTransportFor(client).waitForTransaction(digest);
    console.warn(
      '[sponsored-tx] execute reported a failure but the transaction landed; not re-signing:',
      digest,
      cause,
    );
    return { digest, sponsored: true, effects: landed?.effects };
  } catch {
    return null;
  }
}

/**
 * Run the sponsored path end to end, or report that it is unavailable.
 *
 * Returns null when sponsorship was declined for any reason — disabled, over
 * caps, not premium, ineligible target, or a failed verification. Callers treat
 * null as "pay your own gas", never as a hard failure: a member must never be
 * blocked from contributing because a gas subsidy was unavailable.
 */
export async function trySponsoredExecute(args: {
  action: string;
  /** Fills a fresh transaction with the commands to sponsor. */
  buildKind?: (txb: Transaction) => void | Promise<void>;
  /**
   * Or a transaction the caller already assembled. The kind is built from a
   * copy, so the caller's own transaction stays as it was for the self-paid
   * fallback.
   */
  transaction?: Transaction;
  client: SuiClient;
  context?: Record<string, unknown>;
  session?: ClientSignerSession | null;
}): Promise<SponsoredExecuteResult | null> {
  const session = args.session ?? loadSignerSession();
  if (!session) return null;

  try {
    // 1. Build the gas-less kind. No sender, no gas budget — the sponsor owns
    //    gas, and `onlyTransactionKind` discards any sender we set anyway.
    let txb: Transaction;
    if (args.transaction) {
      txb = Transaction.from(args.transaction);
    } else if (args.buildKind) {
      txb = new Transaction();
      await args.buildKind(txb);
    } else {
      return null;
    }

    // A payment that draws on the member's address balance builds a kind with
    // a FundsWithdrawal input and `0x2::coin::redeem_funds`, which neither
    // sponsor check (here and /api/sponsor/prepare, both reading with 1.x)
    // can parse, and which the sponsor allowlist does not hold. It is not
    // sponsored in this stage: say so and pay own gas, without building the
    // kind or spending a sponsor round trip (address-balance.ts).
    if (usesAddressBalanceIntent(txb.getData())) {
      console.info('[sponsored-tx] sponsorship declined, paying own gas:', 'address_balance_payment');
      return null;
    }

    const kindBytes = await txTransportFor(args.client).build(txb, { onlyTransactionKind: true });

    // A kind that touches the gas coin would spend the sponsor's SUI: a SUI
    // share is split from it. The server refuses those too, so asking would
    // only cost a round trip (sponsorable-kind.ts).
    if (kindUsesGasCoin(Transaction.fromKind(kindBytes).getData())) {
      console.info('[sponsored-tx] sponsorship declined, paying own gas:', 'gas_coin_used');
      return null;
    }

    // 2. Ask the server for sponsorship. It resolves the caller from the
    //    session cookie, not from anything we send.
    const prepareRes = await fetch('/api/sponsor/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: args.action,
        kindBytes: toBase64(kindBytes),
        context: args.context ?? {},
      }),
    });

    if (!prepareRes.ok) return null;
    const prepared: SponsorPrepareResponse = await prepareRes.json();
    if (!prepared.sponsored || !prepared.bytes || !prepared.digest) {
      // Say why. This path returned null in silence, so "sponsorship is
      // switched off" and "sponsorship is broken for this action" looked
      // identical from the browser — which is how deposits stayed
      // unsponsorable without anyone noticing.
      console.info(
        '[sponsored-tx] sponsorship declined, paying own gas:',
        prepared.reason ?? 'unknown',
      );
      return null;
    }

    // 3. Verify before signing. See the note on assertSponsoredMatchesKind.
    const sponsoredBytes = fromBase64(prepared.bytes);
    try {
      await assertSponsoredMatchesKind(sponsoredBytes, kindBytes, session.userAddress);
    } catch (err) {
      console.warn('[sponsored-tx] sponsor bytes refused before signing, paying own gas:', err);
      await reportRefusedSponsorBytes(args.action, err);
      return null;
    }

    // 4. Sign locally. This is the step the server structurally cannot do.
    const signature = await signTransactionBytes(session, sponsoredBytes);

    // 5. Submit through the sponsor, which holds the Enoki key.
    //
    // Past this point returning null is dangerous, not merely wasteful.
    // Callers treat null as "sponsorship unavailable" and immediately sign a
    // SELF-PAID transaction — so if the transaction already landed, the member
    // pays the same contribution twice. The digest is fixed at prepare time,
    // which means we can always ask the chain instead of guessing.
    let executeRes: Response;
    try {
      executeRes = await fetch('/api/sponsor/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ digest: prepared.digest, signature }),
      });
    } catch (err) {
      // The request may have reached the sponsor before the connection died.
      return (await landedAlready(args.client, prepared.digest, err)) ?? null;
    }

    if (!executeRes.ok) {
      // A 409 means the reservation was never held, so nothing was submitted;
      // anything else is ambiguous and must be checked before re-signing.
      if (executeRes.status === 409) return null;
      return (await landedAlready(args.client, prepared.digest, executeRes.status)) ?? null;
    }

    const executed = await executeRes.json();
    if (!executed?.digest) return null;

    // Wait here rather than server-side: the effects belong to the caller, and
    // the server has no reason to hold a request open for them. A failure to
    // OBSERVE the transaction is not a failure to SEND it — the sponsor has
    // already broadcast it, so report the digest either way and let the caller
    // reconcile. Returning null here is what would double-charge the member.
    let effects: unknown;
    try {
      const confirmed = await txTransportFor(args.client).waitForTransaction(executed.digest);
      effects = confirmed?.effects;
    } catch (err) {
      console.warn(
        '[sponsored-tx] submitted but not confirmed; not re-signing:',
        executed.digest,
        err,
      );
    }

    return { digest: executed.digest, sponsored: true, effects };
  } catch (err) {
    // Loud on purpose. Sponsorship failing is not user-visible, so without this
    // a broken verifier is indistinguishable from "no one is eligible".
    console.warn('[sponsored-tx] falling back to self-paid gas:', err);
    return null;
  }
}
