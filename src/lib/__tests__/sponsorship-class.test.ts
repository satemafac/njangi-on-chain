/**
 * W18 (founder's decision 2026-12-08, "App pays collects + refunds", extended
 * to mainnet 2026-12-27): money coming back to a member is sponsored in every
 * circle, whatever the organizer's plan. Deposits, shares, opens and
 * everything else stay a Premium benefit.
 *
 * The rule is read from the Move calls in the transaction, never from the
 * action label the client sends, so these tests build each route with the
 * app's own builders and judge it the way /api/sponsor/prepare does:
 * judgeSponsorableKind (allowlist, gas coin, class), then assessSponsorship.
 *
 * Synthetic ids only. No network, RPC, wallet or database is touched.
 */

// The escrow builders resolve the package id when they are called.
const TESTNET_PKG = '0x' + '9'.repeat(64);
process.env.NEXT_PUBLIC_TESTNET_PACKAGE_ID = TESTNET_PKG;

import type { SuiClient } from '@mysten/sui/client';
import { Transaction } from '@mysten/sui/transactions';
import { allowedMoveCallTargets, assessSponsorship } from '../gas-sponsorship';
import { judgeSponsorableKind } from '../sponsorable-kind';
import {
  moneyBackSponsoredInEveryCircle,
  requiresPremiumAdmin,
  sponsorshipClassOf,
  type SponsorshipClass,
} from '../sponsorship-class';
import {
  buildAdvanceCircleAfterClaimTx,
  buildCancelUnfinalizedEscrowForRecoveryTx,
  buildCancelUnfinalizedEscrowTx,
  buildContributeWithAutoCoinTx,
  buildFinalizeAndRedeemTx,
  buildFinalizeAndRedeemWithAttestationTx,
  buildOpenCycleTx,
  buildRedeemClaimTx,
  buildRefundExpiredClaimTx,
} from '@/services/cycle-escrow-service';
import {
  buildAdminRemoveMemberAssetTx,
  buildClaimOwnRefundTx,
  buildCompleteCircleTx,
  buildExecuteRecoveryAssetTx,
  buildOpenRoundTx,
  buildPostSecurityDepositTx,
  buildRefundAssetTx,
  buildTriggerAutoReleaseAssetTx,
  type V11CircleAssetPolicy,
} from '../v11-circle-tx';
import {
  buildCancelAfterDeadlineTx,
  buildCancelTx,
  buildClaimRefundTx,
  buildReleaseTx,
} from '@/services/goal-pool-service';
import { goalSponsorRequest } from '../goal-sponsorship';
import { buildProposeEmergencyStopTx, buildVoteEmergencyStopTx } from '../zklogin-tx-builders';

const ADDR = (b: string) => '0x' + b.repeat(64);
const USDC = `${ADDR('c')}::usdc::USDC`;
const ESCROW = ADDR('a');
const CIRCLE = ADDR('d');
const WALLET = ADDR('e');
const MEMBER = ADDR('b');
const ALLOWED = allowedMoveCallTargets(TESTNET_PKG);

// Enough of a client for the share and deposit builders' coin lookups: the
// member holds two USDC coins, so both builders merge and split their own.
const stubClient = {
  getCoins: async () => ({
    data: [
      { coinObjectId: ADDR('6'), balance: '900000', version: '1', digest: '1'.repeat(32) },
      { coinObjectId: ADDR('7'), balance: '100000', version: '1', digest: '1'.repeat(32) },
    ],
    hasNextPage: false,
    nextCursor: null,
  }),
} as unknown as SuiClient;

const escrowBase = { network: 'testnet' as const, coinType: USDC, escrowId: ESCROW, circleId: CIRCLE };
const walletBase = { packageId: TESTNET_PKG, circleId: CIRCLE, walletId: WALLET, coinType: USDC };

const goalBase = { network: 'testnet' as const, coinType: USDC, poolId: ADDR('2') };

type Route = { name: string; tx: () => Promise<Transaction> };

const fromBuildFn = (build: (txb: Transaction) => void | Promise<void>) => async () => {
  const txb = new Transaction();
  await build(txb);
  return txb;
};

const shareFn = (txb: Transaction) =>
  buildContributeWithAutoCoinTx({
    network: 'testnet',
    coinType: USDC,
    escrowId: ESCROW,
    contributionAmount: 100_000n,
    ownerAddress: MEMBER,
  })(txb, stubClient);

