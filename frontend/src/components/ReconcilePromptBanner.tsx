import { useState } from 'react';
import { CheckCircle2, RefreshCw, Sparkles } from 'lucide-react';
import { useApplyReconciliation, useReconcileSuggestions } from '../hooks/useBankingIncome';
import { isDemoMode } from '../mock/mockStore';
import { formatINRPrecise } from '../lib/format';

interface ReconcilePromptBannerProps {
  compact?: boolean;
  maxItems?: number;
}

export function ReconcilePromptBanner({ compact = false, maxItems = 3 }: ReconcilePromptBannerProps) {
  const demo = isDemoMode();
  const reconcileQuery = useReconcileSuggestions();
  const applyMutation = useApplyReconciliation();
  const [appliedMsg, setAppliedMsg] = useState<string | null>(null);

  if (demo) return null;

  const suggestions = reconcileQuery.data?.suggestions ?? [];
  if (suggestions.length === 0 && !appliedMsg) return null;

  const visible = suggestions.slice(0, maxItems);

  const handleApply = (txnId: string, invoiceId: string) => {
    setAppliedMsg(null);
    applyMutation.mutate(
      { txn_id: txnId, invoice_id: invoiceId },
      {
        onSuccess: (res) => {
          setAppliedMsg(res.message || `Reconciled ${res.invoice_number} and marked Paid.`);
        },
      },
    );
  };

  return (
    <section
      className={`rounded-xl border border-emerald-300 bg-emerald-50/75 ${
        compact ? 'p-3 space-y-2' : 'p-4 space-y-3'
      }`}
      aria-label="Automatic UPI Invoice Reconciliation"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
          <Sparkles className="h-4 w-4 text-emerald-700 shrink-0" />
          <span>
            {suggestions.length > 0
              ? `Auto-Match Ready: ${suggestions.length} incoming bank payment${
                  suggestions.length === 1 ? '' : 's'
                } matched to open invoice${suggestions.length === 1 ? '' : 's'}`
              : 'Reconciliation Updated'}
          </span>
        </div>
        {suggestions.length > maxItems && (
          <span className="text-[11px] font-medium text-emerald-800">
            Showing top {maxItems} of {suggestions.length}
          </span>
        )}
      </div>

      {appliedMsg && (
        <div className="flex items-center gap-1.5 rounded-md border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{appliedMsg}</span>
        </div>
      )}

      {visible.length > 0 && (
        <div className="space-y-2">
          {visible.map((s) => (
            <div
              key={`${s.txn_id}:${s.invoice_id}`}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2.5 text-xs"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                    {s.confidence} MATCH
                  </span>
                  <span className="font-bold text-ink">{formatINRPrecise(s.txn_amount)}</span>
                  <span className="text-ink-soft">from {s.counterparty} ({s.txn_app})</span>
                  <span className="text-ink-soft">→</span>
                  <span className="font-mono font-semibold text-navy">{s.invoice_number}</span>
                  <span className="text-ink-soft">({s.customer_name})</span>
                </div>
                <p className="text-[11px] text-ink-soft truncate">{s.match_reason}</p>
              </div>
              <button
                type="button"
                disabled={applyMutation.isPending}
                onClick={() => handleApply(s.txn_id, s.invoice_id)}
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${applyMutation.isPending ? 'animate-spin' : ''}`} />
                Reconcile &amp; Mark Paid
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
