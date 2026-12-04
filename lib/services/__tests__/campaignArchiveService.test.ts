import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { makeQueryBuilder, type MockQueryBuilder } from './supabaseMock';
import { archiveCampaignsBefore, chunk, countRecordedNames, hasCountsOnCampaign } from '../campaignArchiveService';

type TableResponse = { data: unknown; error: unknown };

/** Per-table queues of canned responses, consumed in call order. */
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

const oldCampaign = (over: Record<string, unknown> = {}) => ({
  id: 'c1', date: '2026-11-20', state: 'VIC', place: 'Orange', site: '1', time: '10:00', leader: 'Maria',
  mobile: '0400111222', category: 'TWOL', created_at: '2026-11-01T00:00:00Z',
  pp_cnt: null, fp_cnt: null, fpsp_cnt: null, ir_cnt: null, ...over,
});

describe('archiveCampaignsBefore', () => {
  it('copies each old campaign with its count of P/F/SP/IR names (never the names)', async () => {
    const { client, builders } = makeClient({
      campaigns: [{ data: [oldCampaign(), oldCampaign({ id: 'c2', site: null, fp_cnt: 1 })], error: null }],
      results: [{ data: [{ campaign_id: 'c1' }, { campaign_id: 'c1' }], error: null }],
      campaign_history: [{ data: null, error: null }],
    });

    expect(await archiveCampaignsBefore(client, '2026-11-24')).toBe(2);

    expect(builders.campaigns[0].lt).toHaveBeenCalledWith('date', '2026-11-24');
    expect(builders.results[0].in).toHaveBeenCalledWith('category_code', ['P', 'F', 'SP', 'IR']);
    const [rows, options] = builders.campaign_history[0].upsert.mock.calls[0];
    expect(options).toEqual({ onConflict: 'campaign_id', ignoreDuplicates: true });
    expect(rows).toEqual([
      expect.objectContaining({ campaign_id: 'c1', site: '1', names_recorded: 2, counts_on_campaign: false }),
      expect.objectContaining({ campaign_id: 'c2', site: '', names_recorded: 0, counts_on_campaign: true }),
    ]);
    expect(rows[0]).not.toHaveProperty('first_name');
  });

  it('does nothing when there are no old campaigns', async () => {
    const { client, builders } = makeClient({ campaigns: [{ data: [], error: null }] });
    expect(await archiveCampaignsBefore(client, '2026-11-24')).toBe(0);
    expect(builders.campaign_history).toBeUndefined();
  });

  it('throws when the history insert fails, so the caller can skip the delete', async () => {
    const { client } = makeClient({
      campaigns: [{ data: [oldCampaign()], error: null }],
      campaign_history: [{ data: null, error: { message: 'relation "campaign_history" does not exist' } }],
    });
    await expect(archiveCampaignsBefore(client, '2026-11-24')).rejects.toMatchObject({ message: expect.stringContaining('campaign_history') });
  });

  it('throws when reading the campaigns fails', async () => {
    const { client } = makeClient({ campaigns: [{ data: null, error: { message: 'boom' } }] });
    await expect(archiveCampaignsBefore(client, '2026-11-24')).rejects.toMatchObject({ message: 'boom' });
  });
});

describe('countRecordedNames', () => {
  it('pages through more than 1000 names', async () => {
    const page1 = Array.from({ length: 1000 }, () => ({ campaign_id: 'c1' }));
    const { client, builders } = makeClient({
      results: [{ data: page1, error: null }, { data: [{ campaign_id: 'c2' }], error: null }],
    });
    const counts = await countRecordedNames(client, ['c1', 'c2']);
    expect(counts.get('c1')).toBe(1000);
    expect(counts.get('c2')).toBe(1);
    expect(builders.results[1].range).toHaveBeenCalledWith(1000, 1999);
  });

  it('queries in chunks of 100 ids', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `c${i}`);
    const { builders, client } = makeClient({});
    await countRecordedNames(client, ids);
    expect(builders.results).toHaveLength(2);
    expect(builders.results[0].in.mock.calls[0][1]).toHaveLength(100);
    expect(builders.results[1].in.mock.calls[0][1]).toHaveLength(50);
  });
});

describe('helpers', () => {
  it('hasCountsOnCampaign is true only when a count above 0 was stored (columns default to 0)', () => {
    expect(hasCountsOnCampaign({ pp_cnt: null, fp_cnt: null })).toBe(false);
    expect(hasCountsOnCampaign({ pp_cnt: 0, fp_cnt: 0, fpsp_cnt: 0, ir_cnt: 0 })).toBe(false);
    expect(hasCountsOnCampaign({ pp_cnt: 0, ir_cnt: 2 })).toBe(true);
  });

  it('chunk splits into pieces of the given size', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});
