import Link from 'next/link';
import { Check } from 'lucide-react';
import { Seo } from '../../components/Seo';
import { breadcrumbs, definedTermSet } from '../../lib/structured-data';
import { ROSCA_TERMS } from '../../content/rosca-terms';
import { Breadcrumbs, MarketingShell } from '../../components/marketing/ArticleLayout';
import { SourcedStat, PlainStat } from '../../components/marketing/SourcedStat';
import { REMITTANCES_AFRICA, REMITTANCE_COST_AFRICA, SAVINGS_CLUB_PARTICIPATION } from '../../content/sourced-facts';
import { ChevronLink, focusRing, goldButtonClass } from '../../components/landing/ui';

const TOPICS = [
  {
    title: 'The tradition',
    points: [
      'Historical origins and cultural significance',
      'How rotating savings circles work',
      'Regional variations worldwide',
      'Common challenges and limitations',
    ],
  },
  {
    title: 'What makes one safer',
    points: [
      'Nobody holds the pot \u2014 not even us',
      'Every contribution visible to every member',
      'Members decide any stop vote',
      'No seed phrase to write down',
    ],
  },
  {
    title: 'Funding through your exchange',
    points: [
      'Withdraw USDC to your wallet over the Sui network',
      'Cash out the same way: send to your exchange, then sell',
      'Set amounts in USD, EUR, XAF, NGN, KES\u2026',
      'No cash ever passes through the app',
    ],
  },
];