const depositFn = async (txb: Transaction) => {
  const policy = {
    settlement: { coinType: USDC, securityDeposit: 50_000n },
    assets: [],
    setAtMs: 0,
    walletId: WALLET,
    legacyLedgerEntries: 0,
  } as unknown as V11CircleAssetPolicy;
  await buildPostSecurityDepositTx(txb, stubClient, {
    packageId: TESTNET_PKG,
    registryId: ADDR('f'),
    circleId: CIRCLE,
    userAddress: MEMBER,
    policy,
  });
};

/** Each kind of action with the real routes the app builds for it. */
const ACTIONS: Record<string, { moneyBack: boolean; routes: Route[] }> = {
  collect: {
    moneyBack: true,
    routes: [
      { name: 'one-step collect', tx: fromBuildFn(buildFinalizeAndRedeemTx(escrowBase)) },
      {
        name: 'one-step collect, verification-gated',
        tx: fromBuildFn(
          buildFinalizeAndRedeemWithAttestationTx({
            ...escrowBase,
            attestationObjectId: ADDR('3'),
            complianceConfigId: ADDR('4'),
          }),
        ),
      },
      {
        name: 'redeem a claim someone else finalized',
        tx: fromBuildFn(buildRedeemClaimTx({ ...escrowBase, claimId: ADDR('5') })),
      },
    ],
  },
  'share refund': {
    moneyBack: true,
    routes: [
      { name: 'expired claim refund', tx: fromBuildFn(buildRefundExpiredClaimTx(escrowBase)) },
      { name: 'stalled round cancel', tx: fromBuildFn(buildCancelUnfinalizedEscrowTx(escrowBase)) },
      {
        name: 'stalled round cancel in a stopped circle',
        tx: fromBuildFn(buildCancelUnfinalizedEscrowForRecoveryTx(escrowBase)),
      },
    ],
  },
  'deposit refund': {
    moneyBack: true,
    routes: [
      { name: 'claim your own deposit back', tx: async () => buildClaimOwnRefundTx(walletBase) },
      { name: 'refund every deposit', tx: async () => buildRefundAssetTx(walletBase) },
      { name: 'planned close of the circle', tx: async () => buildCompleteCircleTx(walletBase) },
    ],
  },
  recovery: {
    moneyBack: true,
    routes: [
      {
        name: 'propose an emergency stop',
        tx: async () => buildProposeEmergencyStopTx({ packageId: TESTNET_PKG, circleId: CIRCLE }),
      },
      {
        name: 'vote on an emergency stop',
        tx: async () => buildVoteEmergencyStopTx({ packageId: TESTNET_PKG, circleId: CIRCLE, yesVote: true }),
      },
      { name: 'execute the recovery', tx: async () => buildExecuteRecoveryAssetTx(walletBase) },
      { name: 'auto-release', tx: async () => buildTriggerAutoReleaseAssetTx(walletBase) },
    ],
  },
  'shared goal': {
    moneyBack: true,
    routes: [
      { name: 'pay the pot out', tx: fromBuildFn(buildReleaseTx(goalBase)) },
      { name: 'take a contribution back', tx: fromBuildFn(buildClaimRefundTx(goalBase)) },
      { name: 'cancel by its organizer', tx: fromBuildFn(buildCancelTx(goalBase)) },
      { name: 'cancel after a missed deadline', tx: fromBuildFn(buildCancelAfterDeadlineTx(goalBase)) },
    ],
  },
  contribute: {
    moneyBack: false,
    routes: [{ name: 'pay a USDC share', tx: fromBuildFn(shareFn) }],
  },
  deposit: {
    moneyBack: false,
    routes: [{ name: 'post a USDC security deposit', tx: fromBuildFn(depositFn) }],
  },
  open: {
    moneyBack: false,
    routes: [
      {
        name: 'open a USDC round',
        tx: fromBuildFn(
          buildOpenCycleTx({ network: 'testnet', circleId: CIRCLE, coinType: USDC, stableDecimals: 6 }),
        ),
      },
      {
        name: 'open a pinned-terms round',
        tx: async () =>
          buildOpenRoundTx({ packageId: TESTNET_PKG, circleId: CIRCLE, registryId: ADDR('f'), coinType: USDC }),
      },
    ],
  },
};

