-- ============================================================================
-- LocalKhela Seed Data (Safe Public Sample Fixtures; No Passwords/Secrets)
-- ============================================================================

INSERT INTO public.tournaments (id, name, slug, format_label, default_overs_limit, default_players_per_side, season_label, is_public)
VALUES
  ('11111111-1111-4111-8111-111111111101', 'Cumilla Floodlight T10 Cup', 'cumilla-floodlight-t10-2026', 'T10', 10, 11, '2026', true),
  ('11111111-1111-4111-8111-111111111102', 'Sylhet Valley Night T20', 'sylhet-valley-t20-2026', 'T20', 20, 11, '2026', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.teams (id, name, short_name, city, primary_color)
VALUES
  ('22222222-2222-4222-8222-222222222201', 'Meghna Royals XI', 'MGR', 'Cumilla', '#15803D'),
  ('22222222-2222-4222-8222-222222222202', 'Gomti Strikers', 'GMT', 'Cumilla', '#1D4ED8'),
  ('22222222-2222-4222-8222-222222222203', 'Surma Warriors', 'SRM', 'Sylhet', '#047857'),
  ('22222222-2222-4222-8222-222222222204', 'Tea Garden XI', 'TGX', 'Srimangal', '#B45309')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.players (id, team_id, full_name, batting_style, bowling_style, jersey_number)
VALUES
  ('33333333-3333-4333-8333-333333333301', '22222222-2222-4222-8222-222222222202', 'Tanvir Hasan', 'Right-hand bat', 'Right-arm offbreak', 7),
  ('33333333-3333-4333-8333-333333333302', '22222222-2222-4222-8222-222222222202', 'Rashedul Islam', 'Left-hand bat', NULL, 18),
  ('33333333-3333-4333-8333-333333333303', '22222222-2222-4222-8222-222222222201', 'Arifur Rahman', 'Right-hand bat', 'Right-arm fast-medium', 24),
  ('33333333-3333-4333-8333-333333333304', '22222222-2222-4222-8222-222222222201', 'Farhan Ahmed', 'Right-hand bat', 'Left-arm orthodox', 11)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.matches (
  id, tournament_id, title, format_label, overs_limit, players_per_side,
  team_a_id, team_b_id, venue, scheduled_at, status, is_public
)
VALUES
  (
    '44444444-4444-4444-8444-444444444401',
    '11111111-1111-4111-8111-111111111101',
    'Meghna Royals XI vs Gomti Strikers — Final',
    'T10', 10, 11,
    '22222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222202',
    'Dharmasagar Outer Ground, Cumilla',
    '2026-11-26T13:30:00Z',
    'scheduled',
    true
  )
ON CONFLICT (id) DO NOTHING;
