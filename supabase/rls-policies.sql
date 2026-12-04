-- =============================================================================
-- Row-Level Security (RLS) Policies — Campaign App
--
-- Apply via: Supabase Dashboard → SQL Editor, or `supabase db push`.
-- Review each policy against your current dashboard state before applying.
-- All tables must have RLS ENABLED for policies to be enforced.
-- =============================================================================


-- =============================================================================
-- Helper: public.is_admin()
-- Returns true if the current JWT user has admin = 'AD' in state_leaders.
-- Placed in the public schema — Supabase does not allow user-defined functions
-- in the auth schema (which is platform-managed).
-- =============================================================================
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM state_leaders sl
    JOIN user_profiles up
      ON up.state = sl.state
     AND lower(trim(up.name)) = lower(trim(sl.leader))
    WHERE up.user_id = auth.uid()
      AND sl.admin = 'AD'
  )
$$;


-- =============================================================================
-- campaigns
-- Leaders see only their own campaigns (plus shared ones via leader_shares).
-- Admins see all.
-- =============================================================================
ALTER TABLE campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campaigns: authenticated users can read own or shared" ON campaigns;
CREATE POLICY "campaigns: authenticated users can read own or shared"
  ON campaigns FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR (
      -- Own campaign
      EXISTS (
        SELECT 1 FROM user_profiles up
        WHERE up.user_id = auth.uid()
          AND up.state   = campaigns.state
          AND lower(trim(up.name)) = lower(trim(campaigns.leader))
      )
    )
    OR (
      -- Shared campaign
      EXISTS (
        SELECT 1 FROM leader_shares ls
        JOIN user_profiles up ON up.user_id = auth.uid()
        WHERE ls.shared_with_state  = up.state
          AND lower(trim(ls.shared_with_leader)) = lower(trim(up.name))
          AND ls.owner_state  = campaigns.state
          AND lower(trim(ls.owner_leader)) = lower(trim(campaigns.leader))
      )
    )
  );

DROP POLICY IF EXISTS "campaigns: authenticated users can insert own" ON campaigns;
CREATE POLICY "campaigns: authenticated users can insert own"
  ON campaigns FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM user_profiles up
      WHERE up.user_id = auth.uid()
        AND up.state   = campaigns.state
        AND lower(trim(up.name)) = lower(trim(campaigns.leader))
    )
  );

DROP POLICY IF EXISTS "campaigns: authenticated users can update own or shared" ON campaigns;
CREATE POLICY "campaigns: authenticated users can update own or shared"
  ON campaigns FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM user_profiles up
      WHERE up.user_id = auth.uid()
        AND up.state   = campaigns.state
        AND lower(trim(up.name)) = lower(trim(campaigns.leader))
    )
    OR EXISTS (
      SELECT 1 FROM leader_shares ls
      JOIN user_profiles up ON up.user_id = auth.uid()
      WHERE ls.shared_with_state  = up.state
        AND lower(trim(ls.shared_with_leader)) = lower(trim(up.name))
        AND ls.owner_state  = campaigns.state
        AND lower(trim(ls.owner_leader)) = lower(trim(campaigns.leader))
    )
  );

DROP POLICY IF EXISTS "campaigns: only owner or admin can delete" ON campaigns;
CREATE POLICY "campaigns: only owner or admin can delete"
  ON campaigns FOR DELETE
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM user_profiles up
      WHERE up.user_id = auth.uid()
        AND up.state   = campaigns.state
        AND lower(trim(up.name)) = lower(trim(campaigns.leader))
    )
  );


-- =============================================================================
-- state_leaders
-- All authenticated users need SELECT to support login + dropdown population.
-- Only admins can mutate.
-- =============================================================================
ALTER TABLE state_leaders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "state_leaders: authenticated can read" ON state_leaders;
CREATE POLICY "state_leaders: authenticated can read"
  ON state_leaders FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "state_leaders: only admin can insert" ON state_leaders;
CREATE POLICY "state_leaders: only admin can insert"
  ON state_leaders FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "state_leaders: only admin can update" ON state_leaders;
