export interface NavItem {
  id: 'home' | 'matches' | 'scorer' | 'admin' | 'about';
  path: string;
  labelKey: 'navHome' | 'navMatches' | 'navScorer' | 'navAdmin' | 'navAbout';
}

export const PRIMARY_NAV_ITEMS: NavItem[] = [
  { id: 'home', path: '/', labelKey: 'navHome' },
  { id: 'matches', path: '/matches', labelKey: 'navMatches' },
  { id: 'scorer', path: '/scorer', labelKey: 'navScorer' },
  { id: 'admin', path: '/admin', labelKey: 'navAdmin' },
  { id: 'about', path: '/about', labelKey: 'navAbout' },
];

export const MOBILE_TAB_ITEMS: NavItem[] = [
  { id: 'home', path: '/', labelKey: 'navHome' },
  { id: 'matches', path: '/matches', labelKey: 'navMatches' },
  { id: 'scorer', path: '/scorer', labelKey: 'navScorer' },
  { id: 'admin', path: '/admin', labelKey: 'navAdmin' },
];
