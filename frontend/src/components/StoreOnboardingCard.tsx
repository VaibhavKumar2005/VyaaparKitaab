import { Link } from 'react-router-dom';
import { ArrowRight, FileSpreadsheet, MessageSquareText, Receipt, Sparkles } from 'lucide-react';

interface StoreOnboardingCardProps {
  onOpenSmsScrubber: () => void;
  onOpenStatements: () => void;
}

export function StoreOnboardingCard({
  onOpenSmsScrubber,
  onOpenStatements,
}: StoreOnboardingCardProps) {
  return (
    <section
      className="rounded-xl border border-navy/20 bg-navy-tint/50 p-5 space-y-4"
      aria-label="Get Started"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-navy p-2 text-white">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-ink">Welcome to your live VyaparKitaab ledger</h2>
            <p className="text-xs text-ink-soft">
              Start with any step below—your cashflow charts, Udhaar tracker, and AI forecasts populate automatically.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <Link
          to="/app/invoices/new"
          className="group rounded-lg border border-rule bg-canvas-raised p-4 flex flex-col justify-between gap-3 hover:border-navy transition-colors"
        >
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-navy">
              <Receipt className="h-3.5 w-3.5" /> Step 1
            </span>
            <h3 className="text-sm font-bold text-ink">Create First GST Invoice</h3>
            <p className="text-xs text-ink-soft">
              Generate a GST bill with a live UPI QR code and automatic stock deduction.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-navy group-hover:underline">
            <span>Create First GST Invoice</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </Link>

        <button
          type="button"
          onClick={onOpenSmsScrubber}
          className="group text-left rounded-lg border border-rule bg-canvas-raised p-4 flex flex-col justify-between gap-3 hover:border-navy transition-colors"
        >
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-navy">
              <MessageSquareText className="h-3.5 w-3.5" /> Step 2
            </span>
            <h3 className="text-sm font-bold text-ink">Test Bank SMS Scrubber</h3>
            <p className="text-xs text-ink-soft">
              Dry-run scrub HDFC, SBI, ICICI, or Axis SMS alerts—strips balances and OTPs before saving.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-navy group-hover:underline">
            <span>Test Bank SMS Scrubber</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenStatements}
          className="group text-left rounded-lg border border-rule bg-canvas-raised p-4 flex flex-col justify-between gap-3 hover:border-navy transition-colors"
        >
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-navy">
              <FileSpreadsheet className="h-3.5 w-3.5" /> Step 3
            </span>
            <h3 className="text-sm font-bold text-ink">Import CSV/PDF Statement</h3>
            <p className="text-xs text-ink-soft">
              Upload a bank, GPay, or PhonePe statement to reconcile credits and unlock 14-day forecasts.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-navy group-hover:underline">
            <span>Import CSV/PDF Statement</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </button>
      </div>
    </section>
  );
}
