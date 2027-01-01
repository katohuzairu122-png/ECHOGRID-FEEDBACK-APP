// Offline Batch 2 review only. This module is not imported by the application.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { DOT_OWNED } from '../localization-drafts/batch-2-claude/scope.mjs';
import { validateAll as validateIndependentDrafts } from '../localization-drafts/batch-2-claude/validate.mjs';
import {
  BATCH_2_DRAFT_LOCALES, LOCALE_REGISTRY,
} from '../../../packages/shared-types/src/locale-registry.ts';

const sourceRoot = new URL('../messages/en/', import.meta.url);
const draftRoot = new URL('../localization-drafts/batch-2-entry/', import.meta.url);
const independentRoot = new URL('../localization-drafts/batch-2-claude/', import.meta.url);
const json = (url) => JSON.parse(readFileSync(url, 'utf8'));
const scripts = {
  Arab: /\p{Script=Arabic}/u,
  Beng: /\p{Script=Bengali}/u,
  Cyrl: /\p{Script=Cyrillic}/u,
  Deva: /\p{Script=Devanagari}/u,
  Hans: /\p{Script=Han}/u,
  Latn: /\p{Script=Latin}/u,
};
const plainText = /^[^{}<>\p{Bidi_Control}\uFFFD]+$/u;
const brand = 'Tentaship';
const customer = 'loyalty.customer';
const community = `${customer}.community`;
const staffServe = 'loyalty.staff.serve';
const deviceReferences = new Map([
  ['loyalty.redemptionSchedule.timeZone', ['Asia/Kuwait']],
  ['loyalty.redemptionSchedule.monthDay', ['−1']],
  ['dashboard.overview.scanCustomer', ['QR']],
  ...['businessSettingsDescription', 'settings.smsLabel', 'settings.smsAriaLabel', 'settings.smsDescription',
    'settings.maxSmsPerDayLabel', 'settings.maxSmsPerDayHint'].map((key) => [`notifications.staff.${key}`, ['SMS']]),
  ['businessCommunity.insights.period', ['UTC']],
  ['businessCommunity.posts.composer.link', ['https']],
  ['businessCommunity.posts.screening.reasons.link_invalid', ['https']],
  ...['composer.imageHelp', 'errors.image'].map((key) => [
    `businessCommunity.posts.${key}`, ['PNG', 'JPEG', 'WebP', 'px', 'MB'],
  ]),
  ['loyalty.loyaltyAnalytics.periodNote', ['UTC']],
  ['loyalty.loyaltyAnalytics.engagementHelp', ['QR']],
  ['loyalty.loyaltyAnalytics.qrScans', ['QR']],
  ['loyalty.kioskTerminals.subtitle', ['QR']],
  ['loyalty.kioskOperational.scanPrompt', ['QR']],
  ['loyalty.rfmSegments.subtitle', ['QR']],
  [`${community}.social.compose.imageHelp`, ['JPEG', 'PNG', 'WebP', 'MB']],
  ['cashier.dashboard.steps.android', ['Android', 'Chrome']],
  ['cashier.dashboard.steps.ios', ['iPhone', 'iPad', 'Safari']],
  ['cashier.dashboard.steps.desktop', ['Chrome', 'Edge']],
  [`${customer}.scanBusiness.insecure`, ['HTTPS']],
  [`${customer}.scanBusiness.imageInvalid`, ['MB']],
  [`${customer}.scanBusiness.scannerInputHint`, ['USB', 'Bluetooth', 'Enter']],
]);
const cashierRoleNameCopy = new Set([
  'cashier.dashboard.accounts.errors.CASHIER_ROLE_NAME_CONFLICT',
  'cashier.dashboard.accounts.errors.CASHIER_ROLE_ALTERED',
]);
// Approved feature names and channel labels are invariant, not untranslated interface copy.
const invariantBrandCopy = new Map([
  ['notifications.channels.sms', 'SMS'],
  ['b2b.engagement.whatsapp', 'WhatsApp'],
  ['loyalty.automationBuilder.channels.whatsapp', 'WhatsApp'],
  ['loyalty.automationBuilder.channels.sms', 'SMS'],
  ['loyalty.communicationsCentre.channel.sms', 'SMS'],
  ['loyalty.communicationsCentre.channel.whatsapp', 'WhatsApp'],
  ['b2b.dashboard.title', 'Tentaship Business Network'],
  ['b2b.nav.header', 'B2B'],
  [`${community}.eyebrow`, 'Tentaship Community'],
  [`${community}.feed.eyebrow`, 'Tentaship Community'],
  [`${community}.feed.official`, 'Tentaship'],
]);
// GCLAP-01E: the approved feature names are product names and stay identical in every language.
const invariantSymbols = new Map([[`${staffServe}.counter.international`, '+'], ['loyalty.surveyFormats.respond.charCount', '{count} / {max}'],
  ['loyalty.customer.notificationCategories.labels.shuffle', 'Tentaship Shuffle'], ['loyalty.customer.notificationCategories.labels.drops', 'Tentaship Drops'], ['loyalty.customer.notificationCategories.labels.badges', 'Tentaship Badges']]);
