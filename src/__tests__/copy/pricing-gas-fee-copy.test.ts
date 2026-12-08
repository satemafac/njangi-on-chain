/**
 * NJA-2595 — pricing FAQ copy contradicts the gas-sponsorship policy.
 *
 * src/lib/i18n.ts:443 tells members they "pay their own small network fee,
 * on every plan", and :446 answers "Do members need SUI for gas?" with an
 * unconditional "Yes." (FR twins at :987 and :990). The code says otherwise:
 * src/lib/gas-sponsorship.ts:12-16 — when GAS_SPONSORSHIP_ENABLED is on and
 * the circle's admin holds a Premium entitlement, that circle's members
 * transact gas-free, and assessSponsorship() returns { sponsor: true } for
 * exactly that case (the broker uses it in src/pages/api/sponsor/prepare.ts).
 *
 * W18 (founder's decision 2026-12-08, "App pays collects + refunds"): on
 * testnet, money coming back to a member (collecting a payout, shares or a
 * deposit refunded) is sponsored in every circle, whatever the admin's plan;
 * Premium still covers deposits and shares paid in USDC, and mainnet keeps
 * the Premium rule for everything (sponsorship-class.ts). The FAQ answers
 * say so, scoped to the test network so they stay true on mainnet. Like the
 * FAQ cost answer (faq-cost-to-use-copy.test.ts), they say the fee "can be
 * covered … within fair-use limits" and fall back to the member paying, and
 * never that members never pay: caps run out, sponsorship can decline, and
 * some deposit returns (recovery, auto-release, removal) stay Premium.
 *
 * No network, RPC, wallet or database is touched: assessSponsorship is the
 * pure policy core and DICTIONARIES is a plain object.
 */

import { DICTIONARIES } from '../../lib/i18n';
import { assessSponsorship } from '../../lib/gas-sponsorship';
import { moneyBackSponsoredInEveryCircle } from '../../lib/sponsorship-class';

const PACKAGE_ID = '0x' + '1'.repeat(64);

describe('pricing FAQ gas copy vs gas-sponsorship policy (NJA-2595)', () => {
  let savedFlag: string | undefined;

  beforeAll(() => {
    savedFlag = process.env.GAS_SPONSORSHIP_ENABLED;
    process.env.GAS_SPONSORSHIP_ENABLED = 'true';
  });

  afterAll(() => {
    if (savedFlag === undefined) delete process.env.GAS_SPONSORSHIP_ENABLED;
    else process.env.GAS_SPONSORSHIP_ENABLED = savedFlag;
  });

  it("sponsors gas for members of a Premium admin's circle, so the pricing FAQ must not say every member pays their own fee on every plan", () => {
    // What the code does (holds on this commit).
    expect(
      assessSponsorship({ adminIsPremium: true, usesGasCoinForValue: false, packageId: PACKAGE_ID }),
    ).toEqual({ sponsor: true, reason: 'eligible' });
    expect(
      assessSponsorship({ adminIsPremium: false, usesGasCoinForValue: false, packageId: PACKAGE_ID }),
    ).toEqual({ sponsor: false, reason: 'admin_not_premium' });

    // What the copy says (fails on this commit).
    const en = DICTIONARIES.en;
    const fr = DICTIONARIES.fr;

    // i18n.ts:443 — "Members pay their own small network fee, on every plan."
    expect(en['pricing.faq.fees.a']).not.toMatch(/pay their own[^.]*fee, on every plan/i);
    // i18n.ts:446 — "Yes. Every Sui transaction needs a tiny network fee …"
    expect(en['pricing.faq.gas.a']).not.toMatch(/^\s*Yes\./);

    // i18n.ts:987 / :990 — the French twins make the same unconditional claim.
    expect(fr['pricing.faq.fees.a']).not.toMatch(/sur tous les forfaits/i);
    expect(fr['pricing.faq.gas.a']).not.toMatch(/^\s*Oui\./);
  });

  it('says collecting and refunds are covered in every circle on the test network, and that Premium covers paying in (W18)', () => {
    const free = { adminIsPremium: false, usesGasCoinForValue: false, packageId: PACKAGE_ID };

    // What the code does: money back is covered for a free admin on testnet only...
    expect(assessSponsorship({ ...free, sponsorshipClass: 'money_back', network: 'testnet' })).toEqual({
      sponsor: true,
      reason: 'eligible',
    });
    expect(assessSponsorship({ ...free, sponsorshipClass: 'money_back', network: 'mainnet' })).toEqual({
      sponsor: false,
      reason: 'admin_not_premium',
    });
    expect(moneyBackSponsoredInEveryCircle('testnet')).toBe(true);
    expect(moneyBackSponsoredInEveryCircle('mainnet')).toBe(false);
    // ...and paying in still needs a Premium admin, on any network.
    expect(assessSponsorship({ ...free, sponsorshipClass: 'premium_benefit', network: 'testnet' })).toEqual({
      sponsor: false,
      reason: 'admin_not_premium',
    });

    const en = DICTIONARIES.en;
    const fr = DICTIONARIES.fr;

    for (const key of ['pricing.faq.fees.a', 'pricing.faq.gas.a'] as const) {
      // Scoped to the test network, so the promise is not made for mainnet.
      expect(en[key]).toMatch(/While Njangi runs on the Sui test network/);
      expect(fr[key]).toMatch(/Tant que Njangi fonctionne sur le réseau de test Sui/);
      // Money back, in every circle.
      expect(en[key]).toMatch(/in every circle/);
      expect(en[key]).toMatch(/collects? a payout/);
      expect(en[key]).toMatch(/money refunded/);
      expect(fr[key]).toMatch(/dans tous les cercles/);
      expect(fr[key]).toMatch(/récupère|récupérez/);
      expect(fr[key]).toMatch(/rembourser/);
      // Paying in is the Premium benefit.
      expect(en[key]).toMatch(/deposits and shares paid in USDC/);
      expect(en[key]).toMatch(/Premium/);
      expect(fr[key]).toMatch(/dépôts de garantie et les parts payés en USDC/);
      // "Can be covered", never a firm promise: cover can fall through.
      expect(en[key]).toMatch(/that fee can be covered in every circle/);
      expect(fr[key]).toMatch(/ce frais peut être pris en charge, dans tous les cercles/);
      expect(en[key]).not.toMatch(/the app covers|never pay|\bfree\b/i);
      expect(fr[key]).not.toMatch(/l'application prend ce frais en charge|ne paient jamais|gratuit/i);
    }

    // The fees answer names the fair-use limits and the fall-back to the member paying.
    expect(en['pricing.faq.fees.a']).toMatch(/within fair-use limits/);
    expect(en['pricing.faq.fees.a']).toMatch(/Anything that can’t be covered falls back to the member paying this small fee\./);
    expect(fr['pricing.faq.fees.a']).toMatch(/dans des limites d'usage raisonnable/);
    expect(fr['pricing.faq.fees.a']).toMatch(/Ce qui ne peut pas être pris en charge revient au membre/);

    // The gas answer keeps the SUI-share rule and the fair-use limits.
    expect(en['pricing.faq.gas.a']).toMatch(/shares paid in SUI are never covered/);
    expect(en['pricing.faq.gas.a']).toMatch(/fair-use limits/);
    expect(fr['pricing.faq.gas.a']).toMatch(/les parts payées en SUI ne le sont jamais/);
    expect(fr['pricing.faq.gas.a']).toMatch(/limites d'usage raisonnable/);
  });
});
