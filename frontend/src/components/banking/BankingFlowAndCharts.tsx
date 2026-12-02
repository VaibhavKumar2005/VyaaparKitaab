import { useEffect, useRef, useState } from 'react';
import { ArrowDownLeft, Lock, Network, TrendingUp } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatINR, formatINRPrecise } from '../../lib/format';

interface MonthlyTrendItem {
  month: string;
  total_income: number;
  transaction_count: number;
}

interface CategoryItem {
  category: string;
  total_amount: number;
  percentage: number;
}

interface RecentInflowItem {
  txn_id: string;
  mode: string;
  amount: number;
  narration: string;
  date: string;
  masked_acc?: string | null;
}

interface BankingFlowAndChartsProps {
  totalInwardIncome: number;
  activeFipName?: string | null;
  activeMaskedAcc?: string | null;
  showingLiveImportedData: boolean;
  edgeCount: number;
  monthlyTrend: MonthlyTrendItem[];
  categoryBreakdown: CategoryItem[];
  recentInflows: RecentInflowItem[];
}

export function BankingFlowAndCharts({
  totalInwardIncome,
  activeFipName,
  activeMaskedAcc,
  showingLiveImportedData,
  edgeCount,
  monthlyTrend,
  categoryBreakdown,
  recentInflows,
}: BankingFlowAndChartsProps) {
  const [throttledTrend, setThrottledTrend] = useState(monthlyTrend);
  const lastRedrawTime = useRef<number>(0);
  const pendingTrend = useRef(monthlyTrend);

  // Throttle live redraws to ~1 second and disable entry animations
  useEffect(() => {
    pendingTrend.current = monthlyTrend;
    const now = Date.now();
    if (now - lastRedrawTime.current >= 1000) {
      lastRedrawTime.current = now;
      setThrottledTrend(monthlyTrend);
    } else {
      const timer = setTimeout(() => {
        lastRedrawTime.current = Date.now();
        setThrottledTrend(pendingTrend.current);
      }, 1000 - (now - lastRedrawTime.current));
      return () => clearTimeout(timer);
    }
  }, [monthlyTrend]);

  const stage1Title = showingLiveImportedData
    ? 'Bank SMS / PDF / CSV'
    : activeFipName || 'Bank / UPI Export';
  const stage2Title = showingLiveImportedData
    ? 'Zero-Leak Parser'
    : 'Optional RBI AA (Sandbox)';
  const stage2Sub = showingLiveImportedData
    ? 'OTPs & Balances Scrubbed'
    : 'Setu FIU / Local Sandbox';

  return (
    <div className="space-y-6">
      {/* Visual Inward Money Flow Graph */}
      <div className="rounded-xl border border-rule bg-canvas p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-emerald-600" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
              Inward Money-Flow Graph: {stage1Title} ➔ {stage2Title} ➔ VyaparKitaab
            </h3>
          </div>
          <span className="text-[10px] text-ink-soft">{edgeCount} flow edges</span>
        </div>

        <div className="grid gap-3 sm:grid-cols-4 items-center pt-1">
          <div className="rounded-xl border border-rule bg-canvas-raised p-3 shadow-2xs space-y-1">
            <span className="rounded bg-blue-100 px-2 py-0.5 text-[9px] font-bold text-blue-800">
              Stage 1: Inflow Source
            </span>
            <p className="text-xs font-bold text-ink pt-1 truncate">{stage1Title}</p>
            <p className="num text-sm font-extrabold text-ink">+{formatINR(totalInwardIncome)}</p>
            <p className="text-[10px] text-ink-faint font-mono">
              {activeMaskedAcc || (showingLiveImportedData ? 'Account Masked' : 'No account linked')}
            </p>
          </div>

          <div className="rounded-xl border border-blue-300 bg-blue-50/50 p-3 shadow-2xs space-y-1">
            <span className="rounded bg-blue-200 px-2 py-0.5 text-[9px] font-bold text-blue-900">
              Stage 2: Verification Layer
            </span>
            <p className="text-xs font-bold text-blue-950 pt-1">{stage2Title}</p>
            <p className="text-[10px] text-blue-800">{stage2Sub}</p>
            <p className="text-[10px] text-emerald-700 font-semibold">Zero Credential Exposure</p>
          </div>

          <div className="rounded-xl border-2 border-emerald-600 bg-emerald-50/70 p-3.5 shadow-2xs space-y-1 text-center">
            <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[9px] font-bold text-white uppercase">
              Stage 3: Income Stream
            </span>
            <p className="text-xs font-extrabold text-emerald-950 pt-1">VyaparKitaab Ledger</p>
            <p className="num text-base font-extrabold text-emerald-800">
              +{formatINRPrecise(totalInwardIncome)}
            </p>
            <p className="text-[10px] text-emerald-900 font-medium">Inward Credits Stored</p>
          </div>

          <div className="space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-ink-soft block">
              Stage 4: Revenue Channels
            </span>
            {categoryBreakdown.slice(0, 3).map((cat) => (
              <div
                key={cat.category}
                className="rounded-lg border border-rule bg-canvas-raised p-2 text-xs flex items-center justify-between"
              >
                <div className="truncate pr-1">
                  <p className="font-semibold text-ink text-[11px] truncate">{cat.category}</p>
                  <p className="text-[9px] text-ink-soft">{cat.percentage}% of total</p>
                </div>
                <span className="num font-bold text-emerald-700 text-xs shrink-0">
                  +{formatINR(cat.total_amount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Dual Chart: Monthly Inward Trend + Recent Credits Ledger */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-rule bg-canvas p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-emerald-600" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                Monthly Inward Revenue Inflow
              </h3>
            </div>
            <span className="text-[10px] text-ink-soft">Aggregated by month</span>
          </div>

          <div className="h-44 w-full pt-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={throttledTrend} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis
                  dataKey="month"
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  tickLine={false}
                  axisLine={{ stroke: '#CBD5E1' }}
                />
                <YAxis
                  tick={{ fontSize: 10, fill: '#64748B' }}
                  tickLine={false}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickFormatter={(val: number) => `₹${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}`}
                />
                <Tooltip
                  formatter={(val: unknown) => [formatINRPrecise(Number(val) || 0), 'Income']}
                  labelFormatter={(label) => `Month: ${label}`}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                    boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                  }}
                />
                <Bar dataKey="total_income" fill="#059669" isAnimationActive={false} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="space-y-2 pt-1 border-t border-rule/60">
            {throttledTrend.map((m) => (
              <div key={m.month} className="flex items-center justify-between text-xs">
                <span className="font-semibold text-ink">{m.month}</span>
                <span className="num font-bold text-emerald-700">
                  +{formatINRPrecise(m.total_income)}{' '}
                  <span className="text-[10px] font-normal text-ink-soft">
                    ({m.transaction_count} credits)
                  </span>
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-2 pt-3 border-t border-rule">
            <span className="text-[11px] font-bold uppercase tracking-wider text-ink-soft block">
              Inward Revenue Categorization:
            </span>
            <div className="space-y-2">
              {categoryBreakdown.map((cat) => (
                <div key={cat.category} className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="font-medium text-ink">{cat.category}</span>
                    <span className="num font-bold text-ink">
                      +{formatINR(cat.total_amount)}{' '}
                      <span className="text-ink-soft font-normal">({cat.percentage}%)</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-canvas-sunk overflow-hidden">
                    <div
                      style={{ width: `${Math.min(100, cat.percentage)}%` }}
                      className="h-full bg-emerald-600 rounded-full"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-rule bg-canvas p-4 space-y-3 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <ArrowDownLeft className="h-4 w-4 text-emerald-600" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                  Inward Credits Ledger
                </h3>
              </div>
              <span className="rounded bg-emerald-100 px-2 py-0.5 text-[9px] font-bold text-emerald-800">
                Inward Credits Only
              </span>
            </div>
            <p className="text-[11px] text-ink-soft">
              {showingLiveImportedData
                ? 'Imported from your Bank SMS alerts, PDF/CSV statements, or Razorpay sync.'
                : 'Streamed inward credits from imported files or optional Account Aggregator consent.'}
            </p>

            <div className="space-y-2 pt-1 overflow-y-auto max-h-80">
              {recentInflows.map((tx) => (
                <div
                  key={tx.txn_id}
                  className="rounded-lg border border-rule bg-canvas-raised p-2.5 space-y-1 text-xs hover:border-emerald-400 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <span className="rounded bg-canvas-sunk px-1.5 py-0.5 text-[9px] font-bold text-ink-soft uppercase">
                      {tx.mode} Credit
                    </span>
                    <span className="num font-extrabold text-emerald-700 text-sm">
                      +{formatINRPrecise(tx.amount)}
                    </span>
                  </div>
                  <p className="font-semibold text-ink text-[11px] truncate">{tx.narration}</p>
                  <div className="flex items-center justify-between text-[10px] text-ink-faint pt-0.5">
                    <span>{tx.date}</span>
                    <span className="font-mono text-ink-soft">{tx.masked_acc || 'Account Masked'}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-3 pt-2 border-t border-rule text-[11px] text-ink-soft flex items-center justify-between">
            <span className="flex items-center gap-1">
              <Lock className="h-3 w-3 text-emerald-600" /> AES-128 Blind-Indexed
            </span>
            <span>Read-Only · Zero Withdrawal Access</span>
          </div>
        </div>
      </div>
    </div>
  );
}
