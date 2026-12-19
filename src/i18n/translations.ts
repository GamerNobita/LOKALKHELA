export type Language = 'en' | 'bn';

export interface TranslationDictionary {
  brandName: string;
  tagline: string;
  navHome: string;
  navMatches: string;
  navScorer: string;
  navAdmin: string;
  navAbout: string;
  actionOpenScorer: string;
  installApp: string;
  installOnIOS: string;
  languageLabel: string;
  heroTitle: string;
  heroSubtitle: string;
  heroPrimaryCta: string;
  heroSecondaryCta: string;
  sampleBannerTitle: string;
  sampleBannerDesc: string;
  featuredLiveHeading: string;
  upcomingHeading: string;
  recentResultsHeading: string;
  viewMatchCenter: string;
  allMatches: string;
  filterAll: string;
  filterLive: string;
  filterUpcoming: string;
  filterCompleted: string;
  searchPlaceholder: string;
  noMatchesFound: string;
  overs: string;
  target: string;
  crr: string;
  rrr: string;
  battingScorecard: string;
  bowlingFigures: string;
  thisOver: string;
  ballByBall: string;
  videoAreaTitle: string;
  videoAreaNote: string;
  scorerConsoleTitle: string;
  scorerPreviewNote: string;
  striker: string;
  nonStriker: string;
  bowler: string;
  runsHeading: string;
  extrasAndWicketHeading: string;
  undoLast: string;
  clearPreview: string;
  adminDashboardTitle: string;
  adminPreviewNote: string;
  quickActions: string;
  createMatchAction: string;
  manageTeamsAction: string;
  inviteScorerAction: string;
  streamSetupAction: string;
  encoderReadinessTitle: string;
  freeTierTitle: string;
  offlineBanner: string;
  footerRights: string;
  tournaments: string;
  teams: string;
  players: string;
  search: string;
  contact: string;
  privacy: string;
  fallOfWickets: string;
  partnerships: string;
  overHistory: string;
  inningsLabel: string;
  previousPage: string;
  nextPage: string;
  careerStats: string;
  standings: string;
  matchCalendarTitle: string;
  matchCalendarSubtitle: string;
  allUpcomingDates: string;
  pickDateLabel: string;
  noUpcomingOnDate: string;
  showAllUpcoming: string;
  scheduledMatchesCount: string;
  teamsTabLabel: string;
  teamCreatorTitle: string;
  teamCreatorSubtitle: string;
  addStandalonePlayer: string;
  noAccountRequiredNote: string;
  transferPlayer: string;
  matchWizardTitle: string;
  matchWizardSubtitle: string;
  stepTeamsFormat: string;
  stepVenueSchedule: string;
  stepSquadImpact: string;
  stepTossRulesReview: string;
  impactPlayerTitle: string;
  impactCandidatesNote: string;
  impactSubHistoryTitle: string;
  powerplayActiveLabel: string;
  runOutEndLabel: string;
  strikerEndLabel: string;
  nonStrikerEndLabel: string;
  superOverLabel: string;
  startSuperOverAction: string;
  playingXiLabel: string;
  substitutesLabel: string;
  impactCandidatesLabel: string;
  impactLimitLabel: string;
  impactLimitHelp: string;
  rulesLockedBadge: string;
  reverseSubAction: string;
  highlightsTitle: string;
  markHighlightLabel: string;
  replayCapabilityNote: string;
  homeQuickActionsLabel: string;
  homeCreateMatchTitle: string;
  homeCreateMatchDesc: string;
  homeCreateMatchCta: string;
  homeCreateTeamTitle: string;
  homeCreateTeamDesc: string;
  homeCreateTeamCta: string;
  homeSignInHint: string;
}

