'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import MobileLayout from '@/components/MobileLayout';
import LoadingSpinner from '@/components/LoadingSpinner';
import { useUser } from '@/contexts/UserContext';
import { AUSTRALIAN_STATES } from '@/lib/constants';
import { getErrorMessage } from '@/lib/errorUtils';
import { toSupportNumber } from '@/lib/supportContact';
import {
  ALL_STATES, australianToday, buildMissingResultsCsv, campaignLocationLabel, defaultReconciliationQuery,
  parseReconciliationQuery, type ReconciliationQuery, type ReconciliationQueryErrors, type ReconciliationResult,
} from '@/lib/campaignReconciliation';
import { fetchCampaignReconciliation } from '@/lib/services/campaignReconciliationClient';

const inputClass = (invalid: boolean) =>
  `mt-1 block w-full rounded-md border-2 px-3 py-2 text-base dark:bg-gray-700 dark:text-gray-100 ${
    invalid ? 'border-red-600 dark:border-red-500' : 'border-gray-300 dark:border-gray-600'
  }`;

function formatDate(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function downloadCsv(result: ReconciliationResult) {
  const blob = new Blob([buildMissingResultsCsv(result.missing)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `campaigns-missing-results_${result.query.start}_to_${result.query.end}${result.query.state === ALL_STATES ? '' : `_${result.query.state}`}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function CampaignReconciliationPage() {
  const router = useRouter();
  const { user, isAdmin, isLoading: isUserLoading } = useUser();
  const [today] = useState(() => australianToday());
  const [form, setForm] = useState<ReconciliationQuery>(() => defaultReconciliationQuery(today));
  const [errors, setErrors] = useState<ReconciliationQueryErrors>({});
  const [result, setResult] = useState<ReconciliationResult | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (isUserLoading) return;
    if (!user) router.push('/login');
  }, [isUserLoading, user, router]);

  const update = (field: keyof ReconciliationQuery, value: string) => {
    const next = { ...form, [field]: value };
    setForm(next);
    // Clear an error as soon as the field it belongs to is fixed.
    if (Object.keys(errors).length > 0) {
      const check = parseReconciliationQuery(next, today);
      setErrors(check.ok ? {} : Object.fromEntries(
        Object.entries(check.errors).filter(([k]) => k in errors),
      ) as ReconciliationQueryErrors);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseReconciliationQuery(form, today);
    if (!parsed.ok) { setErrors(parsed.errors); return; }
    setErrors({});
    setIsRunning(true);
    setLoadError(null);
    try {
      setResult(await fetchCampaignReconciliation(parsed.query));
    } catch (err) {
      setResult(null);
      setLoadError(getErrorMessage(err, 'Failed to run the reconciliation'));
    } finally {
      setIsRunning(false);
    }
  };

  if (isUserLoading) {
    return (
      <MobileLayout>
        <div className="flex min-h-screen items-center justify-center"><LoadingSpinner /></div>
      </MobileLayout>
    );
  }

  if (!isAdmin) {
    return (
      <MobileLayout>
        <div className="p-4">
          <p className="text-red-700 dark:text-red-300">You do not have permission to access this page</p>
        </div>
      </MobileLayout>
    );
  }

  const fieldError = (field: keyof ReconciliationQuery) => errors[field] ? (
    <p id={`${field}-error`} role="alert" className="mt-1 text-sm font-medium text-red-700 dark:text-red-400">{errors[field]}</p>
  ) : null;

  const coverageGap = result?.coverageFrom && result.query.start < result.coverageFrom ? result.coverageFrom : null;

  return (
    <MobileLayout>
      <div className="mx-auto max-w-4xl p-4">
        <button onClick={() => router.push('/admin')} className="mb-3 text-sm text-blue-600 underline dark:text-blue-400">
          ← Back to Admin
        </button>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Campaign Results Reconciliation</h1>
        <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">
          Compares the campaigns that were created with those that have results recorded against them. A campaign has
          results when a Campaign Report was saved for it (even with all zeros) or at least one Partial, Full, Sinner&apos;s
          Prayer or Follow-up name was recorded. Team Member names alone don&apos;t count, and training sessions (BOTJ/TLT)
          are left out.
        </p>

        <form onSubmit={handleSubmit} noValidate className="mt-4 grid gap-4 rounded-lg border-2 border-gray-800 bg-white p-4 shadow-sm dark:border-gray-600 dark:bg-gray-800 sm:grid-cols-4">
          <div>
            <label htmlFor="recon-start" className="text-sm font-semibold text-gray-800 dark:text-gray-200">Start date</label>
            <input
              id="recon-start" type="date" value={form.start} max={today}
              onChange={(e) => update('start', e.target.value)}
              aria-invalid={!!errors.start} aria-describedby={errors.start ? 'start-error' : undefined}
              className={inputClass(!!errors.start)}
            />
            {fieldError('start')}
          </div>
          <div>
            <label htmlFor="recon-end" className="text-sm font-semibold text-gray-800 dark:text-gray-200">End date</label>
            <input
              id="recon-end" type="date" value={form.end} max={today}
              onChange={(e) => update('end', e.target.value)}
              aria-invalid={!!errors.end} aria-describedby={errors.end ? 'end-error' : undefined}
              className={inputClass(!!errors.end)}
            />
            {fieldError('end')}
          </div>
          <div>
            <label htmlFor="recon-state" className="text-sm font-semibold text-gray-800 dark:text-gray-200">State</label>
            <select
              id="recon-state" value={form.state} onChange={(e) => update('state', e.target.value)}
              aria-invalid={!!errors.state} aria-describedby={errors.state ? 'state-error' : undefined}
              className={inputClass(!!errors.state)}
            >
              <option value={ALL_STATES}>All states</option>
              {AUSTRALIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            {fieldError('state')}
          </div>
          <div className="flex items-end">
            <button
              type="submit" disabled={isRunning}
              className="w-full rounded-md border-2 border-gray-800 bg-blue-600 px-4 py-2 text-base font-bold text-white hover:bg-blue-700 disabled:opacity-60 dark:border-gray-600"
            >
              {isRunning ? 'Running…' : 'Run reconciliation'}
            </button>
          </div>
        </form>

        {loadError && (
          <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-200">
            {loadError}
          </div>
        )}

        {result && (
          <section className="mt-6" aria-label="Reconciliation results">
            {(coverageGap || !result.coverageFrom) && (
              <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
                {coverageGap
                  ? `Campaigns before ${formatDate(coverageGap)} are not included: the weekly refresh deleted them before campaign history started being kept.`
                  : 'No past campaigns are available yet.'}
              </p>
            )}

            <div className="grid grid-cols-3 gap-3 text-center">
              {[
                ['Campaigns created', result.totals.created, 'text-gray-900 dark:text-gray-100'],
                ['With results', result.totals.withResults, 'text-green-700 dark:text-green-400'],
                ['Missing results', result.totals.missing, 'text-red-700 dark:text-red-400'],
              ].map(([label, value, color]) => (
                <div key={label as string} className="rounded-lg border-2 border-gray-800 bg-white p-3 dark:border-gray-600 dark:bg-gray-800">
                  <div className={`text-3xl font-bold ${color}`}>{value}</div>
                  <div className="text-sm text-gray-700 dark:text-gray-300">{label}</div>
                </div>
              ))}
            </div>

            {result.byState.length > 0 && (
              <table className="mt-4 w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b-2 border-gray-800 text-left dark:border-gray-500">
                    <th className="py-2">State</th><th className="py-2 text-right">Created</th>
                    <th className="py-2 text-right">With results</th><th className="py-2 text-right">Missing</th>
                    <th className="py-2 text-right">Recorded</th>
                  </tr>
                </thead>
                <tbody>
                  {result.byState.map((s) => (
                    <tr key={s.state} className="border-b border-gray-200 dark:border-gray-700">
                      <td className="py-2 font-semibold">{s.state}</td>
                      <td className="py-2 text-right">{s.created}</td>
                      <td className="py-2 text-right">{s.withResults}</td>
                      <td className="py-2 text-right font-semibold text-red-700 dark:text-red-400">{s.missing}</td>
                      <td className="py-2 text-right">{Math.round((s.withResults / s.created) * 100)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                Campaigns missing results ({result.missing.length})
              </h2>
              {result.missing.length > 0 && (
                <button
                  onClick={() => downloadCsv(result)}
                  className="rounded-md border-2 border-gray-800 bg-white px-3 py-1.5 text-sm font-semibold text-gray-900 hover:bg-gray-100 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100"
                >
                  Download CSV
                </button>
              )}
            </div>

            {result.missing.length === 0 ? (
              <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">
                {result.totals.created === 0 ? 'No campaigns in this range.' : 'Every campaign in this range has results recorded.'}
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {result.missing.map((c) => {
                  const tel = c.mobile ? toSupportNumber(c.mobile) : null;
                  return (
                    <li key={c.id} className="rounded-lg border border-gray-300 bg-white p-3 text-sm dark:border-gray-600 dark:bg-gray-800">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="font-semibold text-gray-900 dark:text-gray-100">
                          {formatDate(c.date)} · {c.state} · {campaignLocationLabel(c)}{c.time ? ` · ${c.time}` : ''}
                        </span>
                        {c.category && c.category !== 'TWOL' && (
                          <span className="rounded-full bg-gray-200 px-2 text-xs font-semibold dark:bg-gray-700">{c.category}</span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-gray-700 dark:text-gray-300">
                        <span>Leader: {c.leader || '—'}</span>
                        {c.mobile && (tel ? <a href={`tel:${tel}`} className="text-blue-600 underline dark:text-blue-400">{c.mobile}</a> : <span>{c.mobile}</span>)}
                        {c.archived ? (
                          <span className="text-xs text-gray-500 dark:text-gray-400">No longer in the app (deleted by the weekly refresh)</span>
                        ) : (
                          <a href={`/record-results/report?id=${encodeURIComponent(c.id)}`} className="text-blue-600 underline dark:text-blue-400">
                            Record results
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>
    </MobileLayout>
  );
}