export default function LearnIndexPage() {
  // Card copy follows the page it links to. The slug migration updated these
  // hrefs but left the display text on the old product-first framing — cards
  // reading "Blockchain ROSCA" and "Sou Sou Crypto" pointing at pages titled
  // "What is a ROSCA?" and "What is a Susu?". A card that promises something
  // different from its destination is a bounce, and the anchor text is itself a
  // ranking signal for the target page.
  //
  // NOTE: unlike the glossary grid below, this array is hand-maintained. It has
  // exactly one entry per pillar page under src/pages/learn/. Adding an entry
  // here without the page existing produces an internal link to a 404.
  const articles = [
    {
      title: "What is a Njangi?",
      subtitle: "Cameroon's rotating savings circle",
      description: "Where the word comes from, how a njangi actually runs, and what it means in English.",
      href: "/learn/what-is-njangi",
      tag: "Fundamentals",
      readTime: "5 min read"
    },
    {
      title: "What is a ROSCA?",
      subtitle: "The structure behind all of them",
      description: "Rotating savings and credit association — the economists' name for what njangi, tontine, susu and chit funds all are.",
      href: "/learn/rosca",
      tag: "Fundamentals",
      readTime: "7 min read",
    },
    {
      title: "What is a Tontine?",
      subtitle: "Francophone Africa",
      description: "How tontines run across West and Central Africa, and why the word means something different in French financial history.",
      href: "/learn/tontine",
      tag: "Regional Focus",
      readTime: "9 min read",
    },
    {
      title: "What is a Susu?",
      subtitle: "The Caribbean and West Africa",
      description: "Susu, sou-sou and Partner — one practice carried across the Atlantic, and still running on both sides of it.",
      href: "/learn/susu",
      tag: "Cultural Traditions",
      readTime: "8 min read",
    },
    {
      title: "What is a Chit Fund?",
      subtitle: "India, and the best-known one decided by auction",
      description: "Most rotating circles fix the turn order once. A chit fund re-decides it every month by bidding — worked through with numbers.",
      href: "/learn/chit-fund",
      tag: "Fundamentals",
      readTime: "9 min read",
    },
    {
      title: "What is a Chama?",
      subtitle: "Kenya, and what happens after the pot",
      description: "A tradition that routinely outgrows its own rotation — table banking, group-owned land, and the meeting that holds it together.",
      href: "/learn/chama",
      tag: "Regional Focus",
      readTime: "8 min read",
    },
    {
      title: "What is Esusu?",
      subtitle: "Nigeria, and the word that crossed the Atlantic",
      description: "The Yoruba original, and the probable ancestor of the Caribbean susu and Jamaican pardna — an institution that crossed the Atlantic with enslaved Africans.",
      href: "/learn/esusu",
      tag: "Cultural Traditions",
      readTime: "8 min read",
    }
  ];

  return (
    <>
      <Seo
        title="Rotating Savings Circles Around the World"
        titleAbsolute
        description="Njangi, tontine, susu, esusu, chit fund, stokvel, chama, tanda — one rotating savings tradition under many names. How each one works, and where it comes from."
        path="/learn"
        image={{ url: '/og/learn.png', alt: 'Njangi On-Chain — rotating savings circles, explained' }}
        jsonLd={[
          breadcrumbs([{ name: 'Home', path: '/' }, { name: 'Learn' }]),
          // Each glossary page declares itself a DefinedTerm inDefinedTermSet
          // "/learn". Until now nothing at /learn actually defined that set, so
          // every one of those references dangled. This closes the graph and
          // states, machine-readably, that these cultural names denote one
          // practice — which is the whole entity argument this site rests on.
          definedTermSet(
            '/learn',
            ROSCA_TERMS.map((term) => ({
              name: term.term,
              description: term.shortDefinition,
              path: `/learn/${term.slug}`,
              alternateNames: term.alsoKnownAs,
            }))
          ),
        ]}
      />

      <MarketingShell legacy={false}>
        {/* ================= HERO ================= */}
        <header>
          <div className="mx-auto max-w-[1164px] px-5 pb-10 pt-6 sm:px-8 md:pb-16 md:pt-10">
            <Breadcrumbs
                            items={[{ label: 'Home', href: '/' }, { label: 'Learn' }]}
            />
            <h1 className="font-display text-[clamp(2.125rem,1.5rem+3vw,3.75rem)] font-semibold leading-[1.06] mt-6 max-w-[14ch] text-balance text-mist">
              One tradition, many names.
            </h1>
            <p className="text-[17px] leading-7 sm:text-[19px] sm:leading-8 mt-6 max-w-[44rem] text-balance text-mist-2">
              Njangi, tontine, susu, chama, stokvel &mdash; the same practice, wherever it is found.
              How it works, where it comes from, and how to run one where nobody has to hold the
              money.
            </p>
            <div className="mt-4 flex flex-wrap gap-x-8">
              <ChevronLink href="#articles">Browse the guides</ChevronLink>
              <ChevronLink href="#glossary">All the names</ChevronLink>
            </div>
          </div>
        </header>

        {/* Figures carry their source. The block this replaced showed four big
            round numbers — a global participant count, an annual volume, and a
            country count that exceeded the number of countries that exist —
            with nothing behind any of them. */}
        <section aria-label="Savings circles, by the numbers" className="px-5 pb-12 sm:px-8 md:pb-20">
          <div className="mx-auto grid max-w-[1100px] grid-cols-1 gap-y-12 border-y border-night-line py-8 sm:grid-cols-2 sm:gap-x-10 lg:grid-cols-4">
            <SourcedStat fact={REMITTANCES_AFRICA} />
            <SourcedStat fact={REMITTANCE_COST_AFRICA} />
            <SourcedStat fact={SAVINGS_CLUB_PARTICIPATION} />
            <PlainStat
              value="Escrow contract"
              label="Contributions sit in each circle's escrow contract until the member whose turn it is collects them. Our FAQ explains who holds the contract's upgrade key."
            />
          </div>
        </section>

        {/* ================= ARTICLES ================= */}
        <section id="articles" className="scroll-mt-[72px] px-5 pb-14 sm:px-8 md:pb-24">
          <div className="mx-auto max-w-[1100px]">
            <div className="max-w-[44rem]">
              <h2 className="font-display text-[clamp(1.75rem,1.35rem+1.7vw,2.75rem)] font-semibold leading-[1.1] text-balance text-mist">The guides</h2>
              <p className="text-[17px] leading-7 sm:text-[19px] sm:leading-8 mt-5 text-balance text-mist-2">
                Start with the fundamentals and work through the regional variations &mdash; how
                these circles work, and what changes when the rules cannot be quietly rewritten.
              </p>
            </div>

            <ul className="mt-6 border-b border-night-line">
              {articles.map((article) => (
                <li key={article.href} className="border-t border-night-line">
                  <Link
                    href={article.href}
                    className={`group grid gap-x-10 gap-y-1 rounded-lg py-5 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_auto] md:items-baseline ${focusRing}`}
                  >
                    <span>
                      <span className="block font-display text-[22px] font-semibold leading-tight text-mist group-hover:text-gold">
                        {article.title}
                      </span>
                      <span className="mt-1 block text-[15px] font-medium text-gold">{article.subtitle}</span>
                    </span>
                    <span className="text-[16px] leading-6 text-mist-2">{article.description}</span>
                    <span className="text-[14px] text-mist-3">{article.readTime}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* The glossary, linked from the hub.
            This matters more than it looks. Search Console shows 50 URLs stuck
            at "Discovered – currently not indexed" with Last crawled: N/A —
            Google found them in the old sitemap, declined to fetch a single
            one, and throttled the site. Every one of those was reachable ONLY
            from the sitemap. Shipping 14 more sitemap-only URLs would repeat
            exactly that. Internal links from an already-indexed page are how
            crawl priority is actually allocated, and /learn is indexed. */}
        <section id="glossary" className="scroll-mt-[72px] px-5 pb-14 sm:px-8 md:pb-24">
          <div className="mx-auto max-w-[1100px]">
            <div className="max-w-[44rem]">
              <h2 className="font-display text-[clamp(1.75rem,1.35rem+1.7vw,2.75rem)] font-semibold leading-[1.1] text-balance text-mist">One tradition, many names</h2>
              <p className="text-[17px] leading-7 sm:text-[19px] sm:leading-8 mt-5 text-mist-2">
                The same rotating savings circle runs on every inhabited continent under a
                different name. Each entry covers where it comes from, how the turn order gets
                decided, and what makes that version distinct.
              </p>
            </div>

            <ul className="mt-6 grid gap-x-10 border-b border-night-line md:grid-cols-2">
              {ROSCA_TERMS.filter((term) => !term.hasPillarPage).map((term) => (
                <li key={term.slug} className="border-t border-night-line">
                  <Link
                    href={`/learn/${term.slug}`}
                    className={`group flex h-full flex-col rounded-lg py-4 ${focusRing}`}
                  >
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="text-[19px] font-semibold text-mist group-hover:text-gold">{term.term}</span>
                      <span className="text-[14px] font-medium text-gold">{term.region.split(',')[0]}</span>
                    </span>
                    <span className="mt-1 text-[15px] leading-6 text-mist-3">{term.shortDefinition}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ================= TOPICS ================= */}
        <section className="px-5 pb-14 sm:px-8 md:pb-24">
          <div className="mx-auto max-w-[1100px]">
            <div>
              <h2 className="font-display text-[clamp(1.75rem,1.35rem+1.7vw,2.75rem)] font-semibold leading-[1.1] text-balance text-mist">What the guides cover</h2>
              <p className="text-[17px] leading-7 sm:text-[19px] sm:leading-8 mt-5 max-w-[40rem] text-balance text-mist-2">
                How these circles work, where they come from, and what makes one safer to run.
              </p>
            </div>

            <div className="mt-6 grid gap-x-10 border-b border-night-line md:grid-cols-3">
              {TOPICS.map((topic) => (
                <div key={topic.title} className="border-t border-night-line py-6">
                  <h3 className="text-[19px] font-semibold text-mist">{topic.title}</h3>
                  <ul className="mt-3 space-y-2">
                    {topic.points.map((point) => (
                      <li key={point} className="flex items-start gap-2.5 text-[15px] leading-6 text-mist-2">
                        <Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-gold" strokeWidth={2.2} />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ================= CTA ================= */}
        <section className="px-5 pb-14 sm:px-8 md:pb-24">
          <div className="mx-auto max-w-[1100px] rounded-2xl bg-ink-surface p-6 sm:p-10 md:p-14">
            <h2 className="font-display text-[clamp(1.75rem,1.35rem+1.7vw,2.75rem)] font-semibold leading-[1.1] max-w-[18ch] text-balance text-mist">
              Ready to run your own circle?
            </h2>
            <p className="text-[17px] leading-7 sm:text-[19px] sm:leading-8 mt-5 max-w-[40rem] text-balance text-mist-2">
              Run the circle your family already trusts &mdash; with a pot that nobody, including
              us, can move, and a record every member can check for themselves.
            </p>
            <div className="relative mt-10 flex flex-col gap-x-8 gap-y-3 sm:flex-row sm:items-center">
              <Link href="/create-circle" className={goldButtonClass}>
                Start a circle
              </Link>
              <ChevronLink href="/dashboard">Open dashboard</ChevronLink>
            </div>
          </div>
        </section>

        {/* ================= DISCLAIMER ================= */}
        <aside className="px-5 pb-16 sm:px-8">
          <p className="mx-auto max-w-[1100px] text-[14px] leading-5 text-mist-3">
            <strong className="font-semibold text-mist-2">Disclaimer:</strong> This
            content is for educational purposes only and does not constitute financial advice.
            Njangi On-Chain is coordination software for savings circles: it never holds your money,
            never offers an investment, and never pays a return. Take part only with an amount your
            group can commit to the schedule.
          </p>
        </aside>
      </MarketingShell>
    </>
  );
} 