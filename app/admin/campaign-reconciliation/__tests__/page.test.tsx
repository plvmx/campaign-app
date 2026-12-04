import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { ReconciliationResult } from '@/lib/campaignReconciliation';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/MobileLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('@/components/LoadingSpinner', () => ({ default: () => <div>loading</div> }));
const mockUser = vi.fn();
vi.mock('@/contexts/UserContext', () => ({ useUser: () => mockUser() }));
const mockFetch = vi.fn();
vi.mock('@/lib/services/campaignReconciliationClient', () => ({
  fetchCampaignReconciliation: (...a: unknown[]) => mockFetch(...a),
}));

import CampaignReconciliationPage from '../page';

const result = (over: Partial<ReconciliationResult> = {}): ReconciliationResult => ({
  query: { start: '2026-11-01', end: '2026-11-30', state: 'ALL' },
  coverageFrom: '2026-11-01',
  totals: { created: 3, withResults: 1, missing: 2 },
  byState: [{ state: 'VIC', created: 3, withResults: 1, missing: 2 }],
  missing: [
    { id: 'live-1', date: '2026-11-28', state: 'VIC', place: 'Orange', site: '1', time: '10:00', leader: 'Maria', mobile: '0400 111 222',
      category: 'TWOL', namesRecorded: 0, countsOnCampaign: false, archived: false, reportSaved: false, hasResults: false },
    { id: 'old-1', date: '2026-11-10', state: 'VIC', place: 'Frankston', site: '', time: '09:00', leader: 'Jo', mobile: null,
      category: 'TWOL', namesRecorded: 0, countsOnCampaign: false, archived: true, reportSaved: false, hasResults: false },
  ],
  ...over,
});

const startInput = () => screen.getByLabelText('Start date') as HTMLInputElement;
const endInput = () => screen.getByLabelText('End date') as HTMLInputElement;
const run = () => fireEvent.click(screen.getByRole('button', { name: /run reconciliation/i }));

beforeEach(() => {
  mockUser.mockReset().mockReturnValue({ user: { id: 'u1' }, isAdmin: true, isLoading: false });
  mockFetch.mockReset().mockResolvedValue(result());
});
afterEach(() => cleanup());

describe('/admin/campaign-reconciliation', () => {
  it('runs with the default range and shows totals, the state table and the missing list', async () => {
    render(<CampaignReconciliationPage />);
    expect(startInput().value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    run();

    expect(await screen.findByText(/campaigns missing results \(2\)/i)).toBeInTheDocument();
    expect(mockFetch).toHaveBeenCalledWith(expect.objectContaining({ state: 'ALL' }));
    expect(screen.getByText('33%')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '0400 111 222' })).toHaveAttribute('href', 'tel:+61400111222');
    expect(screen.getByRole('link', { name: 'Record results' })).toHaveAttribute('href', '/record-results/report?id=live-1');
    expect(screen.getByText(/no longer in the app/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /download csv/i })).toBeInTheDocument();
  });

  it('shows inline errors, does not submit, and clears the error once fixed', async () => {
    render(<CampaignReconciliationPage />);
    fireEvent.change(startInput(), { target: { value: '' } });
    fireEvent.change(endInput(), { target: { value: '2999-01-01' } });
    run();

    expect(await screen.findByText('Choose a start date')).toHaveAttribute('role', 'alert');
    expect(screen.getByText('The end date cannot be in the future')).toBeInTheDocument();
    expect(startInput()).toHaveAttribute('aria-invalid', 'true');
    expect(mockFetch).not.toHaveBeenCalled();

    fireEvent.change(startInput(), { target: { value: '2026-01-01' } });
    expect(screen.queryByText('Choose a start date')).not.toBeInTheDocument();
    expect(startInput()).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByText('The end date cannot be in the future')).toBeInTheDocument();
  });

  it('rejects a start after the end', async () => {
    render(<CampaignReconciliationPage />);
    fireEvent.change(startInput(), { target: { value: '2026-02-01' } });
    fireEvent.change(endInput(), { target: { value: '2026-01-01' } });
    run();
    expect(await screen.findByText(/on or after the start date/)).toBeInTheDocument();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('warns when the range starts before campaign history begins', async () => {
    mockFetch.mockResolvedValue(result({ coverageFrom: '2026-11-20' }));
    render(<CampaignReconciliationPage />);
    run();
    expect(await screen.findByText(/campaigns before .* are not included/i)).toBeInTheDocument();
  });

  it('says so when every campaign has results', async () => {
    mockFetch.mockResolvedValue(result({ totals: { created: 2, withResults: 2, missing: 0 }, missing: [] }));
    render(<CampaignReconciliationPage />);
    run();
    expect(await screen.findByText(/every campaign in this range has results/i)).toBeInTheDocument();
  });

  it('shows the server error', async () => {
    mockFetch.mockRejectedValue(new Error('Forbidden'));
    render(<CampaignReconciliationPage />);
    run();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Forbidden'));
  });

  it('refuses a non-admin', () => {
    mockUser.mockReturnValue({ user: { id: 'u1' }, isAdmin: false, isLoading: false });
    render(<CampaignReconciliationPage />);
    expect(screen.getByText(/do not have permission/i)).toBeInTheDocument();
  });
});
