import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { makeQueryBuilder, type MockQueryBuilder } from './supabaseMock';
import { getCampaignReconciliation } from '../campaignReconciliationService';

type TableResponse = { data: unknown; error: unknown };

function makeClient(responses: Partial<Record<string, TableResponse[]>>) {
  const counters: Record<string, number> = {};
  const builders: Record<string, MockQueryBuilder[]> = {};
  const from = vi.fn((table: string) => {
    const idx = counters[table] ?? 0;
    counters[table] = idx + 1;
    const builder = makeQueryBuilder(responses[table]?.[idx] ?? { data: [], error: null });
    (builders[table] ??= []).push(builder);
    return builder;
  });
  return { client: { from } as unknown as SupabaseClient, builders };
}

const QUERY = { start: '2026-11-01', end: '2026-12-03', state: 'ALL' };

const live = (over: Record<string, unknown> = {}) => ({
  id: 'l1', date: '2026-11-30', state: 'VIC', place: 'Frankston', site: '', time: '10:00', leader: 'Maria',
  mobile: '0400', category: 'TWOL', pp_cnt: null, fp_cnt: null, fpsp_cnt: null, ir_cnt: null, ...over,
});
const archived = (over: Record<string, unknown> = {}) => ({
  campaign_id: 'a1', date: '2026-11-10', state: 'NSW', place: 'Orange', site: '1', time: '09:00', leader: 'Jo',
  mobile: '0411', category: 'TWOL', names_recorded: 0, counts_on_campaign: false, ...over,
});

describe('getCampaignReconciliation', () => {
  it('combines live and archived campaigns, names and saved reports', async () => {
    const { client } = makeClient({
      // calls: [0] past-campaign select, [1] earliest-date lookup
      campaigns: [
        { data: [live(), live({ id: 'l2' }), live({ id: 'l3', category: 'BOTJ' })], error: null },
        { data: { date: '2026-11-24' }, error: null },
      ],
      campaign_history: [
        { data: [archived(), archived({ campaign_id: 'a2', names_recorded: 4 })], error: null },
        { data: { date: '2026-11-03' }, error: null },
      ],
      results: [{ data: [{ campaign_id: 'l2' }], error: null }],
      campaign_reports: [{ data: [{ campaign_id: 'a1' }, { campaign_id: null }], error: null }],
    });

    const result = await getCampaignReconciliation(client, QUERY);

    expect(result.totals).toEqual({ created: 4, withResults: 3, missing: 1 });
    expect(result.missing.map((r) => r.id)).toEqual(['l1']);
    expect(result.missing[0].archived).toBe(false);
    expect(result.coverageFrom).toBe('2026-11-03');
  });

  it('does not treat the campaigns table\'s default 0 counts as results (regression: 57/57 shown as recorded)', async () => {
    const { client } = makeClient({
      campaigns: [
        { data: [live({ id: 'z1', pp_cnt: 0, fp_cnt: 0, fpsp_cnt: 0, ir_cnt: 0 }), live({ id: 'z2', pp_cnt: 0, fp_cnt: 3, fpsp_cnt: 0, ir_cnt: 0 })], error: null },
        { data: { date: '2026-11-24' }, error: null },
      ],
    });
    const result = await getCampaignReconciliation(client, QUERY);
    expect(result.totals).toEqual({ created: 2, withResults: 1, missing: 1 });
    expect(result.missing.map((r) => r.id)).toEqual(['z1']);
  });

  it('filters both sources by the date range and the chosen state', async () => {
    const { client, builders } = makeClient({});
    await getCampaignReconciliation(client, { ...QUERY, state: 'SA' });
    for (const table of ['campaigns', 'campaign_history']) {
      const b = builders[table][0];
      expect(b.gte).toHaveBeenCalledWith('date', '2026-11-01');
      expect(b.lte).toHaveBeenCalledWith('date', '2026-12-03');
      expect(b.eq).toHaveBeenCalledWith('state', 'SA');
    }
  });

  it('does not filter by state for "ALL"', async () => {
    const { client, builders } = makeClient({});
    await getCampaignReconciliation(client, QUERY);
    expect(builders.campaigns[0].eq).not.toHaveBeenCalled();
  });

  it('throws when a query fails rather than reporting everything as missing', async () => {
    const { client } = makeClient({ campaign_reports: [{ data: null, error: { message: 'down' } }],
      campaigns: [{ data: [live()], error: null }, { data: null, error: null }] });
    await expect(getCampaignReconciliation(client, QUERY)).rejects.toMatchObject({ message: 'down' });
  });
});
