import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { LanguageProvider } from './i18n/LanguageContext';
import { AuthProvider } from './contexts/AuthContext';
import { AppShell } from './components/layout/AppShell';
import { RequireAuth } from './components/auth/RequireAuth';
import { HomePage } from './pages/HomePage';
import { Skeleton } from './components/ui/Skeleton';

const MatchesPage = lazy(() =>
  import('./pages/MatchesPage').then((m) => ({ default: m.MatchesPage }))
);
const LiveMatchPage = lazy(() =>
  import('./pages/LiveMatchPage').then((m) => ({ default: m.LiveMatchPage }))
);
const ScoringConsolePage = lazy(() =>
  import('./pages/ScoringConsolePage').then((m) => ({ default: m.ScoringConsolePage }))
);
const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage }))
);
const AuthPage = lazy(() =>
  import('./pages/AuthPage').then((m) => ({ default: m.AuthPage }))
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const InviteAcceptPage = lazy(() =>
  import('./pages/InviteAcceptPage').then((m) => ({ default: m.InviteAcceptPage }))
);
const TournamentsPage = lazy(() =>
  import('./pages/DirectoryPages').then((m) => ({ default: m.TournamentsPage }))
);
const TournamentDetailPage = lazy(() =>
  import('./pages/DirectoryPages').then((m) => ({ default: m.TournamentDetailPage }))
);
const TeamsPage = lazy(() =>
  import('./pages/DirectoryPages').then((m) => ({ default: m.TeamsPage }))
);
const TeamProfilePage = lazy(() =>
  import('./pages/DirectoryPages').then((m) => ({ default: m.TeamProfilePage }))
);
const PlayersPage = lazy(() =>
  import('./pages/DirectoryPages').then((m) => ({ default: m.PlayersPage }))
);
const PlayerProfilePage = lazy(() =>
  import('./pages/DirectoryPages').then((m) => ({ default: m.PlayerProfilePage }))
);
const SearchPage = lazy(() =>
  import('./pages/DirectoryPages').then((m) => ({ default: m.SearchPage }))
);
const AboutPage = lazy(() =>
  import('./pages/DirectoryPages').then((m) => ({ default: m.AboutPage }))
);
const ContactPage = lazy(() =>
  import('./pages/DirectoryPages').then((m) => ({ default: m.ContactPage }))
);
const PrivacyPage = lazy(() =>
  import('./pages/DirectoryPages').then((m) => ({ default: m.PrivacyPage }))
);
const NotFoundPage = lazy(() =>
  import('./pages/DirectoryPages').then((m) => ({ default: m.NotFoundPage }))
);
const OverlayPage = lazy(() =>
  import('./pages/OverlayPage').then((m) => ({ default: m.OverlayPage }))
);

const RouteFallback: React.FC = () => (
  <div className="space-y-4 py-4">
    <Skeleton className="h-10 w-64" />
    <Skeleton className="h-32 w-full" />
    <Skeleton className="h-48 w-full" />
  </div>
);

export default function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route
              path="/overlay/:matchId"
              element={
                <Suspense fallback={null}>
                  <OverlayPage />
                </Suspense>
              }
            />
            <Route
              path="*"
              element={
                <AppShell>
                  <Suspense fallback={<RouteFallback />}>
                    <Routes>
                      <Route path="/" element={<HomePage />} />
                      <Route path="/matches" element={<MatchesPage />} />
                      <Route path="/match/:matchId" element={<LiveMatchPage />} />
                      <Route path="/matches/:matchId" element={<LiveMatchPage />} />
                      <Route path="/auth" element={<AuthPage />} />
                      <Route path="/profile" element={<ProfilePage />} />
                      <Route path="/invite/:token" element={<InviteAcceptPage />} />
                      <Route
                        path="/scorer"
                        element={
                          <RequireAuth>
                            <ScoringConsolePage />
                          </RequireAuth>
                        }
                      />
                      <Route
                        path="/admin"
                        element={
                          <RequireAuth>
                            <AdminDashboardPage />
                          </RequireAuth>
                        }
                      />
                      <Route
                        path="/my-matches"
                        element={
                          <RequireAuth>
                            <AdminDashboardPage />
                          </RequireAuth>
                        }
                      />
                      <Route path="/tournaments" element={<TournamentsPage />} />
                      <Route path="/tournaments/:tournamentId" element={<TournamentDetailPage />} />
                      <Route path="/teams" element={<TeamsPage />} />
                      <Route path="/teams/:teamId" element={<TeamProfilePage />} />
                      <Route path="/players" element={<PlayersPage />} />
                      <Route path="/players/:playerId" element={<PlayerProfilePage />} />
                      <Route path="/search" element={<SearchPage />} />
                      <Route path="/about" element={<AboutPage />} />
                      <Route path="/contact" element={<ContactPage />} />
                      <Route path="/privacy" element={<PrivacyPage />} />
                      <Route path="*" element={<NotFoundPage />} />
                    </Routes>
                  </Suspense>
                </AppShell>
              }
            />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </LanguageProvider>
  );
}