CREATE POLICY "state_leaders: only admin can update"
  ON state_leaders FOR UPDATE
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "state_leaders: only admin can delete" ON state_leaders;
CREATE POLICY "state_leaders: only admin can delete"
  ON state_leaders FOR DELETE
  TO authenticated
  USING (public.is_admin());


-- =============================================================================
-- state_leader_email_changes
-- Append-only audit trail (see scripts/create_state_leader_email_changes_table.sql).
-- Admins can read it from /admin/state-leaders. The propose/confirm-email
-- API routes write via the service role (bypasses RLS); the insert policy
-- below covers only the admin-panel direct-set path
-- (lib/services/stateLeadersService.ts), which runs under the admin's own
-- authenticated session. No UPDATE/DELETE policies — entries are immutable.
-- =============================================================================
ALTER TABLE state_leader_email_changes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "state_leader_email_changes: admin can read" ON state_leader_email_changes;
CREATE POLICY "state_leader_email_changes: admin can read"
  ON state_leader_email_changes FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "state_leader_email_changes: admin can insert" ON state_leader_email_changes;
CREATE POLICY "state_leader_email_changes: admin can insert"
  ON state_leader_email_changes FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());


-- =============================================================================
-- state_places
-- =============================================================================
ALTER TABLE state_places ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "state_places: authenticated can read" ON state_places;
CREATE POLICY "state_places: authenticated can read"
  ON state_places FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "state_places: only admin can write" ON state_places;
CREATE POLICY "state_places: only admin can write"
  ON state_places FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());


-- =============================================================================
-- campaign_rules
-- =============================================================================
ALTER TABLE campaign_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campaign_rules: authenticated can read" ON campaign_rules;
CREATE POLICY "campaign_rules: authenticated can read"
  ON campaign_rules FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "campaign_rules: only admin can write" ON campaign_rules;
CREATE POLICY "campaign_rules: only admin can write"
  ON campaign_rules FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());


-- =============================================================================
-- campaign_categories
-- =============================================================================
ALTER TABLE campaign_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campaign_categories: authenticated can read" ON campaign_categories;
CREATE POLICY "campaign_categories: authenticated can read"
  ON campaign_categories FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "campaign_categories: only admin can write" ON campaign_categories;
CREATE POLICY "campaign_categories: only admin can write"
  ON campaign_categories FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());


-- =============================================================================
-- campaign_messages
-- =============================================================================
ALTER TABLE campaign_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campaign_messages: authenticated can read" ON campaign_messages;
CREATE POLICY "campaign_messages: authenticated can read"
  ON campaign_messages FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "campaign_messages: only admin can write" ON campaign_messages;
CREATE POLICY "campaign_messages: only admin can write"
  ON campaign_messages FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());


-- =============================================================================
-- campaign_interest
-- Holds registrants' names + mobile numbers (PII, via the public
-- /public/register-interest link). Readable/updatable by an admin, or by the
-- leader who owns (or is shared) the referenced campaign — mirrors
-- training_interest's policy below (and, in turn, the campaigns table's own
-- SELECT/UPDATE policy) via a join through campaigns. See
-- scripts/create_campaign_interest_table.sql for the table definition. No
-- INSERT/DELETE policy for authenticated: public submissions go through the
-- service role (anonymous visitors have no RLS access), same as
-- training_interest.
--
-- Reading/updating ALSO requires the session to have passed 2FA
-- ((auth.jwt() ->> 'aal') = 'aal2') — these rows are other people's personal
-- details. Leaders still see HOW MANY registered via /api/leader/interest-counts
-- (service role, numbers only). Applied live via
-- scripts/require_mfa_for_member_details.sql.
-- =============================================================================
ALTER TABLE campaign_interest ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campaign_interest: only admin can access" ON campaign_interest;

