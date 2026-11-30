# Future Optional Meta OAuth Integration Plan (Facebook Pages)

## Overview & Product Boundary
- **Current MVP Behavior**: LocalKhela uses **manual RTMPS configuration** inside an external dual-output mobile encoder (such as PRISM Live Studio, Larix Broadcaster, or Streamlabs Mobile). Each Match Owner streams directly to their **own Facebook Page** and/or **YouTube channel**. LocalKhela stores only public viewer watch URLs and the optional public Facebook Page display name (`stream_destinations.facebook_page_name`).
- **No Central Page & No Video Relay**: LocalKhela never streams to a central LocalKhela Facebook Page, never builds an RTMP ingest server, never relays video, and never stores private stream keys in frontend state, public tables, or browser logs.
- **Permission Disclaimer**: Meta App Review and Live Video API permissions are **NOT assumed to be approved**. Manual RTMPS remains permanently available and requires zero Meta permissions.

---

## Target Architecture (When Opt-In Meta OAuth Is Added)

1. **Per-Owner Authorization Only**
   - Each authenticated, email-verified Match Owner may optionally connect **their own** Facebook account via Meta OAuth from `/admin` (`Stream Profiles`) or `/profile`.
   - OAuth state (`state` nonce + PKCE / signed user binding) is bound strictly to `auth.uid()`. No global/shared Page token is ever provisioned.

2. **Requested Meta Permissions (Require Meta App Review for Production)**
   - `pages_show_list`: List Facebook Pages managed by the authenticated Match Owner so they can pick which Page receives a match broadcast.
   - `pages_read_engagement`: Read basic Page metadata and public Live Video permalink (`permalink_url`).
   - `publish_video`: Create a scheduled or live `/{page-id}/live_videos` object on the Match Owner's selected Page to obtain an ephemeral RTMPS `secure_stream_url`.
   - *Development / Pre-Review Mode*: Only Meta App Admins, Developers, and Testers (or Meta Test Users) can authorize these scopes until Meta approves App Review.

3. **Server-Side Token & Secret Isolation (Supabase Edge Functions)**
   - **Never expose `META_APP_SECRET`, OAuth access tokens, or `secure_stream_url` in frontend bundles or public tables.**
   - Use private Supabase Edge Functions (e.g., `meta-oauth-callback`, `meta-list-pages`, `meta-create-live-video`) behind verified Supabase JWT authentication:
     - `meta-oauth-callback` exchanges the OAuth authorization code server-side using `META_APP_ID` and `META_APP_SECRET`, stores tokens only in a **private, service-role-only** table (e.g., `private_user_oauth_connections` with RLS denying all direct client reads), encrypted at rest.
     - `meta-list-pages` fetches only Page IDs and Page Names for the Match Owner's picker UI (`id`, `name`).
     - `meta-create-live-video` verifies `public.is_match_owner(match_id)` before calling Graph API `POST /{page_id}/live_videos`, saves ONLY `facebook_page_name` and the **public** `facebook_live_url` (`permalink_url`) into `stream_sessions` / `stream_destinations`, and returns the ephemeral RTMPS ingest URL + stream key **once** over HTTPS exclusively to the authenticated Match Owner so they can copy it into their mobile encoder app.

4. **Frontend Copy & Log Discipline**
   - Never persist `secure_stream_url` or stream keys to `localStorage`, `sessionStorage`, Redux/React context snapshots, error trackers, or `console.*`.
   - Clear any ephemeral copy-to-clipboard RTMPS preview from React component memory immediately on unmount or match change.

5. **Meta Compliance Requirements Before Enabling Publicly**
   - Valid Privacy Policy URL (`/privacy`) and User Data Deletion callback Edge Function endpoint configured in Meta App Dashboard.
   - Business Verification + Meta App Review screencast demonstrating per-owner Match Owner Page selection and manual external encoder RTMPS usage.
   - Feature flag (`VITE_ENABLE_META_OAUTH=false` by default) so manual RTMPS remains the zero-dependency default until App Review passes.