const displayNameCharacterCopy = new Set([
  `${customer}.profile.displayNameHint`,
  `${customer}.profile.errors.invalid_name`,
]);
const displayNameCharacters = ". ' - _";
const numericCopy = new Set([
  'b2b.enrollmentQueue.description',
  'analytics.page.trendDescription', 'analytics.searchFilters.range7', 'analytics.searchFilters.range30',
  'analytics.searchFilters.range90', 'dashboard.overview.period', 'dashboard.overview.classifiedOnly',
  'dashboard.overview.upToFive', 'dashboard.overview.priorityHint',
  'businessCommunity.posts.composer.imageHelp',
  'businessCommunity.posts.errors.image',
  'loyalty.integrationsCentre.recentFailures',
  'loyalty.purchases.form.reasonHint',
  'loyalty.purchases.errors.REASON_REQUIRED',
  'loyalty.rfmSegments.form.monetaryBounds',
  'loyalty.rfmSegments.form.rulesHelp',
  'feedback.staff.ratingOutOf',
  ...['pointsPerCheckinHint', 'checkinDistinct', 'stampThresholdHint', 'requiredPeriodsHint', 'graceHint',
    'bonusValueHint', 'missionDaysHint']
    .map((key) => `loyalty.programmes.form.${key}`),
  ...['LP-01', 'LP-02', 'LP-03', 'LP-04', 'LP-07'].map((id) => `loyalty.programmes.types.${id}.example`),
  'loyalty.staff.tiers.emptyDescription',
  `${customer}.accountDeletion.explanation`,
  `${community}.social.compose.imageHelp`,
  `${customer}.scanBusiness.imageInvalid`,
  `${customer}.profile.bioHint`,
  'cashier.dashboard.invitations.hoursHint',
  'cashier.dashboard.accounts.reauth.hint',
  'cashier.dashboard.accounts.reauth.confirmed',
  'cashier.dashboard.accounts.create.usernameHint',
  'cashier.dashboard.accounts.create.passwordHint',
  'cashier.dashboard.accounts.create.passwordNeeds',
  'cashier.dashboard.accounts.errors.CASHIER_USERNAME_INVALID',
  'cashier.dashboard.accounts.errors.CASHIER_PASSWORD_INVALID',
  `${staffServe}.scanFieldHint`, `${staffServe}.errors.phoneCountryCode`,
  'cashier.login.deviceLabelHint',
  'auth.signup.passwordHint', 'auth.resetPassword.passwordHint', 'auth.forgotPassword.submittedBody',
  `${customer}.settings.errors.invalid_name`, `${customer}.settings.upgradeSent`,
  `${customer}.emailAuth.sentDescription`, `${customer}.login.phoneHint`,
  `${customer}.phoneVerify.phoneHint`, `${customer}.phoneVerify.codeDescription`,
  `${customer}.phoneVerify.errors.invalid_phone`,
]);
const programme = `${customer}.businessDashboard.programme`;
const structuredCopy = new Map([
  ['b2b.networkStatus.unreadCount', ['count']],
  ['b2b.networkStatus.readUnavailableSections', ['sections']],
  ['b2b.termsConsole.activeVersion', ['version']],
  ['b2b.termsConsole.confirmActivation', ['version']],
  ['b2b.termsConsole.confirmActivationSupersedes', ['version', 'previous']],
  ['loyalty.richEditor.logoAlt', ['name']],
  ['loyalty.surveyFormats.editor.questionN', ['n']],
  ['loyalty.surveyFormats.editor.optionN', ['n']],
  ['loyalty.surveyFormats.editor.reactionLabel', ['n']],
  ['loyalty.surveyFormats.issue.questionRef', ['n']],
  ['loyalty.surveyFormats.respond.charCount', ['count', 'max']],
  ['loyalty.surveyFormats.respond.scalePoint', ['value', 'max']],
  ['loyalty.surveyFormats.respond.rankTop', ['label']],
  ['loyalty.surveyFormats.respond.rankBottom', ['label']],
  ['loyalty.surveyFormats.respond.rankTopN', ['count']],
  ['loyalty.surveyFormats.respond.rankPosition', ['position', 'total']],
  ['loyalty.surveyFormats.respond.moveUp', ['option']],
  ['loyalty.surveyFormats.respond.moveDown', ['option']],
  ['loyalty.surveyFormats.respond.selectedOfMax', ['count', 'max']],
  ['loyalty.surveyFormats.respond.selectedCount', ['count']],
  ['loyalty.surveyFormats.respond.selectAtLeast', ['min']],
  ['loyalty.surveyFormats.summary.multiNote', ['count']],
  ['loyalty.surveyFormats.summary.choiceNote', ['count']],
  ['loyalty.surveyFormats.summary.unlisted', ['count']],
  ['loyalty.surveyFormats.summary.showingLatest', ['shown', 'total']],
  ['loyalty.surveyFormats.summary.positionN', ['n']],
  ['loyalty.surveyFormats.summary.rankMethod', ['count', 'top']],
  ['loyalty.staff.serve.kioskCheckins.points', ['points']],
  ['loyalty.staff.serve.kioskCheckins.rewards', ['count']],
  ['loyalty.customer.offers.product.promo', ['amount']],
  ['loyalty.customer.offers.product.regular', ['amount']],
  ['loyalty.customer.offers.product.limit', ['count']],
  ['loyalty.staff.serve.productPromos.price', ['promo', 'regular']],
  ['loyalty.staff.serve.productPromos.remaining', ['count']],
  ['loyalty.staff.serve.productPromos.done', ['discount', 'payable']],
  ['loyalty.staff.serve.tickets.reward', ['amount']],
  ['loyalty.staff.serve.tickets.minPurchase', ['amount']],
  ['loyalty.staff.serve.tickets.applied', ['discount', 'payable']],
  ['loyalty.customer.offers.reward', ['amount']],
  ['loyalty.customer.offers.window', ['from', 'to']],
  ...['referral', 'survey', 'purchase', 'community'].map((k) => [`loyalty.customer.offers.rule.${k}`, ['count']]),
  ['loyalty.guidance.stepOf', ['current', 'total']],
  ['loyalty.guidance.business.steps.programme.body', ['currency']],
  ['loyalty.guidance.business.steps.rewards.count', ['count']],
  ['loyalty.guidance.customer.steps.find.scanToJoin', ['name']],
  ['loyalty.richEditor.profileLink', ['name']],
  ['loyalty.redemptionSchedule.windowNumber', ['number']],
  ['loyalty.redemptionSchedule.window', ['from', 'until', 'zone']],
  ['businessCommunity.moderation.appeal.available', ['date']],
  ['analytics.page.searchFeedback', 'forwardArrow'],
  ...['backToOverview', 'newer'].map((key) => [`analytics.search.${key}`, 'backArrow']),
  ['analytics.search.older', 'forwardArrow'],
  ...['positive', 'neutral', 'negative'].map((key) => [`analytics.summariesList.${key}`, ['count']]),
  ...['starSingular', 'starPlural'].map((key) => [`analytics.searchFilters.${key}`, ['n']]),
  ['analytics.summariesList.feedbackCount', 'countPlural'],
  ['dashboard.overview.points', 'countPlural'],
  ['dashboard.overview.visits', 'countPlural'],
  ['dashboard.overview.sentimentSummary', 'dashboardSentiment'],
  ['dashboard.overview.unfinished.draftCount', ['count']],
  ['dashboard.overview.unfinished.lastEdited', ['date']],
  ['notifications.preferences.channelAriaLabel', ['channel', 'event']],
  ['notifications.staff.welcomeGift.given', ['points']],
  ['businessCommunity.participation.suppressed', ['min']],
  ['businessCommunity.insights.suppressed', ['min']],
  ['businessCommunity.insights.range', ['days']],
  ['businessCommunity.insights.period', ['from', 'to']],
  ['businessCommunity.posts.rejectedBecause', ['reason']],
  ['businessCommunity.posts.composer.bodyHelp', ['max']],
  ['businessCommunity.posts.screening.progress', ['passed', 'total']],
  ['businessCommunity.posts.screening.verdict.correction_required', ['count']],
  ['businessCommunity.posts.screening.reasons.body_too_long', ['max']],
  ['loyalty.loyaltyAnalytics.excludedLine', ['refunded', 'reversed']],
  ['loyalty.loyaltyAnalytics.cell', 'analyticsCell'],
  ['loyalty.kioskTerminals.registeredOn', ['date']],
  ['loyalty.kioskTerminals.revokedOn', ['date']],
  ['loyalty.kioskOperational.pairHelp', 'kioskPath'],
  ['loyalty.integrationsCentre.controls.testFailed', ['reason']],
  ['loyalty.purchases.impact.points', 'purchaseTakeBack'],
  ['loyalty.purchases.impact.shortfall', 'purchaseImpactShortfall'],
  ['loyalty.purchases.result.points', 'purchaseTakenBack'],
  ['loyalty.purchases.result.shortfall', 'purchaseResultShortfall'],
  ['loyalty.purchases.impact.revoked', ['reward']],
  ['loyalty.purchases.impact.alreadyUsed', ['reward']],
  ['loyalty.purchases.reversedRecord.when', ['date']],
  ...['asOf', 'created', 'activated', 'archivedOn'].map((key) => [`loyalty.rfmSegments.${key}`, ['date']]),
  ['loyalty.rfmSegments.members', ['segment']],
  ...['days', 'version', 'form.ruleSegment', 'form.firstPurchase',
    ...['Recency', 'Frequency', 'Monetary'].flatMap((dimension) => ['Min', 'Max'].map((bound) => `form.range.${dimension}${bound}`)),
  ].map((key) => [`loyalty.rfmSegments.${key}`, ['n']]),
  ['feedback.submit.thankYouDescription', 'branchName'],
  ['feedback.branchQr.survey', 'name'],
  ['feedback.formWorkspace.assign', 'name'],
  ['auth.signup.verificationExpiry', 'minutes'],
  ['auth.teamAccess.description', 'name'],
  ['auth.teamAccess.inviteHint', 'days'],
  ['auth.teamAccess.expires', 'date'],
  ['feedback.staff.newer', 'backArrow'],
  ['feedback.staff.older', 'forwardArrow'],
  ['feedback.staff.showingCount', 'countPlural'],
  ['feedback.staff.ratingOutOf', ['rating']],
  ['feedback.staff.selectRowAriaLabel', ['rating', 'date']],
  ['feedback.staff.selectedCount', 'count'],
  ['feedback.formBuilder.questionNumber', ['number']],
  ['feedback.formBuilder.remove', ['number']],
  ['loyalty.cardDesigner.contrast', ['text', 'accent']],
  ['loyalty.cardDesigner.starters.use', ['style']],
  ['loyalty.cardDesigner.previewCount', ['stamps', 'threshold']],
  ['loyalty.cardDesigner.assets.option', ['kind', 'width', 'height']],
  ['loyalty.automationBuilder.stepCount', ['count', 'max']],
  ['loyalty.automationBuilder.stepNumber', ['n']],
  ['loyalty.communicationsCentre.controls.sendAt', ['timezone']],
  ['loyalty.communicationsCentre.composer.characters', ['n']],
  ['loyalty.communicationsCentre.composer.sampled', ['n']],
  ['loyalty.communicationsCentre.composer.smsSegments', 'smsNPlural'],
  ['loyalty.communicationsCentre.composer.audienceSize', 'audienceNPlural'],
  ['loyalty.communicationsCentre.composer.eligible', 'nPlural'],
  ['loyalty.communicationsCentre.controls.runResult', ['sent', 'blocked', 'failed']],
  ['loyalty.programmes.activation.replaces', 'name'],
  ['loyalty.starter.rewardCost', ['currency']],
  ['loyalty.starter.spendLine', ['amount']],
  ['loyalty.starter.costLine', ['cost', 'share']],
  ['loyalty.starter.previewReward', ['name', 'points']],
  ['loyalty.starter.identity.card.points', ['count']],
  ['loyalty.starter.identity.card.remaining', ['count']],
  ['loyalty.programmes.preview.points', 'countPlural'],
  ['loyalty.programmes.history.versions', 'retainedVersions'],
  ...['threshold', 'milestoneReward', 'windowDays'].map((key) => [`loyalty.programmes.form.${key}`, ['n']]),
  ...['pointsPerUnit', 'minimumAmount', 'metricSpend', 'currencyNote', 'objectiveSpend'].map((key) => [`loyalty.programmes.form.${key}`, 'currency']),
  ...['lp01', 'lp04_purchases', 'lp04_visits', 'lp04_spend', 'lp05_day', 'lp05_week']
    .map((id) => [`loyalty.programmes.preview.lines.${id}`, ['n']]),
  ['loyalty.programmes.preview.lines.lp06', ['start', 'end', 'days']],
  ['loyalty.programmes.preview.lines.lp07', ['name', 'target', 'days']],
  ['b2b.dashboard.termsHeading', ['version']],
  [`${customer}.accountDeletion.pendingDescription`, 'date'],
  ...['checkin', 'rewardCard'].map((key) => [`${customer}.${key}.points`, 'points']),
  [`${customer}.checkin.welcome`, 'branchName'],
  [`${customer}.checkin.subtitle`, 'businessName'],
  [`${customer}.checkin.viewRewards`, 'forwardArrow'],
  ...['new_follower', 'post_like', 'post_comment', 'comment_reply'].map((key) => [`${community}.social.notifications.kinds.${key}`, 'name']),
  [`${community}.social.notifications.kinds.moderation_outcome`, 'moderationOutcome'],
  ...['showLabel', 'hideLabel'].map((key) => [`${community}.social.journeys.${key}`, 'name']),
  [`${community}.social.post.comments`, 'countPlural'],
  ...['blockLabel', 'imageAlt'].map((key) => [`${community}.social.post.${key}`, 'name']),
  [`${community}.social.post.sharedBy`, ['name', 'author']],
  ...['followLabel', 'unfollowLabel', 'blockLabel'].map((key) => [`${community}.social.people.${key}`, 'name']),
  [`${community}.feed.publishedOn`, 'date'],
  ...['followLabel', 'unfollowLabel'].map((key) => [`${community}.feed.${key}`, 'name']),
  [`${community}.activity.at`, 'name'],
  [`${community}.activity.pointsLabel`, 'points'],
  [`${community}.activity.showing`, 'countPlural'],
  [`${community}.selfService.termsVersion`, ['version', 'date']],
  ...['joined', 'restored'].map((key) => [`${community}.selfService.${key}`, 'count']),
  [`${community}.points.accountStatus`, 'status'],
  ...['activeOn', 'leftOn', 'suspendedOn'].map((key) => [`${community}.membership.${key}`, 'date']),
  [`${customer}.accountHub.lastUsed`, 'date'],
  [`${community}.membership.policyVersion`, ['version']],
  [`${programme}.offpeak.multiplier`, 'multiplier'],
  [`${programme}.offpeak.bonus`, 'signedPoints'],
  [`${programme}.offpeak.until`, 'date'],
  [`${programme}.earned.expires`, 'date'],
  ...['day', 'week'].map((unit) => [`${programme}.streak.progress.${unit}`, ['streak', 'required']]),
  ...['day', 'week'].map((unit) => [`${programme}.streak.grace.${unit}`, 'count']),
  [`${programme}.streak.reward`, 'reward'],
  ...['purchases', 'visits'].map((unit) => [`${programme}.missions.objective.${unit}`, ['current', 'target']]),
  [`${programme}.missions.objective.spend`, ['current', 'target', 'currency']],
  [`${programme}.missions.reward`, 'reward'],
  [`${programme}.missions.ends`, 'date'],
  [`${programme}.missions.count`, ['completed', 'total']],
  ...['purchases', 'visits'].map((unit) => [`${programme}.milestones.current.${unit}`, ['value']]),
  ...['purchases', 'visits'].map((unit) => [`${programme}.milestones.step.${unit}`, ['value', 'reward']]),
  [`${programme}.milestones.current.spend`, ['value', 'currency']],
  [`${programme}.milestones.step.spend`, ['value', 'currency', 'reward']],
  [`${programme}.milestones.count`, ['earned', 'total']],
  [`${programme}.milestones.next`, 'reward'],
  [`${programme}.stamps.count`, ['stamps', 'threshold']],
  [`${programme}.stamps.reward`, 'reward'],
  [`${programme}.stamps.expires`, 'date'],
  [`${programme}.stamps.completed`, 'count'],
  [`${programme}.points.count`, ['points', 'target']],
  [`${programme}.points.reward`, 'reward'],
  [`${programme}.points.rewardAll`, 'reward'],
  [`${programme}.points.figure`, 'points'],
  [`${customer}.businessDashboard.points`, 'points'],
  [`${customer}.businessDashboard.progressToNextTier`, ['remaining', 'tierName']],
  [`${customer}.businessDashboard.membership.leavePrompt`, 'business'],
  ...['count', 'visits', 'newMessages'].map((key) => [`${customer}.wallet.${key}`, 'countPlural']),
  [`${customer}.wallet.points`, ['points, number']],
  [`${customer}.wallet.openBusiness`, 'name'],
  [`${customer}.wallet.lastVisit`, 'date'],
  [`${customer}.qrActivity.points`, 'signedPoints'],
  ...['frozenProgress', 'starts', 'expires', 'earned', 'issued', 'redeemed']
    .map((key) => [`${customer}.rewardWallet.${key}`, 'date']),
  ...['pointsBalance', 'couponCount', 'couponCountShown', 'pointsUsed']
    .map((key) => [`${customer}.rewardWallet.${key}`, ['count, number']]),
  [`${customer}.rewardWallet.offerCost`, ['cost, number']],
  [`${customer}.rewardWallet.tierNext`, ['count, number', 'name']],
  [`${customer}.rewardWallet.tier`, 'name'],
  [`${customer}.rewardWallet.nextReward`, 'reward'],
  [`${customer}.rewardWallet.progressCount`, ['current', 'target', 'remaining']],
  [`${customer}.profile.signedInWith`, 'login'],
  [`${customer}.profile.currentAvatar`, 'avatar'],
  [`${customer}.profile.completenessProgress`, ['done', 'total']],
  ['cashier.dashboard.accounts.create.worksAt', 'branch'],
  ['cashier.dashboard.accounts.actions.changePasswordTitle', 'name'],
  ['cashier.dashboard.accounts.actions.changePasswordDone', 'name'],
  [`${staffServe}.card.lastVisit`, 'date'],
  [`${staffServe}.card.cost`, 'count'],
  [`${staffServe}.card.needMore`, 'count'],
  [`${staffServe}.card.nextReward`, ['name', 'count']],
  [`${staffServe}.continuation.previewStampsValue`, ['before', 'after', 'total']],
  [`${staffServe}.continuation.previewRewards`, 'countPlural'],
  [`${staffServe}.continuation.amountInvalid`, 'currency'],
  [`${staffServe}.continuation.membership`, 'status'],
  [`${staffServe}.continuation.reviewedReward`, 'machineReward'],
  [`${staffServe}.earned.expires`, 'date'],
  [`${customer}.emailAuth.passwordHint`, 'min'],
  [`${customer}.emailAuth.errors.password_too_short`, 'min'],
  [`${customer}.settings.upgradeErrors.password_too_short`, 'min'],
  [`${customer}.accountRecovery.holdUntil`, 'date'],
  [`${customer}.emailAuth.registrationLegalNotice`, 'legalLinks'],
  ['common.error.reference', 'digest'],
  ['cashier.header.signedInAs', 'name'],
  ['cashier.redeem.reviewPoints', 'points'],
  ['cashier.branchSwitch.success', 'branch'],
  ['cashier.branchSwitch.noChange', 'branch'],
  ['cashier.invite.validFor', 'time'],
  ['cashier.dashboard.invitations.createdNote', 'expiry'],
  ['cashier.dashboard.invitations.createdOn', 'date'],
  ['cashier.dashboard.invitations.expiresOn', 'date'],
  ['loyalty.staff.redeemForm.pointsRedeemed', 'points'],
  [`${customer}.rewardNotifications.points`, 'points'],
  ['loyalty.staff.redeemForm.codePrefix', 'code'],
  ['common.workspace.unreadMessages', 'countPlural'],
  ['b2b.engagement.unread', 'countPlural'],
  ['loyalty.staff.accounts.visits', 'countPlural'],
  ['loyalty.staff.accounts.shownOnPage', 'countPlural'],
  ['loyalty.staff.accounts.lastVisit', 'date'],
  ['loyalty.staff.settings.pointsPerCurrencyLabel', 'currency'],
  ['loyalty.staff.tiers.minPoints', 'minimumPoints'],
  ['loyalty.staff.tierForm.descriptionEdit', 'name'],
  ['loyalty.staff.deleteTier.confirm', 'name'],
  ['loyalty.staff.rewards.pointsCost', 'points'],
  ['loyalty.staff.rewardForm.descriptionEdit', 'name'],
  ['loyalty.staff.campaignDashboard.backLink', 'backArrow'],
  ['loyalty.staff.campaignDashboard.budgetUsedOf', ['used', 'total']],
  ['loyalty.staff.campaignDashboard.budgetUsedNoCap', ['used']],
  ['loyalty.staff.campaignDashboard.scopeOneBranch', 'branchName'],
  ['loyalty.staff.campaignDashboard.termValidWindow', ['start', 'end']],
  ['loyalty.staff.campaignDashboard.termValidFrom', ['start']],
  ['loyalty.staff.campaignDashboard.termValidUntil', ['end']],
  ['loyalty.staff.campaignDashboard.termLimitPerPeriod', ['days']],
  ['loyalty.staff.campaignDashboard.termCooldown', ['seconds']],
  ['loyalty.staff.campaignDashboard.termMaxPerDay', 'count'],
  ['b2b.engagement.publishField', 'field'],
  ['messaging.staff.unreadCount', 'count'],
  [`${customer}.messages.unreadCount`, 'countPlural'],
  [`${customer}.surveys.startedOn`, 'date'],
  [`${customer}.surveys.submittedOn`, 'date'],
  [`${customer}.surveys.completedOn`, 'date'],
  [`${customer}.surveys.atBusiness`, 'business'],
  [`${customer}.surveys.take.ratingOf`, ['value', 'max']],
  [`${customer}.login.codeSentDescription`, 'phone'],
  [`${customer}.phoneVerify.verifiedDescription`, 'phone'],
  [`${customer}.phoneVerify.codeDescription`, 'phone'],
  [`${customer}.phoneVerify.onFile`, 'phone'],
  [`${customer}.joinHub.chosenTitle`, 'name'],
  [`${customer}.joinHub.chosenBody`, 'name'],
  [`${customer}.invite.title`, 'businessName'],
  [`${customer}.invite.subtitle`, 'branchName'],
  [`${customer}.invite.joinedBody`, 'businessName'],
  [`${customer}.invite.alreadyMemberTitle`, 'businessName'],
]);

