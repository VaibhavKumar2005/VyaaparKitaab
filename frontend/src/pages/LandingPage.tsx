import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  MessageSquareText,
  PlayCircle,
  QrCode,
  Receipt,
  ShieldCheck,
  Smartphone,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

const capabilities = [
  {
    icon: Receipt,
    title: 'GST Billing & Export',
    body: 'Create 0%, 5%, 12%, 18%, or 28% GST invoices with automatic CGST/SGST splits, instant stock deduction, and 1-click GSTR-1 CSV export.',
  },
  {
    icon: QrCode,
    title: 'Instant UPI QR Collection',
    body: 'Every bill generates a scannable UPI QR linked directly to your store UPI ID, with optional online checkout and instant settlement alerts.',
  },
  {
    icon: MessageSquareText,
    title: 'Zero-Password Bank & UPI SMS Tracking',
    body: 'Streamline HDFC, SBI, ICICI, Axis, Kotak, and UPI transaction alerts without sharing bank passwords—account numbers and balances are scrubbed automatically.',
  },
  {
    icon: CheckCircle2,
    title: '1-Click Udhaar Reconciliation',
    body: 'Match incoming UPI and bank credits against unpaid customer invoices automatically so Udhaar balances settle cleanly without double-counting.',
  },
  {
    icon: Smartphone,
    title: 'Private Customer Passbook & Receipt OCR',
    body: 'Customers receive verified digital store bills automatically and can scan printed or handwritten Hindi and English receipts into organized spending categories.',
  },
  {
    icon: TrendingUp,
    title: 'Cashflow Forecasting & Stock Alerts',
    body: 'Track daily inflows and outflows with 14- and 30-day cashflow projections, unusual spending spike detection, and low-stock reorder alerts.',
  },
];

export function LandingPage() {
  const { enableDemo } = useAuth();
  const navigate = useNavigate();

  const handleExploreDemo = () => {
    enableDemo();
    navigate('/app/dashboard');
  };

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-rule bg-canvas-raised/80 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="font-display text-xl font-bold text-navy">VyaparKitaab</span>
            <span className="hidden sm:inline-block rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
              Live MSME &amp; UPI Ledger
            </span>
          </div>
          <nav className="flex items-center gap-3 text-sm font-medium">
            <Link to="/login" className="px-3 py-2 text-ink-soft hover:text-ink">
              Sign in
            </Link>
            <Link
              to="/register"
              className="rounded-md bg-navy px-4 py-2 font-semibold text-white hover:bg-navy-dark"
            >
              Start Live Account
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-4 pb-16 pt-12 sm:px-6 sm:pt-18">
          <div className="inline-flex items-center gap-2 rounded-full border border-rule bg-canvas-raised px-3 py-1 text-xs font-semibold text-navy">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            <span>Zero Bank Passwords • Encrypted Customer Records • Isolated Tenant Ledgers</span>
          </div>
          <h1 className="mt-5 max-w-4xl font-display text-4xl font-bold leading-tight sm:text-6xl">
            One live financial notebook for Indian stores, UPI payments, and customer passbooks.
          </h1>
          <p className="mt-5 max-w-2xl text-base sm:text-lg text-ink-soft">
            Issue GST bills with instant UPI QR collection, streamline bank and UPI SMS alerts safely,
            reconcile incoming credits against open Udhaar in one click, and forecast cashflow ahead of time.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              to="/register"
              className="inline-flex items-center gap-2 rounded-md bg-navy px-5 py-3 text-sm font-semibold text-white hover:bg-navy-dark transition-colors"
            >
              <Building2 className="h-4 w-4" />
              <span>Start Live Account</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={handleExploreDemo}
              className="inline-flex items-center gap-2 rounded-md border border-navy/30 bg-canvas-raised px-5 py-3 text-sm font-semibold text-navy hover:bg-navy-tint transition-colors"
            >
              <PlayCircle className="h-4 w-4" />
              <span>Explore Interactive Demo</span>
            </button>
          </div>
        </section>

        <section className="border-y border-rule bg-canvas-raised">
          <div className="mx-auto grid max-w-6xl gap-px bg-rule sm:grid-cols-2 lg:grid-cols-3">
            {capabilities.map(({ icon: Icon, title, body }) => (
              <div key={title} className="bg-canvas-raised p-6 space-y-2">
                <div className="inline-flex rounded-lg bg-navy-tint p-2 text-navy">
                  <Icon className="h-5 w-5" />
                </div>
                <h2 className="font-display text-base font-bold text-ink">{title}</h2>
                <p className="text-sm text-ink-soft leading-relaxed">{body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-8 text-xs text-ink-faint sm:px-6">
        <span>© 2026 VyaparKitaab — Built for Indian MSMEs &amp; Everyday UPI Tracking</span>
        <span>GST Billing • UPI QR • Zero-Password Bank SMS • Cashflow Forecasting</span>
      </footer>
    </div>
  );
}
