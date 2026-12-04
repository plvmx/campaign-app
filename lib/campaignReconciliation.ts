/**
 * Campaign results reconciliation — pure rules shared by
 * /admin/campaign-reconciliation, GET /api/admin/campaign-reconciliation and
 * lib/services/campaignReconciliationService.ts.
 *
 * A past campaign "has results" when EITHER a Campaign Report was saved for it
 * (a campaign_reports row with its campaign_id — counts of 0 still count) OR at
 * least one P/F/SP/IR name was recorded against it, OR (old Record Results
 * screen) counts were stored on the campaign row itself. Team Member (TM)
 * names alone do not count. Training sessions (BOTJ/TLT) are left out.
 */
import { AUSTRALIAN_STATES } from '@/lib/constants';
import { isTrainingCategory } from '@/lib/trainingCategories';

/** `results.category_code` values that count as recorded results (not TM). */
export const RESULT_NAME_CATEGORIES = ['P', 'F', 'SP', 'IR'] as const;

/** Longest date range one run may cover. */
export const MAX_RANGE_DAYS = 366;

export const ALL_STATES = 'ALL';

export interface ReconciliationQuery {
  start: string; // YYYY-MM-DD
  end: string;   // YYYY-MM-DD
  state: string; // ALL_STATES or a state code
}

export type ReconciliationQueryErrors = Partial<Record<keyof ReconciliationQuery, string>>;

export type ParseQueryResult =
  | { ok: true; query: ReconciliationQuery }
  | { ok: false; errors: ReconciliationQueryErrors };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Adds `days` to a YYYY-MM-DD date string (calendar arithmetic, no time zone). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Today's date (YYYY-MM-DD) in Australia — the server runs in UTC. */
export function australianToday(now: number = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** Default range: the four weeks up to and including yesterday. */
export function defaultReconciliationQuery(today: string): ReconciliationQuery {
  return { start: addDays(today, -28), end: addDays(today, -1), state: ALL_STATES };
}

/**
 * Validates a reconciliation request. Rules: both dates required and real;
 * start not after end; end not after today (only campaigns that have
 * happened); at most MAX_RANGE_DAYS days; state is "ALL" or a state code.
 */
export function parseReconciliationQuery(
  input: { start?: unknown; end?: unknown; state?: unknown },
  today: string,
): ParseQueryResult {
  const errors: ReconciliationQueryErrors = {};
  const start = typeof input.start === 'string' ? input.start.trim() : '';
  const end = typeof input.end === 'string' ? input.end.trim() : '';
  const state = typeof input.state === 'string' && input.state.trim() ? input.state.trim().toUpperCase() : ALL_STATES;

  if (!start) errors.start = 'Choose a start date';
  else if (!isRealDate(start)) errors.start = 'Enter a valid start date';

  if (!end) errors.end = 'Choose an end date';
  else if (!isRealDate(end)) errors.end = 'Enter a valid end date';
  else if (end > today) errors.end = 'The end date cannot be in the future';

  if (!errors.start && !errors.end) {
    if (start > end) errors.end = 'The end date must be on or after the start date';
    else if (addDays(start, MAX_RANGE_DAYS - 1) < end) errors.end = `Choose a range of at most ${MAX_RANGE_DAYS} days`;
  }

  if (state !== ALL_STATES && !(AUSTRALIAN_STATES as readonly string[]).includes(state)) {
    errors.state = 'Choose a state';
  }

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, query: { start, end, state } };
}

/** A past campaign, from `campaigns` (live) or `campaign_history` (archived). */
export interface ReconciliationCampaign {
  id: string;
  date: string;
  state: string;
  place: string;
  site: string;
  time: string | null;
  leader: string | null;
  mobile: string | null;
  category: string | null;
  /** P/F/SP/IR names recorded against it. */
  namesRecorded: number;
  /** Counts stored on the campaign row by the old Record Results screen. */
  countsOnCampaign: boolean;
  /** true when the campaign has already been deleted and only its history row remains. */
  archived: boolean;
}

export interface ReconciliationRow extends ReconciliationCampaign {
  reportSaved: boolean;
  hasResults: boolean;
}

export interface StateReconciliation {
  state: string;
  created: number;
  withResults: number;
  missing: number;
}

export interface ReconciliationResult {
  query: ReconciliationQuery;
  /** Earliest campaign date still available (live or archived), or null if none. */
  coverageFrom: string | null;
  totals: Omit<StateReconciliation, 'state'>;
  byState: StateReconciliation[];
  /** Campaigns with no results, oldest first. */
  missing: ReconciliationRow[];
}

/**
 * Classifies each campaign and builds the per-state summary. Training
 * campaigns are dropped; the same id appearing twice (live and archived) is
 * counted once, preferring the live row.
 */
export function reconcileCampaigns(
  campaigns: ReconciliationCampaign[],
  reportedCampaignIds: ReadonlySet<string>,
  query: ReconciliationQuery,
  coverageFrom: string | null,
): ReconciliationResult {
  const byId = new Map<string, ReconciliationCampaign>();
  for (const c of campaigns) {
    if (isTrainingCategory(c.category)) continue;
    const existing = byId.get(c.id);
    if (!existing || (existing.archived && !c.archived)) byId.set(c.id, c);
  }

  const rows: ReconciliationRow[] = [...byId.values()].map((c) => {
    const reportSaved = reportedCampaignIds.has(c.id);
    return { ...c, reportSaved, hasResults: reportSaved || c.namesRecorded > 0 || c.countsOnCampaign };
  });

  const states = new Map<string, StateReconciliation>();
  for (const r of rows) {
    const s = states.get(r.state) ?? { state: r.state, created: 0, withResults: 0, missing: 0 };
    s.created += 1;
    if (r.hasResults) s.withResults += 1; else s.missing += 1;
    states.set(r.state, s);
  }
  const byState = [...states.values()].sort((a, b) => a.state.localeCompare(b.state));
  const totals = byState.reduce(
    (t, s) => ({ created: t.created + s.created, withResults: t.withResults + s.withResults, missing: t.missing + s.missing }),
    { created: 0, withResults: 0, missing: 0 },
  );

  const missing = rows
    .filter((r) => !r.hasResults)
    .sort((a, b) => a.date.localeCompare(b.date) || a.state.localeCompare(b.state)
      || a.place.localeCompare(b.place) || (a.time ?? '').localeCompare(b.time ?? ''));

  return { query, coverageFrom, totals, byState, missing };
}

/** "Orange 1" style label for a campaign's place + site. */
export function campaignLocationLabel(c: { place: string; site: string }): string {
  return [c.place, c.site].filter((p) => p && p.trim()).join(' ');
}

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  // Guard against spreadsheet formula injection, then quote when needed.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** CSV of the campaigns missing results (one row each). */
export function buildMissingResultsCsv(rows: ReconciliationRow[]): string {
  const header = ['Date', 'State', 'Location', 'Time', 'Leader', 'Mobile', 'Category', 'Still in app'];
  const lines = rows.map((r) => [
    r.date, r.state, campaignLocationLabel(r), r.time, r.leader, r.mobile, r.category, r.archived ? 'No' : 'Yes',
  ].map(csvCell).join(','));
  return [header.join(','), ...lines].join('\r\n') + '\r\n';
}
