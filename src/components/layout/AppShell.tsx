import React from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Home, Radio, ClipboardEdit, Shield, Globe } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useAuth } from '../../contexts/AuthContext';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { OfflineIndicator } from '../pwa/OfflineIndicator';
import { MOBILE_TAB_ITEMS, PRIMARY_NAV_ITEMS } from './navigation';

const MOBILE_ICONS = {
  home: Home,
  matches: Radio,
  scorer: ClipboardEdit,
  admin: Shield,
  about: Home,
} as const;

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { language, toggleLanguage, t } = useLanguage();
  const { user, profile } = useAuth();
  const { isInstallable, isInstalled, isIOS } = usePWAInstall();
  const location = useLocation();

  const showInstallInMobileHeader = !isInstalled && (isInstallable || isIOS);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex flex-col bg-[#0B1324] text-[#F8FAFC]">
      {/* Desktop Header — Strict 3-zone Top Bar Contract */}
      <header className="hidden md:block sticky top-0 z-30 bg-[#0B1324]/95 backdrop-blur-md border-b border-white/10">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <Link
            to="/"
            className="font-display text-2xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E] rounded-md px-1"
          >
            {t.brandName}
          </Link>

          {/* Zone 2: 5 concise single-line text nav links */}
          <nav aria-label="Primary navigation" className="flex items-center gap-6">
            {PRIMARY_NAV_ITEMS.map((item) => (
              <NavLink
                key={item.id}
                to={item.path}
                end={item.path === '/'}
                className={({ isActive }) =>
                  `text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E] ${
                    isActive
                      ? 'text-white border-[#22C55E]'
                      : 'text-[#94A3B8] border-transparent hover:text-white hover:border-white/30'
                  }`
                }
              >
                {t[item.labelKey]}
              </NavLink>
            ))}
          </nav>

          {/* Zone 3: Single primary action (Auth / Profile) */}
          <div className="flex items-center shrink-0">
            <Link
              to={user ? '/profile' : '/auth'}
              className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold whitespace-nowrap shrink-0 max-w-[160px] truncate transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]"
            >
              {user ? (profile?.display_name ?? 'Profile') : 'Sign In'}
            </Link>
          </div>
        </div>
      </header>

      {/* Mobile Sticky Top App Bar (48px) */}
      <header className="md:hidden sticky top-0 z-30 h-12 bg-[#0B1324]/95 backdrop-blur-md border-b border-white/10 px-4 flex items-center justify-between gap-4">
        <Link
          to="/"
          className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          {t.brandName}
        </Link>

        <div className="flex items-center gap-2 shrink-0">
          {showInstallInMobileHeader ? (
            <PWAInstallButton compact />
          ) : (
            <Link
              to={user ? '/profile' : '/auth'}
              className="min-h-[36px] px-3 flex items-center rounded-lg bg-[#172542] border border-white/10 text-xs font-medium text-white whitespace-nowrap shrink-0"
            >
              {user ? 'Profile' : 'Sign In'}
            </Link>
          )}
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="flex-1 w-full min-w-0 max-w-7xl mx-auto px-4 sm:px-6 py-5 sm:py-8 pb-20 md:pb-12">
        {children}
      </main>

      {/* Footer */}
      <footer className="border-t border-white/10 bg-[#0B1324] mb-14 md:mb-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#94A3B8]">
          <div className="space-y-1">
            <p className="font-medium text-[#CBD5E1]">{t.footerRights}</p>
            <p>{t.tagline}</p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Link to="/tournaments" className="hover:text-white transition-colors whitespace-nowrap">
              {t.tournaments}
            </Link>
            <Link to="/teams" className="hover:text-white transition-colors whitespace-nowrap">
              {t.teams}
            </Link>
            <Link to="/players" className="hover:text-white transition-colors whitespace-nowrap">
              {t.players}
            </Link>
            <Link to="/search" className="hover:text-white transition-colors whitespace-nowrap">
              {t.search}
            </Link>
            <Link to={user ? '/profile' : '/auth'} className="hover:text-white transition-colors whitespace-nowrap">
              {user ? 'Profile' : 'Sign In'}
            </Link>
            <Link to="/about" className="hover:text-white transition-colors whitespace-nowrap">
              {t.navAbout}
            </Link>
            <Link to="/contact" className="hover:text-white transition-colors whitespace-nowrap">
              {t.contact}
            </Link>
            <Link to="/privacy" className="hover:text-white transition-colors whitespace-nowrap">
              {t.privacy}
            </Link>
            <button
              type="button"
              onClick={toggleLanguage}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#111C33] border border-white/10 text-[#F8FAFC] hover:border-white/25 transition-colors whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-[#22C55E]" aria-hidden="true" />
              <span>{language === 'en' ? 'বাংলায় দেখুন' : 'Switch to English'}</span>
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Tab Bar (56px) */}
      <nav
        aria-label="Mobile bottom navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0B1324]/95 backdrop-blur-md border-t border-white/10 pb-safe"
      >
        <div className="grid grid-cols-4 h-14 items-center">
          {MOBILE_TAB_ITEMS.map((item) => {
            const Icon = MOBILE_ICONS[item.id];
            const isActive =
              item.path === '/'
                ? location.pathname === '/'
                : location.pathname.startsWith(item.path) ||
                  (item.path === '/matches' && location.pathname.startsWith('/match/'));

            return (
              <Link
                key={item.id}
                to={item.path}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  isActive ? 'text-[#22C55E]' : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="whitespace-nowrap">{t[item.labelKey]}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
};
