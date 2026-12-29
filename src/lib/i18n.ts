// i18n.ts — Lightweight runtime translation helper for njangi copy.
//
// This is intentionally tiny: no i18next dependency, no context provider,
// no async loader. The Phase 6 target is the Cameroon / CEMAC corridor,
// where the usable audience is split roughly 50/50 between English and
// French speakers. Pidgin support is a straight bolt-on when we have
// native speakers to validate the tone.
//
// Callers:
//   import { t, setLocale } from '@/lib/i18n';
//   t('escrow.payShare', { amount: '50 SUI' })  // "Pay my share — 50 SUI"
//
// Locale selection rules (first match wins):
//   1. localStorage.getItem('njangi.locale')
//   2. navigator.language prefix (en, fr)
//   3. 'en' fallback

// `pcm` = Nigerian / Cameroonian Pidgin (ISO 639-3), the lingua franca
// across much of the Njangi diaspora. `sw` = Kiswahili for the East
// African corridor. Both dictionaries reuse the same placeholder syntax
// as the EN / FR ones; new locales only need to add a sibling entry to
// DICTIONARIES and SUPPORTED_LOCALE_OPTIONS.
export type Locale = 'en' | 'fr' | 'pcm' | 'sw' | 'am' | 'ar' | 'fa';

const SUPPORTED_LOCALES: Locale[] = ['en', 'fr', 'pcm', 'sw', 'am', 'ar', 'fa'];

// Arabic + Farsi are RTL. LocaleDirSync flips `html dir` based on this
// set, and the scaffold we added in Phase 9 means the rest of the app
// (which already uses flex/grid layouts) picks up the direction change
// without further work.
const RTL_LOCALES: ReadonlySet<Locale> = new Set<Locale>(['ar', 'fa']);

export function getLocaleDirection(locale: Locale): 'ltr' | 'rtl' {
  return RTL_LOCALES.has(locale) ? 'rtl' : 'ltr';
}
const STORAGE_KEY = 'njangi.locale';

type StringDict = Record<string, string>;