const purchasePluralEdges = new Map([
  ['purchaseTakeBack', ['Take back ', " from the customer's balance."]],
  ['purchaseImpactShortfall', ['', ' cannot be taken back because the customer has already spent them. The balance stops at zero and this is recorded.']],
  ['purchaseTakenBack', ['', ' taken back.']],
  ['purchaseResultShortfall', ['', ' could not be taken back (already spent).']],
]);

// These catalogue counters use one cardinal argument; leave other ICU shapes outside this contract.
function parseCountPlural(value, locale, contract = 'countPlural') {
  // The existing English history message places "kept" after its ICU expression.
  // Draft languages put the retention wording inside their own plural branches.
  const [purchasePrefix, purchaseSuffix] = locale === 'en' ? purchasePluralEdges.get(contract) ?? ['', ''] : ['', ''];
  const suffix = contract === 'analyticsCell' ? ' · {total}'
    : contract === 'retainedVersions' && locale === 'en' ? ' kept' : purchaseSuffix;
  if (suffix && !value.endsWith(suffix)) return null;
  const prefix = contract === 'audienceNPlural' && locale === 'en' ? 'Audience: ' : purchasePrefix;
  if (prefix && !value.startsWith(prefix)) return null;
  const plural = value.slice(prefix.length, suffix ? -suffix.length : undefined);
  const match = contract === 'nPlural' || contract === 'smsNPlural' || contract === 'audienceNPlural'
    ? plural.match(/^\{n,\s*plural,\s*([^]+)\}$/u)
    : contract === 'analyticsCell' ? plural.match(/^\{customers,\s*plural,\s*([^]+)\}$/u)
      : plural.match(/^\{count,\s*plural,\s*([^]+)\}$/u);
  if (!match) return null;
  const body = match[1].trim();
  const entries = [...body.matchAll(/(zero|one|two|few|many|other)\s*\{([^{}]+)\}/gu)];
  let cursor = 0;
  const forms = Object.create(null);
  for (const entry of entries) {
    const [full, category, text] = entry;
    if (body.slice(cursor, entry.index).trim() !== '' || forms[category] || !plainText.test(text)
      || (text.match(/#/gu) ?? []).length !== 1 || text.includes("'#")
      || (contract === 'smsNPlural' && !/\bSMS\b/u.test(text))) return null;
    forms[category] = text;
    cursor = entry.index + full.length;
  }
  if (body.slice(cursor).trim() !== '') return null;
  const rules = new Intl.PluralRules(locale);
  if (!isDeepStrictEqual(Object.keys(forms).sort(), rules.resolvedOptions().pluralCategories.sort())) return null;
  return { forms, rules, prefix, suffix };
}

// Fixed offline review contract: three outcomes, each with the same three subject arms.
function parseModerationOutcome(value) {
  const body = value.match(/^\{outcome,\s*select,\s*([^]+)\}$/u)?.[1].trim();
  if (!body) return null;
  const arms = [...body.matchAll(/(approved|rejected|other)\s*\{([^{}]*)\{subject,\s*select,\s*media\s*\{([^{}]+)\}\s*comment\s*\{([^{}]+)\}\s*other\s*\{([^{}]+)\}\s*\}([^{}]*)\}/gu)];
  let cursor = 0;
  const samples = [];
  const outcomes = ['approved', 'rejected', 'other'];
  for (const [index, arm] of arms.entries()) {
    const [full, outcome, before, media, comment, post, after] = arm;
    if (body.slice(cursor, arm.index).trim() || outcome !== outcomes[index]
      || before.endsWith("'") || ![media, comment, post].every((text) => text.trim() && plainText.test(before + text + after))) return null;
    samples.push(...[media, comment, post].map((text) => (before + text + after).trim()));
    cursor = arm.index + full.length;
  }
  return arms.length === 3 && !body.slice(cursor).trim() ? samples : null;
}

const sentimentNumbers = ['positive', 'neutral', 'negative'].map((name) => `{${name}, number}`);

function parseDashboardSentiment(value, locale) {
  const match = value.match(/^(\{total,\s*plural,\s*(?:(?:zero|one|two|few|many|other)\s*\{[^{}]+\}\s*)+\})([^]+)$/u);
  if (!match) return null;
  const parsed = parseCountPlural(match[1].replace('{total,', '{count,'), locale);
  const suffix = match[2];
  if (!parsed || sentimentNumbers.some((marker) => !suffix.includes(marker) || suffix.includes(`'${marker}`))) return null;
  if (!plainText.test(sentimentNumbers.reduce((text, marker) => text.replace(marker, ''), suffix))) return null;
  return { ...parsed, suffix };
}

// Only these explicit contracts are supported. Do not silently interpret new ICU syntax or arbitrary HTML.
function validCopy(key, value, locale) {
  const contract = structuredCopy.get(key);
  if (!contract) return plainText.test(value);
  if (contract === 'kioskPath') {
    return value.includes(' > ') && plainText.test(value.replace(' > ', ' '));
  }
  if (contract === 'signedPoints' || contract === 'multiplier' || contract === 'minimumPoints') {
    const marker = { signedPoints: '+{points}', multiplier: '{value}×', minimumPoints: '{points}+' }[contract];
    return value.includes(marker) && !value.includes(`'${marker}`) && plainText.test(value.replace(marker, ''));
  }
  if (contract === 'backArrow') {
    const arrow = LOCALE_REGISTRY[locale]?.direction === 'rtl' ? '→' : '←';
    const label = value.slice(1).trim();
    return value.startsWith(arrow + ' ') && plainText.test(label) && !/[←→]/u.test(label);
  }
  if (contract === 'forwardArrow') {
    const arrow = LOCALE_REGISTRY[locale]?.direction === 'rtl' ? '←' : '→';
    const label = value.slice(0, -1).trim();
    return value.endsWith(arrow) && plainText.test(label) && !/[←→]/u.test(label);
  }
  if (contract === 'dashboardSentiment') return parseDashboardSentiment(value, locale) !== null;
  if (contract === 'moderationOutcome') return parseModerationOutcome(value) !== null;
  if (contract === 'countPlural' || contract === 'retainedVersions' || contract === 'nPlural' || contract === 'smsNPlural' || contract === 'audienceNPlural' || purchasePluralEdges.has(contract) || contract === 'analyticsCell') return parseCountPlural(value, locale, contract) !== null;
  if (contract === 'machineReward') {
    const code = '<machine>{code}</machine>';
    if (!value.includes(code) || !value.includes('{points}')
      || value.includes(`'${code}`) || value.includes("'{points}")) return false;
    return plainText.test(value.replace(code, '').replace('{points}', ''));
  }
  if (contract === 'legalLinks') {
    let text = value;
    for (const tag of ['terms', 'privacy']) {
      const pair = new RegExp(`<${tag}>([^<>{}]+)</${tag}>`);
      const match = text.match(pair);
      if (!match?.[1].trim() || text.includes(`'<${tag}>`)) return false;
      text = text.replace(pair, '$1');
    }
    return plainText.test(text);
  }
  const markers = (Array.isArray(contract) ? contract : [contract === 'expiry' ? 'time' : contract]).map((name) => `{${name}}`);
  if (!markers.every((marker) => value.includes(marker) && !value.includes(`'${marker}`))) return false;
  return plainText.test(markers.reduce((text, marker) => text.replace(marker, ''), value));
}
const numbers = (value) => (value.match(/\+?\d+/g) ?? []).sort();

function flatten(value, path = [], rows = new Map(), permitArrays = false) {
  if (typeof value === 'string') rows.set(path.join('.'), value);
  else if (value && typeof value === 'object' && (permitArrays || !Array.isArray(value)) && Object.keys(value).length) {
    for (const [key, entry] of Object.entries(value)) flatten(entry, [...path, key], rows, permitArrays);
  } else throw new Error(`Expected plain message or namespace at ${path.join('.')}`);
  return rows;
}

export function validateDraft(locale, draft, source) {
  const errors = [];
  try {
    const translated = flatten(draft);
    const reference = flatten(source);
    const script = scripts[LOCALE_REGISTRY[locale]?.script];
    if (!script) return [`${locale}: no offline script rule`];
    for (const [key, original] of reference) {
      const value = translated.get(key)?.trim();
      if (!value) {
        errors.push(`${locale}:${key}: missing or blank message`);
        continue;
      }
      if (invariantBrandCopy.has(key)) {
        if (original !== invariantBrandCopy.get(key) || value !== original) errors.push(`${locale}:${key}: protected feature name changed`);
        continue;
      }
      if (invariantSymbols.has(key)) {
        if (original !== invariantSymbols.get(key) || value !== original) errors.push(`${locale}:${key}: invariant symbol changed`);
        continue;
      }
      if (!validCopy(key, original, 'en')) errors.push(`en:${key}: source does not match the offline message contract`);
      if (!validCopy(key, value, locale)) errors.push(`${locale}:${key}: ${structuredCopy.has(key) ? 'invalid structured message' : 'invalid plain-text message'}`);
      // Short loan words and cognates ("Format", "Median", "Neutral") are legitimately identical in some languages; only the survey-format catalogue is exempt.
      const cognateOk = key.startsWith('loyalty.surveyFormats.') && value.length <= 24 && /^[\p{Script=Latin}\s]+$/u.test(value.replace(/\{\w+\}/g, ""));
      if (value === original.trim() && !cognateOk) errors.push(`${locale}:${key}: unchanged English`);
      if (original.includes(brand) && !value.includes(brand)) errors.push(`${locale}:${key}: missing product name`);
      if (key === 'loyalty.programmes.types.LP-03.example' && !/\bKWD\b/u.test(value)) errors.push(`${locale}:${key}: currency example changed`);
      if (/^loyalty\.programmes\.types\.LP-0[58]\.example$/.test(key) &&
          (!/\bfive\b/i.test(original) || !isDeepStrictEqual(numbers(value), ['5']))) {
        errors.push(`${locale}:${key}: count example changed`);
      }
      if (key === 'loyalty.programmes.types.LP-06.example' &&
          (!original.includes('2 PM and 5 PM') ||
            !isDeepStrictEqual(value.match(/\b\d{1,2}:\d{2}\b/g), ['14:00', '17:00']) ||
            !isDeepStrictEqual(numbers(value), ['00', '00', '14', '17']))) {
        errors.push(`${locale}:${key}: off-peak window changed`);
      }
      if (key === 'loyalty.programmes.form.pointsPerUnitHint' &&
          !isDeepStrictEqual(value.match(/\d+(?:[.,]\d+)?/gu)?.map((n) => n.replace(',', '.')), ['1.5'])) {
        errors.push(`${locale}:${key}: decimal rate example changed`);
      }
      if (['loyalty.programmes.form.pointsPerCheckinHint', 'loyalty.programmes.form.evidenceVisit'].includes(key) && !/\bQR\b/u.test(value)) {
        errors.push(`${locale}:${key}: check-in QR marker changed`);
      }
      if (key === 'loyalty.programmes.form.missionKeyHint' &&
          (value.match(/(?<![A-Za-z0-9-])three-in-seven(?![A-Za-z0-9-])/gu)?.length ?? 0) !== 1) {
        errors.push(`${locale}:${key}: mission name example changed`);
      }
      if (key === 'dashboard.overview.priorityHint' && !value.includes('5+')) errors.push(`${locale}:${key}: preview overflow marker changed`);
      if (numericCopy.has(key) && !isDeepStrictEqual(numbers(value), numbers(original))) errors.push(`${locale}:${key}: source numeric values changed`);
      if ((key === 'b2b.overview.planLocked' || key === 'b2b.dashboard.upgradeGrowth') && !/\bGrowth\b/u.test(value)) errors.push(`${locale}:${key}: fixed plan name changed`);
      if (key === 'b2b.dashboard.commercialLocked' && ![/\bGrowth\b/u, /\bBusiness\b/u].every((plan) => plan.test(value))) {
        errors.push(`${locale}:${key}: fixed plan name changed`);
      }
      if (cashierRoleNameCopy.has(key) && !/\bCashier\b/.test(value)) errors.push(`${locale}:${key}: fixed role name changed`);
      if (displayNameCharacterCopy.has(key) && (!original.includes(displayNameCharacters) || !value.includes(displayNameCharacters))) {
        errors.push(`${locale}:${key}: display-name character examples changed`);
      }
      if (key === 'loyalty.cardDesigner.assets.hint' &&
          [original, value].some((text) => !['PNG', 'JPEG', 'WebP'].every((format) => text.includes(format)))) {
        errors.push(`${locale}:${key}: image format changed`);
      }
      if (key === 'loyalty.cardDesigner.assets.option' &&
          [original, value].some((text) => !text.includes('{width}×{height}'))) {
        errors.push(`${locale}:${key}: image dimensions changed`);
      }
      if (key === 'loyalty.cardDesigner.contrast' &&
          [original, value].some((text) => !['{text}:1', '{accent}:1'].every((ratio) => text.includes(ratio)))) {
        errors.push(`${locale}:${key}: contrast ratio changed`);
      }
      if (key === 'feedback.staff.multiSelectHint' && [original, value].some((text) =>
        (text.match(/\bCtrl\/Cmd\b/gu)?.length ?? 0) !== 1)) {
        errors.push(`${locale}:${key}: keyboard shortcut changed`);
      }
      if (key === 'loyalty.integrationsCentre.controls.credentialRefPlaceholder' && [original, value].some((text) =>
        (text.match(/(?<![A-Za-z0-9_-])twilio_prod_account(?![A-Za-z0-9_-])/gu)?.length ?? 0) !== 1)) {
        errors.push(`${locale}:${key}: credential reference example changed`);
      }
      if (key === 'loyalty.kioskOperational.pairHelp') {
        const pathMatches = (copy, rows) => {
          const title = rows.get('loyalty.staff.title');
          const kiosks = rows.get('loyalty.staff.subnav.kiosks');
          return Boolean(title && kiosks && copy.includes(`${title} > ${kiosks}`));
        };
        if (!pathMatches(original, reference) || !pathMatches(value, translated)) {
          errors.push(`${locale}:${key}: kiosk pairing path differs from navigation`);
        }
      }
      const installReferences = deviceReferences.get(key);
      if (installReferences?.some((reference) => !original.includes(reference) || !value.includes(reference))) {
        errors.push(`${locale}:${key}: device or browser reference changed`);
      }
      if (!script.test(value.replaceAll(brand, ''))) errors.push(`${locale}:${key}: expected script absent`);
    }
    for (const key of translated.keys()) if (!reference.has(key)) errors.push(`${locale}:${key}: unexpected key outside the review scope`);
  } catch (error) {
    errors.push(`${locale}: ${error.message}`);
  }
  return errors;
}

function readEnglish() {
  return Object.fromEntries(readdirSync(sourceRoot).filter((name) => name.endsWith('.json')).map((name) => [
    name.slice(0, -5), json(new URL(name, sourceRoot)),
  ]));
}

export function readEntryReview() {
  const messages = readEnglish();
  const dashboard = {};
  for (const path of DOT_OWNED) {
    const [, section, key] = path.split('.');
    (dashboard[section] ??= {})[key] = messages.dashboard[section][key];
  }
  const scoped = { analytics: messages.analytics, notifications: messages.notifications, dashboard, businessCommunity: messages.businessCommunity, feedback: { submit: messages.feedback.submit, notFound: messages.feedback.notFound,
    staff: messages.feedback.staff, formBuilder: messages.feedback.formBuilder, branchQr: messages.feedback.branchQr, formWorkspace: messages.feedback.formWorkspace,
  }, common: {
    language: messages.common.language, actions: messages.common.actions, error: messages.common.error,
    status: messages.common.status, workspace: messages.common.workspace, theme: messages.common.theme, homeLink: messages.common.homeLink,
  }, auth: {
    loginChooser: messages.auth.loginChooser, accountChooser: messages.auth.accountChooser, login: messages.auth.login,
    signup: messages.auth.signup, chooser: messages.auth.chooser,
    forgotPassword: messages.auth.forgotPassword, resetPassword: messages.auth.resetPassword,
    teamInvitation: messages.auth.teamInvitation, staffInvitation: messages.auth.staffInvitation, appealAccess: messages.auth.appealAccess, businessVerification: messages.auth.businessVerification, teamAccess: messages.auth.teamAccess,
  }, loyalty: { customer: {
    emailAuth: messages.loyalty.customer.emailAuth, accountRecovery: messages.loyalty.customer.accountRecovery,
    login: messages.loyalty.customer.login, phoneVerify: messages.loyalty.customer.phoneVerify,
    joinHub: messages.loyalty.customer.joinHub, invite: messages.loyalty.customer.invite, join: messages.loyalty.customer.join,
    messages: messages.loyalty.customer.messages, surveys: messages.loyalty.customer.surveys, offers: messages.loyalty.customer.offers, settings: messages.loyalty.customer.settings, appeals: messages.loyalty.customer.appeals,
    profile: messages.loyalty.customer.profile,
    ...Object.fromEntries(['checkin', 'cardQr', 'rewardCard', 'shell', 'accountDeletion'].map((key) => [key, messages.loyalty.customer[key]])),
    rewardWallet: messages.loyalty.customer.rewardWallet, rewardNotifications: messages.loyalty.customer.rewardNotifications,
    wallet: messages.loyalty.customer.wallet, scanBusiness: messages.loyalty.customer.scanBusiness,
    businessDashboard: messages.loyalty.customer.businessDashboard,
    community: {
      ...Object.fromEntries(['eyebrow', 'title', 'description', 'points', 'accountStatus', 'membership', 'activity', 'about', 'sections', 'retry']
        .map((key) => [key, messages.loyalty.customer.community[key]])),
      selfService: messages.loyalty.customer.community.selfService,
      feed: messages.loyalty.customer.community.feed,
      report: messages.loyalty.customer.community.report,
      social: {
        profile: messages.loyalty.customer.community.social.profile,
        people: messages.loyalty.customer.community.social.people,
        errors: messages.loyalty.customer.community.social.errors,
        compose: messages.loyalty.customer.community.social.compose,
        post: messages.loyalty.customer.community.social.post,
        notifications: messages.loyalty.customer.community.social.notifications,
        journeys: messages.loyalty.customer.community.social.journeys,
        connections: messages.loyalty.customer.community.social.connections,
        mine: messages.loyalty.customer.community.social.mine,
        comments: messages.loyalty.customer.community.social.comments,
      },
    },
    qrPage: messages.loyalty.customer.qrPage, accountHub: messages.loyalty.customer.accountHub, notificationCategories: messages.loyalty.customer.notificationCategories, discovery: messages.loyalty.customer.discovery, qrActivity: messages.loyalty.customer.qrActivity,
  }, richEditor: messages.loyalty.richEditor, staff: {
    title: messages.loyalty.staff.title, subnav: messages.loyalty.staff.subnav, overview: messages.loyalty.staff.overview,
    accounts: messages.loyalty.staff.accounts,
    accountDialog: messages.loyalty.staff.accountDialog, settings: messages.loyalty.staff.settings,
    tiers: messages.loyalty.staff.tiers, tierForm: messages.loyalty.staff.tierForm,
    deleteTier: messages.loyalty.staff.deleteTier,
    rewards: messages.loyalty.staff.rewards, rewardActions: messages.loyalty.staff.rewardActions,
    rewardForm: messages.loyalty.staff.rewardForm,
    campaignDashboard: messages.loyalty.staff.campaignDashboard,
    confirmation: messages.loyalty.staff.confirmation,
    serve: messages.loyalty.staff.serve,
    redeem: messages.loyalty.staff.redeem, redeemForm: messages.loyalty.staff.redeemForm,
  }, cardDesigner: messages.loyalty.cardDesigner,
    automationBuilder: messages.loyalty.automationBuilder,
    communicationsCentre: messages.loyalty.communicationsCentre,
    rfmSegments: messages.loyalty.rfmSegments,
    purchases: messages.loyalty.purchases,
    integrationsCentre: messages.loyalty.integrationsCentre,
    kioskTerminals: messages.loyalty.kioskTerminals, kioskOperational: messages.loyalty.kioskOperational,
    loyaltyAnalytics: messages.loyalty.loyaltyAnalytics, directory: messages.loyalty.directory,
    redemptionSchedule: messages.loyalty.redemptionSchedule,
    guidance: messages.loyalty.guidance, surveyFormats: messages.loyalty.surveyFormats, starter: messages.loyalty.starter, families: messages.loyalty.families,
    programmes: {
    title: messages.loyalty.programmes.title, subtitle: messages.loyalty.programmes.subtitle,
    setup: messages.loyalty.programmes.setup, none: messages.loyalty.programmes.none,
    choose: messages.loyalty.programmes.choose, switch: messages.loyalty.programmes.switch,
    configure: messages.loyalty.programmes.configure, cards: messages.loyalty.programmes.cards,
    status: messages.loyalty.programmes.status, active: messages.loyalty.programmes.active,
    others: messages.loyalty.programmes.others, actions: messages.loyalty.programmes.actions,
    types: messages.loyalty.programmes.types,
    confirmLabel: messages.loyalty.programmes.confirmLabel, activation: messages.loyalty.programmes.activation,
    saved: messages.loyalty.programmes.saved, preview: messages.loyalty.programmes.preview,
    errors: messages.loyalty.programmes.errors, issues: messages.loyalty.programmes.issues, history: messages.loyalty.programmes.history,
    form: messages.loyalty.programmes.form, templates: messages.loyalty.programmes.templates, transition: messages.loyalty.programmes.transition,
  } }, b2b: {
    overview: messages.b2b.overview,
    dashboard: messages.b2b.dashboard,
    conversation: messages.b2b.conversation,
    catalogue: messages.b2b.catalogue,
    engagement: messages.b2b.engagement,
    moderation: messages.b2b.moderation,
    networkStatus: messages.b2b.networkStatus,
    readiness: messages.b2b.readiness,
    termsConsole: messages.b2b.termsConsole,
    enrollmentQueue: messages.b2b.enrollmentQueue,
    nav: messages.b2b.nav,
  }, messaging: { staff: messages.messaging.staff }, cashier: {
    brand: messages.cashier.brand, header: messages.cashier.header, account: messages.cashier.account,
    offline: messages.cashier.offline, error: messages.cashier.error, login: messages.cashier.login,
    redeem: messages.cashier.redeem, branchSwitch: messages.cashier.branchSwitch, invite: messages.cashier.invite,
    dashboard: messages.cashier.dashboard,
  } };
  const source = json(new URL('source.en.json', draftRoot));
  const errors = [];
  if (!isDeepStrictEqual(source, scoped)) errors.push('English source changed; reconcile the reviewed snapshot and all drafts before proceeding.');
  const dossiers = BATCH_2_DRAFT_LOCALES.map((locale) => {
    const draft = json(new URL(`${locale}.json`, draftRoot));
    errors.push(...validateDraft(locale, draft, scoped));
    return { locale, draft };
  });
  const actualFiles = readdirSync(draftRoot).filter((name) => name.endsWith('.json')).sort();
  if (!isDeepStrictEqual(actualFiles, ['source.en.json', ...BATCH_2_DRAFT_LOCALES.map((locale) => `${locale}.json`)].sort())) {
    errors.push('Unexpected or missing offline draft files.');
  }
  return { errors, dossiers, scopedKeys: flatten(scoped).size, totalSourceKeys: flatten(messages, [], new Map(), true).size };
}

/**
 * Coverage is about checked draft strings, not approved translations or available locales.
 * Always derive gaps from the current English tree, not a hand-maintained milestone.
 */
export function reportFullCoverage(review = readEntryReview(), independent = null) {
  if (review.errors.length) throw new Error(review.errors.join('\n'));
  const english = flatten(readEnglish(), [], new Map(), true);
  const counts = Object.fromEntries(BATCH_2_DRAFT_LOCALES.map((locale) => [locale, 0]));
  const drafts = new Map(review.dossiers.map(({ locale, draft }) => [locale, flatten(draft)]));
  if (independent) {
    for (const [locale, draft] of drafts) {
      for (const [key, value] of Object.entries(independent[locale])) {
        if (!english.has(key) || draft.has(key)) throw new Error(`${locale}:${key}: unknown or overlapping independent key`);
        draft.set(key, value);
      }
    }
  }
  const domains = new Map();
  const gapList = [];
  for (const [key, message] of english) {
    const domain = key.split('.')[0];
    const stats = domains.get(domain) ?? { source: 0, draft: 0, remaining: 0, structuredGaps: 0 };
    stats.source += 1;
    let hasGap = false;
    for (const locale of BATCH_2_DRAFT_LOCALES) {
      if (drafts.get(locale)?.has(key)) {
        stats.draft += 1;
        counts[locale] += 1;
      } else {
        stats.remaining += 1;
        hasGap = true;
      }
    }
    if (hasGap) {
      const structured = /[{}<>]/.test(message);
      if (structured) stats.structuredGaps += 1;
      gapList.push({ key, structured });
    }
    domains.set(domain, stats);
  }
  const translated = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const expected = BATCH_2_DRAFT_LOCALES.length * english.size;
  return {
    sourceKeys: english.size, translated, expected, remaining: expected - translated, counts,
    domains: Object.fromEntries(domains), gaps: gapList,
    allDrafted: translated === expected,
  };
}

export function reportCombinedCoverage(review = readEntryReview()) {
  const { problems, shards } = validateIndependentDrafts();
  const english = flatten(readEnglish(), [], new Map(), true);
  const snapshot = Object.entries(json(new URL('source.en.json', independentRoot)));
  if (snapshot.some(([key, value]) => english.get(key) !== value)) problems.push('Independent English source has drifted.');
  for (const locale of BATCH_2_DRAFT_LOCALES) {
    const saved = json(new URL(`${locale}.json`, independentRoot));
    if (!isDeepStrictEqual(saved, shards[locale])) problems.push(`${locale}: independent saved messages differ from validated drafts.`);
    if (!isDeepStrictEqual(Object.keys(saved).sort(), snapshot.map(([key]) => key).sort())) {
      problems.push(`${locale}: independent shard differs from its English key set.`);
    }
  }
  if (problems.length) throw new Error(problems.join('\n'));
  return reportFullCoverage(review, shards);
}

const escape = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function renderReviewCopy(messages, prefix, marker, heading, locale = 'en') {
  function sampleCopy(key, value) {
    const contract = structuredCopy.get(`${prefix}.${key}`);
    let sample = escape(value);
    if (prefix === 'loyalty.integrationsCentre' && key === 'controls.credentialRefPlaceholder') {
      sample = sample.replace('twilio_prod_account', '<bdi dir="ltr">twilio_prod_account</bdi>');
    }
    if (contract === 'min') sample = sample.replace('{min}', '<bdi dir="ltr">12</bdi>');
    if (prefix === 'loyalty.programmes.form' && key === 'missionKeyHint') {
      sample = sample.replace('three-in-seven', '<bdi dir="ltr">three-in-seven</bdi>');
    }
    if (contract === 'currency') {
      const unit = new Intl.NumberFormat(locale, { style: 'currency', currency: 'KWD' }).format(1);
      sample = sample.replace('{currency}', `<bdi>${escape(unit)}</bdi>`);
    }
    if (contract === 'date') sample = sample.replace('{date}', '<bdi dir="ltr">2030-01-15</bdi>');
    if (contract === 'count') sample = sample.replace('{count}', `<bdi>${escape(new Intl.NumberFormat(locale).format(5))}</bdi>`);
    if (contract === 'countPlural' || contract === 'retainedVersions' || contract === 'nPlural' || contract === 'smsNPlural' || contract === 'audienceNPlural' || purchasePluralEdges.has(contract) || contract === 'analyticsCell') {
      const parsed = parseCountPlural(value, locale, contract);
      if (parsed) {
        const fmt = new Intl.NumberFormat(locale);
        const suffix = contract === 'analyticsCell'
          ? parsed.suffix.replace('{total}', new Intl.NumberFormat(locale, { style: 'currency', currency: 'KWD' }).format(12.5))
          : parsed.suffix;
        sample = [1, 5].map((n) => `<bdi>${escape(parsed.prefix + parsed.forms[parsed.rules.select(n)].replace('#', fmt.format(n)) + suffix)}</bdi>`).join(' · ');
      }
    }
    if (contract === 'dashboardSentiment') {
      const { rules, forms, suffix } = parseDashboardSentiment(value, locale);
      const fmt = new Intl.NumberFormat(locale);
      const totals = [2, 2, 1];
      const tail = sentimentNumbers.reduce((text, marker, i) => text.replace(marker, fmt.format(totals[i])), suffix);
      sample = `<bdi>${escape(forms[rules.select(5)].replace('#', fmt.format(5)) + tail)}</bdi>`;
    }
    if (contract === 'multiplier') {
      sample = sample.replace('{value}×', `<bdi dir="ltr">${escape(new Intl.NumberFormat(locale).format(2))}×</bdi>`);
    }
    if (contract === 'signedPoints') {
      sample = sample.replace('+{points}', `<bdi dir="ltr">+${escape(new Intl.NumberFormat(locale).format(25))}</bdi>`);
    }
    if (contract === 'minimumPoints') {
      sample = sample.replace('{points}+', `<bdi dir="ltr">${escape(new Intl.NumberFormat(locale).format(100))}+</bdi>`);
    }
    if (contract === 'points') sample = sample.replace('{points}', `<bdi>${escape(new Intl.NumberFormat(locale).format(25))}</bdi>`);
    if (contract === 'field') sample = sample.replace('{field}', `<bdi>${escape(messages.telephone)}</bdi>`);
    if (contract === 'branch') sample = sample.replace('{branch}', '<bdi>Example Branch</bdi>');
    if (contract === 'expiry') {
      const example = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })
        .format(new Date('2030-01-15T14:30:00Z'));
      sample = sample.replace('{time}', `<bdi>${escape(example)}</bdi>`);
    }
    if (contract === 'time') sample = sample.replace('{time}', '<bdi dir="ltr">02:30</bdi>');
    if (contract === 'moderationOutcome') {
      sample = (parseModerationOutcome(value) ?? []).map((text) => '<bdi>' + escape(text) + '</bdi>').join(' · ');
    }
    if (contract === 'status') {
      const status = prefix === community ? messages.accountStatus.suspended : messages.continuation.status.active;
      sample = sample.replace('{status}', `<bdi>${escape(status)}</bdi>`);
    }
    if (contract === 'machineReward') {
      sample = sample.replace('&lt;machine&gt;{code}&lt;/machine&gt;', '<bdi dir="ltr">DEMO-R48Q</bdi>')
        .replace('{points}', `<bdi>${escape(new Intl.NumberFormat(locale).format(25))}</bdi>`);
    }
    if (prefix === staffServe) sample = sample.replace('+15551234567', '<bdi dir="ltr">+15551234567</bdi>');
    if (prefix === 'feedback.staff' && key === 'multiSelectHint') {
      sample = sample.replace('Ctrl/Cmd', '<bdi dir="ltr">Ctrl/Cmd</bdi>');
    }
    if (contract === 'code') sample = sample.replace('{code}', '<bdi dir="ltr">DEMO482Q</bdi>');
    if (contract === 'digest') sample = sample.replace('{digest}', '<bdi dir="ltr">EXAMPLE-482</bdi>');
    if (contract === 'login') sample = sample.replace('{login}', '<bdi dir="ltr">customer@example.invalid</bdi>');
    if (contract === 'reward') sample = sample.replace('{reward}', '<bdi>Example Reward</bdi>');
    if (contract === 'avatar') sample = sample.replace('{avatar}', `<bdi>${escape(messages.avatars.sun)}</bdi>`);
    if (contract === 'phone') sample = sample.replace('{phone}', '<bdi dir="ltr">+12025550135</bdi>');
    if (contract === 'backArrow') sample = `<span aria-hidden="true">${sample[0]}</span>${sample.slice(1)}`;
    if (prefix === 'loyalty.cardDesigner' && key === 'contrast') {
      sample = sample.replace('{text}:1', '<bdi dir="ltr">7.2:1</bdi>')
        .replace('{accent}:1', '<bdi dir="ltr">4.8:1</bdi>');
    } else if (prefix === 'loyalty.cardDesigner' && key === 'assets.option') {
      sample = sample.replace('{kind}', `<bdi>${escape(messages.assets.kinds.card_logo)}</bdi>`)
        .replace('{width}×{height}', '<bdi dir="ltr">640×480</bdi>');
    } else if (prefix === 'loyalty.cardDesigner' && key === 'starters.use') {
      sample = sample.replace('{style}', `<bdi>${escape(messages.starters.styles.classic)}</bdi>`);
    } else if (prefix === 'loyalty.programmes.preview' && Array.isArray(contract)) {
      const fmt = new Intl.NumberFormat(locale);
      const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'KWD' });
      const clock = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
      const values = {
        n: key === 'lines.lp04_spend' ? money.format(25) : fmt.format(5),
        start: clock.format(new Date('2030-01-15T14:00:00Z')), end: clock.format(new Date('2030-01-15T17:00:00Z')),
        days: fmt.format(3), name: 'Example Mission', target: fmt.format(7),
      };
      for (const arg of contract) sample = sample.replace(`{${arg}}`, `<bdi>${escape(values[arg])}</bdi>`);
    } else if (prefix === 'loyalty.staff.campaignDashboard' && Array.isArray(contract)) {
      const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'KWD' });
      const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
      const num = new Intl.NumberFormat(locale);
      const values = {
        used: money.format(15), total: money.format(60),
        start: date.format(new Date('2030-01-15')), end: date.format(new Date('2030-02-20')),
        days: num.format(7), seconds: num.format(30),
      };
      for (const arg of contract) sample = sample.replace(`{${arg}}`, `<bdi>${escape(values[arg])}</bdi>`);
    } else if (Array.isArray(contract)) {
      const fmt = new Intl.NumberFormat(locale);
      const values = {
        n: 2, number: 2, count: 3, rating: 4, min: 10, days: 30, streak: 2, required: 5, completed: 2, stamps: 3, threshold: 8, points: 25, value: 3, earned: 2, max: 5, done: 2, total: 4, current: 3, target: 7, remaining: 4,
        'count, number': 1234, 'cost, number': 25, 'points, number': 1234, sent: 4, blocked: 2, failed: 1, refunded: 3, reversed: 5,
      };
      for (const arg of contract) {
        const labels = { name: 'Example Tier', tierName: 'Example Tier', currency: 'KWD', reward: 'Example Reward', version: 'v2.1', date: '2030-01-15', timezone: 'Asia/Kuwait' };
        if (prefix === 'loyalty.rfmSegments' && arg === 'segment') labels.segment = messages.segment.loyal;
        if (prefix === 'notifications') {
          labels.channel = messages.channels.email;
          labels.event = messages.events.points_earned;
        }
        if (prefix === 'businessCommunity') {
          labels.from = '2030-01-01';
          labels.to = '2030-01-30';
        }
        if (prefix === 'businessCommunity.posts' && arg === 'reason') labels.reason = messages.reasons.unsafe_link;
        if (prefix === 'businessCommunity.posts' && arg === 'max') values.max = 2000;
        if (prefix === 'loyalty.integrationsCentre' && arg === 'reason') labels.reason = messages.controls.reason.SANDBOX_NOT_SUPPORTED;
        if ((prefix === 'feedback.staff' || prefix === 'loyalty.rfmSegments' || prefix === 'loyalty.purchases') && arg === 'date') {
          labels.date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })
            .format(new Date('2030-01-15T00:00:00Z'));
        }
        const example = key === 'social.post.sharedBy' && prefix === community
          ? (arg === 'author' ? 'Jordan Example' : 'Casey Example')
          : (labels[arg] ?? fmt.format(values[arg]));
        sample = sample.replace(`{${arg}}`, `<bdi>${escape(example)}</bdi>`);
      }
    }
    if ((prefix === 'cashier' || prefix === 'cashier.dashboard.accounts') && contract === 'name') {
      sample = sample.replace('{name}', '<bdi>Sam Example</bdi>');
    } else if (prefix === 'loyalty.staff.rewardForm' && contract === 'name') {
      sample = sample.replace('{name}', '<bdi>Example Reward</bdi>');
    } else if ([`${customer}.rewardWallet`, 'loyalty.staff'].includes(prefix) && contract === 'name') {
      sample = sample.replace('{name}', '<bdi>Example Tier</bdi>');
    } else if (prefix === community && key.startsWith('social.people.') && contract === 'name') {
      sample = sample.replace('{name}', '<bdi>Alex Example</bdi>');
    } else if (prefix === community && key.startsWith('social.post.') && contract === 'name') {
      sample = sample.replace('{name}', '<bdi>Jordan Example</bdi>');
    } else if (prefix === community && key.startsWith('social.notifications.') && contract === 'name') {
      sample = sample.replace('{name}', '<bdi>Robin Example</bdi>');
    } else if (prefix === community && key.startsWith('social.journeys.') && contract === 'name') {
      sample = sample.replace('{name}', '<bdi>Example Badge</bdi>');
    } else if (contract === 'name' || contract === 'businessName' || contract === 'business') {
      sample = sample.replace(`{${contract}}`, '<bdi>Example Café</bdi>');
    }
    if (contract === 'branchName') sample = sample.replace('{branchName}', '<bdi>Example Branch</bdi>');
    if (contract === 'legalLinks') {
      for (const tag of ['terms', 'privacy']) {
        sample = sample.replace(`&lt;${tag}&gt;`, '<strong>').replace(`&lt;/${tag}&gt;`, '</strong>');
      }
    }
    return sample;
  }
  const entries = [...flatten(messages)].map(([key, value]) => (
    `<div class="copy-row"><dt><code dir="ltr">${escape(key)}</code></dt><dd>${sampleCopy(key, value)}</dd></div>`
  )).join('');
  return `<article ${marker}><h3>${escape(heading)}</h3><dl class="copy-grid">${entries}</dl></article>`;
}