/** Judged the way prepare judges a kind, then the class it reports. */
async function judge(route: Route): Promise<SponsorshipClass> {
  const verdict = judgeSponsorableKind((await route.tx()).getData(), ALLOWED);
  if (!verdict.sponsorable) throw new Error(`${route.name} is not sponsorable: ${verdict.detail}`);
  return verdict.sponsorshipClass;
}

const MATRIX = Object.entries(ACTIONS).flatMap(([action, { moneyBack, routes }]) =>
  routes.flatMap((route) =>
    (['premium', 'free'] as const).flatMap((plan) =>
      (['testnet', 'mainnet'] as const).map((network) => {
        const sponsored = plan === 'premium' || moneyBack;
        return { action, route, plan, network, moneyBack, sponsored };
      }),
    ),
  ),
);

describe('the sponsorship matrix: {premium, free} × action × {testnet, mainnet}', () => {
  beforeAll(() => {
    process.env.GAS_SPONSORSHIP_ENABLED = 'true';
  });
  afterAll(() => {
    delete process.env.GAS_SPONSORSHIP_ENABLED;
  });

  it.each(MATRIX.map((c) => [c.action, c.route.name, c.plan, c.network, c.sponsored, c] as const))(
    '%s (%s), %s admin, %s: sponsored=%s',
    async (_action, _name, plan, network, sponsored, c) => {
      const sponsorshipClass = await judge(c.route);
      expect(sponsorshipClass).toBe(c.moneyBack ? 'money_back' : 'premium_benefit');
      expect(
        assessSponsorship({
          adminIsPremium: plan === 'premium',
          usesGasCoinForValue: false,
          packageId: TESTNET_PKG,
          sponsorshipClass,
          network,
        }),
      ).toEqual(sponsored ? { sponsor: true, reason: 'eligible' } : { sponsor: false, reason: 'admin_not_premium' });
    },
  );

  it('covers every cell: 2 plans × 8 actions × 2 networks, for every route', () => {
    expect(new Set(MATRIX.map((c) => c.action))).toEqual(
      new Set(['collect', 'share refund', 'deposit refund', 'recovery', 'shared goal', 'contribute', 'deposit', 'open']),
    );
    const routes = Object.values(ACTIONS).reduce((n, a) => n + a.routes.length, 0);
    expect(MATRIX).toHaveLength(routes * 2 * 2);
  });
});

describe('shared goals', () => {
  it.each(['open', 'open_with_gate', 'open_goal', 'contribute', 'contribute_with_attestation', 'contribute_to_goal'])(
    '%s is never sponsored, even for a Premium organizer',
    (fn) => {
      const tx = new Transaction();
      buildClaimRefundTx(goalBase)(tx);
      tx.moveCall({ target: `${TESTNET_PKG}::njangi_goal_pool::${fn}`, typeArguments: [USDC] });
      expect(judgeSponsorableKind(tx.getData(), ALLOWED)).toMatchObject({
        sponsorable: false,
        reason: 'target_not_allowed',
      });
    },
  );

  it('a goal refund with a circle share mixed in takes the Premium rule', async () => {
    const tx = fromBuildFn(async (txb) => {
      buildClaimRefundTx(goalBase)(txb);
      await shareFn(txb);
    });
    expect(await judge({ name: 'goal refund + share', tx })).toBe('premium_benefit');
  });

  it('bills the pool, which prepare can find among the transaction inputs', async () => {
    const { context } = goalSponsorRequest('claimGoalRefund', goalBase.poolId);
    expect(context).toEqual({ circleId: goalBase.poolId });
    for (const route of ACTIONS['shared goal'].routes) {
      // Offline, a builder's object inputs are still unresolved ids.
      const ids = (await route.tx()).getData().inputs.map((input) => input.UnresolvedObject?.objectId);
      expect(ids).toContain(goalBase.poolId);
    }
  });
});