// Exported for the key-parity test (src/lib/__tests__/i18n-key-parity.test.ts)
// so it can assert every FR key has an EN counterpart and vice versa. Not
// part of the public translation API — callers should use `t()` / `setLocale`.
export const DICTIONARIES: Record<Locale, StringDict> = {
  en: {
    // Escrow panel
    'escrow.sectionTitle': "This round's pot",
    // The dashboard strip's heading when it holds more than round prompts
    // (round-alerts-heading.ts).
    'escrow.alertsTitle.deposit': 'Your security deposit',
    'escrow.alertsTitle.deposits': 'Your security deposits',
    'escrow.alertsTitle.nextSteps': 'Your next steps',
    'escrow.header.withCircle': '{circle} · round {round}',
    'escrow.header.noCircle': 'Round {round}',
    'escrow.header.noCircle.noNumber': 'This round',
    'escrow.headerBlurb':
      'Everyone pays the same share into the pot. When the pot is full, the next member on the rotation list takes the payout.',
    'escrow.refresh': 'Refresh status',
    'escrow.refreshing': 'Checking…',
    'escrow.signInHint':
      'Please sign in again to pay into the pot or collect a payout. Your money and your circles are untouched.',
    // Beside a money button when this tab has no signer (money-press.ts).
    'escrow.signInTo.pay': 'Sign in again to pay your share.',
    'escrow.signInTo.collect': 'Sign in again to collect your payout.',
    'escrow.signInTo.sendBack': 'Sign in again to send the contributions back.',
    'escrow.signInTo.cancel': 'Sign in again to cancel the round and send the shares back.',
    'escrow.signInTo.advance': 'Sign in again to move the circle on to the next member.',
    'escrow.signInTo.open': 'Sign in again to open the round.',
    'escrow.signInAs.pay': 'Sign in again to pay your share as this account.',
    'escrow.signInAs.collect': 'Sign in again to collect your payout as this account.',
    'escrow.signInAs.sendBack': 'Sign in again to send the contributions back as this account.',
    'escrow.signInAs.cancel': 'Sign in again to cancel the round and send the shares back as this account.',
    'escrow.signInAs.advance': 'Sign in again to move the circle on to the next member as this account.',
    'escrow.signInAs.open': 'Sign in again to open the round as this account.',
    'escrow.loading': "Looking up this round's pot…",
    'escrow.loadFailed':
      "We couldn't reach the network to check this round. It may already be open — retry in a moment.",
    'escrow.notOpen':
      "This round hasn't been opened yet. Once the organizer opens it, members can pay their share and the first person on the list will be ready to collect.",
    'escrow.openRound': 'Open this round',
    'escrow.openingRound': 'Opening round…',
    'escrow.confirmingRound': 'Confirming the round opened…',
    'escrow.confirmingRoundNotice':
      'Your transaction to open this round went through. Waiting for the network to show the new pot — opening stays off until it does, so the round cannot be opened twice.',
    'escrow.confirmTimedOut':
      "We still can't see the new pot. Refresh and check that the round isn't already open before opening it again.",
    'escrow.roundAlreadyOpen':
      'A pot for this round is already open on the blockchain. Refreshing so you can see it.',
    'escrow.refunded':
      'Round {round} was cancelled and every contribution went back to the member who paid it. The organizer can open this round again.',
    'escrow.refunded.noNumber':
      "This round was cancelled and every contribution went back to the member who paid it. The organizer can open this round again.",
    'escrow.reopenRound': 'Open this round again',
    'escrow.refundedExpired':
      "Round {round}'s payout wasn't collected within its 30-day window, so every contribution went back to the member who paid it. The organizer can open this round again.",
    'escrow.refundedExpired.noNumber':
      "This round's payout wasn't collected within its 30-day window, so every contribution went back to the member who paid it. The organizer can open this round again.",
    'escrow.claimExpired':
      "The window to collect round {round}'s payout closed on {date}, so it can no longer be collected. Sending the contributions back gives each member back the share they paid in.",
    'escrow.claimExpired.noNumber':
      "The window to collect this round's payout closed on {date}, so it can no longer be collected. Sending the contributions back gives each member back the share they paid in.",
    'escrow.action.sendBack': 'Send the contributions back',
    'escrow.action.sendingBack': 'Sending back…',
    'escrow.sendBack.membershipUnknown':
      "We couldn't check whether you're a member of this round, so sending the contributions back isn't offered here yet. Refresh to try again.",
    'escrow.stalled':
      "Round {round} is past its due date and the 7-day grace that follows it, and the pot still isn't full. Since {date}, any member can cancel the round: every share goes back to the member who paid it, and the organizer can open the round again. Shares can still be paid in until someone does.",
    'escrow.stalled.noNumber':
      "This round is past its due date and the 7-day grace that follows it, and the pot still isn't full. Since {date}, any member can cancel the round: every share goes back to the member who paid it, and the organizer can open the round again. Shares can still be paid in until someone does.",
    'escrow.stalled.stopped':
      "Round {round}'s circle was stopped by its members, so the round can be cancelled right away: every share goes back to the member who paid it.",
    'escrow.stalled.stopped.noNumber':
      "This circle was stopped by its members, so this round can be cancelled right away: every share goes back to the member who paid it.",
    'escrow.stalled.unpaid': 'Still to pay: {members}',
    'escrow.action.cancelRound': 'Cancel the round and send the shares back',
    'escrow.action.cancellingRound': 'Cancelling…',
    'escrow.cancel.membershipUnknown':
      "We couldn't check whether you're a member of this round, so cancelling it isn't offered here yet. Refresh to try again.",
    'escrow.coin.unreadable':
      "We couldn't read which coin this round uses, so nothing can be signed here yet. Refresh to try again.",
    'escrow.coin.unsupported':
      "This round uses a coin the app doesn't support, so paying into it is off and its amounts aren't shown. Collecting or sending back what's already in it still works.",
    'escrow.coin.openUnconfigured':
      "This circle's coin isn't set up for this network, so the round can't be opened. Please contact support.",
    'coin.unsupported': 'unsupported coin',
    'escrow.onlyAdminOpens': 'Only the organizer can open the round.',
    'escrow.yourShare': 'Your share this round',
    // The recipient pays nothing into their own round (round-panel-labels.ts).
    'escrow.yourShare.nothingToPay': 'Nothing to pay',
    'escrow.yourShare.recipientNote.open': 'Once everyone has paid, the pot is yours to collect.',
    'escrow.yourShare.recipientNote.full': 'The pot is yours to collect.',
    'escrow.whoseTurn': 'Whose turn it is',
    'escrow.whoseTurn.you': 'You',
    // The organizer never files a join request, so the app has no name for them.
    'escrow.whoseTurn.organizer': 'The organizer',
    'escrow.yourTurn': "That's you — your payout is waiting.",
    'escrow.paymentsReceived': 'Payments received',
    'escrow.paymentsReceived.refunded': 'Every contribution went back to the member who paid it.',
    // The manage page's section words (plain, not an admin console's).
    'manage.header.eyebrow': 'Your circle',
    'manage.jump.eyebrow': 'Go to',
    'manage.rounds.eyebrow': 'Rounds',
    'manage.rounds.title': 'This round',
    'manage.rounds.intro':
      'Open each round here when it’s time. Members pay their share and collect the pot from their own circle page.',
    'manage.start.eyebrow': 'Getting started',
    'manage.start.title': 'Start the circle',
    'manage.start.intro': 'When everything above is ready, start the circle. Once it starts, its first round opens next.',
    'manage.tile.actions.running': 'See this round',
    'manage.tile.actions.setup': 'Start the circle',
    // The manage page's "What's next" card (organizer-next-step.ts).
    'organizer.next.heading': 'What’s next',
    'organizer.next.retry': 'Try again',
    'organizer.next.checking': 'Checking where this circle stands…',
    'organizer.next.unread.title': 'Couldn’t check this circle',
    'organizer.next.unread.body':
      'We couldn’t read whether this circle was stopped, so we can’t say what comes next yet.',
    'organizer.next.ended.title': 'This circle is no longer running',
    'organizer.next.ended.closed': 'You closed this circle, so no new round can be opened.',
    'organizer.next.ended.stopped': 'This circle was stopped, so no new round can be opened.',
    'organizer.next.ended.action': 'See what happens next',
    'organizer.next.approve.title': 'Answer the join requests',
    'organizer.next.approve.bodyOne': '1 person asked to join. Approve or decline the request before you start.',
    'organizer.next.approve.bodyMany': '{count} people asked to join. Approve or decline each request before you start.',
    'organizer.next.approve.action': 'See the requests',
    'organizer.next.requestsUnread.title': 'Couldn’t check the join requests',
    'organizer.next.requestsUnread.body':
      'We couldn’t read the requests for this circle, so we can’t say whether anyone is waiting.',
    'organizer.next.invite.title': 'Invite members',
    'organizer.next.invite.body':
      'A circle needs at least {min} members to start, and this one has {count}. It can take up to {max}.',
    'organizer.next.invite.action': 'Share the invite link',
    'organizer.next.order.title': 'Set the payout order',
    'organizer.next.order.body': 'Choose who collects first, second and so on. Each member collects once per lap.',
    'organizer.next.order.action': 'Set the order',
    'organizer.next.deposits.title': 'Wait for the security deposits',
    'organizer.next.deposits.body':
      '{paid} of {total} members have paid. Every member must pay their security deposit before you start.',
    'organizer.next.deposits.action': 'See who still has to pay',
    'organizer.next.startHeld.title': 'Not ready to start yet',
    'organizer.next.start.title': 'Ready to start',
    'organizer.next.start.body':
      'Everyone has joined, the payout order is set and every security deposit is in. Once it starts, its first round opens next.',
    'organizer.next.start.action': 'Start circle',
    'organizer.next.lap.title': 'This lap is done',
    'organizer.next.lap.body': 'Everyone has been paid once. Start the next lap when everyone is ready.',
    'organizer.next.lap.bodyWithClose':
      'Everyone has been paid once. Start the next lap when everyone is ready, or close the circle.',
    'organizer.next.lap.action': 'See your choices',
    'organizer.next.roundChecking': 'Checking this round…',
    'organizer.next.seeRound': 'See the round',
    'organizer.next.open.title': 'Open the next round',
    'organizer.next.open.body': 'Members can pay their share once the round is open.',
    'organizer.next.open.action': 'Open the round',
    'organizer.next.paying.title': 'Members are paying this round',
    'organizer.next.paying.titleN': 'Round {round}: members are paying',
    'organizer.next.paying.body':
      'Each member, you included, pays their share from their own circle page. Nothing else is needed until the pot is full.',
    'organizer.next.stalled.title': 'This round is overdue',
    'organizer.next.stalled.titleN': 'Round {round} is overdue',
    'organizer.next.stalled.body':
      'Some shares are still missing after the due date. A late payment can still complete the round, or the shares paid so far can be sent back from the round below.',
    'organizer.next.full.title': 'The pot is full',
    'organizer.next.full.titleN': 'Round {round}: the pot is full',
    'organizer.next.full.body': 'It’s the recipient’s turn. They collect the pot from their own circle page.',
    'organizer.next.expired.title': 'The time to collect ran out',
    'organizer.next.expired.titleN': 'Round {round}: the time to collect ran out',
    'organizer.next.expired.body':
      'The pot wasn’t collected in time. The shares can be sent back from the round below.',
    'organizer.next.refunded.title': 'This round’s shares went back',
    'organizer.next.refunded.titleN': 'Round {round}: the shares went back',
    'organizer.next.refunded.body':
      'Every share went back to the member who paid it. Open the round again when everyone is ready.',
    'organizer.next.done.title': 'This round is done',
    'organizer.next.done.titleN': 'Round {round} is done',
    'organizer.next.done.body': 'The pot was collected. The next round can open when everyone is ready.',
    'organizer.step.invite': 'Invite members',
    'organizer.step.approve': 'Join requests',
    'organizer.step.order': 'Payout order',
    'organizer.step.deposits': 'Security deposits',
    'organizer.step.delegate': 'Delegate',
    'organizer.step.start': 'Start',
    'organizer.step.started': 'Started',
    'organizer.step.round': 'This round',
    'organizer.step.roundN': 'Round {round}',
    'organizer.step.lap': 'End of the lap',
    'organizer.step.close': 'Close the circle',
    'organizer.step.status.done': 'Done',
    'organizer.step.status.current': 'Now',
    'organizer.step.status.upcoming': 'Later',
    'organizer.step.status.checking': 'Checking…',
    'organizer.step.status.unknown': 'Couldn’t check',
    // The progress ring's centre: "1 of 2" over "paid".
    'escrow.ring.count': '{paid} of {required}',
    'escrow.ring.caption': 'paid',
    'escrow.progressLabel': '{paid} of {required} members have paid in for this round',
    'escrow.ringCaption': 'Current round contributions',
    'escrow.status.receiving': 'Receiving payout',
    'escrow.status.payoutExpired': 'Payout expired',
    'escrow.status.paid': 'Contributed',
    'escrow.status.pending': 'Pending',
    'escrow.alreadyPaid': "✓ You've paid your share for this round. Waiting on the other members.",
    'escrow.prompt.payYourShare': 'Pay your share and the pot moves one step closer to full.',
    'escrow.action.payShare': 'Pay my share — {amount}',
    'escrow.action.paying': 'Paying…',
    'escrow.pay.shortfall': 'You need {amount} more to pay your share.',
    'escrow.pay.addFunds': 'Add funds',
    'escrow.prompt.collectPayout':
      "Everyone has paid. It's your turn — tap below to send the pot straight to your wallet.",
    'escrow.action.collect': 'Collect my payout',
    'escrow.action.collecting': 'Collecting…',
    'escrow.collect.claimUnreadable':
      "We couldn't reach the network to look up this round's payout. Nothing was sent — try again in a moment.",
    'escrow.collect.claimNotFound':
      "This round's pot has already been closed, but the claim that pays it out isn't in this wallet. If it was closed moments ago, refresh in a minute and try again. If it still isn't there, please contact support.",
    'escrow.prompt.someoneElseCollects':
      'The pot is full. {recipient} can collect their payout now.',
    'escrow.completed.openNextRound':
      '✓ Round {round} complete. {recipient} has collected the payout. The organizer can open the next round whenever everyone is ready.',
    'escrow.completed.openNextRound.noNumber':
      "✓ This round is complete. {recipient} has collected the payout. The organizer can open the next round whenever everyone is ready.",
    'escrow.completed.resumeCycle':
      '✓ Round {round} complete. {recipient} has collected the payout, and that was the last member of this lap, so everyone in it has now been paid once. To continue, the organizer needs to start the next lap, then open its first round. Security deposits already posted stay in place, so no one has to post one again.',
    'escrow.completed.resumeCycle.noNumber':
      "✓ This round is complete. {recipient} has collected the payout, and that was the last member of this lap, so everyone in it has now been paid once. To continue, the organizer needs to start the next lap, then open its first round. Security deposits already posted stay in place, so no one has to post one again.",
    'escrow.completed.advanceRotation':
      '✓ Round {round} complete. {recipient} has collected the payout, but the circle has not yet moved on to the next member. The organizer needs to advance the rotation before the next round can open.',
    'escrow.completed.advanceRotation.noNumber':
      "✓ This round is complete. {recipient} has collected the payout, but the circle has not yet moved on to the next member. The organizer needs to advance the rotation before the next round can open.",
    'escrow.completed.unknown':
      "✓ Round {round} complete. {recipient} has collected the payout. We couldn't confirm this circle's next step, so none is shown yet.",
    'escrow.completed.unknown.noNumber':
      "✓ This round is complete. {recipient} has collected the payout. We couldn't confirm this circle's next step, so none is shown yet.",
    // A settled round, built for its reader (completed-round-sentence.ts).
    'escrow.done.round': '✓ Round {round} complete.',
    'escrow.done.noNumber': '✓ This round is complete.',
    'escrow.done.collected': '{recipient} has collected the payout.',
    'escrow.done.youCollected': 'You collected the payout.',
    'escrow.next.openNextRound': 'The organizer can open the next round whenever everyone is ready.',
    'escrow.next.openNextRound.you': 'You can open the next round whenever everyone is ready.',
    'escrow.next.resumeCycle':
      'This round paid the last member of the lap, so everyone in it has now been paid once. To continue, the organizer needs to start the next lap, then open its first round. Security deposits already posted stay in place, so no one has to post one again.',
    'escrow.next.resumeCycle.you':
      'This round paid the last member of the lap, so everyone in it has now been paid once. To continue, start the next lap, then open its first round. Security deposits already posted stay in place, so no one has to post one again.',
    'escrow.next.advanceRotation':
      'The circle has not yet moved on to the next member. The organizer needs to advance the rotation before the next round can open.',
    'escrow.next.advanceRotation.you':
      'The circle has not yet moved on to the next member. Advance the rotation before the next round can open.',
    'escrow.next.unknown': "We couldn't confirm this circle's next step, so none is shown yet.",
    // Toasts
    'toast.roundOpened': 'This round is now open — members can pay their share.',
    'toast.sharePaid': 'Thanks! Your share is in the pot.',
    'toast.payoutSent': 'Your payout is on its way to your wallet.',
    'toast.contributionsSentBack':
      'The contributions are on their way back to the members who paid in.',
    'toast.roundCancelled':
      'The round was cancelled. The shares are on their way back to the members who paid in.',
    'toast.signInAgain': 'Please sign in again to continue.',
    'toast.genericError': 'Something went wrong: {error}',
    // Dashboard alerts
    'alerts.yourShareDue.title': 'You have a share to pay',
    'alerts.yourShareDue.body':
      'The {circle} circle is waiting on your share — {amount}. Tap to pay into the pot.',
    'alerts.yourTurn.title': "It's your turn to collect",
    'alerts.unreadable':
      "We couldn't check {count} of your circles just now, so anything due there isn't shown. Please refresh in a moment.",
    'alerts.yourTurn.body':
      'Everyone in {circle} has paid. Your payout of {amount} is ready — tap to send it to your wallet.',
    'alerts.adminOpenRound.title': 'Ready to start the next round?',
    'alerts.adminOpenRound.body':
      'The previous round finished. Open round {round} in {circle} so members can start paying.',
    'alerts.adminOpenRound.bodyNextRound':
      'The previous round finished. Open the next round in {circle} so members can start paying.',
    // Shared navigation / chrome
    'nav.learn': 'Learn',
    'nav.faq': 'FAQ',
    'nav.mainnetUpdates': 'Mainnet updates',
    'nav.login': 'Log in',
    'nav.openDashboard': 'Open dashboard',
    'nav.testnet': 'Testnet',
    'nav.mainnet': 'Mainnet',
    'nav.viewing': 'Viewing {network}',
    'nav.freePlan': 'Free plan',
    'nav.premium': 'Premium',
    'nav.signOut': 'Sign Out',
    'nav.notifications': 'Notifications',
    // Landing page
    'landing.eyebrow': 'Rotating savings circles — for the global diaspora',
    'landing.globe.alsoCalled': 'Also called {names}',
    'landing.globe.nearby': 'Nearby: {names}',
    'landing.globe.readMore': 'Read about it',
    'landing.globe.hintHover': 'Hover the globe to see what each place calls its circle',
    'landing.globe.hintTouch': 'Tap the globe to see what each place calls its circle',
    'landing.heroTitle':
      'The savings circle your family already trusts — now with a rotation order and a record every member can check.',
    'landing.heroSubtitle':
      "Members contribute on schedule, each takes the pot in turn. Njangi On-Chain keeps that exact rhythm: each contribution is held by the circle's escrow contract until the member whose turn it is collects it, and each member signs their own transactions — no treasurer holding the cash, no seed phrase to start. Our FAQ explains how the escrow contract works and who holds its upgrade key.",
    'landing.heroCardTitle': 'Start with a familiar identity',
    'landing.heroCardBody':
      'Sign in with an account you already have. Your wallet is set up for you in the background.',
    'landing.noSeedPhrase': 'No seed phrase required to begin',
    'landing.builtForCircles': 'Built for member-run circles, not generic accounts',
    'landing.exploreHowItWorks': 'Explore how it works',
    'landing.joinReleaseList': 'Join the mainnet release list',
    'landing.proof.liveCircles': 'Live circles',
    'landing.proof.supportedAssets': 'Supported assets',
    'landing.proof.currentEnvironment': 'Current environment',
    'landing.proof.syncing': 'Syncing',
    'landing.proof.custodyLabel': 'Custody',
    'landing.proof.custodyValue': 'Escrow contract',
    'landing.heritageAlso':
      'Also known as njangi, esusu, stokvel, tontine and many other names.',
    'landing.signInTitle': 'Sign in with a familiar account',
    // Each provider is its own identity, so each opens its own wallet
    // (CLAUDE.md, "Address-affecting configuration"): say so before sign-in.
    'landing.signInBody':
      'Sign in with Google, Facebook or Apple. Your wallet is set up when you sign in. Always pick the same option: each one opens its own wallet.',
    'landing.networkSwitchTitle': 'Switch to {network}?',
    'landing.networkSwitchBody':
      'Network environments use different wallet addresses. Switching clears the active zkLogin session so balances, circles, and history stay aligned to the environment you selected.',
    'landing.networkSwitchStay': 'Stay here',
    'landing.networkSwitchConfirm': 'Switch to {network}',
    'landing.features.eyebrow': "Why it's built this way",
    'landing.features.title':
      "Tradition's trust, with infrastructure's clarity.",
    'landing.features.body':
      'The goal is not to make a savings circle feel like a trading product. The goal is to make it easier for members to know what is happening, when it is happening, and where funds are moving.',
    'landing.feature.sharedVisibility.title': 'Everyone sees the same ledger',
    'landing.feature.sharedVisibility.body':
      "Contributions, payout order, and who's next are visible to the whole circle — not living in one person's chat history or notebook.",
    'landing.feature.selfCustody.title': 'The pot sits in an escrow contract, not with a treasurer',
    'landing.feature.selfCustody.body':
      "Members contribute from their own wallets and sign their own transactions. Each contribution is held by the circle's escrow contract until the member whose turn it is collects it, so no treasurer holds the cash. Our FAQ explains how the escrow contract works and who holds its upgrade key.",
    'landing.feature.borderless.title': 'One circle across many countries',
    'landing.feature.borderless.body':
      'Diaspora groups stay in sync without depending on a single bank, currency, or time zone. Save together from anywhere.',
    'landing.feature.culturalContinuity.title': 'The same circle, less friction',
    'landing.feature.culturalContinuity.body':
      "The trust and rhythm of your njangi stay exactly as they are. We only remove the spreadsheets, reminders, and did-you-pay-yet messages.",
    'landing.workflow.eyebrow': 'How a cycle works',
    'landing.workflow.title': 'Three moves, one clear rhythm.',
    'landing.workflow.body':
      'Njangi On-Chain is built for communities that already know how to save together. It adds clearer structure, not a new social model.',
    'landing.workflow.step1.title': 'Sign in, no wallet setup',
    'landing.workflow.step1.body':
      'Use Google, Apple, or Facebook. Your on-chain wallet is created in the background — no seed phrase, no app to install.',
    'landing.workflow.step2.title': 'Set the rules once, together',
    'landing.workflow.step2.body':
      "Agree on members, amounts, schedule, and payout order up front. Everyone sees the same terms, so there's nothing to renegotiate later.",
    'landing.workflow.step3.title': 'Pay in, then collect on your turn',
    'landing.workflow.step3.body':
      "When everyone has paid in, the member whose turn it is collects the pot straight to their own wallet. Track who's contributed and who's next — no follow-up texts required.",
    'landing.launch.eyebrow': 'Mainnet release',
    'landing.launch.title': 'Follow the launch without following noise.',
    'landing.launch.body':
      'The product is live for testnet exploration today. Join the release list if you want the clearest signal on production readiness, rollout timing, and early access.',
    'landing.launch.emailPlaceholder': 'Enter your email address',
    'landing.launch.notifyButton': 'Notify me about mainnet',
    'landing.launch.signingUp': 'Signing up...',
    'landing.launch.disclaimer':
      'Updates are limited to meaningful milestones. No weekly filler, no broadcast spam.',
    'landing.faq.eyebrow': 'Common questions',
    'landing.faq.title': 'A few things people ask first.',
    'landing.faq.body':
      'If you want the full context, the deeper guides live in the learning and FAQ sections. These cover the basics.',
    'landing.faq.learnLink': 'Learn about savings circles',
    'landing.faq.fullFaqLink': 'View the full FAQ',
    'landing.heroPrimaryCta': 'Start a circle',
    'landing.heroCtaReassure':
      'Takes about 30 seconds — sign in with Google, Apple, or Facebook. No wallet to set up.',
    'landing.testnetNote':
      'Live on testnet today — explore the full flow with test funds, no real money at risk.',
    'landing.faq.q1': 'What is a Njangi?',
    'landing.faq.a1':
      'A Njangi is a rotating community savings structure where members contribute on a shared schedule and each member receives the pooled amount in turn. Similar systems exist globally under many different names.',
    'landing.faq.q2': 'Why put a savings circle on-chain?',
    'landing.faq.a2':
      'The point is not novelty. The point is clarity. On-chain records make contributions, payout order, and settlement easier to verify, especially when members are distributed across cities or countries.',
    'landing.faq.q3': 'Do members need deep crypto experience?',
    'landing.faq.a3':
      'No. You sign in with the Google, Apple or Facebook account you already have, and your wallet is set up for you. There is no app to install and no recovery phrase to write down.',
    'landing.faq.q4': 'What happens when I switch between testnet and mainnet?',
    'landing.faq.a4':
      'Your wallet address changes because each network has its own state. The app clears the current session so the selected environment stays clean and consistent.',
    'landing.tradition.eyebrow': 'A global tradition',
    'landing.tradition.title': 'One tradition, many names.',
    'landing.tradition.body':
      'Communities across the world already understand rotating savings. Njangi On-Chain is designed to respect that history rather than flatten it into a generic fintech pattern.',
    'landing.footer.tagline':
      'Built on Sui with zkLogin for low-friction community access.',
    'landing.footer.rights': '© {year} Njangi On-Chain. All rights reserved.',
    // Auth page
    'auth.title': 'Sign in',
    'auth.checking': 'Checking if you are signed in...',
    'auth.pleaseAuthenticate': 'Sign in to see your circles',
    'auth.alreadyAuthenticated': 'You are already signed in.',
    'auth.successTitle': 'You are signed in',
    'auth.redirecting': 'You are signed in. Taking you to your circles...',
    'auth.chooseMethod': 'Use an account you already have:',
    'auth.goToDashboard': 'Go to Dashboard',
    'auth.closePage': 'Close Page',
    'auth.poweredByZkLogin': 'No new password to remember. We never see your Google, Facebook or Apple password.',
    'auth.startingProvider': 'Opening {provider}…',
    'auth.startFailed.suiNetwork':
      "Sign-in can't start right now because the Sui network isn't responding. Please try again in a few minutes.",
    'auth.startFailed.offline':
      "We couldn't reach Njangi On-Chain. Check your internet connection and try again.",
    'auth.startFailed.refresh':
      'Something went wrong preparing your sign-in. Refresh the page and try again.',
    'auth.startFailed.generic': "We couldn't start your sign-in. Please try again in a moment.",
    'auth.signedInElsewhere':
      'This tab is signed in as {signer}, but this browser now shows {shown}, signed in from another tab. Sign in again to act here.',
    'auth.signedInElsewhere.signInAgain': 'Sign in again',
    'auth.signedInElsewhere.opening': 'Opening sign-in…',
    // Beside the signed-in account: which sign-in option this wallet belongs
    // to; each option opens its own wallet (signin-provider.ts).
    'auth.signedInWith': 'Signed in with {provider}',
    // Create circle
    'create.eyebrow': 'Create circle',
    'create.stepCounter': 'Step {current} of {total}',
    'create.step.invites.label': 'Invites',
    'create.step.invites.title': 'Invite members into the circle',
    'create.step.invites.description':
      'Share the link, prepare email invites, and hand the circle off to the people who will run it with you.',
    'create.circleNameLabel': 'Group Name',
    'create.circleNamePlaceholder': "Enter your circle's name",
    'create.cancel': 'Cancel',
    'create.nextInvite': 'Next: Invite Members',
    'create.backToDashboard': 'Back to dashboard',
    // One-screen setup (the quick path a first-time organizer walks)
    'create.step.setup.label': 'Set up',
    'create.step.setup.title': 'Set up your circle',
    'create.step.setup.description':
      'A name, an amount, and how often. Everything else starts with a sensible default you can change now or later.',
    'create.amountLabel': 'Contribution per person',
    'create.amountHint': 'What each member puts in each time.',
    'create.currencyLabel': 'Currency',
    'create.coinLabel': 'Members pay in',
    'create.coinHintUsdc': 'A US-dollar coin (1 USDC ≈ US$1), so each share keeps its dollar value.',
    'create.coinHintSui':
      'Each share is {amount}, set at today’s SUI price, so what it is worth in {currency} moves with the SUI price.',
    'create.coinHintSuiEmpty': 'Shares are set in SUI at today’s price, so what they are worth moves with the SUI price.',
    'create.coinFixed': 'The coin can’t be changed once the circle is created.',
    'create.coinSuiUnavailable': 'SUI is unavailable right now because its price couldn’t be loaded.',
    'create.coinHintSuiStale':
      'Live SUI prices aren’t answering right now, so this uses the last price seen, {age} ago.',
    'create.frequencyLabel': 'How often',
    'create.frequency.weekly': 'Every week',
    'create.frequency.biweekly': 'Every 2 weeks',
    'create.frequency.monthly': 'Every month',
    'create.frequency.quarterly': 'Every 3 months',
    // Monthly and quarterly circles: rounds fall due a lap ÷ members apart,
    // but never closer than the week each round gives members to pay
    // (circle-quick-start.ts). "Weekly" is the shape where that week sets
    // the pace.
    'create.frequencyHint.monthly':
      'With {members} members, a round is due about every {days} days, so everyone gets one turn in about a month. The first round is due on or after the {day}. The member whose turn it is can collect the pot as soon as everyone has paid.',
    'create.frequencyHint.monthlyWeekly':
      'Each round gives members at least a week to pay, so with {members} members a round is due about every week and everyone gets one turn in about {members} weeks. The first round is due on or after the {day}. The member whose turn it is can collect the pot as soon as everyone has paid.',
    'create.frequencyHint.quarterly':
      'With {members} members, a round is due about every {days} days, so everyone gets one turn in about 3 months. The first round is due on or after the {day} of a month 1 to 3 months after the circle starts. The member whose turn it is can collect the pot as soon as everyone has paid.',
    'create.frequencyHint.quarterlyWeekly':
      'Each round gives members at least a week to pay, so with {members} members a round is due about every week and everyone gets one turn in about {members} weeks. The first round is due on or after the {day} of a month 1 to 3 months after the circle starts. The member whose turn it is can collect the pot as soon as everyone has paid.',
    'create.dayOfMonthHint':
      'The first round is due on this day after the circle starts, or a week after it opens if that’s later. The next rounds are due about every {days} days until everyone has had a turn.',
    'create.frequencyBiweeklyRetired':
      '“Every 2 weeks” is no longer offered, so your saved form now says “Every week”. Check it before you create the circle.',
    // One round per period (isFullPeriodPace). Monthly keeps {day}.
    'create.paceHint.weekly':
      'A round is due every week, on the day set under More settings (Monday unless you change it). Every round gives members at least a week to pay, so the first one may be due a little later. The member whose turn it is can collect the pot as soon as everyone has paid.',
    'create.paceHint.biweekly':
      'A round is due every 2 weeks, on the day set under More settings (Monday unless you change it). Every round gives members at least a week to pay, so the first one may be due a little later. The member whose turn it is can collect the pot as soon as everyone has paid.',
    'create.paceHint.monthly':
      'A round is due on the {day} of every month. Every round gives members at least a week to pay, so the first one may be due a little later. The member whose turn it is can collect the pot as soon as everyone has paid.',
    'create.paceDayHint':
      'A round is due on this day every month. The first one may be due a little later, because every round gives members at least a week to pay.',
    'create.frequencyQuarterlyRetired':
      '“Every 3 months” is no longer offered, so your saved form now says “Every month”. Check it before you create the circle.',
    'create.membersLabel': 'How many people',
    'create.membersHint': 'Counting you. Between {min} and {max}; you can change it before the circle starts.',
    'create.depositAuto':
      'Each member also puts down a security deposit of {amount}, half of one contribution. It comes back to them when the organizer closes the circle after everyone has had their turn. It also comes back if the organizer removes the member before the circle starts, or if the circle is stopped or recovered. You can change it under More settings on the last step.',
    'create.depositAutoEmpty':
      'Each member also puts down a security deposit, half of one contribution. It comes back to them when the organizer closes the circle after everyone has had their turn. It also comes back if the organizer removes the member before the circle starts, or if the circle is stopped or recovered. You can change it under More settings on the last step.',
    'create.moreSettings': 'More settings',
    'create.lessSettings': 'Fewer settings',
    'create.submit': 'Create circle',
    'create.submitting': 'Creating your circle…',
    'create.altMigrating': "Bringing a circle that's already running?",
    'create.altMigratingOn':
      "Good: set it up the same way. Once everyone has joined you'll record who has already collected, and the circle carries on from there.",
    'create.altMigratingOff': 'Actually, this is a new circle',
    'create.altGoal': 'Saving toward one goal instead?',
    'create.altBackToCircle': 'Back to a rotating circle',
    'create.needsFundsTitle': 'This account has no test SUI yet.',
    'create.needsFundsBody':
      'You are on Sui Testnet. Open the faucet, come back to this tab, and press Create circle.',
    'create.openFaucet': 'Open faucet',
    'create.inviteOnlyTitle': 'Njangi is invite-only for now.',
    'create.inviteOnlyBody':
      "This account isn't on the invite list yet. Send this address to the person who invited you. Keep signing in the same way: Google, Facebook and Apple each give you a different account.",
    'create.inviteOnlyCopy': 'Copy my address',
    'create.inviteOnlyCopied': 'Address copied',
    'create.launchLimits':
      'First-launch limits: up to ${contribution} per contribution, and up to ${circle} held in one circle at a time (all deposits plus one full round).',
    'create.goalLimits':
      'First-launch limits: up to ${contribution} each time someone chips in, and up to ${circle} held in one goal.',
    'create.doneTitle': '{name} is ready.',
    'create.doneTitleNoName': 'Your circle is ready.',
    'create.doneBody': 'Share this link with your group. Anyone who opens it can ask to join.',
    'create.copyInvite': 'Copy invite link',
    'create.copied': 'Invite link copied',
    'create.shareWhatsApp': 'Share on WhatsApp',
    'create.openCircle': 'Open your circle',
    'create.linkPending': 'Preparing your invite link…',
    'create.linkFailed': "We couldn't fetch your invite link yet.",
    'create.linkRetry': 'Try again',
    'create.whatsappText': 'Join my circle "{name}" on Njangi On-Chain: {link}',
    'create.moreInviteOptions': 'Invite by email or phone instead',
    // Join / discovery
    'join.eyebrow': 'Join circle',
    'join.reviewTerms':
      'You have been invited to this savings circle. Check the amounts, then ask the organizer to let you in.',
    'join.members': '{current} of {max} members',
    'join.requestsOpen': 'Requests open',
    'join.requestsPaused': 'Requests paused',
    'join.contribution': 'Contribution',
    'join.securityDeposit': 'Security deposit',
    'join.missedPaymentRisk':
      'Join only with people you know and trust. A member can collect and then stop paying, and Njangi does not make up missed payments. In a full circle, the most you could lose this way in one rotation is {amount}, if you collect last. The earlier you collect, the less you could lose.',
    'join.paysIn': 'Pays in {coin}',
    'join.requestToJoin': 'Ask to join this circle',
    'join.submitting': 'Sending your request...',
    'join.alreadyMember': 'Already a member',
    'join.signInToRequest': 'Sign in to ask to join',
    'join.signInBody':
      'Use an account you already have. You will come straight back to this circle.',
    'join.backToDashboard': 'Back to dashboard',
    'join.backToHome': 'Back to home',
    // Contribute page chrome
    'contribute.backToDashboard': 'Back to Dashboard',
    'contribute.eyebrow': 'Your circle',
    'contribute.title': 'Contribute',
    'contribute.workspaceEyebrow': 'Pay and collect',
    'contribute.headingWithCircle': 'Contribute to {circle}',
    'contribute.heading': 'Contribute to Circle',
    // Under the contribute page's heading, for every member: true for the
    // recipient too, who pays no share in their own round.
    'contribute.blurb':
      "Pay your security deposit and your shares here, see who has paid this round, and collect the pot when it's your turn.",
    // An ended circle (stopped or closed): nothing is left to pay in.
    'contribute.blurb.ended': 'This circle has ended. Here’s what happened to your money.',
    // Dashboard chrome
    'dashboard.eyebrow': 'Your home page',
    'dashboard.welcome': 'Welcome back{name}',
    'dashboard.welcomeFirst': 'Welcome{name}',
    'dashboard.blurb':
      'See what each circle needs from you, pay your share, and collect when it is your turn.',
    'dashboard.refreshCircles': 'Refresh circles',
    'dashboard.joinCircle': 'Join circle',
    'dashboard.newCircle': 'New circle',
    'dashboard.emptyTitle': 'No circles yet',
    'dashboard.emptyBody': 'Start by creating a circle or joining one with an invite link.',
    'dashboard.emptyJoin': 'Join a circle',
    'dashboard.emptyCreate': 'Create a circle',
    'dashboard.startGoal': 'Start a shared goal',
    // Under "No circles yet" when the list was read in full and is empty
    // (signin-provider.ts): the circles may belong to another sign-in option.
    'dashboard.emptyOtherSignIn.Google':
      "You're signed in with Google. Each sign-in option opens its own wallet. If you started or joined your circles with Facebook or Apple, sign out and sign in with that one.",
    'dashboard.emptyOtherSignIn.Facebook':
      "You're signed in with Facebook. Each sign-in option opens its own wallet. If you started or joined your circles with Google or Apple, sign out and sign in with that one.",
    'dashboard.emptyOtherSignIn.Apple':
      "You're signed in with Apple. Each sign-in option opens its own wallet. If you started or joined your circles with Google or Facebook, sign out and sign in with that one.",
    'dashboard.loadMore': 'Load more circles',
    'dashboard.loadingMore': 'Loading circles...',
    'dashboard.roleAdmin': 'Organizer',
    'dashboard.roleMember': 'Member',
    // Pricing page
    'pricing.eyebrow': 'Pricing',
    'pricing.title': 'Simple pricing that never touches your savings',
    'pricing.subtitle':
      'Run a circle for free, forever. Premium adds coordination conveniences for larger groups — your contributions, payouts, and recovery stay non-custodial and free on every plan.',
    'pricing.comingSoonBanner': 'Premium is launching soon — every plan keeps your funds non-custodial and free.',
    'pricing.breadcrumbHome': 'Home',
    'pricing.breadcrumbPricing': 'Pricing',
    'pricing.free': 'Free',
    'pricing.alwaysFreeBadge': 'Always free',
    'pricing.forever': 'forever',
    'pricing.freeBlurb':
      'Everything a small circle needs to save together with on-chain clarity.',
    'pricing.premium': 'Premium',
    'pricing.comingSoon': 'Launching soon',
    'pricing.yourPlan': 'Your plan',
    'pricing.forOrganizers': 'For organizers',
    'pricing.perMonth': 'per month',
    'pricing.premiumBlurb':
      'For admins coordinating bigger groups — more members, more circles, and updates where your members already chat.',
    'pricing.billedMonthly':
      'Billed monthly through Stripe. Cancel anytime — your circles and funds are unaffected when a subscription ends.',
    'pricing.ctaComingSoon': 'Launching soon',
    'pricing.ctaSignInToUpgrade': 'Sign in to upgrade',
    'pricing.ctaManageSubscription': 'Manage subscription',
    'pricing.ctaOpeningPortal': 'Opening portal…',
    'pricing.ctaUpgrade': 'Upgrade to Premium',
    'pricing.ctaStartingCheckout': 'Starting checkout…',
    'pricing.ctaGoToDashboard': 'Go to your dashboard',
    'pricing.ctaGetStarted': 'Get started free',
    'pricing.cancelledNotice':
      'Checkout was cancelled — nothing was charged. You can upgrade whenever you’re ready.',
    'pricing.assuranceTitle': 'Your money is never behind a paywall',
    'pricing.assuranceBody':
      'Njangi On-Chain is non-custodial: contributions sit in per-circle escrow on Sui, payouts go straight to members’ own wallets, and stopping a circle early goes to a member vote. Contributing, collecting a payout, taking part in recovery, and withdrawing funds work the same on the Free and Premium plans — a subscription only adds coordination conveniences, never access to your savings.',
    'pricing.faqTitle': 'Common questions',
    'pricing.faq.whoPays.q': 'Who pays for Premium?',
    'pricing.faq.whoPays.a':
      'The circle admin. One subscription covers every circle they run — members never pay for it.',
    'pricing.faq.cancel.q': 'What happens if I cancel?',
    'pricing.faq.cancel.a':
      'Your circles keep running and every member keeps full access to their funds. You simply return to the Free plan limits for new circles and features.',
    'pricing.faq.fees.q': 'Are there other fees?',
    'pricing.faq.fees.a':
      'Only standard Sui network fees (typically a few cents), paid to the blockchain — not to us. While Njangi runs on the Sui test network, that fee can be covered in every circle when a member collects a payout or gets money refunded, and, if the circle’s admin has Premium, for deposits and shares paid in USDC, within fair-use limits. Anything that can’t be covered falls back to the member paying this small fee.',
    'pricing.faq.gas.q': 'Do members need SUI for gas?',
    'pricing.faq.gas.a':
      'Every Sui transaction needs a tiny network fee (“gas”), paid in SUI. While Njangi runs on the Sui test network, that fee can be covered in every circle when you collect a payout or get money refunded. For deposits and shares paid in USDC, it can be covered only when your circle’s admin has Premium; shares paid in SUI are never covered. The cover has fair-use limits and can be unavailable, so it is safest to keep a little SUI in your wallet.',
    'pricing.footerDisclaimer':
      'Premium covers coordination features only. It is not financial advice, custody, or a guarantee of returns. Cryptocurrency use carries risk — check the rules that apply in your country.',
    'pricing.free.feature.circles': '{count} savings circle',
    'pricing.free.feature.members': 'Up to {count} members per circle',
    'pricing.free.feature.escrow': 'Core escrow rounds — contribute and collect on rotation',
    'pricing.free.feature.recovery': 'Emergency stop by member vote, always included',
    'pricing.free.feature.zklogin': 'Sign in with Google, Apple or Facebook. Your wallet stays yours.',
    'pricing.premium.feature.members': 'Up to {count} members per circle',
    'pricing.premium.feature.circles': 'Run up to {count} circles at once',
    // WhatsApp copy here and in billing.whatsappSuite.* names only updates
    // listed in src/content/whatsapp-updates.ts (guard: copy-guards.test.ts).
    'pricing.premium.feature.whatsapp': 'Circle updates on WhatsApp, sent to the number you link',
    'pricing.premium.feature.everything': 'Everything in Free',
    'pricing.alwaysFreeNoteLabel': 'Always free, on every plan:',
    'pricing.alwaysFreeNoteBody':
      'collecting your payout, recovery, and withdrawing your funds never require a subscription.',
    // Billing upsell modal
    'billing.notNow': 'Not now',
    'billing.seePlans': 'See plans',
    'billing.alwaysFreeNote':
      'Collecting payouts, recovery, and withdrawing your funds are always free — Premium only adds coordination conveniences.',
    'billing.generic.title': 'This is a Premium feature',
    'billing.generic.body': 'Upgrade to Premium to unlock it for your circles.',
    'billing.whatsappSuite.title': 'WhatsApp updates are a Premium feature',
    'billing.whatsappSuite.body':
      "Link a WhatsApp number to your circle, and that number gets the circle's updates: who joins or is removed, security deposits paid or returned on removal, changes to the payout order, and the circle going live.",
    'billing.maxMembers.title': 'Bigger circles are a Premium feature',
    'billing.maxMembers.body':
      'Free circles hold a few close members. Premium grows a circle to the full rotation the contract supports.',
    'billing.maxCircles.title': 'More circles are a Premium feature',
    'billing.maxCircles.body':
      'The Free plan covers one circle. Premium lets you organize several circles side by side.',
    'billing.sharedGoals.title': 'Starting a shared goal is part of Premium',
    'billing.sharedGoals.body':
      'Only the person who starts the goal needs Premium. Everyone you share it with chips in without a plan.',
    'billing.smartGoals.title': 'Smart goals are a Premium feature',
    'billing.smartGoals.body':
      'Set savings targets and milestones for your circle and watch progress build every round.',
    'billing.analytics.title': 'Analytics are a Premium feature',
    'billing.analytics.body':
      'See contribution history, on-time rates, and payout trends across your circles.',

    // Address-drift interstitial (src/components/AddressDriftModal.tsx).
    // Frightening moment, our fault, plain words: no "salt", no blame, no
    // promises of recovery we cannot deliver.
    'drift.title': 'This sign-in opened a different account',
    'drift.intro':
      'Signing in just now gave you a different account than the one you used before. This is a problem on our side, not something you did.',
    'drift.previousLabel': 'Your previous account',
    'drift.currentLabel': 'The account you are in now',
    'drift.whatNow':
      'Anything you saved before — your circles and your money — is still at the previous account. It has not been lost or moved. But this sign-in cannot reach it, and we cannot move funds between accounts for you.',
    'drift.reassure': 'We have been alerted automatically and are looking into it.',
    'drift.canStill':
      'You can still collect a payout that is owed to you and take part in your circle’s recovery vote.',
    'drift.cannotYet':
      'While we look into this, a request to join a circle will not be accepted from this account. Creating a circle or paying a contribution would go from the account you are in now, not your previous one, so we recommend waiting and contacting support before doing either.',
    'drift.support': 'Please contact support and mention both accounts shown above.',
    'drift.languageLabel': 'Language',
    'drift.dismiss': 'I understand',

    // Contract-change confirmation (ContractChangeGate). Shown once per
    // device after this site moves to another approved version of the
    // contract; the "stop" variant only when the site is set to a contract
    // that is not on the approved list.
    'contractGate.title': 'Njangi’s contract has a new version',
    'contractGate.intro':
      'Since you last used Njangi on this device, this site moved to version {version} of the Njangi contract, published on {date}.',
    'contractGate.whatChanged': 'What changed',
    'contractGate.addressLabel': 'Contract address',
    'contractGate.reassure':
      'Publishing a new version does not, by itself, move your money. Your circles stay where they are.',
    'contractGate.fromNow': 'From now on, what you sign on this site goes to this version.',
    'contractGate.check': 'Check the contract yourself',
    'contractGate.confirm': 'Continue with version {version}',
    'contractGate.languageLabel': 'Language',
    'contractGate.stopTitle': 'Stop: this site failed its contract check',
    'contractGate.stopBody':
      'This site is set to use a contract that Njangi has not approved. Do not contribute, deposit or sign anything here.',
    'contractGate.stopSupport': 'Please tell us right away at {email}.',
    'contractGate.stopDismissDev': 'Dismiss (test builds only)',

    // Circle Record (src/components/CircleRecordView.tsx, /record pages).
    // Compliance boundary: facts only — no score/rating/grade vocabulary,
    // and never a negative claim about a person.
    'record.eyebrow': 'Savings circle record',
    'record.title': 'Participation record',
    'record.generated': 'Generated {date} · {network}',
    'record.sharedNote': 'Shared with you by the person this record belongs to.',
    'record.summary.circlesJoined': 'Circles joined',
    'record.summary.payoutsReceived': 'Payouts received',
    'record.summary.completedRounds': 'Completed rounds',
    'record.summary.memberSince': 'Member since',
    'record.fullFundingNote':
      'A round only completes when every member has paid in full — the circle cannot move to the next person otherwise. Each completed round below is therefore a round that was fully funded.',
    'record.circles.heading': 'Circles',
    'record.circles.empty':
      'No circles yet. Once you join one, your record starts building here.',
    'record.circle.untitled': 'Untitled circle',
    'record.circle.joined': 'Joined {date}',
    'record.circle.completedRounds': 'Completed rounds',
    'record.circle.members': 'Members',
    'record.circle.yourTurn': 'Your turn',
    'record.circle.turnNotSet': 'Not set',
    'record.circle.payout': 'Payout',
    'record.circle.payoutReceived': 'Received (round {round})',
    'record.circle.payoutNotYet': 'Turn not yet reached',
    'record.circle.onTime': 'On time',
    'record.circle.onTimeValue': '{onTime} of {recorded} recorded',
    'record.verify.title': 'How to check this.',
    'record.verify.body':
      'Every figure above comes from public records on the Sui network. Open any circle link to read the same information directly, without relying on this page.',
    'record.disclaimer':
      'This is a record of savings circle activity. It is not a credit report, not a score, and not an assessment of anyone’s creditworthiness. It shows what happened; it does not rate the person it belongs to.',
    'record.page.loading': 'Reading your record…',
    'record.page.loadFailed':
      'We couldn’t read your record just now. Nothing is wrong with your circles — this is a problem reading the public records.',
    'record.page.retry': 'Try again',
    'record.page.signedOutTitle': 'Your record',
    'record.page.signedOutBody': 'Sign in to see your savings circle record.',
    'record.page.signedOutCta': 'Go to sign in',
    'record.share.heading': 'Share or save',
    'record.share.blurb':
      'A share link lets someone read this record without an account. It stops working on its own after the time you choose, and you can turn it off at any moment.',
    'record.share.lasts': 'Link lasts',
    'record.share.days': '{n} days',
    'record.share.create': 'Create link',
    'record.share.print': 'Print',
    'record.share.download': 'Download',
    'record.share.until': 'until {date}',
    'record.share.revoke': 'Turn off',
    'record.share.created': 'Link created',
    'record.share.createdCopied': 'Link created and copied',
    'record.share.createFailed': 'Could not create the link. Please try again.',
    'record.share.revoked': 'Link turned off',
    'record.share.revokeFailed': 'Could not turn off that link.',
    'record.badges.heading': 'Facts about your history',
    'record.badges.foundingCircle.title': 'Founding Circle',
    'record.badges.foundingCircle.body':
      'You started {circle}, and it completed its first full round on {date}.',
    'record.badges.note':
      'This is a fact from your own history, shown only to you. It is not a score or a rating, and it never appears on a shared link.',
    'record.stories.heading': 'Your stories',
    'record.stories.blurb':
      'Stories you chose to share at a payout moment. A person reads each one before it is used anywhere. Withdraw one at any time and it will not be used after that.',
    'record.stories.withdraw': 'Withdraw',
    'record.stories.withdrawn': 'Story withdrawn.',
    'record.stories.withdrawFailed': 'Could not withdraw that story.',
    'record.stories.status.pending': 'awaiting review',
    'record.stories.status.approved': 'approved',
    'record.stories.status.used': 'used',
    'record.stories.status.withdrawn': 'withdrawn',
    'record.shared.missingTitle': 'This link isn’t available',
    'record.shared.missingBody':
      'It may have expired or been turned off by the person who shared it. Ask them for a new link.',
    'record.shared.loadFailed': 'We couldn’t load this record just now. Please try again shortly.',
    'record.dashboard.title': 'Your record',
    'record.dashboard.blurb': 'Your circle history — view, print, or share it',
    // The one line that stands in for the safety cards when nothing about
    // them needs anyone (safety-disclosure.ts, SafetySummary).
    'safety.summary.eyebrow': 'Safety',
    'safety.summary.quiet':
      'Nothing needs you here. If something goes wrong, the circle can be stopped, and security deposits go back to the members who paid them.',
    'safety.summary.show': 'What happens if something goes wrong',
    'safety.summary.hide': 'Hide the details',
    'safety.summary.checking': 'Checking this circle’s safety settings…',
    'safety.summary.unread':
      'We couldn’t check this circle’s safety settings, so we can’t say whether anything needs you.',
    'safety.summary.retry': 'Try again',
  },
  fr: {
    // Escrow panel
    'escrow.sectionTitle': 'La cagnotte de ce tour',
    'escrow.alertsTitle.deposit': 'Votre dépôt de garantie',
    'escrow.alertsTitle.deposits': 'Vos dépôts de garantie',
    'escrow.alertsTitle.nextSteps': 'Vos prochaines étapes',
    'escrow.header.withCircle': '{circle} · tour {round}',
    'escrow.header.noCircle': 'Tour {round}',
    'escrow.header.noCircle.noNumber': 'Ce tour',
    'escrow.headerBlurb':
      "Chaque membre verse la même part dans la cagnotte. Quand la cagnotte est complète, c'est au tour du prochain membre de recevoir le versement.",
    'escrow.refresh': 'Actualiser',
    'escrow.refreshing': 'Vérification…',
    'escrow.signInHint':
      "Veuillez vous reconnecter pour payer votre part ou recevoir le versement. Votre session portefeuille doit être active pour que le téléphone signe la transaction — rien ne transite par notre serveur.",
    'escrow.signInTo.pay': 'Reconnectez-vous pour verser votre part.',
    'escrow.signInTo.collect': 'Reconnectez-vous pour récupérer votre versement.',
    'escrow.signInTo.sendBack': 'Reconnectez-vous pour renvoyer les contributions.',
    'escrow.signInTo.cancel': 'Reconnectez-vous pour annuler le tour et renvoyer les parts.',
    'escrow.signInTo.advance': 'Reconnectez-vous pour faire passer le cercle au membre suivant.',
    'escrow.signInTo.open': 'Reconnectez-vous pour ouvrir le tour.',
    'escrow.signInAs.pay': 'Reconnectez-vous avec ce compte pour verser votre part.',
    'escrow.signInAs.collect': 'Reconnectez-vous avec ce compte pour récupérer votre versement.',
    'escrow.signInAs.sendBack': 'Reconnectez-vous avec ce compte pour renvoyer les contributions.',
    'escrow.signInAs.cancel': 'Reconnectez-vous avec ce compte pour annuler le tour et renvoyer les parts.',
    'escrow.signInAs.advance': 'Reconnectez-vous avec ce compte pour faire passer le cercle au membre suivant.',
    'escrow.signInAs.open': 'Reconnectez-vous avec ce compte pour ouvrir le tour.',
    'escrow.loading': 'Recherche de la cagnotte de ce tour sur la blockchain…',
    'escrow.loadFailed':
      'Impossible de joindre le réseau pour vérifier ce tour. Il est peut-être déjà ouvert : réessayez dans un instant.',
    'escrow.notOpen':
      "Ce tour n'est pas encore ouvert. Une fois que l'administrateur du cercle l'ouvre, les membres peuvent verser leur part et la première personne de la liste sera prête à recevoir.",
    'escrow.openRound': 'Ouvrir ce tour',
    'escrow.openingRound': 'Ouverture en cours…',
    'escrow.confirmingRound': "Confirmation de l'ouverture du tour…",
    'escrow.confirmingRoundNotice':
      "Votre transaction pour ouvrir ce tour est passée. En attente que le réseau affiche la nouvelle cagnotte — l'ouverture reste désactivée jusque-là, pour que le tour ne puisse pas être ouvert deux fois.",
    'escrow.confirmTimedOut':
      "Nous ne voyons toujours pas la nouvelle cagnotte. Actualisez et vérifiez que le tour n'est pas déjà ouvert avant de l'ouvrir à nouveau.",
    'escrow.roundAlreadyOpen':
      'Une cagnotte est déjà ouverte pour ce tour sur la blockchain. Actualisation pour vous la montrer.',
    'escrow.refunded':
      "Le tour {round} a été annulé et chaque versement est revenu au membre qui l'avait fait. L'administrateur du cercle peut rouvrir ce tour.",
    'escrow.refunded.noNumber':
      "Ce tour a été annulé et chaque versement est revenu au membre qui l'avait fait. L'administrateur du cercle peut rouvrir ce tour.",
    'escrow.reopenRound': 'Rouvrir ce tour',
    'escrow.refundedExpired':
      "Le versement du tour {round} n'a pas été récupéré dans le délai de 30 jours : chaque contribution est revenue au membre qui l'avait versée. L'administrateur du cercle peut rouvrir ce tour.",
    'escrow.refundedExpired.noNumber':
      "Le versement de ce tour n'a pas été récupéré dans le délai de 30 jours : chaque contribution est revenue au membre qui l'avait versée. L'administrateur du cercle peut rouvrir ce tour.",
    'escrow.claimExpired':
      "Le délai pour récupérer le versement du tour {round} a pris fin le {date} : il ne peut plus être récupéré. Renvoyer les contributions rend à chaque membre la part qu'il a versée.",
    'escrow.claimExpired.noNumber':
      "Le délai pour récupérer le versement de ce tour a pris fin le {date} : il ne peut plus être récupéré. Renvoyer les contributions rend à chaque membre la part qu'il a versée.",
    'escrow.action.sendBack': 'Renvoyer les contributions',
    'escrow.action.sendingBack': 'Renvoi en cours…',
    'escrow.sendBack.membershipUnknown':
      "Nous n'avons pas pu vérifier si vous faites partie de ce tour : le renvoi des contributions n'est donc pas encore proposé ici. Actualisez pour réessayer.",
    'escrow.stalled':
      "Le tour {round} a dépassé sa date d'échéance et le délai de grâce de 7 jours qui la suit, et la cagnotte n'est toujours pas complète. Depuis le {date}, tout membre peut annuler le tour : chaque part revient au membre qui l'a versée, et l'administrateur du cercle peut rouvrir ce tour. Les parts peuvent encore être versées tant que personne ne l'a annulé.",
    'escrow.stalled.noNumber':
      "Ce tour a dépassé sa date d'échéance et le délai de grâce de 7 jours qui la suit, et la cagnotte n'est toujours pas complète. Depuis le {date}, tout membre peut annuler le tour : chaque part revient au membre qui l'a versée, et l'administrateur du cercle peut rouvrir ce tour. Les parts peuvent encore être versées tant que personne ne l'a annulé.",
    'escrow.stalled.stopped':
      "Le cercle du tour {round} a été arrêté par ses membres : le tour peut donc être annulé dès maintenant, et chaque part revient au membre qui l'a versée.",
    'escrow.stalled.stopped.noNumber':
      "Ce cercle a été arrêté par ses membres : ce tour peut donc être annulé dès maintenant, et chaque part revient au membre qui l'a versée.",
    'escrow.stalled.unpaid': 'Reste à verser : {members}',
    'escrow.action.cancelRound': 'Annuler le tour et renvoyer les parts',
    'escrow.action.cancellingRound': 'Annulation en cours…',
    'escrow.cancel.membershipUnknown':
      "Nous n'avons pas pu vérifier si vous faites partie de ce tour : l'annulation n'est donc pas encore proposée ici. Actualisez pour réessayer.",
    'escrow.coin.unreadable':
      "Nous n'avons pas pu lire l'actif utilisé par ce tour : rien ne peut encore être signé ici. Actualisez pour réessayer.",
    'escrow.coin.unsupported':
      "Ce tour utilise un actif que l'application ne prend pas en charge : le versement y est désactivé et ses montants ne sont pas affichés. Collecter ou renvoyer ce qu'il contient déjà reste possible.",
    'escrow.coin.openUnconfigured':
      "L'actif de ce cercle n'est pas configuré pour ce réseau : le tour ne peut pas être ouvert. Veuillez contacter l'assistance.",
    'coin.unsupported': 'actif non pris en charge',
    'escrow.onlyAdminOpens': "Seul l'administrateur du cercle peut ouvrir le tour.",
    'escrow.yourShare': 'Votre part ce tour',
    'escrow.yourShare.nothingToPay': 'Rien à payer',
    'escrow.yourShare.recipientNote.open': 'Une fois que tout le monde a payé, vous pourrez récupérer la cagnotte.',
    'escrow.yourShare.recipientNote.full': 'La cagnotte est à vous : vous pouvez la récupérer.',
    'escrow.whoseTurn': "C'est le tour de",
    'escrow.whoseTurn.you': 'Vous',
    'escrow.whoseTurn.organizer': "L'organisateur",
    'escrow.yourTurn': "C'est vous — votre versement est prêt.",
    'escrow.paymentsReceived': 'Versements reçus',
    'escrow.paymentsReceived.refunded': "Chaque versement est revenu au membre qui l'avait fait.",
    'manage.header.eyebrow': 'Votre cercle',
    'manage.jump.eyebrow': 'Aller à',
    'manage.rounds.eyebrow': 'Tours',
    'manage.rounds.title': 'Ce tour',
    'manage.rounds.intro':
      'Ouvrez chaque tour ici le moment venu. Les membres paient leur part et récupèrent la cagnotte depuis la page de leur cercle.',
    'manage.start.eyebrow': 'Pour commencer',
    'manage.start.title': 'Démarrer le cercle',
    'manage.start.intro':
      'Quand tout ce qui précède est prêt, démarrez le cercle. Une fois démarré, son premier tour s’ouvre ensuite.',
    'manage.tile.actions.running': 'Voir ce tour',
    'manage.tile.actions.setup': 'Démarrer le cercle',
    'organizer.next.heading': 'Et maintenant',
    'organizer.next.retry': 'Réessayer',
    'organizer.next.checking': 'Vérification de l’état du cercle…',
    'organizer.next.unread.title': 'Impossible de vérifier ce cercle',
    'organizer.next.unread.body':
      'Nous n’avons pas pu lire si ce cercle a été arrêté, donc nous ne pouvons pas encore dire quelle est la suite.',
    'organizer.next.ended.title': 'Ce cercle ne tourne plus',
    'organizer.next.ended.closed': 'Vous avez fermé ce cercle, donc aucun nouveau tour ne peut s’ouvrir.',
    'organizer.next.ended.stopped': 'Ce cercle a été arrêté, donc aucun nouveau tour ne peut s’ouvrir.',
    'organizer.next.ended.action': 'Voir la suite',
    'organizer.next.approve.title': 'Répondre aux demandes d’adhésion',
    'organizer.next.approve.bodyOne': '1 personne a demandé à rejoindre. Acceptez ou refusez la demande avant de démarrer.',
    'organizer.next.approve.bodyMany':
      '{count} personnes ont demandé à rejoindre. Acceptez ou refusez chaque demande avant de démarrer.',
    'organizer.next.approve.action': 'Voir les demandes',
    'organizer.next.requestsUnread.title': 'Impossible de vérifier les demandes',
    'organizer.next.requestsUnread.body':
      'Nous n’avons pas pu lire les demandes de ce cercle, donc nous ne pouvons pas dire si quelqu’un attend.',
    'organizer.next.invite.title': 'Inviter des membres',
    'organizer.next.invite.body':
      'Un cercle a besoin d’au moins {min} membres pour démarrer, et celui-ci en a {count}. Il peut en accueillir jusqu’à {max}.',
    'organizer.next.invite.action': 'Partager le lien d’invitation',
    'organizer.next.order.title': 'Fixer l’ordre des versements',
    'organizer.next.order.body':
      'Choisissez qui reçoit en premier, en deuxième, et ainsi de suite. Chaque membre reçoit une fois par rotation.',
    'organizer.next.order.action': 'Fixer l’ordre',
    'organizer.next.deposits.title': 'Attendre les dépôts de garantie',
    'organizer.next.deposits.body':
      '{paid} membres sur {total} ont payé. Chaque membre doit payer son dépôt de garantie avant le démarrage.',
    'organizer.next.deposits.action': 'Voir qui doit encore payer',
    'organizer.next.startHeld.title': 'Pas encore prêt à démarrer',
    'organizer.next.start.title': 'Prêt à démarrer',
    'organizer.next.start.body':
      'Tout le monde a rejoint, l’ordre des versements est fixé et chaque dépôt de garantie est là. Une fois démarré, son premier tour s’ouvre ensuite.',
    'organizer.next.start.action': 'Démarrer le cercle',
    'organizer.next.lap.title': 'Cette rotation est terminée',
    'organizer.next.lap.body':
      'Tout le monde a reçu une fois. Lancez une nouvelle rotation quand tout le monde est prêt.',
    'organizer.next.lap.bodyWithClose':
      'Tout le monde a reçu une fois. Lancez une nouvelle rotation quand tout le monde est prêt, ou fermez le cercle.',
    'organizer.next.lap.action': 'Voir vos choix',
    'organizer.next.roundChecking': 'Vérification de ce tour…',
    'organizer.next.seeRound': 'Voir le tour',
    'organizer.next.open.title': 'Ouvrir le prochain tour',
    'organizer.next.open.body': 'Les membres peuvent payer leur part une fois le tour ouvert.',
    'organizer.next.open.action': 'Ouvrir le tour',
    'organizer.next.paying.title': 'Les membres paient ce tour',
    'organizer.next.paying.titleN': 'Tour {round} : les membres paient',
    'organizer.next.paying.body':
      'Chaque membre, vous compris, paie sa part depuis la page de son cercle. Rien d’autre n’est nécessaire avant que la cagnotte soit pleine.',
    'organizer.next.stalled.title': 'Ce tour est en retard',
    'organizer.next.stalled.titleN': 'Le tour {round} est en retard',
    'organizer.next.stalled.body':
      'Des parts manquent encore après la date prévue. Un paiement tardif peut encore compléter le tour, ou les parts déjà payées peuvent être renvoyées depuis le tour ci-dessous.',
    'organizer.next.full.title': 'La cagnotte est pleine',
    'organizer.next.full.titleN': 'Tour {round} : la cagnotte est pleine',
    'organizer.next.full.body': 'C’est au tour du bénéficiaire. Il récupère la cagnotte depuis la page de son cercle.',
    'organizer.next.expired.title': 'Le délai pour récupérer est passé',
    'organizer.next.expired.titleN': 'Tour {round} : le délai pour récupérer est passé',
    'organizer.next.expired.body':
      'La cagnotte n’a pas été récupérée à temps. Les parts peuvent être renvoyées depuis le tour ci-dessous.',
    'organizer.next.refunded.title': 'Les parts de ce tour sont revenues',
    'organizer.next.refunded.titleN': 'Tour {round} : les parts sont revenues',
    'organizer.next.refunded.body':
      'Chaque part est revenue au membre qui l’avait payée. Rouvrez le tour quand tout le monde est prêt.',
    'organizer.next.done.title': 'Ce tour est terminé',
    'organizer.next.done.titleN': 'Le tour {round} est terminé',
    'organizer.next.done.body': 'La cagnotte a été récupérée. Le prochain tour peut s’ouvrir quand tout le monde est prêt.',
    'organizer.step.invite': 'Inviter des membres',
    'organizer.step.approve': 'Demandes d’adhésion',
    'organizer.step.order': 'Ordre des versements',
    'organizer.step.deposits': 'Dépôts de garantie',
    'organizer.step.delegate': 'Délégué',
    'organizer.step.start': 'Démarrage',
    'organizer.step.started': 'Démarré',
    'organizer.step.round': 'Ce tour',
    'organizer.step.roundN': 'Tour {round}',
    'organizer.step.lap': 'Fin de la rotation',
    'organizer.step.close': 'Fermer le cercle',
    'organizer.step.status.done': 'Fait',
    'organizer.step.status.current': 'Maintenant',
    'organizer.step.status.upcoming': 'Plus tard',
    'organizer.step.status.checking': 'Vérification…',
    'organizer.step.status.unknown': 'Impossible de vérifier',
    'escrow.ring.count': '{paid} sur {required}',
    'escrow.ring.caption': 'ont payé',
    'escrow.progressLabel': '{paid} sur {required} membres ont versé leur part pour ce tour',
    'escrow.ringCaption': 'Versements de ce tour',
    'escrow.status.receiving': 'Reçoit le versement',
    'escrow.status.payoutExpired': 'Versement expiré',
    'escrow.status.paid': 'A versé',
    'escrow.status.pending': 'En attente',
    'escrow.alreadyPaid':
      '✓ Vous avez déjà versé votre part pour ce tour. En attente des autres membres.',
    'escrow.prompt.payYourShare':
      "Versez votre part et la cagnotte se rapproche d'être complète.",
    'escrow.action.payShare': 'Verser ma part — {amount}',
    'escrow.action.paying': 'Paiement en cours…',
    'escrow.pay.shortfall': 'Il vous manque {amount} pour verser votre part.',
    'escrow.pay.addFunds': 'Ajouter des fonds',
    'escrow.prompt.collectPayout':
      "Tout le monde a payé. C'est votre tour — appuyez ci-dessous pour envoyer la cagnotte à votre portefeuille.",
    'escrow.action.collect': 'Récupérer mon versement',
    'escrow.action.collecting': 'Récupération…',
    'escrow.collect.claimUnreadable':
      "Impossible de joindre le réseau pour retrouver le versement de ce tour. Rien n'a été envoyé — réessayez dans un instant.",
    'escrow.collect.claimNotFound':
      "La cagnotte de ce tour a déjà été clôturée, mais le bon qui permet de la récupérer n'est pas dans ce portefeuille. Si elle vient d'être clôturée, actualisez dans une minute et réessayez. S'il n'y est toujours pas, contactez l'assistance.",
    'escrow.prompt.someoneElseCollects':
      'La cagnotte est complète. {recipient} peut récupérer son versement maintenant.',
    'escrow.completed.openNextRound':
      '✓ Tour {round} terminé. {recipient} a récupéré le versement. L\'administrateur peut ouvrir le prochain tour quand tout le monde est prêt.',
    'escrow.completed.openNextRound.noNumber':
      "✓ Ce tour est terminé. {recipient} a récupéré le versement. L'administrateur peut ouvrir le prochain tour quand tout le monde est prêt.",
    'escrow.completed.resumeCycle':
      "✓ Tour {round} terminé. {recipient} a récupéré le versement, et c'était le dernier membre de cette rotation, donc tous ses membres ont maintenant été payés une fois. Ensuite, l'administrateur doit reprendre le cycle pour démarrer une nouvelle rotation, puis en ouvrir le premier tour. Les dépôts de garantie déjà versés restent en place : personne n'a à en verser un autre.",
    'escrow.completed.resumeCycle.noNumber':
      "✓ Ce tour est terminé. {recipient} a récupéré le versement, et c'était le dernier membre de cette rotation, donc tous ses membres ont maintenant été payés une fois. Ensuite, l'administrateur doit reprendre le cycle pour démarrer une nouvelle rotation, puis en ouvrir le premier tour. Les dépôts de garantie déjà versés restent en place : personne n'a à en verser un autre.",
    'escrow.completed.advanceRotation':
      "✓ Tour {round} terminé. {recipient} a récupéré le versement, mais le cercle n'est pas encore passé au membre suivant. L'administrateur doit faire avancer la rotation avant que le prochain tour puisse être ouvert.",
    'escrow.completed.advanceRotation.noNumber':
      "✓ Ce tour est terminé. {recipient} a récupéré le versement, mais le cercle n'est pas encore passé au membre suivant. L'administrateur doit faire avancer la rotation avant que le prochain tour puisse être ouvert.",
    'escrow.completed.unknown':
      "✓ Tour {round} terminé. {recipient} a récupéré le versement. Nous n'avons pas pu confirmer la prochaine étape pour ce cercle, donc aucune n'est affichée pour le moment.",
    'escrow.completed.unknown.noNumber':
      "✓ Ce tour est terminé. {recipient} a récupéré le versement. Nous n'avons pas pu confirmer la prochaine étape pour ce cercle, donc aucune n'est affichée pour le moment.",
    'escrow.done.round': '✓ Tour {round} terminé.',
    'escrow.done.noNumber': '✓ Ce tour est terminé.',
    'escrow.done.collected': '{recipient} a récupéré le versement.',
    'escrow.done.youCollected': 'Vous avez récupéré le versement.',
    'escrow.next.openNextRound': "L'organisateur peut ouvrir le prochain tour quand tout le monde est prêt.",
    'escrow.next.openNextRound.you': 'Vous pouvez ouvrir le prochain tour quand tout le monde est prêt.',
    'escrow.next.resumeCycle':
      "Ce tour a payé le dernier membre de la rotation : chacun a maintenant été payé une fois. Pour continuer, l'organisateur doit lancer une nouvelle rotation, puis en ouvrir le premier tour. Les dépôts de garantie déjà versés restent en place : personne n'a à en verser un autre.",
    'escrow.next.resumeCycle.you':
      "Ce tour a payé le dernier membre de la rotation : chacun a maintenant été payé une fois. Pour continuer, lancez une nouvelle rotation, puis ouvrez-en le premier tour. Les dépôts de garantie déjà versés restent en place : personne n'a à en verser un autre.",
    'escrow.next.advanceRotation':
      "Le cercle n'est pas encore passé au membre suivant. L'organisateur doit faire avancer la rotation avant que le prochain tour puisse être ouvert.",
    'escrow.next.advanceRotation.you':
      "Le cercle n'est pas encore passé au membre suivant. Faites avancer la rotation avant que le prochain tour puisse être ouvert.",
    'escrow.next.unknown':
      "Nous n'avons pas pu confirmer la prochaine étape pour ce cercle, donc aucune n'est affichée pour le moment.",
    // Toasts
    'toast.roundOpened':
      'Le tour est ouvert — les membres peuvent maintenant verser leur part.',
    'toast.sharePaid': 'Merci ! Votre part est dans la cagnotte.',
    'toast.payoutSent': 'Votre versement est en route vers votre portefeuille.',
    'toast.contributionsSentBack':
      'Les contributions sont en route vers les membres qui les ont versées.',
    'toast.roundCancelled':
      'Le tour est annulé. Les parts sont en route vers les membres qui les ont versées.',
    'toast.signInAgain': 'Veuillez vous reconnecter pour continuer.',
    'toast.genericError': 'Quelque chose ne va pas : {error}',
    // Dashboard alerts
    'alerts.yourShareDue.title': 'Vous avez une part à verser',
    'alerts.yourShareDue.body':
      'Le cercle {circle} attend votre part — {amount}. Appuyez pour verser dans la cagnotte.',
    'alerts.yourTurn.title': "C'est à votre tour de récupérer",
    'alerts.unreadable':
      "Nous n'avons pas pu vérifier {count} de vos tontines pour le moment ; ce qui y est dû n'est donc pas affiché. Veuillez réessayer dans un instant.",
    'alerts.yourTurn.body':
      "Tous les membres de {circle} ont payé. Votre versement de {amount} est prêt — appuyez pour l'envoyer à votre portefeuille.",
    'alerts.adminOpenRound.title': 'Prêt à lancer le prochain tour ?',
    'alerts.adminOpenRound.body':
      "Le tour précédent est terminé. Ouvrez le tour {round} dans {circle} pour que les membres puissent commencer à verser.",
    'alerts.adminOpenRound.bodyNextRound':
      'Le tour précédent est terminé. Ouvrez le tour suivant dans {circle} pour que les membres puissent commencer à verser.',
    // Navigation partagée / habillage
    'nav.learn': 'Découvrir',
    'nav.faq': 'FAQ',
    'nav.mainnetUpdates': 'Actus mainnet',
    'nav.login': 'Se connecter',
    'nav.openDashboard': 'Ouvrir le tableau de bord',
    'nav.testnet': 'Testnet',
    'nav.mainnet': 'Mainnet',
    'nav.viewing': 'Réseau affiché : {network}',
    'nav.freePlan': 'Forfait gratuit',
    'nav.premium': 'Premium',
    'nav.signOut': 'Se déconnecter',
    'nav.notifications': 'Notifications',
    // Page d'accueil
    'landing.eyebrow': "Cercles d'épargne tournante — pour la diaspora mondiale",
    'landing.globe.alsoCalled': 'Aussi appelé {names}',
    'landing.globe.nearby': 'À proximité : {names}',
    'landing.globe.readMore': 'En savoir plus',
    'landing.globe.hintHover': 'Survolez le globe pour découvrir le nom local de chaque cercle',
    'landing.globe.hintTouch': 'Touchez le globe pour découvrir le nom local de chaque cercle',
    'landing.heroTitle':
      "Le cercle d'épargne auquel votre famille fait déjà confiance — désormais avec un ordre de passage et un registre que chaque membre peut vérifier.",
    'landing.heroSubtitle':
      "Les membres cotisent selon un calendrier, chacun reçoit la cagnotte à son tour. Njangi On-Chain conserve ce rythme exact : chaque cotisation est gardée par le contrat de séquestre du cercle jusqu'à ce que le membre dont c'est le tour la récupère, et chaque membre signe ses propres transactions — aucun trésorier ne détient l'argent, aucune phrase secrète pour démarrer. Notre FAQ explique le fonctionnement du contrat de séquestre et qui détient sa clé de mise à jour.",
    'landing.heroCardTitle': 'Commencez avec une identité familière',
    'landing.heroCardBody':
      'Connectez-vous avec un compte que vous avez déjà. Votre portefeuille est créé pour vous en arrière-plan.',
    'landing.noSeedPhrase': 'Aucune phrase secrète requise pour commencer',
    'landing.builtForCircles': 'Conçu pour des cercles gérés par leurs membres, pas des comptes génériques',
    'landing.exploreHowItWorks': 'Découvrir le fonctionnement',
    'landing.joinReleaseList': "Rejoindre la liste de lancement mainnet",
    'landing.proof.liveCircles': 'Cercles actifs',
    'landing.proof.supportedAssets': 'Actifs pris en charge',
    'landing.proof.currentEnvironment': 'Environnement actuel',
    'landing.proof.syncing': 'Synchronisation',
    'landing.proof.custodyLabel': 'Garde',
    'landing.proof.custodyValue': 'Contrat de séquestre',
    'landing.heritageAlso':
      "Aussi appelé njangi, esusu, stokvel, tontine et bien d'autres noms.",
    'landing.signInTitle': 'Connectez-vous avec un compte familier',
    'landing.signInBody':
      'Connectez-vous avec Google, Facebook ou Apple. Votre portefeuille est créé à la connexion. Choisissez toujours la même option : chacune ouvre son propre portefeuille.',
    'landing.networkSwitchTitle': 'Passer sur {network} ?',
    'landing.networkSwitchBody':
      "Les environnements réseau utilisent des adresses de portefeuille différentes. Le changement efface la session zkLogin active afin que vos soldes, cercles et historique restent alignés sur l'environnement choisi.",
    'landing.networkSwitchStay': 'Rester ici',
    'landing.networkSwitchConfirm': 'Passer sur {network}',
    'landing.features.eyebrow': "Pourquoi c'est conçu ainsi",
    'landing.features.title':
      "La confiance de la tradition, avec la clarté de l'infrastructure.",
    'landing.features.body':
      "L'objectif n'est pas de transformer un cercle d'épargne en produit de trading. L'objectif est d'aider les membres à savoir ce qui se passe, quand cela se passe et où circulent les fonds.",
    'landing.feature.sharedVisibility.title': 'Tout le monde voit le même registre',
    'landing.feature.sharedVisibility.body':
      "Les cotisations, l'ordre des versements et le prochain bénéficiaire sont visibles par tout le cercle — pas enfouis dans la messagerie ou le carnet d'une seule personne.",
    'landing.feature.selfCustody.title': 'La cagnotte est dans un contrat de séquestre, pas chez un trésorier',
    'landing.feature.selfCustody.body':
      "Les membres cotisent depuis leur propre portefeuille et signent leurs propres transactions. Chaque cotisation est gardée par le contrat de séquestre du cercle jusqu'à ce que le membre dont c'est le tour la récupère : aucun trésorier ne détient l'argent. Notre FAQ explique le fonctionnement du contrat de séquestre et qui détient sa clé de mise à jour.",
    'landing.feature.borderless.title': 'Un seul cercle, plusieurs pays',
    'landing.feature.borderless.body':
      "Les groupes de la diaspora restent synchronisés sans dépendre d'une seule banque, devise ou fuseau horaire. Épargnez ensemble, où que vous soyez.",
    'landing.feature.culturalContinuity.title': 'Le même cercle, moins de friction',
    'landing.feature.culturalContinuity.body':
      "La confiance et le rythme de votre njangi restent exactement les mêmes. Nous retirons seulement les tableurs, les rappels et les messages « tu as payé ? ».",
    'landing.workflow.eyebrow': 'Comment se déroule un cycle',
    'landing.workflow.title': 'Trois étapes, un rythme clair.',
    'landing.workflow.body':
      "Njangi On-Chain est conçu pour les communautés qui savent déjà épargner ensemble. Il apporte une structure plus claire, pas un nouveau modèle social.",
    'landing.workflow.step1.title': 'Connectez-vous, sans configurer de portefeuille',
    'landing.workflow.step1.body':
      "Utilisez Google, Apple ou Facebook. Votre portefeuille on-chain est créé en arrière-plan — aucune phrase secrète, aucune application à installer.",
    'landing.workflow.step2.title': 'Fixez les règles une fois, ensemble',
    'landing.workflow.step2.body':
      "Convenez des membres, des montants, du calendrier et de l'ordre des versements dès le départ. Tout le monde voit les mêmes règles, il n'y a donc rien à renégocier ensuite.",
    'landing.workflow.step3.title': 'Cotisez, puis récupérez la cagnotte à votre tour',
    'landing.workflow.step3.body':
      "Quand tout le monde a cotisé, le membre dont c'est le tour récupère la cagnotte directement dans son propre portefeuille. Suivez qui a cotisé et qui est le prochain — sans aucun message de relance.",
    'landing.launch.eyebrow': 'Lancement mainnet',
    'landing.launch.title': 'Suivez le lancement sans subir le bruit.',
    'landing.launch.body':
      "Le produit est disponible aujourd'hui pour l'exploration sur testnet. Rejoignez la liste de lancement pour recevoir le signal le plus clair sur la disponibilité en production, le calendrier de déploiement et l'accès anticipé.",
    'landing.launch.emailPlaceholder': 'Saisissez votre adresse e-mail',
    'landing.launch.notifyButton': 'Me prévenir du lancement mainnet',
    'landing.launch.signingUp': 'Inscription en cours...',
    'landing.launch.disclaimer':
      "Les mises à jour se limitent aux étapes importantes. Pas de remplissage hebdomadaire, pas de spam de masse.",
    'landing.faq.eyebrow': 'Questions fréquentes',
    'landing.faq.title': 'Quelques questions que les gens posent en premier.',
    'landing.faq.body':
      "Pour le contexte complet, les guides détaillés se trouvent dans les sections Découvrir et FAQ. Ceci couvre l'essentiel.",
    'landing.faq.learnLink': "En savoir plus sur les cercles d'épargne",
    'landing.faq.fullFaqLink': 'Voir la FAQ complète',
    'landing.heroPrimaryCta': 'Démarrer un cercle',
    'landing.heroCtaReassure':
      'Environ 30 secondes — connectez-vous avec Google, Apple ou Facebook. Aucun portefeuille à configurer.',
    'landing.testnetNote':
      "En ligne sur testnet aujourd'hui — explorez tout le parcours avec des fonds de test, sans argent réel en jeu.",
    'landing.faq.q1': "Qu'est-ce qu'un Njangi ?",
    'landing.faq.a1':
      "Un Njangi est une structure d'épargne communautaire tournante où les membres cotisent selon un calendrier commun et où chacun reçoit la somme mise en commun à son tour. Des systèmes similaires existent partout dans le monde sous de nombreux noms.",
    'landing.faq.q2': "Pourquoi mettre un cercle d'épargne sur la blockchain ?",
    'landing.faq.a2':
      "Le but n'est pas la nouveauté, mais la clarté. Les enregistrements on-chain rendent les cotisations, l'ordre des versements et les règlements plus faciles à vérifier, surtout lorsque les membres sont répartis dans plusieurs villes ou pays.",
    'landing.faq.q3': 'Les membres doivent-ils bien connaître la crypto ?',
    'landing.faq.a3':
      'Non. Vous vous connectez avec le compte Google, Apple ou Facebook que vous avez déjà, et votre portefeuille est créé pour vous. Aucune application à installer, aucune phrase de récupération à noter.',
    'landing.faq.q4': 'Que se passe-t-il quand je passe du testnet au mainnet ?',
    'landing.faq.a4':
      "Votre adresse de portefeuille change car chaque réseau a son propre état. L'application efface la session en cours pour que l'environnement sélectionné reste propre et cohérent.",
    'landing.tradition.eyebrow': 'Une tradition mondiale',
    'landing.tradition.title': 'Une tradition, de nombreux noms.',
    'landing.tradition.body':
      "Partout dans le monde, les communautés connaissent déjà l'épargne tournante. Njangi On-Chain est conçu pour respecter cette histoire plutôt que de l'aplatir en un schéma fintech générique.",
    'landing.footer.tagline':
      "Bâti sur Sui avec zkLogin pour un accès communautaire sans friction.",
    'landing.footer.rights': '© {year} Njangi On-Chain. Tous droits réservés.',
    // Page d'authentification
    'auth.title': 'Connexion',
    'auth.checking': 'Vérification de votre connexion...',
    'auth.pleaseAuthenticate': 'Connectez-vous pour voir vos cercles',
    'auth.alreadyAuthenticated': 'Vous êtes déjà connecté.',
    'auth.successTitle': 'Vous êtes connecté',
    'auth.redirecting': 'Vous êtes connecté. Ouverture de vos cercles...',
    'auth.chooseMethod': 'Utilisez un compte que vous avez déjà :',
    'auth.goToDashboard': 'Aller au tableau de bord',
    'auth.closePage': 'Fermer la page',
    'auth.poweredByZkLogin': 'Aucun nouveau mot de passe à retenir. Nous ne voyons jamais votre mot de passe Google, Facebook ou Apple.',
    'auth.startingProvider': 'Ouverture de {provider}…',
    'auth.startFailed.suiNetwork':
      "La connexion ne peut pas démarrer pour l'instant, car le réseau Sui ne répond pas. Réessayez dans quelques minutes.",
    'auth.startFailed.offline':
      'Impossible de joindre Njangi On-Chain. Vérifiez votre connexion internet et réessayez.',
    'auth.startFailed.refresh':
      'Un problème est survenu pendant la préparation de votre connexion. Actualisez la page et réessayez.',
    'auth.startFailed.generic': 'Impossible de démarrer votre connexion. Réessayez dans un instant.',
    'auth.signedInElsewhere':
      'Cet onglet est connecté en tant que {signer}, mais ce navigateur affiche maintenant {shown}, connecté depuis un autre onglet. Reconnectez-vous pour agir ici.',
    'auth.signedInElsewhere.signInAgain': 'Se reconnecter',
    'auth.signedInElsewhere.opening': 'Ouverture de la connexion…',
    'auth.signedInWith': 'Session ouverte avec {provider}',
    // Création de cercle
    'create.eyebrow': 'Créer un cercle',
    'create.stepCounter': 'Étape {current} sur {total}',
    'create.step.invites.label': 'Invitations',
    'create.step.invites.title': 'Invitez des membres dans le cercle',
    'create.step.invites.description':
      "Partagez le lien, préparez les invitations par e-mail et confiez le cercle aux personnes qui le géreront avec vous.",
    'create.circleNameLabel': 'Nom du cercle',
    'create.circleNamePlaceholder': 'Saisissez le nom de votre cercle',
    'create.cancel': 'Annuler',
    'create.nextInvite': 'Suivant : inviter des membres',
    'create.backToDashboard': 'Retour au tableau de bord',
    // Configuration en un écran (le chemin rapide d'un premier organisateur)
    'create.step.setup.label': 'Configurer',
    'create.step.setup.title': 'Configurez votre cercle',
    'create.step.setup.description':
      'Un nom, un montant et une fréquence. Tout le reste part d’une valeur raisonnable que vous pouvez modifier maintenant ou plus tard.',
    'create.amountLabel': 'Versement par personne',
    'create.amountHint': 'Ce que chaque membre verse à chaque fois.',
    'create.currencyLabel': 'Devise',
    'create.coinLabel': 'Les membres paient en',
    'create.coinHintUsdc':
      'Une monnaie indexée sur le dollar américain (1 USDC ≈ 1 $ US) : chaque versement garde sa valeur en dollars.',
    'create.coinHintSui':
      'Chaque versement est de {amount}, fixé au cours du SUI d’aujourd’hui : sa valeur en {currency} suit donc le cours du SUI.',
    'create.coinHintSuiEmpty':
      'Les versements sont fixés en SUI au cours d’aujourd’hui : leur valeur suit donc le cours du SUI.',
    'create.coinFixed': 'La monnaie ne peut plus être changée une fois le cercle créé.',
    'create.coinSuiUnavailable': 'Le SUI est indisponible pour le moment : son cours n’a pas pu être chargé.',
    'create.coinHintSuiStale':
      'Les cours du SUI en direct ne répondent pas pour le moment : le dernier cours relevé, il y a {age}, est utilisé.',
    'create.frequencyLabel': 'À quelle fréquence',
    'create.frequency.weekly': 'Chaque semaine',
    'create.frequency.biweekly': 'Toutes les 2 semaines',
    'create.frequency.monthly': 'Chaque mois',
    'create.frequency.quarterly': 'Tous les 3 mois',
    'create.frequencyHint.monthly':
      'Avec {members} membres, un tour arrive à échéance environ tous les {days} jours : chacun a donc son tour en un mois environ. Le premier tour arrive à échéance au plus tôt le {day}. Le membre dont c’est le tour peut récupérer la cagnotte dès que tout le monde a payé.',
    'create.frequencyHint.monthlyWeekly':
      'Chaque tour laisse aux membres au moins une semaine pour payer : avec {members} membres, un tour arrive donc à échéance environ chaque semaine, et chacun a son tour en {members} semaines environ. Le premier tour arrive à échéance au plus tôt le {day}. Le membre dont c’est le tour peut récupérer la cagnotte dès que tout le monde a payé.',
    'create.frequencyHint.quarterly':
      'Avec {members} membres, un tour arrive à échéance environ tous les {days} jours : chacun a donc son tour en 3 mois environ. Le premier tour arrive à échéance au plus tôt le {day} d’un mois situé 1 à 3 mois après le démarrage du cercle. Le membre dont c’est le tour peut récupérer la cagnotte dès que tout le monde a payé.',
    'create.frequencyHint.quarterlyWeekly':
      'Chaque tour laisse aux membres au moins une semaine pour payer : avec {members} membres, un tour arrive donc à échéance environ chaque semaine, et chacun a son tour en {members} semaines environ. Le premier tour arrive à échéance au plus tôt le {day} d’un mois situé 1 à 3 mois après le démarrage du cercle. Le membre dont c’est le tour peut récupérer la cagnotte dès que tout le monde a payé.',
    'create.dayOfMonthHint':
      'Le premier tour arrive à échéance ce jour-là après le démarrage du cercle, ou une semaine après son ouverture si c’est plus tard. Les tours suivants arrivent à échéance environ tous les {days} jours, jusqu’à ce que chacun ait eu son tour.',
    'create.frequencyBiweeklyRetired':
      '« Toutes les 2 semaines » n’est plus proposé : votre formulaire enregistré indique maintenant « Chaque semaine ». Vérifiez-le avant de créer le cercle.',
    'create.paceHint.weekly':
      'Un tour arrive à échéance chaque semaine, le jour choisi sous Plus de réglages (le lundi, sauf si vous le changez). Chaque tour laisse aux membres au moins une semaine pour payer : le premier peut donc arriver à échéance un peu plus tard. Le membre dont c’est le tour peut récupérer la cagnotte dès que tout le monde a payé.',
    'create.paceHint.biweekly':
      'Un tour arrive à échéance toutes les 2 semaines, le jour choisi sous Plus de réglages (le lundi, sauf si vous le changez). Chaque tour laisse aux membres au moins une semaine pour payer : le premier peut donc arriver à échéance un peu plus tard. Le membre dont c’est le tour peut récupérer la cagnotte dès que tout le monde a payé.',
    'create.paceHint.monthly':
      'Un tour arrive à échéance le {day} de chaque mois. Chaque tour laisse aux membres au moins une semaine pour payer : le premier peut donc arriver à échéance un peu plus tard. Le membre dont c’est le tour peut récupérer la cagnotte dès que tout le monde a payé.',
    'create.paceDayHint':
      'Un tour arrive à échéance ce jour-là chaque mois. Le premier peut arriver à échéance un peu plus tard, car chaque tour laisse aux membres au moins une semaine pour payer.',
    'create.frequencyQuarterlyRetired':
      '« Tous les 3 mois » n’est plus proposé : votre formulaire enregistré indique maintenant « Chaque mois ». Vérifiez-le avant de créer le cercle.',
    'create.membersLabel': 'Combien de personnes',
    'create.membersHint': 'Vous compris. Entre {min} et {max} ; modifiable avant le démarrage du cercle.',
    'create.depositAuto':
      'Chaque membre verse aussi un dépôt de garantie de {amount}, soit la moitié d’un versement. Il lui est rendu quand l’organisateur clôture le cercle, une fois que chacun a eu son tour. Il est aussi rendu si l’organisateur retire le membre avant que le cercle démarre, ou si le cercle est arrêté ou récupéré. Ajustez-le sous Plus de réglages.',
    'create.depositAutoEmpty':
      'Chaque membre verse aussi un dépôt de garantie, soit la moitié d’un versement. Il lui est rendu quand l’organisateur clôture le cercle, une fois que chacun a eu son tour. Il est aussi rendu si l’organisateur retire le membre avant que le cercle démarre, ou si le cercle est arrêté ou récupéré. Ajustez-le sous Plus de réglages.',
    'create.moreSettings': 'Plus de réglages',
    'create.lessSettings': 'Moins de réglages',
    'create.submit': 'Créer le cercle',
    'create.submitting': 'Création de votre cercle…',
    'create.altMigrating': 'Vous transférez un cercle déjà en cours ?',
    'create.altMigratingOn':
      'Parfait : configurez-le de la même façon. Une fois tout le monde inscrit, vous indiquerez qui a déjà collecté, et le cercle reprend là où il en était.',
    'create.altMigratingOff': 'En fait, c’est un nouveau cercle',
    'create.altGoal': 'Vous épargnez plutôt vers un objectif ?',
    'create.altBackToCircle': 'Revenir à un cercle rotatif',
    'create.needsFundsTitle': 'Ce compte n’a pas encore de SUI de test.',
    'create.needsFundsBody':
      'Vous êtes sur le Testnet Sui. Ouvrez le robinet, revenez sur cet onglet, puis appuyez sur Créer le cercle.',
    'create.openFaucet': 'Ouvrir le robinet',
    'create.inviteOnlyTitle': 'Njangi est accessible sur invitation pour le moment.',
    'create.inviteOnlyBody':
      'Ce compte n’est pas encore sur la liste des invités. Envoyez cette adresse à la personne qui vous a invité. Connectez-vous toujours de la même façon : Google, Facebook et Apple donnent chacun un compte différent.',
    'create.inviteOnlyCopy': 'Copier mon adresse',
    'create.inviteOnlyCopied': 'Adresse copiée',
    'create.launchLimits':
      'Limites du premier lancement : jusqu’à {contribution} $ par contribution, et jusqu’à {circle} $ détenus à la fois dans un cercle (tous les dépôts plus un tour complet).',
    'create.goalLimits':
      'Limites du premier lancement : jusqu’à {contribution} $ par versement, et jusqu’à {circle} $ détenus dans un objectif.',
    'create.doneTitle': '{name} est prêt.',
    'create.doneTitleNoName': 'Votre cercle est prêt.',
    'create.doneBody': 'Partagez ce lien avec votre groupe. Toute personne qui l’ouvre peut demander à rejoindre.',
    'create.copyInvite': 'Copier le lien d’invitation',
    'create.copied': 'Lien d’invitation copié',
    'create.shareWhatsApp': 'Partager sur WhatsApp',
    'create.openCircle': 'Ouvrir votre cercle',
    'create.linkPending': 'Préparation de votre lien d’invitation…',
    'create.linkFailed': 'Nous n’avons pas encore pu récupérer votre lien d’invitation.',
    'create.linkRetry': 'Réessayer',
    'create.whatsappText': 'Rejoins mon cercle « {name} » sur Njangi On-Chain : {link}',
    'create.moreInviteOptions': 'Inviter par e-mail ou par téléphone',
    // Adhésion / découverte
    'join.eyebrow': 'Rejoindre le cercle',
    'join.reviewTerms':
      "Vous êtes invité à ce cercle d'épargne. Vérifiez les montants, puis demandez à l'organisateur de vous accepter.",
    'join.members': '{current} membres sur {max}',
    'join.requestsOpen': 'Demandes ouvertes',
    'join.requestsPaused': 'Demandes en pause',
    'join.contribution': 'Versement',
    'join.securityDeposit': 'Dépôt de garantie',
    'join.missedPaymentRisk':
      'Ne rejoignez que des personnes que vous connaissez et en qui vous avez confiance. Un membre peut recevoir la cagnotte puis cesser de payer, et Njangi ne compense pas les paiements manqués. Dans un cercle complet, le maximum que vous pourriez perdre ainsi sur une rotation est de {amount}, si vous êtes le dernier à recevoir la cagnotte. Plus vous la recevez tôt, moins vous pouvez perdre.',
    'join.paysIn': 'Paiements en {coin}',
    'join.requestToJoin': 'Demander à rejoindre ce cercle',
    'join.submitting': 'Envoi de votre demande...',
    'join.alreadyMember': 'Déjà membre',
    'join.signInToRequest': 'Connectez-vous pour demander à rejoindre',
    'join.signInBody':
      'Utilisez un compte que vous avez déjà. Vous reviendrez directement à ce cercle.',
    'join.backToDashboard': 'Retour au tableau de bord',
    'join.backToHome': "Retour à l'accueil",
    // Habillage de la page de versement
    'contribute.backToDashboard': 'Retour au tableau de bord',
    'contribute.eyebrow': 'Votre cercle',
    'contribute.title': 'Verser',
    'contribute.workspaceEyebrow': 'Payer et recevoir',
    'contribute.headingWithCircle': 'Verser à {circle}',
    'contribute.heading': 'Verser au cercle',
    'contribute.blurb':
      "Versez ici votre dépôt de garantie et vos parts, voyez qui a payé ce tour, et récupérez la cagnotte quand c'est votre tour.",
    'contribute.blurb.ended': 'Ce cercle est terminé. Voici ce qu’est devenu votre argent.',
    // Habillage du tableau de bord
    'dashboard.eyebrow': "Votre page d'accueil",
    'dashboard.welcome': 'Bon retour{name}',
    'dashboard.welcomeFirst': 'Bienvenue{name}',
    'dashboard.blurb':
      "Voyez ce que chaque cercle attend de vous, payez votre part et recevez la cagnotte quand c'est votre tour.",
    'dashboard.refreshCircles': 'Actualiser les cercles',
    'dashboard.joinCircle': 'Rejoindre un cercle',
    'dashboard.newCircle': 'Nouveau cercle',
    'dashboard.emptyTitle': 'Aucun cercle pour le moment',
    'dashboard.emptyBody':
      "Commencez par créer un cercle ou rejoignez-en un avec un lien d'invitation.",
    'dashboard.emptyJoin': 'Rejoindre un cercle',
    'dashboard.emptyCreate': 'Créer un cercle',
    'dashboard.startGoal': 'Lancer un objectif commun',
    'dashboard.emptyOtherSignIn.Google':
      'Votre session est ouverte avec Google. Chaque option de connexion ouvre son propre portefeuille. Si vous avez créé ou rejoint vos cercles avec Facebook ou Apple, déconnectez-vous et reconnectez-vous avec cette option.',
    'dashboard.emptyOtherSignIn.Facebook':
      'Votre session est ouverte avec Facebook. Chaque option de connexion ouvre son propre portefeuille. Si vous avez créé ou rejoint vos cercles avec Google ou Apple, déconnectez-vous et reconnectez-vous avec cette option.',
    'dashboard.emptyOtherSignIn.Apple':
      'Votre session est ouverte avec Apple. Chaque option de connexion ouvre son propre portefeuille. Si vous avez créé ou rejoint vos cercles avec Google ou Facebook, déconnectez-vous et reconnectez-vous avec cette option.',
    'dashboard.loadMore': 'Charger plus de cercles',
    'dashboard.loadingMore': 'Chargement des cercles...',
    'dashboard.roleAdmin': 'Administrateur',
    'dashboard.roleMember': 'Membre',
    // Page de tarifs
    'pricing.eyebrow': 'Tarifs',
    'pricing.title': "Une tarification simple qui ne touche jamais à votre épargne",
    'pricing.subtitle':
      "Gérez un cercle gratuitement, pour toujours. Premium ajoute des facilités de coordination pour les groupes plus importants — vos versements, vos paiements et la récupération restent sans dépositaire et gratuits sur tous les forfaits.",
    'pricing.comingSoonBanner': "Premium arrive bientôt — chaque forfait garde vos fonds sans dépositaire et gratuits.",
    'pricing.breadcrumbHome': 'Accueil',
    'pricing.breadcrumbPricing': 'Tarifs',
    'pricing.free': 'Gratuit',
    'pricing.alwaysFreeBadge': 'Toujours gratuit',
    'pricing.forever': 'pour toujours',
    'pricing.freeBlurb':
      "Tout ce dont un petit cercle a besoin pour épargner ensemble avec la clarté de la blockchain.",
    'pricing.premium': 'Premium',
    'pricing.comingSoon': 'Bientôt disponible',
    'pricing.yourPlan': 'Votre forfait',
    'pricing.forOrganizers': 'Pour les organisateurs',
    'pricing.perMonth': 'par mois',
    'pricing.premiumBlurb':
      "Pour les administrateurs qui coordonnent de plus grands groupes — plus de membres, plus de cercles, et des notifications là où vos membres discutent déjà.",
    'pricing.billedMonthly':
      "Facturé mensuellement via Stripe. Annulez à tout moment — vos cercles et vos fonds ne sont pas affectés à la fin d'un abonnement.",
    'pricing.ctaComingSoon': 'Bientôt disponible',
    'pricing.ctaSignInToUpgrade': 'Connectez-vous pour passer à Premium',
    'pricing.ctaManageSubscription': "Gérer l'abonnement",
    'pricing.ctaOpeningPortal': 'Ouverture du portail…',
    'pricing.ctaUpgrade': 'Passer à Premium',
    'pricing.ctaStartingCheckout': 'Démarrage du paiement…',
    'pricing.ctaGoToDashboard': 'Aller à votre tableau de bord',
    'pricing.ctaGetStarted': 'Commencer gratuitement',
    'pricing.cancelledNotice':
      "Le paiement a été annulé — rien n'a été débité. Vous pouvez passer à Premium quand vous le souhaitez.",
    'pricing.assuranceTitle': "Votre argent n'est jamais derrière un péage",
    'pricing.assuranceBody':
      "Njangi On-Chain est non dépositaire : les versements sont conservés en séquestre par cercle sur Sui, les paiements vont directement vers les portefeuilles des membres, et l'arrêt anticipé d'un cercle est soumis au vote des membres. Verser, recevoir un paiement, participer à la récupération et retirer des fonds fonctionnent de la même façon sur les forfaits Gratuit et Premium — un abonnement n'ajoute que des facilités de coordination, jamais l'accès à votre épargne.",
    'pricing.faqTitle': 'Questions fréquentes',
    'pricing.faq.whoPays.q': 'Qui paie Premium ?',
    'pricing.faq.whoPays.a':
      "L'administrateur du cercle. Un seul abonnement couvre tous les cercles qu'il gère — les membres ne le paient jamais.",
    'pricing.faq.cancel.q': "Que se passe-t-il si j'annule ?",
    'pricing.faq.cancel.a':
      "Vos cercles continuent de fonctionner et chaque membre conserve un accès complet à ses fonds. Vous revenez simplement aux limites du forfait Gratuit pour les nouveaux cercles et fonctionnalités.",
    'pricing.faq.fees.q': "Y a-t-il d'autres frais ?",
    'pricing.faq.fees.a':
      "Uniquement les frais de réseau Sui standard (généralement quelques centimes), versés à la blockchain — pas à nous. Tant que Njangi fonctionne sur le réseau de test Sui, ce frais peut être pris en charge, dans tous les cercles, lorsqu'un membre récupère son versement ou se fait rembourser, et, si l'administrateur du cercle a Premium, pour les dépôts de garantie et les parts payés en USDC, dans des limites d'usage raisonnable. Ce qui ne peut pas être pris en charge revient au membre, qui paie alors lui-même ce petit frais de réseau.",
    'pricing.faq.gas.q': 'Les membres ont-ils besoin de SUI pour le gaz ?',
    'pricing.faq.gas.a':
      "Chaque transaction Sui nécessite un petit frais de réseau (« gaz »), payé en SUI. Tant que Njangi fonctionne sur le réseau de test Sui, ce frais peut être pris en charge, dans tous les cercles, lorsque vous récupérez votre versement ou vous faites rembourser. Pour les dépôts de garantie et les parts payés en USDC, il ne peut être pris en charge que si l'administrateur de votre cercle a Premium ; les parts payées en SUI ne le sont jamais. Cette prise en charge a des limites d'usage raisonnable et peut être indisponible : le plus sûr est donc de garder un peu de SUI dans votre portefeuille.",
    'pricing.footerDisclaimer':
      "Premium couvre uniquement les fonctionnalités de coordination. Ce n'est pas un conseil financier, ni de la conservation, ni une garantie de rendement. L'usage de cryptomonnaies comporte des risques — vérifiez les règles applicables dans votre pays.",
    'pricing.free.feature.circles': "{count} cercle d'épargne",
    'pricing.free.feature.members': "Jusqu'à {count} membres par cercle",
    'pricing.free.feature.escrow': 'Tours de séquestre essentiels — verser et recevoir à tour de rôle',
    'pricing.free.feature.recovery': "Arrêt d'urgence par vote des membres, toujours inclus",
    'pricing.free.feature.zklogin': 'Connexion avec Google, Apple ou Facebook. Votre portefeuille reste le vôtre.',
    'pricing.premium.feature.members': "Jusqu'à {count} membres par cercle",
    'pricing.premium.feature.circles': "Gérez jusqu'à {count} cercles à la fois",
    'pricing.premium.feature.whatsapp': 'Mises à jour du cercle sur WhatsApp, envoyées au numéro que vous reliez',
    'pricing.premium.feature.everything': 'Tout ce qui est inclus dans Gratuit',
    'pricing.alwaysFreeNoteLabel': 'Toujours gratuit, sur tous les forfaits :',
    'pricing.alwaysFreeNoteBody':
      "recevoir votre paiement, la récupération et le retrait de vos fonds ne nécessitent jamais d'abonnement.",
    // Fenêtre d'incitation à l'abonnement
    'billing.notNow': 'Pas maintenant',
    'billing.seePlans': 'Voir les forfaits',
    'billing.alwaysFreeNote':
      "Recevoir vos paiements, la récupération et le retrait de vos fonds sont toujours gratuits — Premium n'ajoute que des facilités de coordination.",
    'billing.generic.title': 'Ceci est une fonctionnalité Premium',
    'billing.generic.body': 'Passez à Premium pour la débloquer pour vos cercles.',
    'billing.whatsappSuite.title': 'Les notifications WhatsApp sont une fonctionnalité Premium',
    'billing.whatsappSuite.body':
      "Reliez un numéro WhatsApp à votre cercle, et ce numéro reçoit ses mises à jour : qui le rejoint ou en est retiré, les dépôts de garantie versés, ou restitués quand l'administrateur retire quelqu'un du cercle, les changements de l'ordre des versements et le démarrage du cercle.",
    'billing.maxMembers.title': 'Les cercles plus grands sont une fonctionnalité Premium',
    'billing.maxMembers.body':
      "Les cercles gratuits réunissent quelques membres proches. Premium étend un cercle à la rotation complète prise en charge par le contrat.",
    'billing.maxCircles.title': "Plus de cercles, c'est une fonctionnalité Premium",
    'billing.maxCircles.body':
      "Le forfait Gratuit couvre un cercle. Premium vous permet d'organiser plusieurs cercles en parallèle.",
    'billing.sharedGoals.title': 'Lancer un objectif commun fait partie de Premium',
    'billing.sharedGoals.body':
      "Seule la personne qui lance l'objectif a besoin de Premium. Les personnes avec qui vous le partagez participent sans abonnement.",
    'billing.smartGoals.title': 'Les objectifs intelligents sont une fonctionnalité Premium',
    'billing.smartGoals.body':
      "Fixez des objectifs d'épargne et des jalons pour votre cercle et suivez la progression à chaque tour.",
    'billing.analytics.title': "L'analyse est une fonctionnalité Premium",
    'billing.analytics.body':
      "Consultez l'historique des versements, les taux de ponctualité et les tendances des paiements de vos cercles.",

    // Interstitiel de dérive d'adresse (src/components/AddressDriftModal.tsx).
    'drift.title': 'Cette connexion a ouvert un compte différent',
    'drift.intro':
      'La connexion que vous venez d’effectuer vous a donné un compte différent de celui que vous utilisiez auparavant. Le problème vient de nous, pas de vous.',
    'drift.previousLabel': 'Votre compte précédent',
    'drift.currentLabel': 'Le compte actuel',
    'drift.whatNow':
      'Tout ce que vous aviez — vos tontines et votre argent — se trouve toujours sur le compte précédent. Rien n’a été perdu ni déplacé. Mais cette connexion ne peut pas y accéder, et nous ne pouvons pas transférer des fonds d’un compte à l’autre à votre place.',
    'drift.reassure': 'Nous avons été alertés automatiquement et nous examinons la situation.',
    'drift.canStill':
      'Vous pouvez toujours percevoir un versement qui vous est dû et participer au vote de récupération de votre tontine.',
    'drift.cannotYet':
      'Pendant que nous examinons la situation, une demande pour rejoindre une tontine n’est pas acceptée depuis ce compte. Créer une tontine ou payer une cotisation se ferait depuis le compte actuel et non depuis votre compte précédent, nous vous recommandons donc d’attendre et de contacter le support avant de le faire.',
    'drift.support': 'Veuillez contacter le support en mentionnant les deux comptes indiqués ci-dessus.',
    'drift.languageLabel': 'Langue',
    'drift.dismiss': 'J’ai compris',

    // Confirmation de changement de contrat (ContractChangeGate).
    'contractGate.title': 'Le contrat de Njangi a une nouvelle version',
    'contractGate.intro':
      'Depuis votre dernière utilisation de Njangi sur cet appareil, ce site est passé à la version {version} du contrat Njangi, publiée le {date}.',
    'contractGate.whatChanged': 'Ce qui a changé',
    'contractGate.addressLabel': 'Adresse du contrat',
    'contractGate.reassure':
      'La publication d’une nouvelle version ne déplace pas, à elle seule, votre argent. Vos cercles restent où ils sont.',
    'contractGate.fromNow': 'Désormais, ce que vous signez sur ce site est envoyé à cette version.',
    'contractGate.check': 'Vérifier le contrat vous-même',
    'contractGate.confirm': 'Continuer avec la version {version}',
    'contractGate.languageLabel': 'Langue',
    'contractGate.stopTitle': 'Arrêtez : ce site a échoué au contrôle du contrat',
    'contractGate.stopBody':
      'Ce site est configuré pour utiliser un contrat que Njangi n’a pas approuvé. Ne contribuez pas, ne déposez rien et ne signez rien ici.',
    'contractGate.stopSupport': 'Prévenez-nous immédiatement à {email}.',
    'contractGate.stopDismissDev': 'Fermer (versions de test uniquement)',

    // Relevé de participation (Circle Record).
    'record.eyebrow': 'Relevé de tontine',
    'record.title': 'Relevé de participation',
    'record.generated': 'Généré le {date} · {network}',
    'record.sharedNote': 'Partagé avec vous par la personne à qui appartient ce relevé.',
    'record.summary.circlesJoined': 'Tontines rejointes',
    'record.summary.payoutsReceived': 'Versements reçus',
    'record.summary.completedRounds': 'Tours terminés',
    'record.summary.memberSince': 'Membre depuis',
    'record.fullFundingNote':
      'Un tour ne se termine que lorsque chaque membre a payé sa part en entier — sinon la tontine ne peut pas passer au membre suivant. Chaque tour terminé ci-dessous a donc été entièrement financé.',
    'record.circles.heading': 'Tontines',
    'record.circles.empty':
      'Pas encore de tontine. Dès que vous en rejoignez une, votre relevé commence à se construire ici.',
    'record.circle.untitled': 'Tontine sans nom',
    'record.circle.joined': 'Rejointe le {date}',
    'record.circle.completedRounds': 'Tours terminés',
    'record.circle.members': 'Membres',
    'record.circle.yourTurn': 'Votre tour',
    'record.circle.turnNotSet': 'Non défini',
    'record.circle.payout': 'Versement',
    'record.circle.payoutReceived': 'Reçu (tour {round})',
    'record.circle.payoutNotYet': 'Tour pas encore atteint',
    'record.circle.onTime': 'À temps',
    'record.circle.onTimeValue': '{onTime} sur {recorded} enregistrées',
    'record.verify.title': 'Comment vérifier ceci.',
    'record.verify.body':
      'Chaque chiffre ci-dessus provient des registres publics du réseau Sui. Ouvrez le lien d’une tontine pour lire les mêmes informations directement, sans dépendre de cette page.',
    'record.disclaimer':
      'Ceci est un relevé d’activité de tontine. Ce n’est ni un rapport de crédit, ni une note, ni une évaluation de la solvabilité de quiconque. Il montre ce qui s’est passé ; il ne note pas la personne à qui il appartient.',
    'record.page.loading': 'Lecture de votre relevé…',
    'record.page.loadFailed':
      'Impossible de lire votre relevé pour le moment. Vos tontines vont bien — c’est un problème de lecture des registres publics.',
    'record.page.retry': 'Réessayer',
    'record.page.signedOutTitle': 'Votre relevé',
    'record.page.signedOutBody': 'Connectez-vous pour voir votre relevé de tontine.',
    'record.page.signedOutCta': 'Aller à la connexion',
    'record.share.heading': 'Partager ou enregistrer',
    'record.share.blurb':
      'Un lien de partage permet à quelqu’un de lire ce relevé sans compte. Il cesse de fonctionner tout seul après la durée que vous choisissez, et vous pouvez le désactiver à tout moment.',
    'record.share.lasts': 'Durée du lien',
    'record.share.days': '{n} jours',
    'record.share.create': 'Créer le lien',
    'record.share.print': 'Imprimer',
    'record.share.download': 'Télécharger',
    'record.share.until': 'jusqu’au {date}',
    'record.share.revoke': 'Désactiver',
    'record.share.created': 'Lien créé',
    'record.share.createdCopied': 'Lien créé et copié',
    'record.share.createFailed': 'Impossible de créer le lien. Veuillez réessayer.',
    'record.share.revoked': 'Lien désactivé',
    'record.share.revokeFailed': 'Impossible de désactiver ce lien.',
    'record.badges.heading': 'Faits sur votre parcours',
    'record.badges.foundingCircle.title': 'Cercle fondateur',
    'record.badges.foundingCircle.body':
      'Vous avez lancé {circle}, qui a terminé son premier tour complet le {date}.',
    'record.badges.note':
      'Ceci est un fait tiré de votre propre historique, visible par vous seul. Ce n’est ni une note ni un classement, et cela n’apparaît jamais sur un lien partagé.',
    'record.stories.heading': 'Vos témoignages',
    'record.stories.blurb':
      'Les témoignages que vous avez choisi de partager lors d’un versement. Une personne lit chacun d’eux avant toute utilisation. Retirez-en un à tout moment : il ne sera plus utilisé ensuite.',
    'record.stories.withdraw': 'Retirer',
    'record.stories.withdrawn': 'Témoignage retiré.',
    'record.stories.withdrawFailed': 'Impossible de retirer ce témoignage.',
    'record.stories.status.pending': 'en attente de relecture',
    'record.stories.status.approved': 'approuvé',
    'record.stories.status.used': 'utilisé',
    'record.stories.status.withdrawn': 'retiré',
    'record.shared.missingTitle': 'Ce lien n’est pas disponible',
    'record.shared.missingBody':
      'Il a peut-être expiré ou été désactivé par la personne qui l’a partagé. Demandez-lui un nouveau lien.',
    'record.shared.loadFailed': 'Impossible de charger ce relevé pour le moment. Veuillez réessayer sous peu.',
    'record.dashboard.title': 'Votre relevé',
    'record.dashboard.blurb': 'L’historique de vos tontines — à consulter, imprimer ou partager',
    'safety.summary.eyebrow': 'Sécurité',
    'safety.summary.quiet':
      'Rien ne vous attend ici. En cas de problème, le cercle peut être arrêté, et les dépôts de garantie reviennent aux membres qui les ont payés.',
    'safety.summary.show': 'Que se passe-t-il en cas de problème',
    'safety.summary.hide': 'Masquer les détails',
    'safety.summary.checking': 'Vérification des réglages de sécurité de ce cercle…',
    'safety.summary.unread':
      'Nous n’avons pas pu vérifier les réglages de sécurité de ce cercle, donc nous ne pouvons pas dire si quelque chose vous attend.',
    'safety.summary.retry': 'Réessayer',
  },
  pcm: {
    // Escrow panel — Nigerian / Cameroonian Pidgin
    'escrow.sectionTitle': 'Di pot for dis round',
    'escrow.header.withCircle': '{circle} · round {round}',
    'escrow.header.noCircle': 'Round {round}',
    'escrow.headerBlurb':
      'Everybody dey pay di same share inside di pot. When di pot don full, na di next person for di list go collect.',
    'escrow.refresh': 'Check again',
    'escrow.refreshing': 'Dey check…',
    'escrow.signInHint':
      'Abeg sign in again so you fit pay inside di pot or collect your payout. Your phone go sign di transaction — our server no dey see am.',
    'escrow.loading': 'Dey find di pot for dis round for blockchain…',
    'escrow.loadFailed':
      "We couldn't reach the network to check this round. It may already be open — retry in a moment.",
    'escrow.notOpen':
      'Dis round neva open. Once di circle admin open am, people go fit pay dem share and di first person for di list go dey ready to collect.',
    'escrow.openRound': 'Open dis round',
    'escrow.openingRound': 'Dey open di round…',
    'escrow.onlyAdminOpens': 'Na only di admin fit open di round.',
    'escrow.yourShare': 'Your share for dis round',
    'escrow.whoseTurn': 'Who dey collect',
    'escrow.yourTurn': 'Na you — your payout don ready.',
    'escrow.paymentsReceived': 'Don already pay',
    'escrow.progressLabel': '{paid} out of {required} members don pay dem share for dis round',
    'escrow.ringCaption': 'Wetin people don pay dis round',
    'escrow.status.receiving': 'Dey collect',
    'escrow.status.paid': 'Don pay',
    'escrow.status.pending': 'Never pay',
    'escrow.alreadyPaid': '✓ You don pay your share for dis round. We dey wait di other members.',
    'escrow.prompt.payYourShare':
      'Pay your share and di pot dey move one step closer to full.',
    'escrow.action.payShare': 'Pay my share — {amount}',
    'escrow.action.paying': 'Dey pay…',
    'escrow.prompt.collectPayout':
      'Everybody don pay. Na your turn — tap down here make di pot enter your wallet straight.',
    'escrow.action.collect': 'Collect my payout',
    'escrow.action.collecting': 'Dey collect…',
    'escrow.prompt.someoneElseCollects':
      'Di pot don full. {recipient} go fit collect dem payout now.',
    'escrow.completed.openNextRound':
      '✓ Round {round} don finish. {recipient} don collect di payout. Admin fit open di next round when everybody ready.',
    'escrow.completed.resumeCycle':
      '✓ Round {round} don finish. {recipient} don collect di payout, and na di last person for dis rotation be dat: everybody for di rotation don collect one time. Now di admin need to resume di cycle make di next lap start, then open di first round. Security deposit wey people don already pay still dey dia, so nobody go need pay am again.',
    'escrow.completed.advanceRotation':
      '✓ Round {round} don finish. {recipient} don collect di payout, but di circle neva move go di next person. Di admin need to advance di rotation before di next round fit open.',
    'escrow.completed.unknown':
      '✓ Round {round} don finish. {recipient} don collect di payout. We no fit confirm di next step for dis circle, so we neva show any step.',
    'toast.roundOpened': 'Di round don open — members fit pay dem share now.',
    'toast.sharePaid': 'Thanks! Your share dey inside di pot.',
    'toast.payoutSent': 'Your payout dey on di way to your wallet.',
    'toast.signInAgain': 'Abeg sign in again make we continue.',
    'toast.genericError': 'Something no work: {error}',
    'alerts.yourShareDue.title': 'You get share wey you never pay',
    'alerts.yourShareDue.body':
      '{circle} circle dey wait your share — {amount}. Tap make you pay inside di pot.',
    'alerts.yourTurn.title': 'Na your turn to collect',
    'alerts.yourTurn.body':
      'Everybody for {circle} don pay. Your payout of {amount} don ready — tap make e enter your wallet.',
    'alerts.adminOpenRound.title': 'You ready to start di next round?',
    'alerts.adminOpenRound.body':
      'Di last round don finish. Open round {round} for {circle} make members fit start to pay.',
    'alerts.adminOpenRound.bodyNextRound':
      'Di last round don finish. Open di next round for {circle} make members fit start to pay.',
  },
  sw: {
    // Escrow panel — Kiswahili
    'escrow.sectionTitle': 'Kibanda cha raundi hii',
    'escrow.header.withCircle': '{circle} · raundi {round}',
    'escrow.header.noCircle': 'Raundi {round}',
    'escrow.headerBlurb':
      'Kila mwanachama hulipa mchango sawa kwenye kibanda. Kibanda kikijaa, mwanachama anayefuata kwenye orodha huchukua malipo.',
    'escrow.refresh': 'Angalia tena',
    'escrow.refreshing': 'Inaangalia…',
    'escrow.signInHint':
      'Tafadhali ingia tena ili uweze kulipa mchango au kuchukua malipo. Kipindi cha pochi yako lazima kiwe hai ili simu yako isaini muamala — hakuna kinachotumwa kwa seva yetu.',
    'escrow.loading': 'Tunatafuta kibanda cha raundi hii kwenye blockchain…',
    'escrow.loadFailed':
      "We couldn't reach the network to check this round. It may already be open — retry in a moment.",
    'escrow.notOpen':
      'Raundi hii bado haijafunguliwa. Msimamizi wa duara akiifungua, wanachama wataweza kulipa mchango wao na mtu wa kwanza kwenye orodha atakuwa tayari kuchukua malipo.',
    'escrow.openRound': 'Fungua raundi hii',
    'escrow.openingRound': 'Inafungua raundi…',
    'escrow.onlyAdminOpens': 'Msimamizi wa duara pekee anaweza kufungua raundi.',
    'escrow.yourShare': 'Mchango wako raundi hii',
    'escrow.whoseTurn': 'Zamu ni ya nani',
    'escrow.yourTurn': 'Ni wewe — malipo yako yanakusubiri.',
    'escrow.paymentsReceived': 'Michango iliyopokelewa',
    'escrow.progressLabel': '{paid} kati ya {required} wanachama wameshalipa raundi hii',
    'escrow.alreadyPaid':
      '✓ Umeshalipa mchango wako raundi hii. Tunasubiri wanachama wengine.',
    'escrow.prompt.payYourShare':
      'Lipa mchango wako na kibanda kinakaribia kujaa.',
    'escrow.action.payShare': 'Lipa mchango wangu — {amount}',
    'escrow.action.paying': 'Inalipa…',
    'escrow.prompt.collectPayout':
      'Wote wameshalipa. Ni zamu yako — bofya hapa chini ili kibanda kiende moja kwa moja kwenye pochi yako.',
    'escrow.action.collect': 'Chukua malipo yangu',
    'escrow.action.collecting': 'Inakusanya…',
    'escrow.prompt.someoneElseCollects':
      'Kibanda kimejaa. {recipient} anaweza kuchukua malipo yake sasa.',
    'escrow.completed.openNextRound':
      '✓ Raundi {round} imekamilika. {recipient} amechukua malipo. Msimamizi anaweza kufungua raundi inayofuata wakati wote wako tayari.',
    'escrow.completed.resumeCycle':
      '✓ Raundi {round} imekamilika. {recipient} amechukua malipo, na huyo alikuwa mwanachama wa mwisho wa mzunguko huu, hivyo kila mwanachama wake sasa amelipwa mara moja. Hatua inayofuata: msimamizi anahitaji kuendeleza mzunguko ili mzunguko mpya uanze, kisha kufungua raundi yake ya kwanza. Dhamana za usalama zilizokwisha kuwekwa zinabaki palepale, kwa hivyo hakuna atakayehitaji kuweka dhamana tena.',
    'escrow.completed.advanceRotation':
      '✓ Raundi {round} imekamilika. {recipient} amechukua malipo, lakini duara bado halijasonga kwa mwanachama anayefuata. Msimamizi anahitaji kusogeza mzunguko mbele kabla ya raundi inayofuata kufunguliwa.',
    'escrow.completed.unknown':
      '✓ Raundi {round} imekamilika. {recipient} amechukua malipo. Hatukuweza kuthibitisha hatua inayofuata ya duara hili, kwa hivyo hakuna hatua inayoonyeshwa bado.',
    'toast.roundOpened': 'Raundi imefunguliwa — wanachama wanaweza kulipa mchango wao.',
    'toast.sharePaid': 'Asante! Mchango wako uko kwenye kibanda.',
    'toast.payoutSent': 'Malipo yako yanaelekea kwenye pochi yako.',
    'toast.signInAgain': 'Tafadhali ingia tena ili kuendelea.',
    'toast.genericError': 'Kuna tatizo: {error}',
    'alerts.yourShareDue.title': 'Una mchango wa kulipa',
    'alerts.yourShareDue.body':
      'Duara {circle} linakusubiri mchango wako — {amount}. Bofya kulipa kwenye kibanda.',
    'alerts.yourTurn.title': 'Ni zamu yako kuchukua',
    'alerts.yourTurn.body':
      'Wanachama wote wa {circle} wameshalipa. Malipo yako ya {amount} yako tayari — bofya yaende kwenye pochi yako.',
    'alerts.adminOpenRound.title': 'Uko tayari kuanza raundi inayofuata?',
    'alerts.adminOpenRound.body':
      'Raundi iliyopita imekwisha. Fungua raundi {round} kwenye {circle} ili wanachama waanze kulipa.',
    'alerts.adminOpenRound.bodyNextRound':
      'Raundi iliyopita imekwisha. Fungua raundi inayofuata kwenye {circle} ili wanachama waanze kulipa.',
  },
  am: {
    // Escrow panel — Amharic (አማርኛ). LTR, Ge'ez script. Polish pass by
    // a native speaker encouraged before production rollout.
    'escrow.sectionTitle': 'የዚህ ዙር ገንዘብ',
    'escrow.header.withCircle': '{circle} · ዙር {round}',
    'escrow.header.noCircle': 'ዙር {round}',
    'escrow.headerBlurb':
      'እያንዳንዱ አባል ተመሳሳይ መጠን ወደ ገንዘቡ ያስገባል። ገንዘቡ ሲሞላ፣ በመዞሪያው ዝርዝር ላይ ያለው ቀጣይ አባል ክፍያውን ይወስዳል።',
    'escrow.refresh': 'እንደገና ያረጋግጡ',
    'escrow.refreshing': 'እያረጋገጠ ነው…',
    'escrow.signInHint':
      'ወደ ገንዘቡ ለመክፈል ወይም ክፍያ ለመሰብሰብ እባክዎ እንደገና ይግቡ። የኪስ ቦርሳ ክፍለ ጊዜው ንቁ መሆን አለበት — ወደ አገልጋያችን የሚላክ ምንም የለም።',
    'escrow.loading': 'የዚህን ዙር ገንዘብ ከብሎክቼን ላይ በማፈላለግ ላይ…',
    'escrow.loadFailed':
      "We couldn't reach the network to check this round. It may already be open — retry in a moment.",
    'escrow.notOpen':
      'ይህ ዙር እስካሁን አልተከፈተም። አስተዳዳሪው ሲከፍተው አባላት ድርሻቸውን መክፈል ይችላሉ፣ የመጀመሪያው ሰው ክፍያ ለመውሰድ ዝግጁ ይሆናል።',
    'escrow.openRound': 'ይህንን ዙር ክፈት',
    'escrow.openingRound': 'ዙሩን በመክፈት ላይ…',
    'escrow.onlyAdminOpens': 'ዙሩን መክፈት የሚችለው የክበቡ አስተዳዳሪ ብቻ ነው።',
    'escrow.yourShare': 'የእርስዎ ድርሻ በዚህ ዙር',
    'escrow.whoseTurn': 'የማን ተራ ነው',
    'escrow.yourTurn': 'የእርስዎ ነው — ክፍያዎ ተዘጋጅቷል።',
    'escrow.paymentsReceived': 'የተቀበሉ ክፍያዎች',
    'escrow.progressLabel': 'ከ {required} አባላት ውስጥ {paid} በዚህ ዙር ከፍለዋል',
    'escrow.alreadyPaid': '✓ የእርስዎን ድርሻ በዚህ ዙር ከፍለዋል። ሌሎች አባላትን እየጠበቅን ነው።',
    'escrow.prompt.payYourShare':
      'ድርሻዎን ይክፈሉ፣ ገንዘቡ ወደ መሞላት አንድ እርምጃ ይጠጋል።',
    'escrow.action.payShare': 'የእኔን ድርሻ ይክፈሉ — {amount}',
    'escrow.action.paying': 'በመክፈል ላይ…',
    'escrow.prompt.collectPayout':
      'ሁሉም ሰው ከፍሏል። የእርስዎ ተራ ነው — ከታች ይጫኑ እና ገንዘቡ ቀጥታ ወደ ኪስ ቦርሳዎ ይገባል።',
    'escrow.action.collect': 'ክፍያዬን ውሰድ',
    'escrow.action.collecting': 'በመሰብሰብ ላይ…',
    'escrow.prompt.someoneElseCollects':
      'ገንዘቡ ሞልቷል። {recipient} አሁን ክፍያውን ሊወስድ ይችላል።',
    'escrow.completed.openNextRound':
      '✓ ዙር {round} ተጠናቅቋል። {recipient} ክፍያውን ወስዷል። ሁሉም ሲዘጋጅ አስተዳዳሪው ቀጣዩን ዙር ሊከፍት ይችላል።',
    'escrow.completed.resumeCycle':
      '✓ ዙር {round} ተጠናቅቋል። {recipient} ክፍያውን ወስዷል፣ እሱም የዚህ መዞሪያ የመጨረሻ አባል ነበር፤ በዚህም በዚህ መዞሪያ ውስጥ ያሉ ሁሉም አሁን አንድ ጊዜ ተከፍለዋል። በመቀጠል አስተዳዳሪው ቀጣዩን መዞሪያ ለመጀመር ዑደቱን መቀጠል፣ ከዚያም የመጀመሪያ ዙሩን መክፈት አለበት። አስቀድመው የገቡ የዋስትና ተቀማጮች ባሉበት ይቆያሉ፤ ስለዚህ ማንም እንደገና ተቀማጭ ማስገባት አያስፈልገውም።',
    'escrow.completed.advanceRotation':
      '✓ ዙር {round} ተጠናቅቋል። {recipient} ክፍያውን ወስዷል፣ ነገር ግን ክበቡ ገና ወደ ቀጣዩ አባል አልተሸጋገረም። ቀጣዩ ዙር ከመከፈቱ በፊት አስተዳዳሪው መዞሪያውን ማራመድ አለበት።',
    'escrow.completed.unknown':
      '✓ ዙር {round} ተጠናቅቋል። {recipient} ክፍያውን ወስዷል። የዚህን ክበብ ቀጣይ እርምጃ ማረጋገጥ አልቻልንም፣ ስለዚህ ገና ምንም እርምጃ አልታየም።',
    'toast.roundOpened': 'ዙሩ ተከፍቷል — አባላት አሁን ድርሻቸውን ሊከፍሉ ይችላሉ።',
    'toast.sharePaid': 'እናመሰግናለን! ድርሻዎ በገንዘቡ ውስጥ ነው።',
    'toast.payoutSent': 'ክፍያዎ ወደ ኪስ ቦርሳዎ በመንገድ ላይ ነው።',
    'toast.signInAgain': 'ለመቀጠል እባክዎ እንደገና ይግቡ።',
    'toast.genericError': 'አንድ ነገር ስህተት ነው: {error}',
    'alerts.yourShareDue.title': 'ሊከፍሉት የሚገባ ድርሻ አለዎት',
    'alerts.yourShareDue.body':
      'የ {circle} ክበብ የእርስዎን ድርሻ እየጠበቀ ነው — {amount}። ለመክፈል ይጫኑ።',
    'alerts.yourTurn.title': 'ክፍያ የመሰብሰብ ተራዎ ነው',
    'alerts.yourTurn.body':
      'የ {circle} አባላት ሁሉ ከፍለዋል። የ {amount} ክፍያዎ ተዘጋጅቷል — ወደ ኪስ ቦርሳዎ ለመላክ ይጫኑ።',
    'alerts.adminOpenRound.title': 'ቀጣዩን ዙር ለመጀመር ዝግጁ ነዎት?',
    'alerts.adminOpenRound.body':
      'ያለፈው ዙር ተጠናቅቋል። አባላት መክፈል እንዲጀምሩ በ {circle} ውስጥ ዙር {round}ን ይክፈቱ።',
    'alerts.adminOpenRound.bodyNextRound':
      'ያለፈው ዙር ተጠናቅቋል። አባላት መክፈል እንዲጀምሩ በ {circle} ውስጥ ቀጣዩን ዙር ይክፈቱ።',
  },
  ar: {
    // Escrow panel — Arabic (العربية). RTL; LocaleDirSync flips html dir.
    'escrow.sectionTitle': 'صندوق هذه الجولة',
    'escrow.header.withCircle': '{circle} · الجولة {round}',
    'escrow.header.noCircle': 'الجولة {round}',
    'escrow.headerBlurb':
      'يدفع كل عضو الحصة نفسها في الصندوق. عندما يمتلئ الصندوق، يستلم العضو التالي في قائمة الدوران المبلغ.',
    'escrow.refresh': 'تحديث الحالة',
    'escrow.refreshing': 'جاري التحقق…',
    'escrow.signInHint':
      'يرجى تسجيل الدخول مرة أخرى للدفع في الصندوق أو تحصيل المستحقات. يجب أن تكون جلسة المحفظة نشطة ليوقّع هاتفك المعاملة — لا يُرسَل أي شيء إلى خادمنا.',
    'escrow.loading': 'جاري البحث عن صندوق هذه الجولة على البلوكتشين…',
    'escrow.loadFailed':
      'لم نتمكن من الوصول إلى الشبكة للتحقق من هذه الجولة. ربما تكون مفتوحة من قبل. حاول مرة أخرى بعد قليل.',
    'escrow.notOpen':
      'لم تُفتح هذه الجولة بعد. فور فتحها من قِبَل مشرف الدائرة، يمكن للأعضاء دفع حصتهم وسيكون الشخص الأول في القائمة جاهزاً للاستلام.',
    'escrow.openRound': 'افتح هذه الجولة',
    'escrow.openingRound': 'جاري فتح الجولة…',
    'escrow.onlyAdminOpens': 'يمكن لمشرف الدائرة فقط فتح الجولة.',
    'escrow.yourShare': 'حصتك في هذه الجولة',
    'escrow.whoseTurn': 'دور من',
    'escrow.yourTurn': 'إنه دورك — مستحقاتك جاهزة.',
    'escrow.paymentsReceived': 'الدفعات المستلمة',
    'escrow.progressLabel': '{paid} من أصل {required} عضواً دفعوا حصتهم في هذه الجولة',
    'escrow.alreadyPaid': '✓ لقد دفعت حصتك في هذه الجولة. بانتظار الأعضاء الآخرين.',
    'escrow.prompt.payYourShare': 'ادفع حصتك لتقترب الصندوق خطوة من الامتلاء.',
    'escrow.action.payShare': 'ادفع حصتي — {amount}',
    'escrow.action.paying': 'جاري الدفع…',
    'escrow.prompt.collectPayout':
      'لقد دفع الجميع. إنه دورك — اضغط أدناه لإرسال الصندوق مباشرةً إلى محفظتك.',
    'escrow.action.collect': 'استلم مستحقاتي',
    'escrow.action.collecting': 'جاري الاستلام…',
    'escrow.prompt.someoneElseCollects':
      'الصندوق ممتلئ. يمكن لـ {recipient} استلام مستحقاته الآن.',
    'escrow.completed.openNextRound':
      '✓ اكتملت الجولة {round}. لقد استلم {recipient} المستحقات. يمكن للمشرف فتح الجولة التالية عندما يكون الجميع جاهزاً.',
    'escrow.completed.resumeCycle':
      '✓ اكتملت الجولة {round}. لقد استلم {recipient} المستحقات، وكان آخر عضو في هذا الدوران، لذا حصل كل أعضائه الآن على مستحقاتهم مرة واحدة. بعد ذلك، يحتاج المشرف إلى استئناف الدورة لبدء الدوران التالي، ثم فتح جولته الأولى. تبقى ودائع الضمان المدفوعة مسبقاً في مكانها، فلا يتعيّن على أحد دفع وديعة مرة أخرى.',
    'escrow.completed.advanceRotation':
      '✓ اكتملت الجولة {round}. لقد استلم {recipient} المستحقات، لكن الدائرة لم تنتقل بعد إلى العضو التالي. يحتاج المشرف إلى تقديم الدوران قبل أن يمكن فتح الجولة التالية.',
    'escrow.completed.unknown':
      '✓ اكتملت الجولة {round}. لقد استلم {recipient} المستحقات. لم نتمكن من التأكد من الخطوة التالية لهذه الدائرة، لذا لا تُعرض أي خطوة بعد.',
    'toast.roundOpened': 'الجولة مفتوحة الآن — يمكن للأعضاء دفع حصتهم.',
    'toast.sharePaid': 'شكراً لك! حصتك في الصندوق.',
    'toast.payoutSent': 'مستحقاتك في طريقها إلى محفظتك.',
    'toast.signInAgain': 'يرجى تسجيل الدخول مرة أخرى للمتابعة.',
    'toast.genericError': 'حدث خطأ ما: {error}',
    'alerts.yourShareDue.title': 'عليك حصة لدفعها',
    'alerts.yourShareDue.body':
      'تنتظر دائرة {circle} حصتك — {amount}. اضغط للدفع في الصندوق.',
    'alerts.yourTurn.title': 'حان دورك للاستلام',
    'alerts.yourTurn.body':
      'لقد دفع جميع أعضاء {circle}. مستحقاتك البالغة {amount} جاهزة — اضغط لإرسالها إلى محفظتك.',
    'alerts.adminOpenRound.title': 'هل أنت جاهز لبدء الجولة التالية؟',
    'alerts.adminOpenRound.body':
      'انتهت الجولة السابقة. افتح الجولة {round} في {circle} ليبدأ الأعضاء بالدفع.',
    'alerts.adminOpenRound.bodyNextRound':
      'انتهت الجولة السابقة. افتح الجولة التالية في {circle} ليبدأ الأعضاء بالدفع.',
    // Ordinary interface wording, machine-translated 2026-12-28 and not yet reviewed by a
    // native speaker. Keys about risk, money, deposits, refunds, cost, stop and recovery,
    // legal terms and marketing claims are left out on purpose: they fall back to English
    // until a qualified translator supplies them (redesign/translation-review.md).
    'escrow.alertsTitle.deposit': 'وديعة الضمان الخاصة بك',
    'escrow.alertsTitle.deposits': 'ودائع الضمان الخاصة بك',
    'escrow.alertsTitle.nextSteps': 'خطواتك التالية',
    'escrow.header.noCircle.noNumber': 'هذه الجولة',
    'escrow.signInTo.pay': 'سجّل الدخول مرة أخرى لدفع حصتك.',
    'escrow.signInTo.collect': 'سجّل الدخول مرة أخرى لاستلام مستحقاتك.',
    'escrow.signInTo.advance': 'سجّل الدخول مرة أخرى لنقل الدائرة إلى العضو التالي.',
    'escrow.signInTo.open': 'سجّل الدخول مرة أخرى لفتح الجولة.',
    'escrow.signInAs.pay': 'سجّل الدخول مرة أخرى بهذا الحساب لدفع حصتك.',
    'escrow.signInAs.collect': 'سجّل الدخول مرة أخرى بهذا الحساب لاستلام مستحقاتك.',
    'escrow.signInAs.advance': 'سجّل الدخول مرة أخرى بهذا الحساب لنقل الدائرة إلى العضو التالي.',
    'escrow.signInAs.open': 'سجّل الدخول مرة أخرى بهذا الحساب لفتح الجولة.',
    'escrow.confirmingRound': 'جاري التأكد من فتح الجولة…',
    'escrow.confirmingRoundNotice':
      'تمت معاملة فتح هذه الجولة. ننتظر أن تُظهر الشبكة الصندوق الجديد، ويبقى زر الفتح متوقفاً حتى ذلك الحين كي لا تُفتح الجولة مرتين.',
    'escrow.confirmTimedOut':
      'ما زلنا لا نرى الصندوق الجديد. حدّث الصفحة وتأكد من أن الجولة ليست مفتوحة قبل أن تفتحها مرة أخرى.',
    'escrow.roundAlreadyOpen': 'يوجد صندوق مفتوح لهذه الجولة على البلوكتشين. جاري التحديث لتتمكن من رؤيته.',
    'escrow.reopenRound': 'افتح هذه الجولة مرة أخرى',
    'escrow.stalled.unpaid': 'لم يدفعوا بعد: {members}',
    'escrow.coin.unreadable':
      'لم نتمكن من معرفة العملة التي تستخدمها هذه الجولة، لذا لا يمكن توقيع أي شيء هنا الآن. حدّث الصفحة للمحاولة مرة أخرى.',
    'escrow.coin.openUnconfigured':
      'عملة هذه الدائرة غير مهيأة لهذه الشبكة، لذا لا يمكن فتح الجولة. يرجى التواصل مع الدعم.',
    'coin.unsupported': 'عملة غير مدعومة',
    'escrow.yourShare.nothingToPay': 'لا شيء للدفع',
    'escrow.yourShare.recipientNote.open': 'عندما يدفع الجميع، يصبح الصندوق جاهزاً لتستلمه.',
    'escrow.yourShare.recipientNote.full': 'الصندوق جاهز لتستلمه.',
    'escrow.whoseTurn.you': 'أنت',
    'escrow.whoseTurn.organizer': 'المنظم',
    'manage.header.eyebrow': 'دائرتك',
    'manage.jump.eyebrow': 'انتقل إلى',
    'manage.rounds.eyebrow': 'الجولات',
    'manage.rounds.title': 'هذه الجولة',
    'manage.rounds.intro':
      'افتح كل جولة من هنا عندما يحين وقتها. يدفع الأعضاء حصتهم ويستلمون الصندوق من صفحة الدائرة الخاصة بكل منهم.',
    'manage.start.eyebrow': 'البداية',
    'manage.start.title': 'ابدأ الدائرة',
    'manage.start.intro': 'عندما يصبح كل ما سبق جاهزاً، ابدأ الدائرة. بعد بدئها، تُفتح جولتها الأولى.',
    'manage.tile.actions.running': 'اعرض هذه الجولة',
    'manage.tile.actions.setup': 'ابدأ الدائرة',
    'organizer.next.heading': 'الخطوة التالية',
    'organizer.next.retry': 'حاول مرة أخرى',
    'organizer.next.checking': 'جاري التحقق من حالة هذه الدائرة…',
    'organizer.next.unread.title': 'تعذّر التحقق من هذه الدائرة',
    'organizer.next.unread.body':
      'لم نتمكن من معرفة ما إذا كانت هذه الدائرة قد أُوقفت، لذا لا يمكننا تحديد الخطوة التالية الآن.',
    'organizer.next.ended.title': 'هذه الدائرة لم تعد تعمل',
    'organizer.next.ended.action': 'اعرض ما سيحدث بعد ذلك',
    'organizer.next.approve.title': 'أجب على طلبات الانضمام',
    'organizer.next.approve.bodyOne': 'طلب شخص واحد الانضمام. وافق على الطلب أو ارفضه قبل أن تبدأ.',
    'organizer.next.approve.bodyMany':
      'عدد الأشخاص الذين طلبوا الانضمام: {count}. وافق على كل طلب أو ارفضه قبل أن تبدأ.',
    'organizer.next.approve.action': 'اعرض الطلبات',
    'organizer.next.requestsUnread.title': 'تعذّر التحقق من طلبات الانضمام',
    'organizer.next.requestsUnread.body':
      'لم نتمكن من قراءة طلبات هذه الدائرة، لذا لا يمكننا معرفة ما إذا كان هناك من ينتظر.',
    'organizer.next.invite.title': 'ادعُ الأعضاء',
    'organizer.next.invite.body':
      'تحتاج الدائرة إلى {min} أعضاء على الأقل لتبدأ، وفي هذه الدائرة {count}. يمكن أن تضم حتى {max}.',
    'organizer.next.invite.action': 'شارك رابط الدعوة',
    'organizer.next.order.title': 'حدّد ترتيب الاستلام',
    'organizer.next.order.body': 'اختر من يستلم أولاً ثم ثانياً وهكذا. يستلم كل عضو مرة واحدة في كل دورة.',
    'organizer.next.order.action': 'حدّد الترتيب',
    'organizer.next.deposits.title': 'انتظر ودائع الضمان',
    'organizer.next.deposits.body':
      'دفع {paid} من أصل {total} من الأعضاء. يجب أن يدفع كل عضو وديعة الضمان قبل أن تبدأ.',
    'organizer.next.deposits.action': 'اعرض من لم يدفع بعد',
    'organizer.next.startHeld.title': 'الدائرة غير جاهزة للبدء بعد',
    'organizer.next.start.title': 'جاهزة للبدء',
    'organizer.next.start.body':
      'انضم الجميع، وحُدّد ترتيب الاستلام، ودُفعت كل ودائع الضمان. بعد بدء الدائرة، تُفتح جولتها الأولى.',
    'organizer.next.start.action': 'ابدأ الدائرة',
    'organizer.next.lap.title': 'انتهت هذه الدورة',
    'organizer.next.lap.body': 'استلم كل عضو مرة واحدة. ابدأ الدورة التالية عندما يكون الجميع جاهزاً.',
    'organizer.next.lap.bodyWithClose':
      'استلم كل عضو مرة واحدة. ابدأ الدورة التالية عندما يكون الجميع جاهزاً، أو أغلق الدائرة.',
    'organizer.next.lap.action': 'اعرض خياراتك',
    'organizer.next.roundChecking': 'جاري التحقق من هذه الجولة…',
    'organizer.next.seeRound': 'اعرض الجولة',
    'organizer.next.open.title': 'افتح الجولة التالية',
    'organizer.next.open.body': 'يمكن للأعضاء دفع حصتهم فور فتح الجولة.',
    'organizer.next.open.action': 'افتح الجولة',
    'organizer.next.paying.title': 'الأعضاء يدفعون حصص هذه الجولة',
    'organizer.next.paying.titleN': 'الجولة {round}: الأعضاء يدفعون',
    'organizer.next.paying.body':
      'يدفع كل عضو، وأنت منهم، حصته من صفحة الدائرة الخاصة به. لا يلزم أي شيء آخر حتى يمتلئ الصندوق.',
    'organizer.next.stalled.title': 'هذه الجولة تجاوزت موعدها',
    'organizer.next.stalled.titleN': 'الجولة {round} تجاوزت موعدها',
    'organizer.next.full.title': 'الصندوق ممتلئ',
    'organizer.next.full.titleN': 'الجولة {round}: الصندوق ممتلئ',
    'organizer.next.full.body': 'حان دور المستلم. يستلم الصندوق من صفحة الدائرة الخاصة به.',
    'organizer.next.expired.title': 'انتهت مهلة الاستلام',
    'organizer.next.expired.titleN': 'الجولة {round}: انتهت مهلة الاستلام',
    'organizer.next.done.title': 'انتهت هذه الجولة',
    'organizer.next.done.titleN': 'انتهت الجولة {round}',
    'organizer.next.done.body': 'تم استلام الصندوق. يمكن فتح الجولة التالية عندما يكون الجميع جاهزاً.',
    'organizer.step.invite': 'دعوة الأعضاء',
    'organizer.step.approve': 'طلبات الانضمام',
    'organizer.step.order': 'ترتيب الاستلام',
    'organizer.step.deposits': 'ودائع الضمان',
    'organizer.step.delegate': 'المفوَّض',
    'organizer.step.start': 'البدء',
    'organizer.step.started': 'بدأت',
    'organizer.step.round': 'هذه الجولة',
    'organizer.step.roundN': 'الجولة {round}',
    'organizer.step.lap': 'نهاية الدورة',
    'organizer.step.close': 'إغلاق الدائرة',
    'organizer.step.status.done': 'تم',
    'organizer.step.status.current': 'الآن',
    'organizer.step.status.upcoming': 'لاحقاً',
    'organizer.step.status.checking': 'جاري التحقق…',
    'organizer.step.status.unknown': 'تعذّر التحقق',
    'escrow.ring.count': '{paid} من {required}',
    'escrow.ring.caption': 'دفعوا',
    'escrow.ringCaption': 'مساهمات الجولة الحالية',
    'escrow.status.receiving': 'يستلم المستحقات',
    'escrow.status.payoutExpired': 'انتهت مهلة الاستلام',
    'escrow.status.paid': 'دفع حصته',
    'escrow.status.pending': 'قيد الانتظار',
    'escrow.pay.shortfall': 'تحتاج إلى {amount} إضافية لدفع حصتك.',
    'escrow.pay.addFunds': 'أضف رصيداً',
    'escrow.completed.openNextRound.noNumber':
      '✓ اكتملت هذه الجولة. لقد استلم {recipient} المستحقات. يمكن للمنظم فتح الجولة التالية عندما يكون الجميع جاهزاً.',
    'escrow.completed.advanceRotation.noNumber':
      '✓ اكتملت هذه الجولة. لقد استلم {recipient} المستحقات، لكن الدائرة لم تنتقل بعد إلى العضو التالي. يحتاج المنظم إلى تقديم الدوران قبل أن يمكن فتح الجولة التالية.',
    'escrow.completed.unknown.noNumber':
      '✓ اكتملت هذه الجولة. لقد استلم {recipient} المستحقات. لم نتمكن من التأكد من الخطوة التالية لهذه الدائرة، لذا لا تُعرض أي خطوة بعد.',
    'escrow.done.round': '✓ اكتملت الجولة {round}.',
    'escrow.done.noNumber': '✓ اكتملت هذه الجولة.',
    'escrow.done.collected': 'لقد استلم {recipient} المستحقات.',
    'escrow.done.youCollected': 'لقد استلمت المستحقات.',
    'escrow.next.openNextRound': 'يمكن للمنظم فتح الجولة التالية عندما يكون الجميع جاهزاً.',
    'escrow.next.openNextRound.you': 'يمكنك فتح الجولة التالية عندما يكون الجميع جاهزاً.',
    'escrow.next.advanceRotation':
      'لم تنتقل الدائرة بعد إلى العضو التالي. يحتاج المنظم إلى تقديم الدوران قبل أن يمكن فتح الجولة التالية.',
    'escrow.next.advanceRotation.you':
      'لم تنتقل الدائرة بعد إلى العضو التالي. قدّم الدوران حتى يمكن فتح الجولة التالية.',
    'escrow.next.unknown': 'لم نتمكن من التأكد من الخطوة التالية لهذه الدائرة، لذا لا تُعرض أي خطوة بعد.',
    'alerts.unreadable':
      'لم نتمكن الآن من التحقق من {count} من دوائرك، لذا لا يظهر ما هو مطلوب فيها. يرجى التحديث بعد قليل.',
    'nav.learn': 'تعلّم',
    'nav.faq': 'الأسئلة الشائعة',
    'nav.mainnetUpdates': 'أخبار الشبكة الرئيسية',
    'nav.login': 'تسجيل الدخول',
    'nav.openDashboard': 'افتح لوحة التحكم',
    'nav.testnet': 'شبكة الاختبار',
    'nav.mainnet': 'الشبكة الرئيسية',
    'nav.viewing': 'تعرض الآن {network}',
    'nav.freePlan': 'الخطة المجانية',
    'nav.premium': 'Premium',
    'nav.signOut': 'تسجيل الخروج',
    'nav.notifications': 'الإشعارات',
    'landing.globe.alsoCalled': 'تُسمّى أيضاً {names}',
    'landing.globe.nearby': 'في الجوار: {names}',
    'landing.globe.readMore': 'اقرأ عنها',
    'landing.globe.hintHover': 'مرّر المؤشر على الكرة الأرضية لترى ماذا يسمّي كل مكان دائرته',
    'landing.globe.hintTouch': 'اضغط على الكرة الأرضية لترى ماذا يسمّي كل مكان دائرته',
    'landing.exploreHowItWorks': 'اكتشف طريقة العمل',
    'landing.joinReleaseList': 'انضم إلى قائمة إطلاق الشبكة الرئيسية',
    'landing.proof.liveCircles': 'الدوائر النشطة',
    'landing.proof.supportedAssets': 'العملات المدعومة',
    'landing.proof.currentEnvironment': 'البيئة الحالية',
    'landing.proof.syncing': 'جاري المزامنة',
    'landing.heritageAlso': 'تُعرف أيضاً بأسماء njangi وesusu وstokvel وtontine وأسماء أخرى كثيرة.',
    'landing.signInTitle': 'سجّل الدخول بحساب تعرفه',
    'landing.networkSwitchTitle': 'هل تريد الانتقال إلى {network}؟',
    'landing.networkSwitchStay': 'ابقَ هنا',
    'landing.networkSwitchConfirm': 'انتقل إلى {network}',
    'landing.workflow.eyebrow': 'كيف تعمل الدورة',
    'landing.workflow.title': 'ثلاث خطوات وإيقاع واحد واضح.',
    'landing.workflow.step1.title': 'سجّل الدخول دون إعداد محفظة',
    'landing.workflow.step2.title': 'حدّدوا القواعد مرة واحدة ومعاً',
    'landing.workflow.step3.title': 'ادفع، ثم استلم في دورك',
    'landing.launch.eyebrow': 'إطلاق الشبكة الرئيسية',
    'landing.launch.emailPlaceholder': 'أدخل بريدك الإلكتروني',
    'landing.launch.notifyButton': 'أبلغني عن الشبكة الرئيسية',
    'landing.launch.signingUp': 'جاري التسجيل…',
    'landing.faq.eyebrow': 'أسئلة شائعة',
    'landing.faq.title': 'بعض ما يسأل عنه الناس أولاً.',
    'landing.faq.body':
      'إذا أردت الصورة الكاملة، ستجد الأدلة المفصلة في قسمَي التعلّم والأسئلة الشائعة. هذه الأسئلة تغطي الأساسيات.',
    'landing.faq.learnLink': 'تعرّف على دوائر الادخار',
    'landing.faq.fullFaqLink': 'اعرض كل الأسئلة الشائعة',
    'landing.heroPrimaryCta': 'ابدأ دائرة',
    'landing.tradition.eyebrow': 'تقليد عالمي',
    'landing.tradition.title': 'تقليد واحد وأسماء كثيرة.',
    'auth.title': 'تسجيل الدخول',
    'auth.checking': 'جاري التحقق من تسجيل دخولك…',
    'auth.pleaseAuthenticate': 'سجّل الدخول لترى دوائرك',
    'auth.alreadyAuthenticated': 'لقد سجّلت الدخول من قبل.',
    'auth.successTitle': 'تم تسجيل دخولك',
    'auth.redirecting': 'تم تسجيل دخولك. جاري نقلك إلى دوائرك…',
    'auth.chooseMethod': 'استخدم حساباً لديك من قبل:',
    'auth.goToDashboard': 'اذهب إلى لوحة التحكم',
    'auth.closePage': 'أغلق الصفحة',
    'auth.startingProvider': 'جاري فتح {provider}…',
    'auth.startFailed.suiNetwork':
      'لا يمكن بدء تسجيل الدخول الآن لأن شبكة Sui لا تستجيب. يرجى المحاولة مرة أخرى بعد بضع دقائق.',
    'auth.startFailed.offline':
      'لم نتمكن من الوصول إلى Njangi On-Chain. تحقق من اتصالك بالإنترنت وحاول مرة أخرى.',
    'auth.startFailed.refresh': 'حدث خطأ أثناء تجهيز تسجيل دخولك. حدّث الصفحة وحاول مرة أخرى.',
    'auth.startFailed.generic': 'لم نتمكن من بدء تسجيل دخولك. يرجى المحاولة مرة أخرى بعد قليل.',
    'auth.signedInElsewhere':
      'هذه النافذة مسجّلة الدخول باسم {signer}، لكن هذا المتصفح يعرض الآن {shown} بعد تسجيل الدخول من نافذة أخرى. سجّل الدخول مرة أخرى لتتمكن من المتابعة هنا.',
    'auth.signedInElsewhere.signInAgain': 'سجّل الدخول مرة أخرى',
    'auth.signedInElsewhere.opening': 'جاري فتح تسجيل الدخول…',
    'auth.signedInWith': 'تم تسجيل الدخول عبر {provider}',
    'create.eyebrow': 'إنشاء دائرة',
    'create.stepCounter': 'الخطوة {current} من {total}',
    'create.step.invites.label': 'الدعوات',
    'create.step.invites.title': 'ادعُ الأعضاء إلى الدائرة',
    'create.step.invites.description':
      'شارك الرابط، وجهّز الدعوات بالبريد الإلكتروني، وأشرك من سيديرون الدائرة معك.',
    'create.circleNameLabel': 'اسم المجموعة',
    'create.circleNamePlaceholder': 'أدخل اسم دائرتك',
    'create.cancel': 'إلغاء',
    'create.nextInvite': 'التالي: دعوة الأعضاء',
    'create.backToDashboard': 'العودة إلى لوحة التحكم',
    'create.step.setup.label': 'الإعداد',
    'create.step.setup.title': 'أعدّ دائرتك',
    'create.step.setup.description':
      'اسم، ومبلغ، وعدد مرات الدفع. كل ما عدا ذلك يبدأ بإعداد مناسب يمكنك تغييره الآن أو لاحقاً.',
    'create.amountLabel': 'المساهمة لكل شخص',
    'create.amountHint': 'ما يدفعه كل عضو في كل مرة.',
    'create.currencyLabel': 'العملة',
    'create.coinLabel': 'يدفع الأعضاء بعملة',
    'create.coinFixed': 'لا يمكن تغيير العملة بعد إنشاء الدائرة.',
    'create.coinSuiUnavailable': 'عملة SUI غير متاحة الآن لأن سعرها لم يُحمَّل.',
    'create.frequencyLabel': 'كم مرة',
    'create.frequency.weekly': 'كل أسبوع',
    'create.frequency.biweekly': 'كل أسبوعين',
    'create.frequency.monthly': 'كل شهر',
    'create.frequency.quarterly': 'كل 3 أشهر',
    'create.frequencyBiweeklyRetired':
      'خيار «كل أسبوعين» لم يعد متاحاً، لذا أصبح النموذج المحفوظ لديك يقول «كل أسبوع». راجعه قبل إنشاء الدائرة.',
    'create.membersLabel': 'عدد الأشخاص',
    'create.membersHint': 'بمن فيهم أنت. بين {min} و{max}، ويمكنك تغيير العدد قبل أن تبدأ الدائرة.',
    'create.moreSettings': 'إعدادات أخرى',
    'create.lessSettings': 'إعدادات أقل',
    'create.submit': 'أنشئ الدائرة',
    'create.submitting': 'جاري إنشاء دائرتك…',
    'create.altMigrating': 'هل تنقل دائرة تعمل من قبل؟',
    'create.altMigratingOn':
      'جيد: أعدّها بالطريقة نفسها. بعد انضمام الجميع ستسجّل من استلم من قبل، وتواصل الدائرة من هناك.',
    'create.altMigratingOff': 'في الواقع، هذه دائرة جديدة',
    'create.altGoal': 'هل تدّخرون من أجل هدف واحد بدلاً من ذلك؟',
    'create.altBackToCircle': 'العودة إلى دائرة بالتناوب',
    'create.needsFundsTitle': 'لا يوجد في هذا الحساب SUI تجريبي بعد.',
    'create.needsFundsBody':
      'أنت على شبكة Sui Testnet. افتح صفحة العملات التجريبية، ثم عد إلى هذه النافذة واضغط «أنشئ الدائرة».',
    'create.openFaucet': 'افتح صفحة العملات التجريبية',
    'create.inviteOnlyTitle': 'Njangi متاح بالدعوة فقط حالياً.',
    'create.inviteOnlyCopy': 'انسخ عنواني',
    'create.inviteOnlyCopied': 'تم نسخ العنوان',
    'create.doneTitle': '{name} جاهزة.',
    'create.doneTitleNoName': 'دائرتك جاهزة.',
    'create.doneBody': 'شارك هذا الرابط مع مجموعتك. كل من يفتحه يمكنه أن يطلب الانضمام.',
    'create.copyInvite': 'انسخ رابط الدعوة',
    'create.copied': 'تم نسخ رابط الدعوة',
    'create.shareWhatsApp': 'شارك عبر WhatsApp',
    'create.openCircle': 'افتح دائرتك',
    'create.linkPending': 'جاري تجهيز رابط الدعوة…',
    'create.linkFailed': 'لم نتمكن من جلب رابط الدعوة بعد.',
    'create.linkRetry': 'حاول مرة أخرى',
    'create.whatsappText': 'انضم إلى دائرتي "{name}" على Njangi On-Chain: {link}',
    'create.moreInviteOptions': 'ادعُ بالبريد الإلكتروني أو الهاتف بدلاً من ذلك',
    'join.eyebrow': 'الانضمام إلى دائرة',
    'join.reviewTerms': 'لقد دُعيت إلى دائرة الادخار هذه. راجع المبالغ، ثم اطلب من المنظم أن يقبلك.',
    'join.members': '{current} من {max} أعضاء',
    'join.requestsOpen': 'الطلبات مفتوحة',
    'join.requestsPaused': 'الطلبات متوقفة مؤقتاً',
    'join.contribution': 'المساهمة',
    'join.securityDeposit': 'وديعة الضمان',
    'join.paysIn': 'الدفع بعملة {coin}',
    'join.requestToJoin': 'اطلب الانضمام إلى هذه الدائرة',
    'join.submitting': 'جاري إرسال طلبك…',
    'join.alreadyMember': 'أنت عضو من قبل',
    'join.signInToRequest': 'سجّل الدخول لتطلب الانضمام',
    'join.signInBody': 'استخدم حساباً لديك من قبل. ستعود مباشرة إلى هذه الدائرة.',
    'join.backToDashboard': 'العودة إلى لوحة التحكم',
    'join.backToHome': 'العودة إلى الصفحة الرئيسية',
    'contribute.backToDashboard': 'العودة إلى لوحة التحكم',
    'contribute.eyebrow': 'دائرتك',
    'contribute.title': 'المساهمة',
    'contribute.workspaceEyebrow': 'الدفع والاستلام',
    'contribute.headingWithCircle': 'ساهم في {circle}',
    'contribute.heading': 'ساهم في الدائرة',
    'contribute.blurb':
      'ادفع وديعة الضمان وحصصك من هنا، واعرف من دفع في هذه الجولة، واستلم الصندوق عندما يحين دورك.',
    'dashboard.eyebrow': 'صفحتك الرئيسية',
    'dashboard.welcome': 'مرحباً بعودتك{name}',
    'dashboard.welcomeFirst': 'مرحباً{name}',
    'dashboard.blurb': 'اعرف ما تحتاجه كل دائرة منك، وادفع حصتك، واستلم عندما يحين دورك.',
    'dashboard.refreshCircles': 'حدّث الدوائر',
    'dashboard.joinCircle': 'انضم إلى دائرة',
    'dashboard.newCircle': 'دائرة جديدة',
    'dashboard.emptyTitle': 'لا توجد دوائر بعد',
    'dashboard.emptyBody': 'ابدأ بإنشاء دائرة أو بالانضمام إلى دائرة عبر رابط دعوة.',
    'dashboard.emptyJoin': 'انضم إلى دائرة',
    'dashboard.emptyCreate': 'أنشئ دائرة',
    'dashboard.loadMore': 'حمّل دوائر أخرى',
    'dashboard.loadingMore': 'جاري تحميل الدوائر…',
    'dashboard.roleAdmin': 'المنظم',
    'dashboard.roleMember': 'عضو',
    'pricing.eyebrow': 'الأسعار',
    'pricing.breadcrumbHome': 'الرئيسية',
    'pricing.breadcrumbPricing': 'الأسعار',
    'pricing.free': 'مجانية',
    'pricing.premium': 'Premium',
    'pricing.comingSoon': 'تنطلق قريباً',
    'pricing.yourPlan': 'خطتك',
    'pricing.forOrganizers': 'للمنظمين',
    'pricing.perMonth': 'شهرياً',
    'pricing.ctaComingSoon': 'تنطلق قريباً',
    'pricing.ctaSignInToUpgrade': 'سجّل الدخول للترقية',
    'pricing.ctaManageSubscription': 'إدارة الاشتراك',
    'pricing.ctaOpeningPortal': 'جاري فتح البوابة…',
    'pricing.ctaUpgrade': 'الترقية إلى Premium',
    'pricing.ctaStartingCheckout': 'جاري بدء الدفع…',
    'pricing.ctaGoToDashboard': 'اذهب إلى لوحة التحكم',
    'pricing.ctaGetStarted': 'ابدأ مجاناً',
    'pricing.faqTitle': 'أسئلة شائعة',
    'pricing.free.feature.circles': 'عدد دوائر الادخار: {count}',
    'pricing.free.feature.members': 'حتى {count} أعضاء في كل دائرة',
    'pricing.premium.feature.members': 'حتى {count} عضواً في كل دائرة',
    'pricing.premium.feature.circles': 'أدِر حتى {count} دوائر في الوقت نفسه',
    'pricing.premium.feature.whatsapp': 'أخبار الدائرة على WhatsApp، تُرسل إلى الرقم الذي تربطه',
    'pricing.premium.feature.everything': 'كل ما في الخطة المجانية',
    'billing.notNow': 'ليس الآن',
    'billing.seePlans': 'اعرض الخطط',
    'billing.generic.title': 'هذه ميزة من ميزات Premium',
    'billing.generic.body': 'انتقل إلى Premium لتفعيلها في دوائرك.',
    'billing.whatsappSuite.title': 'أخبار WhatsApp ميزة من ميزات Premium',
    'billing.maxMembers.title': 'الدوائر الأكبر ميزة من ميزات Premium',
    'billing.maxCircles.title': 'الدوائر الإضافية ميزة من ميزات Premium',
    'billing.smartGoals.title': 'الأهداف الذكية ميزة من ميزات Premium',
    'billing.analytics.title': 'التحليلات ميزة من ميزات Premium',
    'drift.previousLabel': 'حسابك السابق',
    'drift.currentLabel': 'الحساب الذي أنت فيه الآن',
    'drift.languageLabel': 'اللغة',
    'contractGate.whatChanged': 'ما الذي تغيّر',
    'contractGate.addressLabel': 'عنوان العقد',
    'contractGate.check': 'تحقق من العقد بنفسك',
    'contractGate.languageLabel': 'اللغة',
    'contractGate.stopDismissDev': 'إغلاق (لنسخ الاختبار فقط)',
    'record.eyebrow': 'سجل دائرة الادخار',
    'record.title': 'سجل المشاركة',
    'record.generated': 'أُنشئ في {date} · {network}',
    'record.sharedNote': 'شاركه معك صاحب هذا السجل.',
    'record.summary.circlesJoined': 'الدوائر التي انضممت إليها',
    'record.summary.payoutsReceived': 'المستحقات المستلمة',
    'record.summary.completedRounds': 'الجولات المكتملة',
    'record.summary.memberSince': 'عضو منذ',
    'record.circles.heading': 'الدوائر',
    'record.circles.empty': 'لا توجد دوائر بعد. عندما تنضم إلى دائرة، يبدأ سجلك بالظهور هنا.',
    'record.circle.untitled': 'دائرة بلا اسم',
    'record.circle.joined': 'انضم في {date}',
    'record.circle.completedRounds': 'الجولات المكتملة',
    'record.circle.members': 'الأعضاء',
    'record.circle.yourTurn': 'دورك',
    'record.circle.turnNotSet': 'لم يُحدَّد',
    'record.circle.payout': 'المستحقات',
    'record.circle.payoutReceived': 'تم الاستلام (الجولة {round})',
    'record.circle.payoutNotYet': 'لم يحن الدور بعد',
    'record.circle.onTime': 'في الموعد',
    'record.circle.onTimeValue': '{onTime} من أصل {recorded} مسجّلة',
    'record.verify.title': 'كيف تتحقق من ذلك.',
    'record.page.loading': 'جاري قراءة سجلك…',
    'record.page.retry': 'حاول مرة أخرى',
    'record.page.signedOutTitle': 'سجلك',
    'record.page.signedOutBody': 'سجّل الدخول لترى سجل دائرة الادخار الخاص بك.',
    'record.page.signedOutCta': 'اذهب إلى تسجيل الدخول',
    'record.share.heading': 'المشاركة أو الحفظ',
    'record.share.lasts': 'مدة صلاحية الرابط',
    'record.share.days': '{n} يوماً',
    'record.share.create': 'أنشئ رابطاً',
    'record.share.print': 'طباعة',
    'record.share.download': 'تنزيل',
    'record.share.until': 'حتى {date}',
    'record.share.revoke': 'إيقاف',
    'record.share.created': 'تم إنشاء الرابط',
    'record.share.createdCopied': 'تم إنشاء الرابط ونسخه',
    'record.share.createFailed': 'تعذّر إنشاء الرابط. يرجى المحاولة مرة أخرى.',
    'record.share.revoked': 'تم إيقاف الرابط',
    'record.share.revokeFailed': 'تعذّر إيقاف هذا الرابط.',
    'record.badges.heading': 'حقائق من تاريخك',
    'record.badges.foundingCircle.title': 'الدائرة المؤسِّسة',
    'record.badges.foundingCircle.body': 'لقد بدأت {circle}، وأكملت جولتها الكاملة الأولى في {date}.',
    'record.stories.heading': 'قصصك',
    'record.stories.withdraw': 'سحب',
    'record.stories.withdrawn': 'تم سحب القصة.',
    'record.stories.withdrawFailed': 'تعذّر سحب هذه القصة.',
    'record.stories.status.pending': 'بانتظار المراجعة',
    'record.stories.status.approved': 'تمت الموافقة',
    'record.stories.status.used': 'مستخدمة',
    'record.stories.status.withdrawn': 'مسحوبة',
    'record.shared.missingTitle': 'هذا الرابط غير متاح',
    'record.shared.missingBody': 'ربما انتهت صلاحيته أو أوقفه الشخص الذي شاركه. اطلب منه رابطاً جديداً.',
    'record.shared.loadFailed': 'لم نتمكن من تحميل هذا السجل الآن. يرجى المحاولة مرة أخرى بعد قليل.',
    'record.dashboard.title': 'سجلك',
    'record.dashboard.blurb': 'تاريخ دوائرك: اعرضه أو اطبعه أو شاركه',
    'safety.summary.eyebrow': 'الأمان',
    'safety.summary.show': 'ماذا يحدث إذا حدثت مشكلة',
    'safety.summary.hide': 'إخفاء التفاصيل',
    'safety.summary.checking': 'جاري التحقق من إعدادات الأمان لهذه الدائرة…',
    'safety.summary.unread':
      'لم نتمكن من التحقق من إعدادات الأمان لهذه الدائرة، لذا لا يمكننا معرفة ما إذا كان هناك ما يحتاج إليك.',
    'safety.summary.retry': 'حاول مرة أخرى',
  },
  fa: {
    // Escrow panel — Persian / Farsi (فارسی). RTL.
    'escrow.sectionTitle': 'صندوق این دور',
    'escrow.header.withCircle': '{circle} · دور {round}',
    'escrow.header.noCircle': 'دور {round}',
    'escrow.headerBlurb':
      'هر عضو سهم یکسانی به صندوق پرداخت می‌کند. وقتی صندوق پر شد، نفر بعدی در لیست چرخش مبلغ را دریافت می‌کند.',
    'escrow.refresh': 'به‌روزرسانی وضعیت',
    'escrow.refreshing': 'در حال بررسی…',
    'escrow.signInHint':
      'لطفاً برای پرداخت سهم یا دریافت مبلغ دوباره وارد شوید. نشست کیف‌پول باید فعال باشد تا گوشی شما تراکنش را امضا کند — چیزی به سرور ما ارسال نمی‌شود.',
    'escrow.loading': 'در حال جست‌وجوی صندوق این دور روی بلاک‌چین…',
    'escrow.loadFailed':
      "We couldn't reach the network to check this round. It may already be open — retry in a moment.",
    'escrow.notOpen':
      'این دور هنوز باز نشده است. به‌محض اینکه مدیر حلقه آن را باز کند، اعضا می‌توانند سهم خود را پرداخت کنند و نفر اول لیست برای دریافت آماده است.',
    'escrow.openRound': 'این دور را باز کن',
    'escrow.openingRound': 'در حال باز کردن دور…',
    'escrow.onlyAdminOpens': 'تنها مدیر حلقه می‌تواند دور را باز کند.',
    'escrow.yourShare': 'سهم شما در این دور',
    'escrow.whoseTurn': 'نوبت چه کسی است',
    'escrow.yourTurn': 'نوبت شماست — مبلغ شما آماده است.',
    'escrow.paymentsReceived': 'پرداخت‌های دریافت‌شده',
    'escrow.progressLabel': '{paid} از {required} عضو در این دور سهم خود را پرداخت کرده‌اند',
    'escrow.alreadyPaid': '✓ شما سهم خود را در این دور پرداخت کرده‌اید. در انتظار سایر اعضا.',
    'escrow.prompt.payYourShare': 'سهم خود را پرداخت کنید تا صندوق یک قدم به پر شدن نزدیک شود.',
    'escrow.action.payShare': 'سهم من را پرداخت کن — {amount}',
    'escrow.action.paying': 'در حال پرداخت…',
    'escrow.prompt.collectPayout':
      'همه پرداخت کرده‌اند. نوبت شماست — روی دکمه زیر بزنید تا صندوق مستقیم به کیف‌پول شما منتقل شود.',
    'escrow.action.collect': 'مبلغ خود را دریافت کن',
    'escrow.action.collecting': 'در حال دریافت…',
    'escrow.prompt.someoneElseCollects':
      'صندوق پر است. {recipient} اکنون می‌تواند مبلغ خود را دریافت کند.',
    'escrow.completed.openNextRound':
      '✓ دور {round} به پایان رسید. {recipient} مبلغ را دریافت کرده است. مدیر می‌تواند هر زمان که همه آماده بودند دور بعدی را باز کند.',
    'escrow.completed.resumeCycle':
      '✓ دور {round} به پایان رسید. {recipient} مبلغ را دریافت کرده است و آخرین عضو این چرخش بود، پس اکنون همه اعضای آن یک بار مبلغ خود را گرفته‌اند. در گام بعد، مدیر باید چرخه را از سر بگیرد تا چرخش بعدی آغاز شود و سپس نخستین دور آن را باز کند. سپرده‌های تضمینی که پیش‌تر گذاشته شده‌اند سر جای خود می‌مانند، بنابراین لازم نیست کسی دوباره سپرده بگذارد.',
    'escrow.completed.advanceRotation':
      '✓ دور {round} به پایان رسید. {recipient} مبلغ را دریافت کرده است، اما حلقه هنوز به عضو بعدی نرفته است. مدیر باید پیش از باز شدن دور بعدی، چرخش را جلو ببرد.',
    'escrow.completed.unknown':
      '✓ دور {round} به پایان رسید. {recipient} مبلغ را دریافت کرده است. نتوانستیم گام بعدی این حلقه را مشخص کنیم، بنابراین هنوز گامی نمایش داده نمی‌شود.',
    'toast.roundOpened': 'دور باز شد — اعضا اکنون می‌توانند سهم خود را پرداخت کنند.',
    'toast.sharePaid': 'ممنون! سهم شما در صندوق است.',
    'toast.payoutSent': 'مبلغ شما به‌سوی کیف‌پول‌تان در راه است.',
    'toast.signInAgain': 'لطفاً برای ادامه دوباره وارد شوید.',
    'toast.genericError': 'مشکلی پیش آمد: {error}',
    'alerts.yourShareDue.title': 'یک سهم برای پرداخت دارید',
    'alerts.yourShareDue.body':
      'حلقه {circle} منتظر سهم شماست — {amount}. برای پرداخت به صندوق بزنید.',
    'alerts.yourTurn.title': 'نوبت شما برای دریافت است',
    'alerts.yourTurn.body':
      'همه اعضای {circle} پرداخت کرده‌اند. مبلغ {amount} شما آماده است — برای ارسال به کیف‌پول بزنید.',
    'alerts.adminOpenRound.title': 'برای شروع دور بعدی آماده‌اید؟',
    'alerts.adminOpenRound.body':
      'دور قبلی به پایان رسید. دور {round} را در {circle} باز کنید تا اعضا شروع به پرداخت کنند.',
    'alerts.adminOpenRound.bodyNextRound':
      'دور قبلی به پایان رسید. دور بعدی را در {circle} باز کنید تا اعضا شروع به پرداخت کنند.',
  },
};