DROP POLICY IF EXISTS "campaign_interest: owner or shared leader or admin can read" ON campaign_interest;
CREATE POLICY "campaign_interest: owner or shared leader or admin can read"
  ON campaign_interest FOR SELECT TO authenticated
  USING (
    (auth.jwt() ->> 'aal') = 'aal2'
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1 FROM campaigns c
        JOIN user_profiles up ON up.user_id = auth.uid()
        WHERE c.id = campaign_interest.campaign_id
          AND up.state = c.state
          AND lower(trim(up.name)) = lower(trim(c.leader))
      )
      OR EXISTS (
        SELECT 1 FROM campaigns c
        JOIN leader_shares ls ON ls.owner_state = c.state
          AND lower(trim(ls.owner_leader)) = lower(trim(c.leader))
        JOIN user_profiles up ON up.user_id = auth.uid()
          AND ls.shared_with_state = up.state
          AND lower(trim(ls.shared_with_leader)) = lower(trim(up.name))
        WHERE c.id = campaign_interest.campaign_id
      )
    )
  );

DROP POLICY IF EXISTS "campaign_interest: owner or shared leader or admin can update" ON campaign_interest;
CREATE POLICY "campaign_interest: owner or shared leader or admin can update"
  ON campaign_interest FOR UPDATE TO authenticated
  USING (
    (auth.jwt() ->> 'aal') = 'aal2'
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1 FROM campaigns c
        JOIN user_profiles up ON up.user_id = auth.uid()
        WHERE c.id = campaign_interest.campaign_id
          AND up.state = c.state
          AND lower(trim(up.name)) = lower(trim(c.leader))
      )
      OR EXISTS (
        SELECT 1 FROM campaigns c
        JOIN leader_shares ls ON ls.owner_state = c.state
          AND lower(trim(ls.owner_leader)) = lower(trim(c.leader))
        JOIN user_profiles up ON up.user_id = auth.uid()
          AND ls.shared_with_state = up.state
          AND lower(trim(ls.shared_with_leader)) = lower(trim(up.name))
        WHERE c.id = campaign_interest.campaign_id
      )
    )
  );


-- =============================================================================
-- app_settings
-- All authenticated users need SELECT (feature flags are read on page load).
-- Writes go through /api/admin/settings (service role), so no anon write policy
-- is needed — deny all anon writes to catch any direct-client attempts.
-- =============================================================================
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "app_settings: authenticated can read" ON app_settings;
CREATE POLICY "app_settings: authenticated can read"
  ON app_settings FOR SELECT TO authenticated USING (true);

-- No INSERT/UPDATE/DELETE policy for authenticated role.
-- Mutations go through supabaseAdmin (service role) via /api/admin/settings.


-- =============================================================================
-- user_profiles
-- Users may only READ their own profile row. name/state are *identity*
-- (public.is_admin() and every leader-ownership policy match on them), so the
-- browser must never write them — app/api/auth/grant-session-access writes
-- them with the service role after verifying the caller. Writes are revoked
-- at the grant level (RLS alone can't restrict columns); the service role
-- bypasses both. See scripts/lock_down_user_profiles_and_roles.sql.
-- =============================================================================
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_profiles: users manage own row" ON user_profiles;
DROP POLICY IF EXISTS "user_profiles: users read own row" ON user_profiles;
CREATE POLICY "user_profiles: users read own row"
  ON user_profiles FOR SELECT TO authenticated
  USING (user_id = auth.uid());

REVOKE INSERT, UPDATE ON user_profiles FROM authenticated, anon;


-- =============================================================================
-- user_roles
-- Read-only for authenticated users (own row only).
-- Writes via service role only (app/api/auth/grant-session-access). Note: nothing
-- actually reads this table for authorization — public.is_admin() uses user_profiles.
-- =============================================================================
ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_roles: users read own row" ON user_roles;
CREATE POLICY "user_roles: users read own row"
  ON user_roles FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- No write policy for authenticated role — managed by service role.


-- =============================================================================
-- campaign_changes_log  (append-only audit trail)
-- Admins can read all. Authenticated users can insert (for logging their own
-- changes). No update or delete — audit entries must be immutable.
-- =============================================================================
ALTER TABLE campaign_changes_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campaign_changes_log: admin can read" ON campaign_changes_log;
CREATE POLICY "campaign_changes_log: admin can read"
  ON campaign_changes_log FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "campaign_changes_log: authenticated can insert" ON campaign_changes_log;
CREATE POLICY "campaign_changes_log: authenticated can insert"
  ON campaign_changes_log FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

-- No UPDATE or DELETE policies.


-- =============================================================================
-- campaign_interest_sms_log  (append-only audit trail, "text the leader" SMS)
-- Admins can read all. No insert/update/delete policy — only the service
-- role writes here (from the public register-interest / campaigns-near-me
-- API routes), and the service role bypasses RLS entirely.
-- =============================================================================
ALTER TABLE campaign_interest_sms_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campaign_interest_sms_log: admin can read" ON campaign_interest_sms_log;
CREATE POLICY "campaign_interest_sms_log: admin can read"
  ON campaign_interest_sms_log FOR SELECT TO authenticated
  USING (public.is_admin());


-- =============================================================================
-- legacy_report_visits  (visits to the "campaign reporting has moved" page)
-- Admins can read. Only the service role writes (public API route).
-- =============================================================================
ALTER TABLE legacy_report_visits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "legacy_report_visits: admin can read" ON legacy_report_visits;
CREATE POLICY "legacy_report_visits: admin can read"
  ON legacy_report_visits FOR SELECT TO authenticated
  USING (public.is_admin());


-- =============================================================================
-- app_events  (analytics, append-only)
-- =============================================================================
ALTER TABLE app_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "app_events: admin can read" ON app_events;
CREATE POLICY "app_events: admin can read"
  ON app_events FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "app_events: authenticated can insert own" ON app_events;
CREATE POLICY "app_events: authenticated can insert own"
  ON app_events FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());