/** Review specimen only: no login, cookies, network, runtime routes or persistence. */
export function renderEntryPreview(dossiers) {
  const cards = dossiers.map(({ locale, draft }) => {
    const def = LOCALE_REGISTRY[locale];
    const { loginChooser: signIn, accountChooser: continueAs, login, signup, chooser, forgotPassword, resetPassword } = draft.auth;
    const { language, ...shell } = draft.common;
    const account = draft.loyalty.customer;
    return `<section data-locale="${locale}" lang="${locale}" dir="${def.direction}">
      <header><bdi>${escape(def.nativeName)}</bdi> · <bdi>${locale}</bdi></header>
      <h2>${escape(signIn.title)}</h2><p>${escape(signIn.description)}</p>
      <div class="options"><article><h3>${escape(signIn.businessTitle)}</h3><p>${escape(signIn.businessBody)}</p><p class="action">${escape(signIn.businessCta)}</p></article>
      <article><h3>${escape(signIn.customerTitle)}</h3><p>${escape(signIn.customerBody)}</p><p class="action">${escape(signIn.customerCta)}</p></article></div>
      <p>${escape(signIn.noAccount)} <strong>${escape(signIn.createAccount)}</strong></p>
      <hr><h3>${escape(continueAs.title)}</h3><p>${escape(continueAs.description)}</p>
      <div class="options"><article><h4>${escape(continueAs.customer)}</h4><p>${escape(continueAs.customerHint)}</p></article>
      <article><h4>${escape(continueAs.business)}</h4><p>${escape(continueAs.businessHint)}</p></article></div>
      <p>${escape(continueAs.expired)}</p><hr>
      <div class="options" data-sign-in-copy>
        <article><p>${escape(login.brandEyebrow)}</p><h3>${escape(login.brandTitle)}</h3>
          <p>${escape(login.brandDescription)}</p><ul><li>${escape(login.featureFeedback)}</li>
          <li>${escape(login.featureLoyalty)}</li><li>${escape(login.featureInsights)}</li></ul>
        </article>
        <article><p>${escape(login.formEyebrow)}</p><h3>${escape(login.title)}</h3><p>${escape(login.description)}</p>
          <dl><dt>${escape(login.emailLabel)}</dt><dd><bdi dir="ltr">review@example.test</bdi></dd>
          <dt>${escape(login.passwordLabel)}</dt><dd aria-hidden="true">••••••••</dd></dl>
          <p>${escape(login.showPassword)} · ${escape(login.hidePassword)}</p>
          <p>${escape(login.showConfirmPassword)} · ${escape(login.hideConfirmPassword)}</p>
          <p class="action">${escape(login.submit)} · ${escape(login.submitPending)}</p>
          <p>${escape(login.forgotPasswordLink)} · ${escape(login.noAccount)} ${escape(login.signupLink)}</p>
          <p>${escape(login.backHome)} · ${escape(login.supportLink)}</p>
          <p>${escape(login.legalLabel)}: ${escape(login.privacyLink)} · ${escape(login.termsLink)}</p>
          <ul class="errors"><li>${escape(login.errors.invalid_credentials)}</li>
          <li>${escape(login.errors.rate_limited)}</li><li>${escape(login.errors.unavailable)}</li></ul>
        </article>
      </div><hr>
      <div class="options" data-registration-copy>
        <article>
          <h3>${escape(chooser.title)}</h3><p>${escape(chooser.description)}</p>
          <h4>${escape(chooser.ownerTitle)}</h4><p>${escape(chooser.ownerBody)}</p><p class="action">${escape(chooser.ownerCta)}</p>
          <h4>${escape(chooser.customerTitle)}</h4><p>${escape(chooser.customerBody)}</p><p class="action">${escape(chooser.customerCta)}</p>
          <p>${escape(chooser.customerNote)}</p><p>${escape(chooser.haveAccount)} ${escape(chooser.ownerLogin)} · ${escape(chooser.customerLogin)}</p>
        </article>
        <article>
          <p>${escape(signup.businessBadge)}</p><h3>${escape(signup.title)}</h3><p>${escape(signup.description)}</p>
          <ul><li>${escape(signup.fullNameLabel)}</li><li>${escape(signup.emailLabel)}</li><li>${escape(signup.passwordLabel)}: ${escape(signup.passwordHint)}</li></ul>
          <p>${escape(signup.acceptTermsPrefix)} ${escape(signup.termsLink)} ${escape(signup.and)} ${escape(signup.privacyLink)}</p>
          <p class="action">${escape(signup.submit)} · ${escape(signup.submitPending)}</p>
          <p>${escape(signup.hasAccount)} ${escape(signup.loginLink)}</p>
          <p>${escape(signup.customerPrompt)} ${escape(signup.customerLink)}</p>
        </article>
      </div><hr>
      <div class="options" data-recovery-copy>
        <article>
          <h3>${escape(forgotPassword.title)}</h3><p>${escape(forgotPassword.description)}</p>
          <dl><dt>${escape(forgotPassword.emailLabel)}</dt><dd><bdi dir="ltr">review@example.test</bdi></dd></dl>
          <p class="action">${escape(forgotPassword.submit)} · ${escape(forgotPassword.submitPending)}</p>
          <h4>${escape(forgotPassword.submittedDescription)}</h4><p>${escape(forgotPassword.submittedBody)}</p>
          <p>${escape(forgotPassword.backToLogin)}</p>
        </article>
        <article>
          <h3>${escape(resetPassword.title)}</h3><p>${escape(resetPassword.description)}</p>
          <ul><li>${escape(resetPassword.newPasswordLabel)}</li><li>${escape(resetPassword.confirmPasswordLabel)}</li></ul>
          <p>${escape(resetPassword.passwordHint)}</p>
          <p class="action">${escape(resetPassword.submit)} · ${escape(resetPassword.submitPending)}</p>
          <p>${escape(resetPassword.successBody)} ${escape(resetPassword.successLoginLink)}</p>
          <h4>${escape(resetPassword.missingTokenDescription)}</h4><p>${escape(resetPassword.missingTokenBody)}</p>
          <p>${escape(resetPassword.requestNewLink)}</p>
        </article>
      </div><hr><h3>${escape(language.label)}</h3>
      <p>${escape(language.search)} · ${escape(language.closeSearch)}</p>
      <p>${escape(language.noMatches)}</p><p>${escape(language.saveError)}</p>
      <hr>${renderReviewCopy(shell, 'common', 'data-shared-shell-copy', shell.homeLink, locale)}
      <hr>${renderReviewCopy(account.messages, `${customer}.messages`, 'data-customer-messages-copy', account.messages.title, locale)}
      <hr>${renderReviewCopy(account.qrPage, `${customer}.qrPage`, 'data-customer-qr-page-copy', account.qrPage.title, locale)}
      <hr>${renderReviewCopy(account.qrActivity, `${customer}.qrActivity`, 'data-customer-qr-activity-copy', account.qrActivity.title, locale)}
      <hr>${renderReviewCopy(account.checkin, `${customer}.checkin`, 'data-customer-checkin-copy', account.checkin.checkIn, locale)}
      <hr>${renderReviewCopy(account.cardQr, `${customer}.cardQr`, 'data-customer-card-qr-copy', account.cardQr.title, locale)}
      <hr>${renderReviewCopy(account.rewardCard, `${customer}.rewardCard`, 'data-customer-reward-card-copy', account.rewardCard.showCode, locale)}
      <hr>${renderReviewCopy(account.shell, `${customer}.shell`, 'data-customer-shell-copy', account.shell.brand, locale)}
      <hr>${renderReviewCopy(draft.b2b.conversation, 'b2b.conversation', 'data-business-network-conversation-copy', draft.b2b.conversation.title, locale)}
      <hr>${renderReviewCopy(draft.b2b.catalogue, 'b2b.catalogue', 'data-business-network-catalogue-copy', draft.b2b.catalogue.title, locale)}
      <hr>${renderReviewCopy(draft.b2b.engagement, 'b2b.engagement', 'data-business-network-inbox-copy', draft.b2b.engagement.inbox, locale)}
      <hr>${renderReviewCopy(draft.b2b.moderation, 'b2b.moderation', 'data-business-network-moderation-copy', draft.b2b.moderation.title, locale)}
      <hr>${renderReviewCopy(draft.b2b.dashboard, 'b2b.dashboard', 'data-business-network-dashboard-copy', draft.b2b.dashboard.title, locale)}
      <hr>${renderReviewCopy(draft.b2b.overview, 'b2b.overview', 'data-business-network-overview-copy', draft.b2b.overview.title, locale)}
      <hr>${renderReviewCopy(account.accountDeletion, `${customer}.accountDeletion`, 'data-customer-account-deletion-copy', account.accountDeletion.title, locale)}
      <hr>${renderReviewCopy(account.wallet, `${customer}.wallet`, 'data-customer-loyalties-copy', account.wallet.title, locale)}
      <hr>${renderReviewCopy(account.community, community, 'data-customer-community-copy', account.community.eyebrow, locale)}
      <hr>${renderReviewCopy(account.businessDashboard, `${customer}.businessDashboard`, 'data-customer-business-dashboard-copy', account.businessDashboard.backToWallet, locale)}
      <hr>${renderReviewCopy(account.scanBusiness, `${customer}.scanBusiness`, 'data-customer-scan-business-copy', account.scanBusiness.title, locale)}
      <hr>${renderReviewCopy(account.rewardWallet, `${customer}.rewardWallet`, 'data-reward-wallet-copy', account.rewardWallet.title, locale)}
      <hr>${renderReviewCopy(account.profile, `${customer}.profile`, 'data-customer-profile-copy', account.profile.title, locale)}
      <hr>${renderReviewCopy(account.settings, `${customer}.settings`, 'data-customer-settings-copy', account.settings.title, locale)}
      <hr>${renderReviewCopy(account.surveys, `${customer}.surveys`, 'data-customer-surveys-copy', account.surveys.title, locale)}
      <hr>${renderReviewCopy(
        { brand: draft.cashier.brand, header: draft.cashier.header, account: draft.cashier.account, offline: draft.cashier.offline, error: draft.cashier.error },
        'cashier', 'data-cashier-device-copy', draft.cashier.brand, locale,
      )}
      <hr>${renderReviewCopy(draft.cashier.login, 'cashier.login', 'data-cashier-login-copy', draft.cashier.login.title, locale)}
      <hr>${renderReviewCopy(draft.cashier.redeem, 'cashier.redeem', 'data-cashier-redeem-copy', draft.cashier.redeem.title, locale)}
      <hr>${renderReviewCopy(draft.cashier.branchSwitch, 'cashier.branchSwitch', 'data-cashier-branch-copy', draft.cashier.branchSwitch.title, locale)}
      <hr>${renderReviewCopy(draft.cashier.invite, 'cashier.invite', 'data-cashier-invite-copy', draft.cashier.invite.title, locale)}
      <hr>${renderReviewCopy(
        Object.fromEntries(Object.entries(draft.cashier.dashboard).filter(([key]) => !['activity', 'invitations', 'accounts'].includes(key))),
        'cashier.dashboard', 'data-cashier-dashboard-copy', draft.cashier.dashboard.title, locale,
      )}
      <hr>${renderReviewCopy(draft.cashier.dashboard.activity, 'cashier.dashboard.activity', 'data-cashier-activity-copy', draft.cashier.dashboard.activity.title, locale)}
      <hr>${renderReviewCopy(draft.cashier.dashboard.invitations, 'cashier.dashboard.invitations', 'data-cashier-admin-invitations-copy', draft.cashier.dashboard.invitations.title, locale)}
      <hr>${renderReviewCopy(draft.cashier.dashboard.accounts, 'cashier.dashboard.accounts', 'data-cashier-managed-accounts-copy', draft.cashier.dashboard.accounts.title, locale)}
      <hr>${renderReviewCopy({ title: draft.loyalty.staff.title, subnav: draft.loyalty.staff.subnav }, 'loyalty.staff', 'data-staff-loyalty-navigation-copy', draft.loyalty.staff.title, locale)}
      <hr>${renderReviewCopy(draft.loyalty.staff.accounts, 'loyalty.staff.accounts', 'data-staff-loyalty-accounts-copy', draft.loyalty.staff.accounts.sectionLabel, locale)}
      <hr>${renderReviewCopy(draft.loyalty.staff.accountDialog, 'loyalty.staff.accountDialog', 'data-staff-loyalty-account-dialog-copy', draft.loyalty.staff.accountDialog.manageTrigger, locale)}
      <hr>${renderReviewCopy(draft.loyalty.staff.settings, 'loyalty.staff.settings', 'data-staff-loyalty-settings-copy', draft.loyalty.staff.settings.sectionTitle, locale)}
      <hr>${renderReviewCopy(
        { tiers: draft.loyalty.staff.tiers, tierForm: draft.loyalty.staff.tierForm, deleteTier: draft.loyalty.staff.deleteTier },
        'loyalty.staff', 'data-staff-loyalty-tiers-copy', draft.loyalty.staff.tiers.newButton, locale,
      )}
      <hr>${renderReviewCopy(
        { rewards: draft.loyalty.staff.rewards, rewardActions: draft.loyalty.staff.rewardActions },
        'loyalty.staff', 'data-staff-loyalty-rewards-copy', draft.loyalty.staff.rewards.newButton, locale,
      )}
      <hr>${renderReviewCopy(draft.loyalty.staff.rewardForm, 'loyalty.staff.rewardForm', 'data-staff-loyalty-reward-form-copy', draft.loyalty.staff.rewardForm.titleNew, locale)}
      <hr>${renderReviewCopy(draft.loyalty.staff.campaignDashboard, 'loyalty.staff.campaignDashboard', 'data-staff-campaign-dashboard-copy', draft.loyalty.staff.campaignDashboard.viewButton, locale)}
      <hr>${renderReviewCopy(draft.loyalty.staff.serve, 'loyalty.staff.serve', 'data-staff-serve-copy', draft.loyalty.staff.serve.title, locale)}
      <hr>${renderReviewCopy(
        { redeem: draft.loyalty.staff.redeem, redeemForm: draft.loyalty.staff.redeemForm },
        'loyalty.staff', 'data-staff-redemption-copy', draft.loyalty.staff.redeem.title, locale,
      )}
      <hr>${renderReviewCopy(
        Object.fromEntries(Object.entries(draft.loyalty.programmes).filter(([key]) => !['types', 'confirmLabel', 'activation', 'saved', 'preview', 'errors', 'issues', 'history', 'form', 'templates'].includes(key))),
        'loyalty.programmes', 'data-loyalty-programme-overview-copy', draft.loyalty.programmes.title, locale,
      )}
      <hr>${renderReviewCopy(draft.loyalty.programmes.types, 'loyalty.programmes.types', 'data-loyalty-programme-types-copy', draft.loyalty.programmes.cards.title, locale)}
      <hr>${renderReviewCopy(
        { confirmLabel: draft.loyalty.programmes.confirmLabel, activation: draft.loyalty.programmes.activation, saved: draft.loyalty.programmes.saved },
        'loyalty.programmes', 'data-loyalty-programme-lifecycle-copy', draft.loyalty.programmes.activation.title, locale,
      )}
      <hr>${renderReviewCopy(draft.loyalty.programmes.preview, 'loyalty.programmes.preview', 'data-loyalty-programme-preview-copy', draft.loyalty.programmes.preview.title, locale)}
      <hr>${renderReviewCopy(
        { errors: draft.loyalty.programmes.errors, issues: draft.loyalty.programmes.issues },
        'loyalty.programmes', 'data-loyalty-programme-validation-copy', draft.loyalty.programmes.title, locale,
      )}
      <hr>${renderReviewCopy(draft.loyalty.programmes.history, 'loyalty.programmes.history', 'data-loyalty-programme-history-copy', draft.loyalty.programmes.history.title, locale)}
      <hr>${renderReviewCopy(draft.loyalty.programmes.form, 'loyalty.programmes.form', 'data-loyalty-programme-form-copy', draft.loyalty.programmes.form.chooseReward, locale)}
      <hr>${renderReviewCopy(draft.loyalty.programmes.templates, 'loyalty.programmes.templates', 'data-loyalty-programme-template-copy', draft.loyalty.programmes.templates.title, locale)}
      <hr>${renderReviewCopy({ submit: draft.feedback.submit, notFound: draft.feedback.notFound }, 'feedback', 'data-public-feedback-copy', draft.feedback.submit.heading, locale)}
      <hr>${renderReviewCopy(draft.feedback.staff, 'feedback.staff', 'data-staff-feedback-copy', draft.feedback.staff.title, locale)}
      <hr>${renderReviewCopy(draft.feedback.formBuilder, 'feedback.formBuilder', 'data-feedback-form-builder-copy', draft.feedback.formBuilder.name, locale)}
      <hr>${renderReviewCopy(draft.loyalty.cardDesigner, 'loyalty.cardDesigner', 'data-loyalty-card-designer-copy', draft.loyalty.cardDesigner.title, locale)}
      <hr>${renderReviewCopy(draft.loyalty.automationBuilder, 'loyalty.automationBuilder', 'data-loyalty-automation-copy', draft.loyalty.automationBuilder.title, locale)}
      <hr>${renderReviewCopy(draft.loyalty.communicationsCentre, 'loyalty.communicationsCentre', 'data-loyalty-communications-copy', draft.loyalty.communicationsCentre.title, locale)}
      <hr>${renderReviewCopy(draft.loyalty.rfmSegments, 'loyalty.rfmSegments', 'data-loyalty-rfm-copy', draft.loyalty.rfmSegments.title, locale)}
      <hr>${renderReviewCopy(draft.loyalty.purchases, 'loyalty.purchases', 'data-loyalty-purchases-copy', draft.loyalty.purchases.title, locale)}
      <hr>${renderReviewCopy(draft.loyalty.integrationsCentre, 'loyalty.integrationsCentre', 'data-loyalty-integrations-copy', draft.loyalty.integrationsCentre.title, locale)}
      <hr>${renderReviewCopy(draft.loyalty.kioskTerminals, 'loyalty.kioskTerminals', 'data-loyalty-kiosk-terminals-copy', draft.loyalty.kioskTerminals.title, locale)}
      <hr>${renderReviewCopy(draft.loyalty.kioskOperational, 'loyalty.kioskOperational', 'data-loyalty-kiosk-operational-copy', draft.loyalty.kioskOperational.title, locale)}
      <hr>${renderReviewCopy(draft.loyalty.loyaltyAnalytics, 'loyalty.loyaltyAnalytics', 'data-loyalty-analytics-copy', draft.loyalty.loyaltyAnalytics.title, locale)}
      <hr>${renderReviewCopy(draft.loyalty.directory, 'loyalty.directory', 'data-loyalty-directory-copy', draft.loyalty.directory.title, locale)}
      <hr>${renderReviewCopy(Object.fromEntries(Object.entries(draft.businessCommunity).filter(([key]) => key !== 'posts')), 'businessCommunity', 'data-business-community-copy', draft.businessCommunity.title, locale)}
      <hr>${renderReviewCopy(draft.analytics, 'analytics', 'data-analytics-copy', draft.analytics.page.title, locale)}
      <hr>${renderReviewCopy(draft.notifications, 'notifications', 'data-notifications-copy', draft.notifications.staff.title, locale)}
      <hr>${renderReviewCopy(draft.dashboard, 'dashboard', 'data-dashboard-copy', draft.dashboard.nav.analytics, locale)}
      <hr>${renderReviewCopy(draft.businessCommunity.posts, 'businessCommunity.posts', 'data-business-community-posts-copy', draft.businessCommunity.posts.title, locale)}
      <hr>${renderReviewCopy(draft.messaging.staff, 'messaging.staff', 'data-staff-messages-copy', draft.messaging.staff.title, locale)}
      <hr>${renderReviewCopy(account.emailAuth, `${customer}.emailAuth`, 'data-customer-email-copy', account.emailAuth.signUpTitle)}
      <hr>${renderReviewCopy(account.accountRecovery, `${customer}.accountRecovery`, 'data-customer-recovery-copy', account.accountRecovery.title)}
      <hr>${renderReviewCopy(account.login, `${customer}.login`, 'data-customer-phone-login-copy', account.login.title)}
      <hr>${renderReviewCopy(account.phoneVerify, `${customer}.phoneVerify`, 'data-customer-phone-verify-copy', account.phoneVerify.title)}
      <hr>${renderReviewCopy(account.joinHub, `${customer}.joinHub`, 'data-customer-join-hub-copy', account.joinHub.title)}
      <hr>${renderReviewCopy(account.invite, `${customer}.invite`, 'data-customer-invite-copy', account.invite.signInTitle)}
      <hr>${renderReviewCopy(account.join, `${customer}.join`, 'data-customer-consent-copy', account.join.button)}
    </section>`;
  }).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tentaship · Batch 2 translation review</title>
<style>
:root{color-scheme:light dark;font:16px/1.6 system-ui,sans-serif}
*{box-sizing:border-box}
body{margin:0;background:#eef3f1;color:#122923}
main{max-width:72rem;margin:auto;padding:clamp(.75rem,3vw,2rem)}
section{background:#fff;border:1px solid #afc5b9;border-radius:1rem;padding:1rem;margin-block:1rem;overflow-wrap:anywhere}
.options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.75rem}
article{padding:.75rem;background:#e4f6ec;border-radius:.75rem}
dl{margin-block:.75rem}dd{margin-inline-start:0}.errors{border-inline-start:3px solid #b04c34;padding-inline-start:1.5rem}
.copy-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem}
.copy-row{border:1px solid currentColor;border-radius:.4rem;padding:.5rem;min-width:0}
.copy-row dt{font-size:.75rem}.copy-row dd{line-height:1.5}
@media(max-width:38rem){.copy-grid{grid-template-columns:1fr}}
.action{font-weight:700}h2,h3,h4{line-height:1.4}
@media(max-width:38rem){.options{grid-template-columns:1fr}}
@media(prefers-color-scheme:dark){body{background:#12241e;color:#f2fbf6}section{background:#1c3129;border-color:#536c60}article{background:#29483a}}
</style>
<main><h1>Tentaship · Batch 2 translation review</h1><p>Offline specimens only. Drafts are not published, not available for selection, and not linguistically reviewed. The substituted password length, date, phone and names below are specimens, not runtime values. Terms, privacy and membership consent copy are unapproved drafts.</p>${cards}</main></html>`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = readEntryReview();
  if (report.errors.length) {
    console.error(report.errors.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(`${report.dossiers.length} draft locales: ${report.scopedKeys}/${report.totalSourceKeys} source keys each; ${report.dossiers.length * report.scopedKeys} checked strings. This check activates no locale.`);
    const command = process.argv[2];
    if (['--coverage', '--combined-coverage', '--require-complete'].includes(command)) {
      const combined = command !== '--coverage';
      const coverage = combined ? reportCombinedCoverage(report) : reportFullCoverage(report);
      console.log(`${combined ? 'Combined full-app' : 'Full-app'} draft coverage: ${coverage.translated}/${coverage.expected}; ${coverage.remaining} missing. This check approves and activates nothing; availability comes only from the registry release records.`);
      if (command !== '--require-complete') {
        if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(coverage, null, 2) + '\n', { flag: 'wx' });
      } else if (!coverage.allDrafted) {
        process.exitCode = 1;
      }
    } else if (command) {
      writeFileSync(command, renderEntryPreview(report.dossiers), { flag: 'wx' });
    }
  }
}