// Start at the SSR default so the first CLIENT render matches the server HTML
// (no hydration mismatch). The persisted/browser locale is applied AFTER mount
// via hydrateLocale() — see LocaleDirSync.
let currentLocale: Locale = 'en';
const listeners = new Set<(locale: Locale) => void>();

function detectLocale(): Locale {
  if (typeof window === 'undefined') return 'en';
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored && SUPPORTED_LOCALES.includes(stored as Locale)) {
      return stored as Locale;
    }
    const browserLang = window.navigator.language?.slice(0, 2).toLowerCase();
    if (browserLang && SUPPORTED_LOCALES.includes(browserLang as Locale)) {
      return browserLang as Locale;
    }
  } catch {
    /* ignore storage / navigator failures */
  }
  return 'en';
}

export function getLocale(): Locale {
  return currentLocale;
}

/**
 * Apply the persisted / browser locale on the CLIENT, after hydration. Kept out
 * of module init so SSR and the first client render both use 'en' (matching the
 * server HTML); call this once from a mount effect to switch to the real locale.
 */
export function hydrateLocale(): void {
  if (typeof window === 'undefined') return;
  const detected = detectLocale();
  if (detected !== currentLocale) setLocale(detected);
}

export function setLocale(locale: Locale): void {
  if (!SUPPORTED_LOCALES.includes(locale)) return;
  currentLocale = locale;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      /* ignore */
    }
  }
  listeners.forEach((listener) => listener(locale));
}

export function onLocaleChange(listener: (locale: Locale) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function t(key: string, vars?: Record<string, string | number>): string {
  return tIn(currentLocale, key, vars);
}

/** t() in a given locale, whatever the reader's (e.g. the English invite email). */
export function tIn(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  const dict = DICTIONARIES[locale] ?? DICTIONARIES.en;
  const raw = dict[key] ?? DICTIONARIES.en[key] ?? key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, name) => {
    const value = vars[name];
    return value === undefined || value === null ? `{${name}}` : String(value);
  });
}

/**
 * The locale `key`'s sentence comes out in for `locale`: that locale when it
 * carries the key, else English (t's fallback). Numbers and dates placed in
 * the sentence are formatted for it.
 */
export function textLocaleFor(key: string, locale: Locale): Locale {
  return key in (DICTIONARIES[locale] ?? {}) ? locale : 'en';
}

export const SUPPORTED_LOCALE_OPTIONS: Array<{ code: Locale; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'fr', label: 'Français' },
  { code: 'pcm', label: 'Pidgin' },
  { code: 'sw', label: 'Kiswahili' },
  { code: 'am', label: 'አማርኛ' },
  { code: 'ar', label: 'العربية' },
  { code: 'fa', label: 'فارسی' },
];
