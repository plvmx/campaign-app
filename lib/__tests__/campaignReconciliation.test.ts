import { describe, it, expect } from 'vitest';
import {
  addDays, australianToday, buildMissingResultsCsv, campaignLocationLabel, defaultReconciliationQuery,
  parseReconciliationQuery, reconcileCampaigns, type ReconciliationCampaign,
} from '../campaignReconciliation';

const TODAY = '2026-12-04';

describe('parseReconciliationQuery', () => {
  it('accepts a valid range and defaults the state to ALL', () => {
    expect(parseReconciliationQuery({ start: '2026-11-01', end: '2026-12-03' }, TODAY))
      .toEqual({ ok: true, query: { start: '2026-11-01', end: '2026-12-03', state: 'ALL' } });
  });

  it('accepts a single state (any case) and an end date of today', () => {
    expect(parseReconciliationQuery({ start: '2026-12-04', end: '2026-12-04', state: 'vic' }, TODAY))
      .toEqual({ ok: true, query: { start: '2026-12-04', end: '2026-12-04', state: 'VIC' } });
  });

  it('requires both dates', () => {
    const r = parseReconciliationQuery({ start: '', end: undefined }, TODAY);
    expect(r).toEqual({ ok: false, errors: { start: 'Choose a start date', end: 'Choose an end date' } });
  });

  it('rejects dates that are not real calendar dates', () => {
    const r = parseReconciliationQuery({ start: '2026-02-30', end: 'yesterday' }, TODAY);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.start).toMatch(/valid start date/);
      expect(r.errors.end).toMatch(/valid end date/);
    }
  });

  it('rejects an end date in the future', () => {
    const r = parseReconciliationQuery({ start: '2026-12-01', end: '2026-12-05' }, TODAY);
    expect(r).toEqual({ ok: false, errors: { end: 'The end date cannot be in the future' } });
  });

  it('rejects a start after the end', () => {
    const r = parseReconciliationQuery({ start: '2026-12-02', end: '2026-12-01' }, TODAY);
    expect(r).toEqual({ ok: false, errors: { end: 'The end date must be on or after the start date' } });
  });

  it('allows exactly 366 days but not 367', () => {
    expect(parseReconciliationQuery({ start: '2025-12-04', end: '2026-12-04' }, TODAY).ok).toBe(true);
    expect(parseReconciliationQuery({ start: '2025-12-03', end: '2026-12-04' }, TODAY).ok).toBe(false);
  });

  it('rejects an unknown state', () => {
    const r = parseReconciliationQuery({ start: '2026-12-01', end: '2026-12-02', state: 'XYZ' }, TODAY);
    expect(r).toEqual({ ok: false, errors: { state: 'Choose a state' } });
  });
});

describe('date helpers', () => {
  it('addDays crosses month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('australianToday uses Australian time, not UTC', () => {
    // 2026-12-03 20:00 UTC is already 4 December in Melbourne (AEDT, UTC+11).
    expect(australianToday(Date.UTC(2026, 11, 3, 20, 0))).toBe('2026-12-04');
  });

  it('defaults to the four weeks up to yesterday, all states', () => {
    expect(defaultReconciliationQuery(TODAY)).toEqual({ start: '2026-11-06', end: '2026-12-03', state: 'ALL' });
  });
});

const campaign = (over: Partial<ReconciliationCampaign> = {}): ReconciliationCampaign => ({
  id: 'c1', date: '2026-11-20', state: 'VIC', place: 'Frankston', site: '', time: '10:00', leader: 'Maria',
  mobile: '0400111222', category: 'TWOL', namesRecorded: 0, countsOnCampaign: false, archived: false, ...over,
});
const QUERY = { start: '2026-11-01', end: '2026-11-30', state: 'ALL' };

describe('reconcileCampaigns', () => {
  it('counts a saved report (even all zeros), names, or counts on the campaign row as results', () => {
    const result = reconcileCampaigns([
      campaign({ id: 'report' }),
      campaign({ id: 'names', namesRecorded: 3 }),
      campaign({ id: 'legacy', countsOnCampaign: true }),
      campaign({ id: 'none' }),
    ], new Set(['report']), QUERY, '2026-11-01');

    expect(result.totals).toEqual({ created: 4, withResults: 3, missing: 1 });
    expect(result.missing.map((r) => r.id)).toEqual(['none']);
  });

  it('leaves out training sessions (BOTJ/TLT)', () => {
    const result = reconcileCampaigns([
      campaign({ id: 'a', category: 'BOTJ' }), campaign({ id: 'b', category: 'TLT' }), campaign({ id: 'c' }),
    ], new Set(), QUERY, null);
    expect(result.totals.created).toBe(1);
    expect(result.missing.map((r) => r.id)).toEqual(['c']);
  });

  it('counts a campaign once when it is both live and archived, preferring the live row', () => {
    const result = reconcileCampaigns([
      campaign({ id: 'x', archived: true, namesRecorded: 0 }),
      campaign({ id: 'x', archived: false, namesRecorded: 2 }),
    ], new Set(), QUERY, null);
    expect(result.totals).toEqual({ created: 1, withResults: 1, missing: 0 });
  });

  it('summarises per state (alphabetical) and lists missing campaigns oldest first', () => {
    const result = reconcileCampaigns([
      campaign({ id: '1', state: 'VIC', date: '2026-11-22' }),
      campaign({ id: '2', state: 'NSW', date: '2026-11-21' }),
      campaign({ id: '3', state: 'NSW', date: '2026-11-21', namesRecorded: 1 }),
    ], new Set(), QUERY, null);
    expect(result.byState).toEqual([
      { state: 'NSW', created: 2, withResults: 1, missing: 1 },
      { state: 'VIC', created: 1, withResults: 0, missing: 1 },
    ]);
    expect(result.missing.map((r) => r.id)).toEqual(['2', '1']);
  });
});

describe('buildMissingResultsCsv', () => {
  it('writes a header and one row per campaign, quoting and neutralising risky values', () => {
    const csv = buildMissingResultsCsv([
      { ...campaign({ place: 'Orange', site: '1', leader: 'Smith, Jo', archived: true }), reportSaved: false, hasResults: false },
      { ...campaign({ leader: '=HYPERLINK("x")' }), reportSaved: false, hasResults: false },
    ]);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines[0]).toBe('Date,State,Location,Time,Leader,Mobile,Category,Still in app');
    expect(lines[1]).toBe('2026-11-20,VIC,Orange 1,10:00,"Smith, Jo",0400111222,TWOL,No');
    expect(lines[2]).toContain(`"'=HYPERLINK(""x"")"`);
    expect(lines[2].endsWith(',Yes')).toBe(true);
  });

  it('labels a location with its site number only when there is one', () => {
    expect(campaignLocationLabel({ place: 'Orange', site: '2' })).toBe('Orange 2');
    expect(campaignLocationLabel({ place: 'Frankston', site: '' })).toBe('Frankston');
  });
});
