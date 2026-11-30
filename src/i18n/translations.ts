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
  },
};
