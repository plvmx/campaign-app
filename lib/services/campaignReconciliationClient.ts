import { supabase } from '@/lib/supabaseClient';
import type { ReconciliationQuery, ReconciliationResult } from '@/lib/campaignReconciliation';

/** Browser-side call to GET /api/admin/campaign-reconciliation. Throws with the server's message on failure. */
export async function fetchCampaignReconciliation(query: ReconciliationQuery): Promise<ReconciliationResult> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not signed in');

  const params = new URLSearchParams({ start: query.start, end: query.end, state: query.state });
  const res = await fetch(`/api/admin/campaign-reconciliation?${params}`, {
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error || 'Failed to run the reconciliation');
  return json as ReconciliationResult;
}
