import {
  CreditCard,
  MessageSquareText,
  Plus,
  ScanLine,
  ShoppingBag,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { PersonalSpendingAnalytics } from '../../hooks/usePurchases';
import { formatINR } from '../../lib/format';
import { UnifiedCategoryPanel } from '../UnifiedCategoryPanel';

interface CustomerOverviewTabProps {
  analytics: PersonalSpendingAnalytics | undefined;
  isLoading: boolean;
  isError: boolean;
  unifiedCount: number;
  unifiedLoading: boolean;
  isDemo: boolean;
  onOpenOcr: () => void;
  onOpenManual: () => void;
  onJumpToSmsSync: () => void;
}

export function CustomerOverviewTab({
  analytics,
  isLoading,
  isError,
  unifiedCount,
  unifiedLoading,
  isDemo,
  onOpenOcr,
  onOpenManual,
  onJumpToSmsSync,
}: CustomerOverviewTabProps) {
  const todayCost = analytics?.today_cost ?? 0;
  const weekCost = analytics?.week_cost ?? 0;
  const monthCost = analytics?.month_cost ?? 0;
  const totalOrders = analytics?.total_orders ?? 0;
  const dailyTrend = analytics?.daily_trend ?? [];
  const marketplaceBreakdown = analytics?.marketplace_breakdown ?? [];
  const categoryBreakdown = analytics?.category_breakdown ?? [];

  const maxDailyCost = Math.max(1, ...dailyTrend.map((d) => d.total_cost));
  const showEmptyOnboarding =
    !isDemo && !isLoading && !unifiedLoading && !isError && totalOrders === 0 && unifiedCount === 0;

  return (
    <div className="space-y-6">
      {/* Guided Empty State for Fresh Live Accounts (Flash-Free) */}
      {showEmptyOnboarding && (
        <section className="rounded-xl border border-navy/20 bg-navy-tint/40 p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-navy p-2 text-white shrink-0">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-ink">
                Welcome to your private spending passbook
              </h2>
              <p className="mt-0.5 text-xs text-ink-soft">
                Your live ledger is empty and ready. Add your first expense by scanning a receipt or
                scrubbing a bank/UPI SMS—everything stays encrypted and isolated to your account.
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={onOpenOcr}
              className="flex items-start gap-3 rounded-lg border border-rule bg-canvas-raised p-3.5 text-left hover:border-navy transition-colors"
            >
              <ScanLine className="h-4 w-4 text-navy shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold text-ink">Scan a Receipt (OCR)</p>
                <p className="mt-0.5 text-[11px] text-ink-soft">
                  Upload any GST bill, PDF, or photo to auto-extract merchant, items, and total.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={onJumpToSmsSync}
              className="flex items-start gap-3 rounded-lg border border-rule bg-canvas-raised p-3.5 text-left hover:border-navy transition-colors"
            >
              <MessageSquareText className="h-4 w-4 text-navy shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold text-ink">Paste Bank SMS</p>
                <p className="mt-0.5 text-[11px] text-ink-soft">
                  Dry-run scrub Indian bank &amp; UPI alerts (OTPs ignored) with zero passwords.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={onOpenManual}
              className="flex items-start gap-3 rounded-lg border border-rule bg-canvas-raised p-3.5 text-left hover:border-navy transition-colors"
            >
              <Plus className="h-4 w-4 text-navy shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold text-ink">Record Purchase Manually</p>
                <p className="mt-0.5 text-[11px] text-ink-soft">
                  Log an Amazon, Flipkart, Blinkit, or local shop order directly to your vault.
                </p>
              </div>
            </button>
          </div>
        </section>
      )}

      {/* Real-Time Cost KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border-2 border-emerald-500/30 bg-canvas-raised p-5 shadow-sm relative overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-ink-soft">
              Cost Incurred Today
            </span>
            <span className="flex items-center gap-1.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 shrink-0">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" /> Live Real-Time
            </span>
          </div>
          <p className="num mt-2 text-3xl font-extrabold text-ink">{formatINR(todayCost)}</p>
          <p className="mt-1 text-xs text-ink-soft">
            {todayCost > 0 ? 'Marketplace orders placed today' : 'No purchases recorded today yet'}
          </p>
        </div>

        <div className="rounded-xl border border-rule bg-canvas-raised p-5 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wider text-ink-soft">
            This Week&apos;s Cost
          </span>
          <p className="num mt-2 text-2xl font-bold text-ink">{formatINR(weekCost)}</p>
          <p className="mt-1 text-xs text-ink-faint">Past 7 days spending</p>
        </div>

        <div className="rounded-xl border border-rule bg-canvas-raised p-5 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wider text-ink-soft">
            This Month&apos;s Cost
          </span>
          <p className="num mt-2 text-2xl font-bold text-ink">{formatINR(monthCost)}</p>
          <p className="mt-1 text-xs text-ink-faint">Past 30 days cumulative</p>
        </div>

        <div className="rounded-xl border border-rule bg-canvas-raised p-5 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wider text-ink-soft">
            Total Purchases
          </span>
          <p className="num mt-2 text-2xl font-bold text-navy">{totalOrders} Orders</p>
          <p className="mt-1 text-xs text-ink-faint">Encrypted &amp; catalogued</p>
        </div>
      </div>

      {/* Daily Cost Timeline Bar Chart */}
      <section className="rounded-xl border border-rule bg-canvas-raised p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-navy" />
            <h2 className="text-base font-semibold text-ink">Daily Cost Incurred (Last 14 Days)</h2>
          </div>
          <span className="text-xs text-ink-soft">Aggregated by purchase date</span>
        </div>

        {dailyTrend.length === 0 ? (
          <div className="py-8 px-4 text-center text-xs text-ink-faint border border-dashed border-rule rounded-lg">
            No daily spending trends recorded yet. Use &ldquo;Record / Scan Purchase&rdquo; or paste a
            bank SMS to start tracking.
          </div>
        ) : (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-7">
              {dailyTrend.map((item) => {
                const heightPct = Math.max(12, Math.round((item.total_cost / maxDailyCost) * 100));
                const isToday = item.date === new Date().toISOString().split('T')[0];

                return (
                  <div
                    key={item.date}
                    className={`flex flex-col items-center justify-end rounded-lg p-3 text-center border transition-all ${
                      isToday ? 'border-emerald-400 bg-emerald-50/50' : 'border-rule bg-canvas'
                    }`}
                  >
                    <div className="w-full flex flex-col items-center justify-end h-24 mb-2">
                      <span className="text-[10px] font-bold text-ink mb-1">
                        {formatINR(item.total_cost)}
                      </span>
                      <div
                        style={{ height: `${heightPct}%` }}
                        className={`w-full max-w-[32px] rounded-t transition-all ${
                          isToday ? 'bg-emerald-600' : 'bg-navy'
                        }`}
                      />
                    </div>
                    <span className="text-[11px] font-semibold text-ink">{item.date.slice(5)}</span>
                    <span className="text-[10px] text-ink-soft">
                      {item.order_count} {item.order_count === 1 ? 'order' : 'orders'}
                    </span>
                    <div className="mt-1 flex flex-wrap justify-center gap-0.5">
                      {item.marketplaces.map((m) => (
                        <span
                          key={m}
                          className="rounded bg-canvas-sunk px-1 py-0.5 text-[9px] font-medium text-ink-soft"
                        >
                          {m}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Marketplace Breakdown & Expense Categories */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-rule bg-canvas-raised p-5 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-navy" />
            <h2 className="text-base font-semibold text-ink">Marketplace Breakdown</h2>
          </div>

          {marketplaceBreakdown.length === 0 ? (
            <p className="text-xs text-ink-faint">No marketplace purchases recorded yet.</p>
          ) : (
            <div className="space-y-3 pt-1">
              {marketplaceBreakdown.map((m) => (
                <div key={m.marketplace} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-ink flex items-center gap-1.5 min-w-0 truncate">
                      <span className="h-2 w-2 rounded-full bg-navy shrink-0" />
                      <span className="truncate">{m.marketplace}</span>
                      <span className="text-ink-faint font-normal shrink-0">
                        ({m.order_count} orders)
                      </span>
                    </span>
                    <span className="num font-bold text-ink shrink-0">
                      {formatINR(m.total_cost)}{' '}
                      <span className="text-ink-soft font-normal">({m.percentage}%)</span>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-canvas-sunk border border-rule">
                    <div
                      style={{ width: `${Math.min(100, m.percentage)}%` }}
                      className="h-full bg-navy transition-all"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-rule bg-canvas-raised p-5 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-navy" />
            <h2 className="text-base font-semibold text-ink">Expense Categories</h2>
          </div>

          {categoryBreakdown.length === 0 ? (
            <p className="text-xs text-ink-faint">No category breakdown available.</p>
          ) : (
            <div className="space-y-3 pt-1">
              {categoryBreakdown.map((cat) => (
                <div key={cat.category} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-ink flex items-center gap-1.5 min-w-0 truncate">
                      <span className="h-2 w-2 rounded-full bg-emerald-600 shrink-0" />
                      <span className="truncate">{cat.category}</span>
                    </span>
                    <span className="num font-bold text-ink shrink-0">
                      {formatINR(cat.total_cost)}{' '}
                      <span className="text-ink-soft font-normal">({cat.percentage}%)</span>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-canvas-sunk border border-rule">
                    <div
                      style={{ width: `${Math.min(100, cat.percentage)}%` }}
                      className="h-full bg-emerald-600 transition-all"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Unified Category Tree + AI Spending Assistant */}
      <UnifiedCategoryPanel view="customer" />
    </div>
  );
}