export const TRANSLATIONS: Record<Language, TranslationDictionary> = {
  en: {
    brandName: 'LocalKhela',
    tagline: 'Cricket. Live. Together.',
    navHome: 'Home',
    navMatches: 'Matches',
    navScorer: 'Scorer',
    navAdmin: 'Match Hub',
    navAbout: 'About',
    actionOpenScorer: 'Scorer Console',
    installApp: 'Install App',
    installOnIOS: 'Install on iOS',
    languageLabel: 'Language',
    heroTitle: 'Neighborhood Cricket. Broadcast Ready from Your Phone.',
    heroSubtitle:
      'Live ball-by-ball scoring, public match scorecards, and external encoder companion workflows built for Android-first community tournaments.',
    heroPrimaryCta: 'Open Live Match',
    heroSecondaryCta: 'Open Scorer Console',
    sampleBannerTitle: 'Sample Match Preview Mode (Supabase Not Connected)',
    sampleBannerDesc:
      'Displaying built-in sample fixtures for layout and offline preview. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to load live tournament matches.',
    featuredLiveHeading: 'Featured Live Match',
    upcomingHeading: 'Upcoming Fixtures',
    recentResultsHeading: 'Recent Results',
    viewMatchCenter: 'Open Match Center',
    allMatches: 'Browse All Matches',
    filterAll: 'All',
    filterLive: 'Live',
    filterUpcoming: 'Upcoming',
    filterCompleted: 'Results',
    searchPlaceholder: 'Search team, tournament, or ground...',
    noMatchesFound: 'No matches found matching your filter.',
    overs: 'Overs',
    target: 'Target',
    crr: 'CRR',
    rrr: 'RRR',
    battingScorecard: 'Batting Scorecard',
    bowlingFigures: 'Bowling Figures',
    thisOver: 'This Over',
    ballByBall: 'Ball-by-Ball Commentary',
    videoAreaTitle: 'YouTube Live & Broadcast Player',
    videoAreaNote:
      'External YouTube Live player and Facebook watch link stay decoupled so the live scorecard remains fast even on low bandwidth.',
    scorerConsoleTitle: 'Mobile Scoring Console',
    scorerPreviewNote:
      'Touch-ergonomic scoring console backed by the validated cricket domain engine and PostgreSQL optimistic concurrency.',
    striker: 'Striker',
    nonStriker: 'Non-Striker',
    bowler: 'Bowler',
    runsHeading: 'Bat Runs',
    extrasAndWicketHeading: 'Extras & Events',
    undoLast: 'Undo Last Ball',
    clearPreview: 'Reset Local Innings',
    adminDashboardTitle: 'My Match Hub',
    adminPreviewNote:
      'Match Owner workspace for creating matches, setting up teams, inviting match scorers, and configuring your streams.',
    quickActions: 'Core Workflows',
    createMatchAction: 'Create Match',
    manageTeamsAction: 'Teams & Squads',
    inviteScorerAction: 'Scorer Invites',
    streamSetupAction: 'Stream Profiles',
    encoderReadinessTitle: 'Android Broadcast Checklist',
    freeTierTitle: 'Zero-Budget Free Tier Guardrails',
    offlineBanner: 'Offline Mode — Showing cached app shell only.',
    footerRights: 'LocalKhela · Zero-budget community cricket platform.',
    tournaments: 'Tournaments',
    teams: 'Teams',
    players: 'Players',
    search: 'Search',
    contact: 'Contact',
    privacy: 'Privacy',
    fallOfWickets: 'Fall of Wickets',
    partnerships: 'Partnerships',
    overHistory: 'Over History',
    inningsLabel: 'Innings',
    previousPage: 'Previous',
    nextPage: 'Next',
    careerStats: 'Career Statistics',
    standings: 'Points & Results',
    matchCalendarTitle: 'Match Calendar',
    matchCalendarSubtitle: 'Scroll dates or pick a day to jump to upcoming fixtures',
    allUpcomingDates: 'All Upcoming',
    pickDateLabel: 'Jump to date',
    noUpcomingOnDate: 'No upcoming matches scheduled on this date.',
    showAllUpcoming: 'Show all upcoming matches',
    scheduledMatchesCount: 'fixtures',
    teamsTabLabel: 'Teams & Players',
    teamCreatorTitle: 'Teams & Standalone Rosters',
    teamCreatorSubtitle: 'Create clubs and manage player profiles — players never need a LocalKhela account.',
    addStandalonePlayer: 'Add Player (No Login Needed)',
    noAccountRequiredNote: 'Roster-only players can be added, edited, and transferred without creating user accounts.',
    transferPlayer: 'Transfer Team',
    matchWizardTitle: 'Guided Match Creation',
    matchWizardSubtitle: 'Set teams, format, venue, Playing XI, optional Impact Candidates, toss, and rules.',
    stepTeamsFormat: '1. Teams & Format',
    stepVenueSchedule: '2. Venue & Time',
    stepSquadImpact: '3. Playing XI & Impact',
    stepTossRulesReview: '4. Rules, Toss & Review',
    impactPlayerTitle: 'Impact Player Substitution',
    impactCandidatesNote: 'Nominate up to 5 Impact Player candidates per side separate from the Playing XI.',
    impactSubHistoryTitle: 'Impact Player & Squad History',
    powerplayActiveLabel: 'Powerplay Active',
    runOutEndLabel: 'Run-Out End',
    strikerEndLabel: 'Striker End',
    nonStrikerEndLabel: 'Non-Striker End',
    superOverLabel: 'Super Over',
    startSuperOverAction: 'Start Super Over',
    playingXiLabel: 'Playing XI',
    substitutesLabel: 'Substitutes',
    impactCandidatesLabel: 'Impact Candidates (Max 5)',
    impactLimitLabel: 'Impact Substitutions Allowed Per Team',
    impactLimitHelp:
      'Choose 1 to 5. This same limit caps both nominated Impact Candidates and substitutions per team, and locks once the match starts.',
    rulesLockedBadge: 'Rules Locked (Match Started)',
    reverseSubAction: 'Void / Reverse Sub',
    highlightsTitle: 'Match Highlights Timeline',
    markHighlightLabel: 'Quick-Mark Highlight',
    replayCapabilityNote:
      'Highlight timestamps stay synced with the live scorecard. Video replay clips require connecting an external encoder replay provider.',
    homeQuickActionsLabel: 'Get Started',
    homeCreateMatchTitle: 'Create Match',
    homeCreateMatchDesc:
      'Launch the 4-step wizard with existing teams or quick-create a new team.',
    homeCreateMatchCta: 'Start Match Setup',
    homeCreateTeamTitle: 'Create Team',
    homeCreateTeamDesc:
      'Create teams and add players manually — no LocalKhela account needed.',
    homeCreateTeamCta: 'Open Team Manager',
    homeSignInHint: 'Sign in to continue',
  },
  bn: {
    brandName: 'LocalKhela',
    tagline: 'ক্রিকেট. লাইভ. একসাথে।',
    navHome: 'হোম',
    navMatches: 'ম্যাচ',
    navScorer: 'স্কোরার',
    navAdmin: 'ম্যাচ হাব',
    navAbout: 'সম্পর্কে',
    actionOpenScorer: 'স্কোরিং কনসোল',
    installApp: 'অ্যাপ ইনস্টল',
    installOnIOS: 'iOS ইনস্টল',
    languageLabel: 'ভাষা',
    heroTitle: 'পাড়ার ক্রিকেট, সরাসরি আপনার মোবাইল থেকেই ব্রডকাস্ট রেডি।',
    heroSubtitle:
      'অ্যান্ড্রয়েড ফোনের জন্য তৈরি লাইভ বল-বাই-বল স্কোরিং, পাবলিক স্কোরকার্ড এবং এক্সটার্নাল এনকোডার সাপোর্ট।',
    heroPrimaryCta: 'লাইভ ম্যাচ দেখুন',
    heroSecondaryCta: 'স্কোরার কনসোল',
    sampleBannerTitle: 'নমুনা ম্যাচ প্রিভিউ মোড (Supabase সংযুক্ত নয়)',
    sampleBannerDesc:
      'লেআউট ও অফলাইন প্রিভিউয়ের জন্য নমুনা ম্যাচ দেখানো হচ্ছে। লাইভ টুর্নামেন্ট ডেটার জন্য VITE_SUPABASE_URL এবং VITE_SUPABASE_ANON_KEY যুক্ত করুন।',
    featuredLiveHeading: 'চলমান লাইভ ম্যাচ',
    upcomingHeading: 'আসন্ন ম্যাচসমূহ',
    recentResultsHeading: 'সাম্প্রতিক ফলাফল',
    viewMatchCenter: 'ম্যাচ সেন্টার খুলুন',
    allMatches: 'সব ম্যাচ দেখুন',
    filterAll: 'সব',
    filterLive: 'লাইভ',
    filterUpcoming: 'আসন্ন',
    filterCompleted: 'ফলাফল',
    searchPlaceholder: 'দল, টুর্নামেন্ট বা মাঠ খুঁজুন...',
    noMatchesFound: 'আপনার খোঁজা অনুযায়ী কোনো ম্যাচ পাওয়া যায়নি।',
    overs: 'ওভার',
    target: 'টার্গেট',
    crr: 'সিআরআর',
    rrr: 'আরআরআর',
    battingScorecard: 'ব্যাটিং স্কোরকার্ড',
    bowlingFigures: 'বোলিং পরিসংখ্যান',
    thisOver: 'চলতি ওভার',
    ballByBall: 'বল-বাই-বল ধারাবিবরণী',
    videoAreaTitle: 'ইউটিউব লাইভ ও ব্রডকাস্ট প্লেয়ার',
    videoAreaNote:
      'ইউটিউব লাইভ প্লেয়ার ও ফেসবুক লিংক আলাদাভাবে চলে, তাই ভিডিও অফলাইন বা ধীর হলেও স্কোরকার্ড দ্রুত আপডেট হয়।',
    scorerConsoleTitle: 'মোবাইল স্কোরিং কনসোল',
    scorerPreviewNote:
      'মোবাইল-বান্ধব স্কোরিং কনসোল, যা ক্রিকেট ইঞ্জিন ও PostgreSQL দ্বারা পরিচালিত।',
    striker: 'স্ট্রাইকার',
    nonStriker: 'নন-স্ট্রাইকার',
    bowler: 'বোলার',
    runsHeading: 'ব্যাট রান',
    extrasAndWicketHeading: 'অতিরিক্ত ও ইভেন্ট',
    undoLast: 'শেষ বল বাতিল',
    clearPreview: 'রিসেট করুন',
    adminDashboardTitle: 'আমার ম্যাচ হাব',
    adminPreviewNote:
      'ম্যাচ তৈরি, দল গঠন, স্কোরার আমন্ত্রণ এবং আপনার লাইভ স্ট্রিম নিয়ন্ত্রণের ব্যক্তিগত ম্যাচ মালিকানা কেন্দ্র।',
    quickActions: 'মূল কার্যক্রম',
    createMatchAction: 'নতুন ম্যাচ',
    manageTeamsAction: 'দল ও খেলোয়াড়',
    inviteScorerAction: 'স্কোরার আমন্ত্রণ',
    streamSetupAction: 'স্ট্রিম প্রোফাইল',
    encoderReadinessTitle: 'অ্যান্ড্রয়েড ব্রডকাস্ট চেকলিস্ট',
    freeTierTitle: 'জিরো-বাজেট ফ্রি টিয়ার সুরক্ষা',
    offlineBanner: 'অফলাইন মোড — ক্যাশ করা অ্যাপ শেল দেখানো হচ্ছে।',
    footerRights: 'LocalKhela · জিরো-বাজেট কমিউনিটি ক্রিকেট প্ল্যাটফর্ম।',
    tournaments: 'টুর্নামেন্ট',
    teams: 'দলসমূহ',
    players: 'খেলোয়াড়',
    search: 'অনুসন্ধান',
    contact: 'যোগাযোগ',
    privacy: 'গোপনীয়তা',
    fallOfWickets: 'উইকেট পতন',
    partnerships: 'জুটি (পার্টনারশিপ)',
    overHistory: 'ওভার ইতিহাস',
    inningsLabel: 'ইনিংস',
    previousPage: 'পূর্ববর্তী',
    nextPage: 'পরবর্তী',
    careerStats: 'ক্যারিয়ার পরিসংখ্যান',
    standings: 'পয়েন্ট ও ফলাফল',
    matchCalendarTitle: 'ম্যাচ ক্যালেন্ডার',
    matchCalendarSubtitle: 'আসন্ন ম্যাচ দেখতে তারিখ স্লাইড বা নির্বাচন করুন',
    allUpcomingDates: 'সব আসন্ন',
    pickDateLabel: 'তারিখ বাছুন',
    noUpcomingOnDate: 'এই তারিখে কোনো আসন্ন ম্যাচ নির্ধারিত নেই।',
    showAllUpcoming: 'সব আসন্ন ম্যাচ দেখুন',
    scheduledMatchesCount: 'ম্যাচ',
    teamsTabLabel: 'দল ও খেলোয়াড়',
    teamCreatorTitle: 'দল ও খেলোয়াড় প্রোফাইল',
    teamCreatorSubtitle: 'নতুন দল তৈরি করুন এবং খেলোয়াড় যোগ করুন — খেলোয়াড়দের আলাদা অ্যাকাউন্ট লাগবে না।',
    addStandalonePlayer: 'খেলোয়াড় যোগ (অ্যাকাউন্ট ছাড়া)',
    noAccountRequiredNote: 'রোস্টার-ভিত্তিক খেলোয়াড়দের কোনো লগইন অ্যাকাউন্ট ছাড়াই যোগ, সম্পাদনা ও দলবদল করা যাবে।',
    transferPlayer: 'দল পরিবর্তন',
    matchWizardTitle: 'সহজ ম্যাচ তৈরি',
    matchWizardSubtitle: 'দল, ফরম্যাট, মাঠ, একাদশ, ইমপ্যাক্ট প্লেয়ার, টস এবং নিয়ম সহজে নির্ধারণ করুন।',
    stepTeamsFormat: '১. দল ও ফরম্যাট',
    stepVenueSchedule: '২. মাঠ ও সময়',
    stepSquadImpact: '৩. একাদশ ও ইমপ্যাক্ট',
    stepTossRulesReview: '৪. নিয়ম, টস ও রিভিউ',
    impactPlayerTitle: 'ইমপ্যাক্ট প্লেয়ার বদলি',
    impactCandidatesNote: 'প্রতি দলে মূল একাদশের বাইরে সর্বোচ্চ ৫ জন ইমপ্যাক্ট প্লেয়ার মনোনীত করুন।',
    impactSubHistoryTitle: 'ইমপ্যাক্ট প্লেয়ার ও বদলি ইতিহাস',
    powerplayActiveLabel: 'পাওয়ারপ্লে চলমান',
    runOutEndLabel: 'রান-আউট প্রান্ত',
    strikerEndLabel: 'স্ট্রাইকার প্রান্ত',
    nonStrikerEndLabel: 'নন-স্ট্রাইকার প্রান্ত',
    superOverLabel: 'সুপার ওভার',
    startSuperOverAction: 'সুপার ওভার শুরু করুন',
    playingXiLabel: 'মূল একাদশ',
    substitutesLabel: 'বদলি খেলোয়াড়',
    impactCandidatesLabel: 'ইমপ্যাক্ট প্রার্থী (সর্বোচ্চ ৫)',
    impactLimitLabel: 'প্রতি দলে অনুমোদিত ইমপ্যাক্ট বদলি সংখ্যা',
    impactLimitHelp:
      '১ থেকে ৫ নির্বাচন করুন। এই একই সীমা প্রতি দলের ইমপ্যাক্ট প্রার্থী ও বদলি সংখ্যা নির্ধারণ করে এবং ম্যাচ শুরু হলে লক হয়ে যায়।',
    rulesLockedBadge: 'নিয়ম লক (ম্যাচ শুরু হয়েছে)',
    reverseSubAction: 'ভুল বদলি বাতিল',
    highlightsTitle: 'ম্যাচ হাইলাইটস টাইমলাইন',
    markHighlightLabel: 'হাইলাইট মার্ক করুন',
    replayCapabilityNote:
      'হাইলাইট সময়রেখা লাইভ স্কোরকার্ডের সাথে সিঙ্ক থাকে। ভিডিও রিপ্লে ক্লিপের জন্য এক্সটার্নাল এনকোডার রিপ্লে প্রোভাইডার প্রয়োজন।',
    homeQuickActionsLabel: 'দ্রুত শুরু করুন',
    homeCreateMatchTitle: 'নতুন ম্যাচ তৈরি',
    homeCreateMatchDesc:
      'বিদ্যমান দল দিয়ে অথবা দ্রুত নতুন দল তৈরি করে ৪ ধাপে ম্যাচ শুরু করুন।',
    homeCreateMatchCta: 'ম্যাচ সেটআপ শুরু করুন',
    homeCreateTeamTitle: 'নতুন দল তৈরি',
    homeCreateTeamDesc:
      'দল তৈরি করুন এবং অ্যাকাউন্ট ছাড়াই ম্যানুয়ালি খেলোয়াড় যোগ করুন।',
    homeCreateTeamCta: 'টিম ম্যানেজার খুলুন',
    homeSignInHint: 'চালিয়ে যেতে সাইন ইন করুন',
  },
};
