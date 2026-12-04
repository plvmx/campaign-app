/**
 * Campaign results reconciliation — which past campaigns have results recorded
 * against them and which don't. Backs GET /api/admin/campaign-reconciliation
 * (full admins with 2FA only). Rules live in lib/campaignReconciliation.ts.
 *
 * Reads past campaigns from both `campaigns` (not yet deleted by the Sunday
 * refresh) and `campaign_history` (deleted ones — see campaignArchiveService),
 * then matches saved reports in `campaign_reports` by campaign_id. Server-only,
 * injected client (always supabaseAdmin).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ALL_STATES, reconcileCampaigns,
  type ReconciliationCampaign, type ReconciliationQuery, type ReconciliationResult,
} from '@/lib/campaignReconciliation';
import { chunk, countRecordedNames, hasCountsOnCampaign } from './campaignArchiveService';

const PAGE = 1000;
const ID_CHUNK = 100;

type Row = Record<string, unknown>;

async function selectPastCampaigns(
  client: SupabaseClient, table: 'campaigns' | 'campaign_history', columns: string, query: ReconciliationQuery,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = client.from(table).select(columns).gte('date', query.start).lte('date', query.end);
    if (query.state !== ALL_STATES) q = q.eq('state', query.state);
    const { data, error } = await q.order('date').order(table === 'campaigns' ? 'id' : 'campaign_id').range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as unknown as Row[]));
    if ((data?.length ?? 0) < PAGE) break;
  }
  return rows;
}

async function earliestDate(client: SupabaseClient, table: 'campaigns' | 'campaign_history'): Promise<string | null> {
  const { data, error } = await client.from(table).select('date').order('date', { ascending: true }).limit(1).maybeSingle();
  if (error) throw error;
  return (data as { date: string } | null)?.date ?? null;
}

async function reportedCampaignIds(client: SupabaseClient, campaignIds: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (const ids of chunk(campaignIds, ID_CHUNK)) {
    const { data, error } = await client.from('campaign_reports').select('campaign_id').in('campaign_id', ids);
    if (error) throw error;
    for (const r of (data ?? []) as { campaign_id: string | null }[]) if (r.campaign_id) found.add(r.campaign_id);
  }
  return found;
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export async function getCampaignReconciliation(
  client: SupabaseClient, query: ReconciliationQuery,
): Promise<ReconciliationResult> {
  const [live, archived, liveFrom, archivedFrom] = await Promise.all([
    selectPastCampaigns(client, 'campaigns', 'id, date, state, place, site, time, leader, mobile, category, pp_cnt, fp_cnt, fpsp_cnt, ir_cnt', query),
    selectPastCampaigns(client, 'campaign_history', 'campaign_id, date, state, place, site, time, leader, mobile, category, names_recorded, counts_on_campaign', query),
    earliestDate(client, 'campaigns'),
    earliestDate(client, 'campaign_history'),
  ]);

  const liveNames = await countRecordedNames(client, live.map((r) => r.id as string));

  const campaigns: ReconciliationCampaign[] = [
    ...live.map((r) => ({
      id: r.id as string, date: r.date as string, state: r.state as string, place: (r.place as string) ?? '',
      site: str(r.site) ?? '', time: str(r.time), leader: str(r.leader), mobile: str(r.mobile), category: str(r.category),
      namesRecorded: liveNames.get(r.id as string) ?? 0,
      countsOnCampaign: hasCountsOnCampaign(r as Parameters<typeof hasCountsOnCampaign>[0]),
      archived: false,
    })),
    ...archived.map((r) => ({
      id: r.campaign_id as string, date: r.date as string, state: r.state as string, place: (r.place as string) ?? '',
      site: str(r.site) ?? '', time: str(r.time), leader: str(r.leader), mobile: str(r.mobile), category: str(r.category),
      namesRecorded: Number(r.names_recorded ?? 0),
      countsOnCampaign: r.counts_on_campaign === true,
      archived: true,
    })),
  ];

  const reported = await reportedCampaignIds(client, [...new Set(campaigns.map((c) => c.id))]);
  const coverageFrom = [liveFrom, archivedFrom].filter((d): d is string => !!d).sort()[0] ?? null;

  return reconcileCampaigns(campaigns, reported, query, coverageFrom);
}