describe('the class comes from the Move calls, not from what the transaction is called', () => {
  const premiumOnly: Route[] = [
    // Companions alone move no money back.
    { name: 'stand-alone rotation advance', tx: fromBuildFn(buildAdvanceCircleAfterClaimTx(escrowBase)) },
    {
      name: 'close the circle without returning deposits',
      tx: async () => {
        const tx = new Transaction();
        tx.moveCall({
          target: `${TESTNET_PKG}::njangi_circles::complete_circle`,
          arguments: [tx.object(CIRCLE), tx.object('0x6')],
        });
        return tx;
      },
    },
    {
      name: 'read the recipient only',
      tx: async () => {
        const tx = new Transaction();
        tx.moveCall({
          target: `${TESTNET_PKG}::njangi_cycle_escrow::recipient`,
          typeArguments: [USDC],
          arguments: [tx.object(ESCROW)],
        });
        return tx;
      },
    },
    // An organizer's housekeeping, not a member getting out.
    {
      name: "the admin's return deposit and remove member",
      tx: async () => buildAdminRemoveMemberAssetTx({ ...walletBase, memberAddress: MEMBER }),
    },
  ];

  it.each(premiumOnly.map((r) => [r.name, r] as const))('%s is a Premium benefit', async (_name, route) => {
    expect(await judge(route)).toBe('premium_benefit');
  });
});