-- =============================================================================
-- leader_shares
-- =============================================================================
ALTER TABLE leader_shares ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "leader_shares: authenticated can read relevant rows" ON leader_shares;
CREATE POLICY "leader_shares: authenticated can read relevant rows"
  ON leader_shares FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM user_profiles up
      WHERE up.user_id = auth.uid()
        AND (
          -- Rows where you are the owner
          (up.state = leader_shares.owner_state
           AND lower(trim(up.name)) = lower(trim(leader_shares.owner_leader)))
          OR
          -- Rows where campaigns are shared with you
          (up.state = leader_shares.shared_with_state
           AND lower(trim(up.name)) = lower(trim(leader_shares.shared_with_leader)))
        )
    )
  );

DROP POLICY IF EXISTS "leader_shares: only admin can write" ON leader_shares;
CREATE POLICY "leader_shares: only admin can write"
  ON leader_shares FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());


-- =============================================================================
-- weekly_refresh_log  (append-only, admin read)
-- Writes go through service role (cron job / admin UI via supabaseAdmin).
-- =============================================================================
ALTER TABLE weekly_refresh_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "weekly_refresh_log: admin can read" ON weekly_refresh_log;
CREATE POLICY "weekly_refresh_log: admin can read"
  ON weekly_refresh_log FOR SELECT TO authenticated
  USING (public.is_admin());


-- =============================================================================
-- training_interest
-- Holds registrants' names + mobile/email (PII, via a training campaign's
-- public link at /public/training/[campaignId]). Readable/updatable by an
-- admin, or by the leader who owns (or is shared) the referenced training
-- campaign — mirrors the campaigns table's own SELECT/UPDATE policy above via
-- a join through campaigns. See scripts/create_training_interest_table.sql
-- for the table definition. No INSERT/DELETE policy for authenticated: public
-- submissions go through the service role (anonymous visitors have no RLS
-- access), same as campaign_interest.
-- =============================================================================
ALTER TABLE training_interest ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "training_interest: owner or shared leader or admin can read" ON training_interest;
CREATE POLICY "training_interest: owner or shared leader or admin can read"
  ON training_interest FOR SELECT TO authenticated
  USING (
    (auth.jwt() ->> 'aal') = 'aal2'
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1 FROM campaigns c
        JOIN user_profiles up ON up.user_id = auth.uid()
        WHERE c.id = training_interest.campaign_id
          AND up.state = c.state
          AND lower(trim(up.name)) = lower(trim(c.leader))
      )
      OR EXISTS (
        SELECT 1 FROM campaigns c
        JOIN leader_shares ls ON ls.owner_state = c.state
          AND lower(trim(ls.owner_leader)) = lower(trim(c.leader))
        JOIN user_profiles up ON up.user_id = auth.uid()
          AND ls.shared_with_state = up.state
          AND lower(trim(ls.shared_with_leader)) = lower(trim(up.name))
        WHERE c.id = training_interest.campaign_id
      )
    )
  );

