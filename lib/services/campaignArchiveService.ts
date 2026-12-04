/**
 * Keeps a summary of each campaign the weekly refresh deletes, in
 * `campaign_history` (scripts/create_campaign_history_table.sql), so the
 * results reconciliation (/admin/campaign-reconciliation) can still see
 * campaigns from earlier weeks. Stores the campaign's details and a COUNT of
 * recorded P/F/SP/IR names, never the names (they are deleted with the
 * campaign on purpose).
 *
 * Works with either client the refresh is given: the admin's browser session
 * (RLS admin read/insert) or the cron's service role.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { RESULT_NAME_CATEGORIES } from '@/lib/campaignReconciliation';

const PAGE = 1000;
/** Ids per `.in()` filter — keeps the request URL a sensible length. */
const ID_CHUNK = 100;

interface CampaignToArchive {
  id: string;
  date: string;
  state: string;
  place: string;
  site: string | null;
  time: string | null;
  leader: string | null;
  mobile: string | null;
  category: string | null;
  created_at: string | null;
  pp_cnt: number | null;
  fp_cnt: number | null;
  fpsp_cnt: number | null;
  ir_cnt: number | null;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Whether the old Record Results screen stored any counts on the campaign row.
 * The columns default to 0 (scripts/add_count_fields_to_campaigns.sql), so 0
 * is indistinguishable from "never recorded" — only a count above 0 counts.
 * (That screen derived these counts from the names typed, so a real result
 * also has names in `results`.)
 */
export function hasCountsOnCampaign(c: { pp_cnt?: number | null; fp_cnt?: number | null; fpsp_cnt?: number | null; ir_cnt?: number | null }): boolean {
  return [c.pp_cnt, c.fp_cnt, c.fpsp_cnt, c.ir_cnt].some((v) => typeof v === 'number' && v > 0);
}

/** Number of P/F/SP/IR `results` names per campaign id (ids with none are absent). */
export async function countRecordedNames(client: SupabaseClient, campaignIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const ids of chunk([...new Set(campaignIds)], ID_CHUNK)) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await client
        .from('results')
        .select('campaign_id')
        .in('campaign_id', ids)
        .in('category_code', [...RESULT_NAME_CATEGORIES])
        .order('id')
        .range(from, from + PAGE - 1);
      if (error) throw error;
      for (const r of (data ?? []) as { campaign_id: string }[]) {
        counts.set(r.campaign_id, (counts.get(r.campaign_id) ?? 0) + 1);
      }
      if ((data?.length ?? 0) < PAGE) break;
    }
  }
  return counts;
}

/**
 * Copies every campaign dated before `cutoff` (YYYY-MM-DD) into
 * `campaign_history`. Rows already there are left untouched. Throws on any
 * failure, so the caller can skip the delete rather than lose the history.
 * Returns the number of campaigns copied (or already present).
 */
export async function archiveCampaignsBefore(client: SupabaseClient, cutoff: string): Promise<number> {
  const campaigns: CampaignToArchive[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client
      .from('campaigns')
      .select('id, date, state, place, site, time, leader, mobile, category, created_at, pp_cnt, fp_cnt, fpsp_cnt, ir_cnt')
      .lt('date', cutoff)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    campaigns.push(...((data ?? []) as CampaignToArchive[]));
    if ((data?.length ?? 0) < PAGE) break;
  }
  if (campaigns.length === 0) return 0;

  const names = await countRecordedNames(client, campaigns.map((c) => c.id));
  const rows = campaigns.map((c) => ({
    campaign_id: c.id,
    date: c.date,
    state: c.state,
    place: c.place,
    site: c.site ?? '',
    time: c.time,
    leader: c.leader,
    mobile: c.mobile,
    category: c.category,
    names_recorded: names.get(c.id) ?? 0,
    counts_on_campaign: hasCountsOnCampaign(c),
    campaign_created_at: c.created_at,
  }));

  for (const batch of chunk(rows, 500)) {
    const { error } = await client
      .from('campaign_history')
      .upsert(batch, { onConflict: 'campaign_id', ignoreDuplicates: true });
    if (error) throw error;
  }
  return rows.length;
}