describe('a transaction that mixes money back with anything else gets the stricter rule', () => {
  beforeAll(() => {
    process.env.GAS_SPONSORSHIP_ENABLED = 'true';
  });
  afterAll(() => {
    delete process.env.GAS_SPONSORSHIP_ENABLED;
  });

  const freeTestnet = (sponsorshipClass: SponsorshipClass) =>
    assessSponsorship({
      adminIsPremium: false,
      usesGasCoinForValue: false,
      packageId: TESTNET_PKG,
      sponsorshipClass,
      network: 'testnet',
    });

  const mixed: Route[] = [
    {
      name: 'collect, then pay a share in the same transaction',
      tx: fromBuildFn(async (txb) => {
        buildFinalizeAndRedeemTx(escrowBase)(txb);
        await shareFn(txb);
      }),
    },
    {
      name: 'pay a share, then refund an expired round',
      tx: fromBuildFn(async (txb) => {
        await shareFn(txb);
        buildRefundExpiredClaimTx(escrowBase)(txb);
      }),
    },
    {
      name: 'vote on a stop, then pay a share',
      tx: fromBuildFn(async (txb) => {
        txb.moveCall({
          target: `${TESTNET_PKG}::njangi_circles::vote_emergency_stop`,
          arguments: [txb.object(CIRCLE), txb.pure.bool(true), txb.object('0x6')],
        });
        await shareFn(txb);
      }),
    },
    {
      name: 'claim a deposit back, then post a deposit',
      tx: fromBuildFn(async (txb) => {
        const refund = buildClaimOwnRefundTx(walletBase);
        // Re-apply the refund's call to this transaction, then the deposit.
        for (const command of refund.getData().commands) {
          const call = command.MoveCall;
          if (!call) continue;
          txb.moveCall({
            target: `${call.package}::${call.module}::${call.function}`,
            typeArguments: call.typeArguments,
            arguments: [txb.object(CIRCLE), txb.object(WALLET), txb.object('0x6')],
          });
        }
        await depositFn(txb);
      }),
    },
    {
      name: 'refund every deposit, then open a round',
      tx: fromBuildFn((txb) => {
        txb.moveCall({
          target: `${TESTNET_PKG}::njangi_circles::refund_asset`,
          typeArguments: [USDC],
          arguments: [txb.object(CIRCLE), txb.object(WALLET), txb.object('0x6')],
        });
        buildOpenCycleTx({ network: 'testnet', circleId: CIRCLE, coinType: USDC, stableDecimals: 6 })(txb);
      }),
    },
    // Mixes with no coin command of their own, so only the call rule decides.
    {
      name: 'collect, then open the next round',
      tx: fromBuildFn((txb) => {
        buildFinalizeAndRedeemTx(escrowBase)(txb);
        buildOpenCycleTx({ network: 'testnet', circleId: CIRCLE, coinType: USDC, stableDecimals: 6 })(txb);
      }),
    },
    {
      name: 'cancel a stalled round and release its open-round marker',
      tx: fromBuildFn((txb) => {
        buildCancelUnfinalizedEscrowTx(escrowBase)(txb);
        txb.moveCall({
          target: `${TESTNET_PKG}::njangi_cycle_escrow::release_open_round`,
          typeArguments: [USDC],
          arguments: [txb.object(CIRCLE), txb.object(ESCROW)],
        });
      }),
    },
  ];

  // Refund and recovery calls together are still only money coming back.
  const allMoneyBack: Route[] = [
    {
      name: 'refund an expired round, then vote on an emergency stop',
      tx: fromBuildFn((txb) => {
        buildRefundExpiredClaimTx(escrowBase)(txb);
        txb.moveCall({
          target: `${TESTNET_PKG}::njangi_circles::vote_emergency_stop`,
          arguments: [txb.object(CIRCLE), txb.pure.bool(true), txb.object('0x6')],
        });
      }),
    },
    {
      name: 'claim a deposit back inside a recovery',
      tx: fromBuildFn((txb) => {
        txb.moveCall({
          target: `${TESTNET_PKG}::njangi_circles::execute_recovery_asset`,
          typeArguments: [USDC],
          arguments: [txb.object(CIRCLE), txb.object(WALLET), txb.object('0x6')],
        });
        txb.moveCall({
          target: `${TESTNET_PKG}::njangi_circles::claim_own_refund`,
          typeArguments: [USDC],
          arguments: [txb.object(CIRCLE), txb.object(WALLET), txb.object('0x6')],
        });
      }),
    },
  ];

  it.each(allMoneyBack.map((r) => [r.name, r] as const))('%s: covered for a free admin', async (_n, route) => {
    const sponsorshipClass = await judge(route);
    expect(sponsorshipClass).toBe('money_back');
    expect(freeTestnet(sponsorshipClass)).toEqual({ sponsor: true, reason: 'eligible' });
  });

  it.each(mixed.map((r) => [r.name, r] as const))('%s: Premium rule, declined for a free admin', async (_n, route) => {
    const sponsorshipClass = await judge(route);
    expect(sponsorshipClass).toBe('premium_benefit');
    expect(freeTestnet(sponsorshipClass)).toEqual({ sponsor: false, reason: 'admin_not_premium' });
  });

  it("a refund that also moves the member's own coins is not money back", async () => {
    const tx = buildRefundAssetTx(walletBase);
    const [part] = tx.splitCoins(tx.object(ADDR('6')), [tx.pure.u64(1)]);
    tx.transferObjects([part], tx.pure.address(ADDR('8')));
    expect(await judge({ name: 'refund + own transfer', tx: async () => tx })).toBe('premium_benefit');
  });

  it('a transfer of an owned input object rides on no money-back call', async () => {
    const tx = buildRefundAssetTx(walletBase);
    tx.transferObjects([tx.object(ADDR('6'))], tx.pure.address(ADDR('8')));
    expect(await judge({ name: 'refund + transfer an input', tx: async () => tx })).toBe('premium_benefit');
  });

  it("a redeemed payout sent anywhere but the escrow's recipient read is not money back", async () => {
    const tx = new Transaction();
    const coin = tx.moveCall({
      target: `${TESTNET_PKG}::njangi_cycle_escrow::redeem_claim`,
      typeArguments: [USDC],
      arguments: [tx.object(ESCROW), tx.object(ADDR('5')), tx.object('0x6')],
    });
    tx.transferObjects([coin], tx.pure.address(ADDR('8')));
    expect(await judge({ name: 'redeem to a typed address', tx: async () => tx })).toBe('premium_benefit');
  });

  it('a SUI share mixed into a collect is still refused outright: the gas coin is the sponsor’s', async () => {
    const tx = new Transaction();
    buildFinalizeAndRedeemTx(escrowBase)(tx);
    const [share] = tx.splitCoins(tx.gas, [tx.pure.u64(1_000)]);
    tx.moveCall({
      target: `${TESTNET_PKG}::njangi_cycle_escrow::contribute`,
      typeArguments: ['0x2::sui::SUI'],
      arguments: [tx.object(ESCROW), share],
    });
    expect(judgeSponsorableKind(tx.getData(), ALLOWED)).toMatchObject({
      sponsorable: false,
      reason: 'gas_coin_used',
    });
  });
});

