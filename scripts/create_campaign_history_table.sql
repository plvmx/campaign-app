-- Campaign history — a summary of every campaign the Sunday weekly refresh
-- deletes, so /admin/campaign-reconciliation can compare "campaigns created"
-- against "results recorded" for weeks that are no longer in `campaigns`.
--
-- Written by lib/services/campaignArchiveService.ts right before
-- weeklyRefreshService deletes old campaigns (if the copy fails, nothing is
-- deleted). Holds the campaign's details and a COUNT of the P/F/SP/IR names
-- that had been recorded — never the names themselves, which are deliberately
-- deleted with the campaign (see the /public/campaign-results notice).
-- `campaign_id` is the deleted campaign's id (no FK — the campaign is gone);
-- campaign_reports.campaign_id still points at it, which is how a saved report
-- is matched back.
--
-- The refresh runs either from the admin's browser (admin session → the INSERT
-- policy below) or from the Vercel cron (service role, bypasses RLS).
--
-- Run this in the Supabase SQL Editor BEFORE deploying the code that writes it
-- (otherwise the weekly refresh stops at the copy step and deletes nothing).

CREATE TABLE IF NOT EXISTS campaign_history (
  campaign_id UUID PRIMARY KEY,
  date DATE NOT NULL,
  state TEXT NOT NULL,
  place TEXT NOT NULL,
  site TEXT NOT NULL DEFAULT '',
  time TEXT,
  leader TEXT,
  mobile TEXT,
  category TEXT,
  names_recorded INTEGER NOT NULL DEFAULT 0,
  counts_on_campaign BOOLEAN NOT NULL DEFAULT false,
  campaign_created_at TIMESTAMP WITH TIME ZONE,
  archived_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_campaign_history_date ON campaign_history(date);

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

-- Admin UPDATE/DELETE exist only so /admin/backup can restore this table
-- (restore runs with the admin's own session). Nothing in the app edits or
-- deletes history otherwise: the copy uses ON CONFLICT DO NOTHING, so
-- re-running a refresh never rewrites a row.
