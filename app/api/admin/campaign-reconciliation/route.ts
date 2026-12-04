/**
 * Campaign results reconciliation (/admin/campaign-reconciliation).
 *
 * GET ?start=YYYY-MM-DD&end=YYYY-MM-DD&state=ALL|<state>
 *   -> ReconciliationResult (per-state created / with results / missing, plus the missing list)
 * Authorization: Bearer <supabase_access_token>  (caller must be a full admin with 2FA)
 * Rules: lib/campaignReconciliation.ts; data: lib/services/campaignReconciliationService.ts.
 */
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { authorizeAdminRequest } from '@/lib/adminRouteGuard';
import { australianToday, parseReconciliationQuery } from '@/lib/campaignReconciliation';
import { getCampaignReconciliation } from '@/lib/services/campaignReconciliationService';
import { getErrorMessage } from '@/lib/errorUtils';

const LOG_TAG = 'admin/campaign-reconciliation';

export async function GET(request: NextRequest) {
  const auth = await authorizeAdminRequest(request, LOG_TAG);
  if (!auth.ok) return auth.response;

  const params = request.nextUrl.searchParams;
  const parsed = parseReconciliationQuery(
    { start: params.get('start') ?? '', end: params.get('end') ?? '', state: params.get('state') ?? '' },
    australianToday(),
  );
  if (!parsed.ok) {
    return NextResponse.json({ error: Object.values(parsed.errors)[0], errors: parsed.errors }, { status: 400 });
  }

  try {
    return NextResponse.json(await getCampaignReconciliation(supabaseAdmin, parsed.query));
  } catch (err) {
    console.error(`[${LOG_TAG}] GET failed:`, err);
    return NextResponse.json({ error: getErrorMessage(err, 'Failed to run the reconciliation') }, { status: 500 });
  }
}
