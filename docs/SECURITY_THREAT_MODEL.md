# LocalKhela Threat Model & Security Assumptions

## Trust Boundaries
1. **Public Browser / PWA Client**: Untrusted environment. Only holds `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Never stores `service_role` keys, private RTMPS stream keys, or elevated role claims.
2. **Supabase Auth & PostgreSQL RLS**: Authoritative trust boundary. All permissions (`owner`, `admin`, `scorer`, `assistant_scorer`, `viewer`) and match assignments (`match_members`) are enforced inside PostgreSQL RLS policies and `SECURITY DEFINER` RPCs.
3. **External Android Encoder**: Handles private YouTube/Facebook RTMPS stream keys locally on the broadcaster's device. Keys never enter LocalKhela tables.

## Key Safeguards
- **Role Escalation Prevention**: `handle_new_user()` always assigns `'viewer'`. `prevent_profile_role_escalation` trigger rejects client updates to `profiles.role` or `profiles.is_approved`.
- **Match-Scoped Scorer Isolation**: `is_match_scorer(match_id)` verifies an active, approved, non-revoked `match_members` row for the specific match.
- **Invitation Replay & Expiry Protection**: `invitations` stores SHA-256 `token_hash` only; `accept_match_invitation` locks the row (`FOR UPDATE`), checks `revoked_at`, `expires_at`, and `use_count < max_uses`.
- **Scoring Concurrency & Auditability**: `commit_delivery` checks `idempotency_key` uniqueness and `innings.version` optimistic lock; `score_events` is append-only (`INSERT` only; no client `UPDATE`/`DELETE`).
