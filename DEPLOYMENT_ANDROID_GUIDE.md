# LocalKhela — Android-Only Zero-Budget Deployment Guide

Everything required to configure, deploy, score, and broadcast **LocalKhela** operates exclusively from an **Android phone browser** on **$0 free tiers**. No PC or paid server is required.

---

## 1. Free-Tier Architecture Boundaries
- **Hosting (Cloudflare Pages Free)**: Static SPA + PWA bundle (`dist/`), unlimited static bandwidth, automatic HTTPS, SPA fallback via `public/_redirects`.
- **Database, Auth & Realtime (Supabase Free)**: PostgreSQL with Row Level Security (500 MB storage, 5 GB egress/month, 200 concurrent Realtime connections, 50,000 MAU).
- **Live Video (Direct Android Encoder -> YouTube Live / Facebook Pages)**: Video never touches LocalKhela or Supabase servers. Private RTMPS stream keys live exclusively inside your external Android encoder app.

---

## 2. Step-by-Step Setup on an Android Phone

### Step A: Supabase Database & Migrations (Android Chrome)
1. Sign in at `https://supabase.com/dashboard` and create a **Free** project.
2. Open **SQL Editor** and run each file in `supabase/migrations/` in exact numeric order:
   - `001_initial_schema.sql`
   - `002_rls_policies.sql`
   - `003_security_and_scoring_functions.sql`
   - `004_scoring_constraints_update.sql`
   - `005_invitations_and_realtime.sql`
3. Copy **Project URL** (`VITE_SUPABASE_URL`) and **anon public key** (`VITE_SUPABASE_ANON_KEY`) from **Project Settings -> API**.
   - **NEVER** copy or expose `service_role` in frontend env vars.

### Step B: Promote Your Owner Account
1. Open LocalKhela `/auth` on your Android phone and create your account (Email or Google).
2. In Supabase **SQL Editor**, run once replacing your email:
   ```sql
   UPDATE public.profiles p
   SET role = 'owner', is_approved = true
   FROM auth.users u
   WHERE p.id = u.id AND u.email = 'your-owner-email@example.com';
   ```

### Step C: Google OAuth Redirect URLs
1. In **Supabase Dashboard -> Authentication -> Providers -> Google**, enable Google and paste your Google OAuth Client ID & Secret.
2. In **Google Cloud Console -> APIs & Services -> Credentials -> OAuth 2.0 Client**, add:
   - Authorized redirect URI: `https://<YOUR_PROJECT_REF>.supabase.co/auth/v1/callback`
3. In **Supabase Dashboard -> Authentication -> URL Configuration**:
   - **Site URL**: `https://<YOUR_SUBDOMAIN>.pages.dev`
   - **Additional Redirect URLs**:
     - `https://<YOUR_SUBDOMAIN>.pages.dev/**`
     - `http://localhost:3000/**`

### Step D: Cloudflare Pages Deployment (Zero PC Required)
1. Push your codebase to a GitHub repository.
2. Open `https://dash.cloudflare.com` in Android Chrome -> **Workers & Pages** -> **Create** -> **Pages** -> **Connect to Git**.
3. Configure build settings:
   - **Framework preset**: Vite
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Under **Environment variables** (Production & Preview), add:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
5. Tap **Save and Deploy**. Direct deep links (`/match/:id`, `/overlay/:id`, `/invite/:token`, `/scorer`, `/admin`) are automatically routed by `public/_redirects`.

### Step E: Install Android PWA & Verify Field Broadcast
1. Visit `https://<YOUR_SUBDOMAIN>.pages.dev` in Android Chrome and tap **Install App** (Add to Home screen).
2. On your streaming phone, test upload bandwidth at the cricket ground (`480p` / `720p` / `1080p` calculators live in **Admin -> Stream Profiles**).
3. Enter your YouTube / Facebook RTMPS keys strictly inside your Android encoder app.
4. Add `https://<YOUR_SUBDOMAIN>.pages.dev/overlay/<MATCH_UUID>` as a browser overlay source (or `?bg=chroma` for green-screen keying).
5. Save the public YouTube Live watch URL (`https://youtube.com/watch?v=...`) in **Admin -> Stream Profiles**.
