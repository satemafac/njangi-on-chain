import Link from 'next/link';
import { useState } from 'react';
import { isFullPeriodPace } from '../config/feature-flags';
import { SUPPORT_MAILTO } from '../lib/constants';
import { Seo } from '../components/Seo';
import { breadcrumbs, faqPage } from '../lib/structured-data';
import { Breadcrumbs, MarketingShell } from '../components/marketing/ArticleLayout';
import {
  ChevronLink,
  FaqList,
  focusRing,
  quietButtonClass,
} from '../components/landing/ui';

/** Stable in-page anchor for a category ("Security & Trust" → "security-&-trust"). */
const categoryAnchor = (title: string) => title.toLowerCase().replace(/\s+/g, '-');

const RELATED = [
  { href: '/learn/what-is-njangi', title: 'What is Njangi?', body: 'Cameroon\u2019s rotating savings circle.' },
  { href: '/learn/rosca', title: 'What is a ROSCA?', body: 'The economists\u2019 name for all of them.' },
  { href: '/learn/tontine', title: 'What is a Tontine?', body: 'The rotating savings circle across West and Central Africa.' },
  { href: '/learn/susu', title: 'What is a Susu?', body: 'One practice on both sides of the Atlantic.' },
];

export default function FAQPage() {
  const [openFaqItems, setOpenFaqItems] = useState<{[key: string]: boolean}>({});

  const toggleFaqItem = (id: string) => {
    setOpenFaqItems(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  const faqCategories = [
    {
      title: "Getting Started",
      faqs: [
        {
          id: "what-is-njangi",
          question: "What is a Njangi?",
          answer: "A Njangi is a community-based savings system where members contribute funds together in a rotation for the equal benefit of every member. It's also known as ROSCA (Rotating Savings and Credit Association), Tontine, Sou Sou, or by many other cultural names around the world. Njangi On-Chain runs that same tradition with the pot held in escrow rather than by a treasurer, so nobody has to hold everyone else's money."
        },
        {
          id: "how-to-start",
          question: "How do I get started with Njangi On-Chain?",
          answer: "Getting started is simple: 1) Click 'Login' and sign in with your Google, Facebook or Apple account using zkLogin, 2) Create a new savings circle, or join one from the invite link its organiser sends you, 3) Agree the contribution amount and rotation order with your group, 4) Post your security deposit and start contributing. There is no seed phrase to write down; contributions are paid in USDC."
        },
        {
          id: "cost-to-use",
          question: "How much does it cost to use Njangi On-Chain?",
          answer: "Njangi On-Chain charges nothing to run a circle, and we take no cut of contributions or payouts. Each contribution or payout is a Sui network transaction with a small network fee (usually a few cents) that goes to the network, not to us. If your circle's admin has a Premium subscription, that fee can be covered for members on USDC contributions and payouts, within fair-use limits; SUI contributions, and any transaction that cannot be covered, fall back to the member paying the fee. Premium also unlocks coordination features — larger circles, WhatsApp notifications and smart goals — and is paid by the circle admin; see the pricing page for what is included. Your circle's money is never behind a paywall."
        },
        {
          id: "currencies-supported",
          question: "What currencies can I use?",
          answer: "Circles settle in USDC. USDC is a digital dollar, so a circle spread across countries can agree an amount that holds its value. You keep a little SUI only to pay the small Sui network fees; it is not a contribution currency. Do not send any other asset, and do not send over any network other than Sui — funds sent another way cannot be recovered."
        }
      ]
    },
    {
      title: "How It Works",
      faqs: [
        {
          id: "how-its-different",
          question: "How is Njangi On-Chain different from traditional savings circles?",
          answer: "The circle is the same; what changes is who holds the money and who keeps the record. 1) Nobody holds the pot — each cycle's contributions sit in escrow that only the scheduled recipient can open, 2) the rotation runs to the order your circle agreed rather than to memory, 3) every contribution and payout is on a shared record any member can check, 4) stopping a circle early goes to a member vote, and a stopped circle returns each member's security deposit, and 5) a circle can span countries, so family abroad can take part."
        },
        {
          id: "smart-contracts-work",
          question: "How is the money actually held?",
          answer: "Each cycle's contributions are held by a contract — a set of rules fixed before anyone pays in. It holds the contributions in escrow, releases the pot to the member whose turn it is under the rotation order your circle agreed, records every contribution and payout on chain, and applies the same rules to everyone. The rotation order is set by the circle admin before the circle starts, not drawn at random; the admin can change it only before the circle starts or while the circle is paused between rounds, and every change is recorded on chain. During the testnet pilot, Njangi holds the contract's upgrade key so we can fix bugs, and every upgrade is public on the Sui blockchain. Before mainnet, that key moves to a multi-signature account, so no upgrade can happen without several people approving it, and we'll publish our upgrade policy."
        },
        {
          id: "payout-order",
          question: "How is the payout order determined?",
          answer: "The circle admin sets the rotation order, the same way a njangi treasurer traditionally would — by arranging members into positions the group has agreed on. It is not random. The admin can set or change the order only before the circle starts or while it is paused between rounds — the contract refuses a change at any other time. What is different from a paper list is that the order is stored on-chain, where any member can check it, and any change to it is recorded as an on-chain event, so nobody can quietly move themselves up the queue. Once the order is set, each cycle pays the member in the next position, unless the admin changes the order while the circle is paused between rounds."
        },
        {
          id: "what-happens-missed-payment",
          question: "What happens if someone misses a payment?",
          answer: "The round waits. The member whose turn it is can collect only once everyone else has paid, and nothing in the app can force a member to pay, so a missed payment can make a payout late or stop it happening at all. That is why a circle works best with people who already trust each other."
        }
      ]
    },
    {
      title: "Security & Trust",
      faqs: [
        {
          id: "zklogin-secure",
          question: "Is zkLogin secure? How does it work?",
          answer: "zkLogin lets you sign in with your Google, Facebook or Apple account instead of a seed phrase. It uses zero-knowledge proofs, so your wallet is tied to that account without putting your personal information on the public record. That also means your wallet is only as safe as the account you sign in with: protect it with a strong password and two-step verification."
        },
        {
          id: "funds-security",
          question: "How secure are my funds?",
          answer: "Several things work together: 1) contributions sit in a per-cycle escrow contract rather than with a treasurer, 2) each cycle's recipient is fixed when the round opens, so the pot can only be claimed by that member, 3) you sign every transaction yourself — we hold no key that could sign for you, 4) the rotation order and every payment are recorded on chain for the whole circle to see, and 5) the contract code is public and auditable. What this does not do is remove risk: software can contain bugs, and if a member stops contributing, the round waits for the missing share, so your payout can be late or may not happen at all. Under the current contract a round pays out only once every required share is in, so the pot is not paid out partly filled; until then the contributions stay in the escrow. If a share is still missing after the contract's grace period (currently 7 days after the due date), the round can be cancelled: the member whose turn it was receives nothing for that round, and each recorded contribution is refunded to the member who paid it. See our risk disclosure for what you are taking on."
        },
        {
          id: "what-if-member-leaves",
          question: "What if a member wants to leave the circle?",
          answer: "Before a circle starts, the admin can remove a member, and that member's security deposit is returned. Once the circle is running, the app has no way to leave it or hand your place to someone else, and nothing can force a member to keep paying; if someone stops, the rounds wait for them. If the group wants to stop, it can be put to a member vote, and a stopped circle returns each member's security deposit."
        },
        {
          id: "identity-verification",
          question: "Why am I asked to complete identity verification before contributing?",
          answer: "Identity verification is off by default in Njangi On-Chain today. The app asks for it only when the operator switches on its verification gate, or when your circle's on-chain record requires it — the app gives circle admins no setting to turn it on for a circle. If you're seeing a verification prompt, your circle admin arranges your verification with the operator; there is no self-serve check yet. Once you're verified, an attestation is recorded on-chain against your account, and your contributions and payouts go through normally until it expires or is revoked. This app and the on-chain record never hold your identity documents — the attestation carries only an opaque reference."
        },
        {
          id: "network-or-app-down",
          question: "What if the network or the app goes down?",
          answer: "Your circle's money is not held by us and does not depend on our app being up: it sits in the escrow contract on a public network run by independent validators, and the record stays readable even if this website is unavailable. What this does not do is make your account recoverable if you lose access to the social account you signed in with — sign-in is currently one-way, so keep access to that account."
        }
      ]
    },
    {
      title: "Platform Features",
      faqs: [
        {
          id: "create-vs-join",
          question: "Should I create a new circle or join an existing one?",
          answer: "Create a new circle if you want to invite specific friends or family and set your own amount and schedule. Join a circle when someone you know sends you its invite link: there is no public list of circles to browse, and the organiser approves each member who asks to join."
        },
        {
          id: "circle-size-limits",
          question: "How many people can be in a circle?",
          answer: "The contract allows 3 to 20 members. On the Free plan a circle can have up to 3 members; a Premium subscription raises that to the full 20. Smaller circles come round faster but pool a smaller amount each turn; larger circles pool more but mean a longer wait between your turns. Most groups land somewhere in the middle."
        },
        {
          id: "contribution-frequency",
          question: "How often do I need to contribute?",
          answer: isFullPeriodPace()
            ? "Once a round. The organizer picks the pace when creating the circle: every week, every 2 weeks or every month. Each round, one person collects the pot and everyone else pays their share, so a circle of 5 that pays every month takes about 5 months to go round. The pace is fixed once the circle is created."
            : "Contribution frequency is set when creating or joining a circle. Common options include: weekly, bi-weekly, monthly, or quarterly. Most circles use monthly contributions as it aligns with salary cycles and gives everyone predictable payment schedules. The schedule is fixed when the circle is created, and tracked automatically."
        },
        {
          id: "mobile-app",
          question: "Is there a mobile app?",
          answer: "Currently, Njangi On-Chain works through your web browser on any device (mobile, tablet, desktop). The interface is fully responsive and works great on mobile browsers. We're planning a dedicated mobile app for iOS and Android in the future, which will offer push notifications and even easier access to your circles."
        }
      ]
    },
    {
      title: "Cultural & Global",
      faqs: [
        {
          id: "cultural-names",
          question: "Why do you mention so many different names (Tontine, Sou Sou, etc.)?",
          answer: "Rotating savings and credit associations exist in virtually every culture worldwide, each with their own name and traditions: Njangi (Cameroon), Tontine (French-speaking Africa), Sou Sou (Caribbean), ROSCA (Economics), Chama (Kenya), Hui (China), and dozens more. We honor all these traditions; the product runs the rotating format they share."
        },
        {
          id: "preserve-culture",
          question: "How does the platform preserve cultural traditions?",
          answer: "The app handles the money and the record; the meetings, the meals and the ceremonies stay with your group. You can give your circle the name your group already uses, switch the app between languages including English and French, and a member who collects their pot gets a short celebration on screen."
        },
        {
          id: "global-participation",
          question: "Can I join circles with people from other countries?",
          answer: "Yes — this is one of the main reasons the product exists. A circle can include family at home and relatives abroad, so a njangi no longer has to end at a border. A circle can settle in USDC, a digital dollar, so everyone pays the same agreed amount regardless of where they live."
        },
        {
          id: "regulations-compliance",
          question: "Is this legal in my country?",
          answer: "Njangi On-Chain is non-custodial coordination software for savings groups: we never hold, move, or take a cut of member funds. Rules about crypto and about savings groups differ by country, and whether any particular rule applies to you depends on where you live — please check your local law. We are not able to give you legal advice about your situation."
        }
      ]
    }
  ];

  return (
    <>
      <Seo
        title="Frequently Asked Questions"
        description="How a njangi works on-chain, who holds the money, what happens if someone stops contributing, and how the cultural traditions map onto the product. Answered plainly."
        path="/faq"
        image={{
          url: '/og/faq.png',
          alt: 'Njangi On-Chain — a few things people ask first',
        }}
        jsonLd={[
          breadcrumbs([{ name: 'Home', path: '/' }, { name: 'FAQ' }]),
          // FAQPage is emitted for entity understanding and for Bing, which
          // still renders FAQ results. Google restricted FAQ rich results to
          // government and health sites in Aug 2023 — do not expect visible
          // accordions in a Google result from this markup.
          // Built from the same array the page renders, so the markup and the
          // visible answers cannot drift apart (Google requires they match).
          faqPage(
            faqCategories.flatMap((category) =>
              category.faqs.map((item) => ({
                question: item.question,
                answer: item.answer,
              }))
            )
          ),
        ]}
      />

      <MarketingShell legacy={false}>
        {/* ================= HERO ================= */}
        <header>
          <div className="mx-auto max-w-[924px] px-5 pb-10 pt-6 sm:px-8 md:pb-16 md:pt-10">
            <Breadcrumbs
                            items={[{ label: 'Home', href: '/' }, { label: 'FAQ' }]}
            />
            <h1 className="font-display text-[clamp(2.125rem,1.5rem+3vw,3.75rem)] font-semibold leading-[1.06] mt-6 max-w-[16ch] text-balance text-mist">
              Frequently Asked Questions
            </h1>
            <p className="text-[17px] leading-7 sm:text-[19px] sm:leading-8 mt-6 max-w-[40rem] text-balance text-mist-2">
              Everything you need to know about Njangi On-Chain, how a savings circle works, and
              what happens to your money at each step.
            </p>
            <div className="mt-4">
              <ChevronLink href="/learn">Learn the basics</ChevronLink>
            </div>
          </div>
        </header>

        {/* ============ JUMP BAR (sticks under the global bar) ============ */}
        <nav
          aria-label="FAQ sections"
          className="sticky top-[52px] z-30 border-y border-night-line bg-night/90 backdrop-blur-md"
        >
          <div className="mx-auto flex max-w-[924px] items-center gap-2 overflow-x-auto px-5 py-3 [scrollbar-width:none] sm:px-8 [&::-webkit-scrollbar]:hidden">
            {faqCategories.map((category) => (
              <a
                key={category.title}
                href={`#${categoryAnchor(category.title)}`}
                className={`shrink-0 inline-flex min-h-[44px] items-center rounded-full border border-night-line px-4 text-[15px] text-mist-2 transition-colors duration-200 hover:bg-white/[0.12] hover:text-mist ${focusRing}`}
              >
                {category.title}
              </a>
            ))}
          </div>
        </nav>

        {/* ================= ANSWERS ================= */}
        <main className="mx-auto max-w-[924px] px-5 pb-4 pt-10 sm:px-8 md:pt-16">
          {faqCategories.map((category) => (
            <section
              key={category.title}
              id={categoryAnchor(category.title)}
              className="mb-12 scroll-mt-[132px] md:mb-20"
            >
              <h2 className="font-display text-[clamp(1.5rem,1.3rem+0.9vw,2rem)] font-semibold leading-[1.12] text-mist">{category.title}</h2>
              <div className="mt-4">
                <FaqList
                  items={category.faqs.map((item) => ({
                    id: item.id,
                    question: item.question,
                    answer: item.answer,
                  }))}
                  open={openFaqItems}
                  onToggle={toggleFaqItem}
                />
              </div>
            </section>
          ))}
        </main>

        {/* ================= MORE ================= */}
        <section className="mx-auto max-w-[924px] px-5 pb-14 sm:px-8 md:pb-24">
          <h2 className="font-display text-[clamp(1.5rem,1.3rem+0.9vw,2rem)] font-semibold leading-[1.12] text-mist">
            More about savings circles
          </h2>
          <ul className="mt-5 border-b border-night-line">
            {RELATED.map((item) => (
              <li key={item.href} className="border-t border-night-line">
                <Link
                  href={item.href}
                  className={`group flex min-h-[64px] items-center justify-between gap-4 rounded-lg py-3 ${focusRing}`}
                >
                  <span>
                    <span className="block text-[17px] font-semibold text-mist">{item.title}</span>
                    <span className="block text-[15px] leading-6 text-mist-3">{item.body}</span>
                  </span>
                  <span aria-hidden className="text-[22px] text-gold transition-transform duration-200 group-hover:translate-x-0.5 rtl:rotate-180">
                    ›
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          <div className="mt-12 rounded-2xl bg-ink-surface p-6 sm:p-10">
            <h2 className="font-display text-[clamp(1.5rem,1.3rem+0.9vw,2rem)] font-semibold leading-[1.12] text-mist">
              Still have questions?
            </h2>
            <p className="mt-3 text-[17px] leading-7 text-mist-2">
              Write to us, or read more about how savings circles work.
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
              <a href={SUPPORT_MAILTO} className={quietButtonClass}>
                Email support
              </a>
              <Link href="/learn" className={quietButtonClass}>
                Read the guides
              </Link>
              <a
                href="https://x.com/njangi_on_chain"
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex min-h-[44px] items-center justify-center rounded px-2 text-[17px] font-medium text-gold underline-offset-4 hover:underline ${focusRing}`}
              >
                Follow on X
              </a>
            </div>
          </div>
        </section>

        {/* ================= DISCLAIMER ================= */}
        <aside className="mx-auto max-w-[924px] px-5 pb-16 sm:px-8">
          <p className="text-[14px] leading-5 text-mist-3">
            <strong className="font-semibold text-mist-2">Disclaimer:</strong> This content is for
            educational purposes only and does not constitute financial advice. Njangi On-Chain is
            coordination software for savings circles: it never holds your money, never offers an
            investment, and never pays a return. Take part only with an amount your group can commit
            to the schedule.
          </p>
        </aside>
      </MarketingShell>
    </>
  );
} 