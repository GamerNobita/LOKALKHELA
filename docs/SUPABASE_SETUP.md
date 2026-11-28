# LocalKhela — Android-Only Supabase Setup & Google OAuth Guide

You can complete every step below from **Chrome on your Android phone** at zero cost using the Supabase free tier.

## 1. Create Your Free Supabase Project
1. Open `https://supabase.com` in Chrome on your phone and sign in.
2. Tap **New Project**, choose an organization, name it `LocalKhela`, select the closest region (e.g., `ap-southeast-1` Singapore), and generate a strong database password (store it in your password manager).
3. Wait ~1–2 minutes for provisioning.

## 2. Apply SQL Migrations (Phone Browser)
1. In the Supabase Dashboard sidebar, tap **SQL Editor** → **New Query**.
2. Copy and run each file in order:
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_rls_policies.sql`
   - `supabase/migrations/003_security_and_scoring_functions.sql`
   - *(Optional sample teams/matches)* `supabase/seed.sql`

## 3. Promote Your First Owner Account
1. Sign up once inside the LocalKhela app (`/auth`).
2. In Supabase **SQL Editor**, run one query with your account email to claim the initial `owner` role:
   ```sql
   UPDATE public.profiles
   SET role = 'owner', is_approved = true
   WHERE id = (SELECT id FROM auth.users WHERE email = 'your-email@example.com');
   ```

## 4. Configure Google OAuth Redirect URLs
1. In Google Cloud Console (or OAuth consent setup), add the Supabase callback URL shown in **Supabase → Authentication → Providers → Google**:
   - `https://<YOUR_PROJECT_REF>.supabase.co/auth/v1/callback`
2. In **Supabase → Authentication → URL Configuration**:
   - **Site URL**: Your production Cloudflare Pages URL (e.g., `https://localkhela.pages.dev`) or preview URL.
   - **Redirect URLs**: Add:
     - `https://localkhela.pages.dev/**`
     - `http://localhost:3000/**`
     - Your AI Studio preview URL `https://<your-preview-host>/**`
3. Enable **Google** under **Authentication → Providers** and paste your Google Client ID and Client Secret.

## 5. Set Public Environment Variables
Only public values belong in client environment variables:
- `VITE_SUPABASE_URL` = `https://<YOUR_PROJECT_REF>.supabase.co`
- `VITE_SUPABASE_ANON_KEY` = your project **anon public** key (never the `service_role` key).
