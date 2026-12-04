/**
 * Regression test: PR #174 shipped a Campaign Report screen but never added a
 * card for it on this hub page, so it was only reachable by typing the URL
 * directly (no admin ever saw it). Pins that each Campaign Report screen has a
 * card here.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';

// The page imports lib/supabaseClient.ts, which requires real env vars at
// import time — and app/admin/page.tsx queries it directly for the last
// weekly-refresh row.
vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    }),
  },
}));

const mockPush = vi.fn();
const mockRouter = { push: mockPush };
vi.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
}));

vi.mock('@/components/MobileLayout', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const mockUseUser = vi.fn();
vi.mock('@/contexts/UserContext', () => ({
  useUser: () => mockUseUser(),
}));

vi.mock('@/contexts/CampaignDatesContext', () => ({
  useCampaignDates: () => ({ dates: null }),
}));

vi.mock('@/lib/appSettings', () => ({
  isCampaignLoggingEnabled: vi.fn().mockResolvedValue(true),
  setCampaignLoggingEnabled: vi.fn(),
  getSlideViewEnabled: vi.fn().mockResolvedValue(false),
  setSlideViewEnabled: vi.fn(),
  getTechInsightsConfig: vi.fn().mockResolvedValue({ enabled: false, hotkey: 'Ctrl+Alt+I' }),
  setTechInsightsEnabled: vi.fn(),
  setTechInsightsHotkey: vi.fn(),
  getCampaignReportEmailConfig: vi.fn().mockResolvedValue({ enabled: false, recipients: [] }),
  setCampaignReportEmailConfig: vi.fn(),
  getDonationNoticeEmailConfig: vi.fn().mockResolvedValue({ enabled: false, recipients: [] }),
  setDonationNoticeEmailConfig: vi.fn(),
}));

vi.mock('@/lib/services/weeklyRefreshService', () => ({
  runWeeklyRefresh: vi.fn(),
}));

vi.mock('@/lib/analytics', () => ({
  trackEvent: vi.fn(),
}));

import AdminPage from '../page';

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  mockUseUser.mockReturnValue({
    user: { id: 'u1' },
    isAdmin: true,
    isLoading: false,
  });
});

describe('Admin hub — Campaign Results Reconciliation link', () => {
  it('is the first card and links to /admin/campaign-reconciliation', async () => {
    render(<AdminPage />);
    await waitFor(() => expect(screen.getByText('Campaign Results Reconciliation')).toBeInTheDocument());
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent?.trim());
    expect(headings[0]).toBe('Campaign Results Reconciliation');
    expect(headings.indexOf('Registry Lookup')).toBe(1);
    screen.getByRole('button', { name: 'Run Reconciliation' }).click();
    expect(mockPush).toHaveBeenCalledWith('/admin/campaign-reconciliation');
  });
});

describe('Admin hub — Campaign Reports link', () => {
  it('links to /admin/campaign-reports', async () => {
    render(<AdminPage />);
    await waitFor(() => expect(screen.getByText('Campaign Reports')).toBeInTheDocument());
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent?.trim());
    expect(headings.indexOf('Campaign Reports')).toBe(headings.indexOf('Registry Lookup') + 1);
    screen.getByRole('button', { name: 'Manage Reports' }).click();
    expect(mockPush).toHaveBeenCalledWith('/admin/campaign-reports');
  });
});

describe('Admin hub — Campaign Report Locations link', () => {
  it('links to /admin/campaign-report-locations', async () => {
    render(<AdminPage />);
    await waitFor(() => expect(screen.getByText('Campaign Report Locations (bulk)')).toBeInTheDocument());
    screen.getByRole('button', { name: 'Match Locations (bulk)' }).click();
    expect(mockPush).toHaveBeenCalledWith('/admin/campaign-report-locations');
  });
});

describe('Admin hub — Registry Lookup link', () => {
  it('comes straight after the reconciliation card and links to /admin/check-registration', async () => {
    render(<AdminPage />);

    await waitFor(() => expect(screen.getByText('Registry Lookup')).toBeInTheDocument());

    const cardHeadings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent?.trim());
    expect(cardHeadings.indexOf('Registry Lookup')).toBeLessThan(cardHeadings.indexOf('Results Metrics'));

    screen.getByRole('button', { name: 'Check if a Person is Registered' }).click();
    expect(mockPush).toHaveBeenCalledWith('/admin/check-registration');
  });
});