DROP POLICY IF EXISTS "training_interest: owner or shared leader or admin can update" ON training_interest;
CREATE POLICY "training_interest: owner or shared leader or admin can update"
  ON training_interest FOR UPDATE TO authenticated
  USING (
    (auth.jwt() ->> 'aal') = 'aal2'
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1 FROM campaigns c
        JOIN user_profiles up ON up.user_id = auth.uid()
        WHERE c.id = training_interest.campaign_id
          AND up.state = c.state
          AND lower(trim(up.name)) = lower(trim(c.leader))
      )
      OR EXISTS (
        SELECT 1 FROM campaigns c
        JOIN leader_shares ls ON ls.owner_state = c.state
          AND lower(trim(ls.owner_leader)) = lower(trim(c.leader))
        JOIN user_profiles up ON up.user_id = auth.uid()
          AND ls.shared_with_state = up.state
          AND lower(trim(ls.shared_with_leader)) = lower(trim(up.name))
        WHERE c.id = training_interest.campaign_id
      )
    )
  );

-- No authenticated write policy — managed by service role only.


-- =============================================================================
-- campaign_reports  (Campaign Report project — see docs/campaign-report/BRIEF.md)
-- Admin-only for now, same pattern as campaign_changes_log. The initial load
-- and incremental catch-up import write via the service role (bypasses RLS);
-- no authenticated insert/update policy exists yet because there's no real
-- leader identity behind a submission until the phase 3 replacement screen
-- ships, at which point this needs an owner-or-admin write policy like
-- campaign_interest's.
-- =============================================================================
ALTER TABLE campaign_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campaign_reports: admin can read" ON campaign_reports;
CREATE POLICY "campaign_reports: admin can read"
  ON campaign_reports FOR SELECT TO authenticated
  USING (public.is_admin());

-- No authenticated write policy — managed by service role only, for now.


-- =============================================================================
-- campaign_report_location_aliases  (Campaign Report project)
-- Admin-confirmed sheet-location -> state/place mappings. Admin read only;
-- written by the service role (see scripts/create_campaign_report_location_aliases_table.sql).
-- =============================================================================
ALTER TABLE campaign_report_location_aliases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campaign_report_location_aliases: admin can read" ON campaign_report_location_aliases;
CREATE POLICY "campaign_report_location_aliases: admin can read"
  ON campaign_report_location_aliases FOR SELECT TO authenticated
  USING (public.is_admin());


-- =============================================================================
-- campaign_report_edits  (Campaign Report project)
-- Audit trail of hand edits from /admin/campaign-reports. Admin read only;
-- written by the service role (see scripts/create_campaign_report_edits_table.sql).
-- =============================================================================
ALTER TABLE campaign_report_edits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campaign_report_edits: admin can read" ON campaign_report_edits;
CREATE POLICY "campaign_report_edits: admin can read"
  ON campaign_report_edits FOR SELECT TO authenticated
  USING (public.is_admin());


-- =============================================================================
-- campaign_history  (campaign reconciliation)
-- Summary of each campaign the weekly refresh deletes (counts only, no names).
-- Admin read/insert (the refresh can run from the admin's browser); admin
-- update/delete only so /admin/backup can restore it —
-- see scripts/create_campaign_history_table.sql.
-- =============================================================================
ALTER TABLE campaign_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "campaign_history: admin can read" ON campaign_history;
CREATE POLICY "campaign_history: admin can read"
  ON campaign_history FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "campaign_history: admin can insert" ON campaign_history;
CREATE POLICY "campaign_history: admin can insert"
  ON campaign_history FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "campaign_history: admin can update" ON campaign_history;
CREATE POLICY "campaign_history: admin can update"
  ON campaign_history FOR UPDATE TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "campaign_history: admin can delete" ON campaign_history;
CREATE POLICY "campaign_history: admin can delete"
  ON campaign_history FOR DELETE TO authenticated
  USING (public.is_admin());
