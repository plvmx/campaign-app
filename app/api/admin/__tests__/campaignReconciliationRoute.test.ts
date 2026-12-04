import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const mockAuthorize = vi.fn();
vi.mock('@/lib/adminRouteGuard', () => ({ authorizeAdminRequest: (...a: unknown[]) => mockAuthorize(...a) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { tag: 'admin-client' } }));
const mockReconcile = vi.fn();
vi.mock('@/lib/services/campaignReconciliationService', () => ({
  getCampaignReconciliation: (...a: unknown[]) => mockReconcile(...a),
}));

import { GET } from '../campaign-reconciliation/route';

const request = (qs: string) => new NextRequest(`http://localhost/api/admin/campaign-reconciliation?${qs}`);

beforeEach(() => {
  mockAuthorize.mockReset().mockResolvedValue({ ok: true, userId: 'u1', label: 'Peter_AD' });
  mockReconcile.mockReset().mockResolvedValue({ totals: { created: 0, withResults: 0, missing: 0 } });
});

describe('GET /api/admin/campaign-reconciliation', () => {
  it('returns the reconciliation for a valid range', async () => {
    const res = await GET(request('start=2026-01-01&end=2026-01-31&state=vic'));
    expect(res.status).toBe(200);
    expect(mockReconcile).toHaveBeenCalledWith({ tag: 'admin-client' }, { start: '2026-01-01', end: '2026-01-31', state: 'VIC' });
  });

  it('re-validates the range on the server (400, nothing queried)', async () => {
    const res = await GET(request('start=2026-02-01&end=2026-01-01'));
    expect(res.status).toBe(400);
    expect((await res.json()).errors.end).toMatch(/on or after the start date/);
    expect(mockReconcile).not.toHaveBeenCalled();
  });

  it('refuses an end date in the future', async () => {
    const res = await GET(request('start=2026-01-01&end=2999-01-01'));
    expect(res.status).toBe(400);
  });

  it('stops when the caller is not an admin with 2FA', async () => {
    mockAuthorize.mockResolvedValue({ ok: false, response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) });
    const res = await GET(request('start=2026-01-01&end=2026-01-31'));
    expect(res.status).toBe(403);
    expect(mockReconcile).not.toHaveBeenCalled();
  });

  it('reports a query failure as a 500 with the message', async () => {
    mockReconcile.mockRejectedValue(new Error('campaign_history does not exist'));
    const res = await GET(request('start=2026-01-01&end=2026-01-31'));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toContain('campaign_history');
  });
});