describe('the class survives the bytes prepare actually reads', () => {
  // The redeem route is the one whose class depends on argument wiring
  // (coin from redeem_claim, address from recipient), so it is serialized
  // and decoded exactly as prepare decodes kindBytes. Explicit object refs
  // let it build offline.
  const objRef = (id: string) => ({ objectId: id, version: '1', digest: '1'.repeat(32) });

  async function decoded(fill: (txb: Transaction) => void) {
    const txb = new Transaction();
    fill(txb);
    return Transaction.fromKind(await txb.build({ onlyTransactionKind: true })).getData();
  }

  const escrowArg = (txb: Transaction) =>
    txb.sharedObjectRef({ objectId: ESCROW, initialSharedVersion: 1, mutable: true });
  const clockArg = (txb: Transaction) =>
    txb.sharedObjectRef({ objectId: '0x6', initialSharedVersion: 1, mutable: false });

  function redeemKind(txb: Transaction, address?: string) {
    const recipient = txb.moveCall({
      target: `${TESTNET_PKG}::njangi_cycle_escrow::recipient`,
      typeArguments: [USDC],
      arguments: [escrowArg(txb)],
    });
    const coin = txb.moveCall({
      target: `${TESTNET_PKG}::njangi_cycle_escrow::redeem_claim`,
      typeArguments: [USDC],
      arguments: [escrowArg(txb), txb.objectRef(objRef(ADDR('5'))), clockArg(txb)],
    });
    txb.transferObjects([coin], address ? txb.pure.address(address) : recipient);
  }

  it('the redeem collect is money back after a round trip through kind bytes', async () => {
    const verdict = judgeSponsorableKind(await decoded((txb) => redeemKind(txb)), ALLOWED);
    expect(verdict).toMatchObject({ sponsorable: true, sponsorshipClass: 'money_back' });
  });

  it('and is not once its payout is sent to a typed address', async () => {
    const verdict = judgeSponsorableKind(await decoded((txb) => redeemKind(txb, ADDR('8'))), ALLOWED);
    expect(verdict).toMatchObject({ sponsorable: true, sponsorshipClass: 'premium_benefit' });
  });

  it('every builder-made route reads the same from its own data', async () => {
    const tx = new Transaction();
    buildRedeemClaimTx({ ...escrowBase, claimId: ADDR('5') })(tx);
    expect(sponsorshipClassOf(tx.getData())).toBe('money_back');
  });
});

describe('the network rule', () => {
  it('sponsors money back in every circle on testnet and mainnet only', () => {
    expect(moneyBackSponsoredInEveryCircle('testnet')).toBe(true);
    expect(moneyBackSponsoredInEveryCircle('mainnet')).toBe(true);
    expect(moneyBackSponsoredInEveryCircle('devnet')).toBe(false);
    expect(moneyBackSponsoredInEveryCircle(undefined)).toBe(false);
  });

  it('a missing class or network takes the stricter rule', () => {
    expect(requiresPremiumAdmin('money_back', 'testnet')).toBe(false);
    expect(requiresPremiumAdmin('money_back', 'mainnet')).toBe(false);
    expect(requiresPremiumAdmin('premium_benefit', 'mainnet')).toBe(true);
    expect(requiresPremiumAdmin('money_back', undefined)).toBe(true);
    expect(requiresPremiumAdmin(undefined, 'testnet')).toBe(true);
    expect(requiresPremiumAdmin('premium_benefit', 'testnet')).toBe(true);
  });

  it('assessSponsorship without a class keeps the Premium rule on testnet', () => {
    process.env.GAS_SPONSORSHIP_ENABLED = 'true';
    try {
      expect(
        assessSponsorship({ adminIsPremium: false, usesGasCoinForValue: false, packageId: TESTNET_PKG, network: 'testnet' }),
      ).toEqual({ sponsor: false, reason: 'admin_not_premium' });
    } finally {
      delete process.env.GAS_SPONSORSHIP_ENABLED;
    }
  });

  it('the SUI gas-coin rule still wins over money back', () => {
    process.env.GAS_SPONSORSHIP_ENABLED = 'true';
    try {
      expect(
        assessSponsorship({
          adminIsPremium: false,
          usesGasCoinForValue: true,
          packageId: TESTNET_PKG,
          sponsorshipClass: 'money_back',
          network: 'testnet',
        }),
      ).toEqual({ sponsor: false, reason: 'sui_value_from_gas_coin' });
    } finally {
      delete process.env.GAS_SPONSORSHIP_ENABLED;
    }
  });

  it('the feature flag still wins over money back', () => {
    delete process.env.GAS_SPONSORSHIP_ENABLED;
    expect(
      assessSponsorship({
        adminIsPremium: false,
        usesGasCoinForValue: false,
        packageId: TESTNET_PKG,
        sponsorshipClass: 'money_back',
        network: 'testnet',
      }),
    ).toEqual({ sponsor: false, reason: 'disabled' });
  });
});
