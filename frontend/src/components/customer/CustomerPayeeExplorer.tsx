import {
  ArrowRight,
  Building2,
  Lock,
  Network,
  Shield,
  ShoppingBag,
  Smartphone,
} from 'lucide-react';
import type {
  StoreDrilldownResponse,
  TransactionGraphResponse,
} from '../../hooks/usePurchases';
import { formatINR, formatINRPrecise } from '../../lib/format';

interface CustomerPayeeExplorerProps {
  todayCost: number;
  storeDrilldown: StoreDrilldownResponse | undefined;
  graphData: TransactionGraphResponse | undefined;
  hoveredTxIdx: number | null;
  onSelectStore: (store: string) => void;
  onHoverTxIdx: (idx: number | null) => void;
}

export function CustomerPayeeExplorer({
  todayCost,
  storeDrilldown,
  graphData,
  hoveredTxIdx,
  onSelectStore,
  onHoverTxIdx,
}: CustomerPayeeExplorerProps) {
  const gatewayNodes = graphData?.nodes.filter((n) => n.type === 'GATEWAY') ?? [];
  const merchantNodes = graphData?.nodes.filter((n) => n.type === 'MERCHANT') ?? [];

  return (
    <div className="space-y-6">
      {/* Store-Specific Graphical Transaction Explorer */}
      {storeDrilldown && storeDrilldown.available_stores.length > 0 && (
        <section className="rounded-xl border-2 border-navy/25 bg-canvas-raised p-5 shadow-sm space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <div className="rounded-lg bg-navy p-2 text-white shrink-0">
                <ShoppingBag className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-ink">
                  Store-Specific Graphical Transaction Explorer
                </h2>
                <p className="text-xs text-ink-soft">
                  Select any store or merchant below to inspect every transaction, cumulative cost
                  curve, UPI routing, and item breakdown.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-900">
              <Lock className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
              <span>Viewing Store: {storeDrilldown.selected_store}</span>
            </span>
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-soft">
              Choose Store / Merchant to Inspect Graphically:
            </span>
            <div className="flex flex-wrap gap-2">
              {storeDrilldown.available_stores.map((st) => {
                const isActive =
                  st.store_name.toLowerCase() === storeDrilldown.selected_store.toLowerCase();
                return (
                  <button
                    key={st.store_name}
                    type="button"
                    onClick={() => {
                      onSelectStore(st.store_name);
                      onHoverTxIdx(null);
                    }}
                    className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-all flex items-center gap-2 border ${
                      isActive
                        ? 'bg-navy text-white border-navy shadow-sm'
                        : 'bg-canvas text-ink hover:bg-canvas-sunk border-rule'
                    }`}
                  >
                    <span>{st.store_name}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] num ${
                        isActive ? 'bg-white/20 text-white' : 'bg-canvas-sunk text-ink-soft'
                      }`}
                    >
                      {formatINR(st.total_spent)} · {st.transaction_count} tx
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Store KPI Strip */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-rule bg-canvas p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                Total Spent at {storeDrilldown.selected_store}
              </p>
              <p className="num mt-1 text-xl font-extrabold text-navy">
                {formatINRPrecise(storeDrilldown.total_spent)}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-soft">
                {storeDrilldown.share_of_wallet_pct}% of your total payments
              </p>
            </div>

            <div className="rounded-lg border border-rule bg-canvas p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                Transactions &amp; Avg Ticket
              </p>
              <p className="num mt-1 text-xl font-extrabold text-ink">
                {storeDrilldown.transaction_count} Orders
              </p>
              <p className="mt-0.5 text-[11px] text-ink-soft">
                Avg Cost:{' '}
                <strong className="num">{formatINR(storeDrilldown.avg_order_value)}</strong> / order
              </p>
            </div>

            <div className="rounded-lg border border-rule bg-canvas p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                Order Cost Range (Min – Max)
              </p>
              <p className="num mt-1 text-xl font-extrabold text-ink">
                {formatINR(storeDrilldown.min_order_value)} –{' '}
                {formatINR(storeDrilldown.max_order_value)}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-soft">
                Store Type: {storeDrilldown.store_type}
              </p>
            </div>

            <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-900">
                ML Predicted Next Spend
              </p>
              <p className="num mt-1 text-xl font-extrabold text-emerald-900">
                {formatINR(storeDrilldown.predicted_next_order)}
              </p>
              <p className="mt-0.5 text-[11px] text-emerald-800">
                EWMA spend trajectory for {storeDrilldown.selected_store}
              </p>
            </div>
          </div>

          {/* Dual-Layer SVG Chart + Order Inspector */}
          {(() => {
            const pts = storeDrilldown.transactions_timeline;
            if (pts.length === 0) return null;
            const maxCum = Math.max(...pts.map((p) => p.cumulative_amount), 1);
            const svgW = 720;
            const svgH = 220;
            const padL = 56;
            const padR = 28;
            const padT = 24;
            const padB = 42;
            const plotW = svgW - padL - padR;
            const plotH = svgH - padT - padB;
            const stepX = pts.length > 1 ? plotW / pts.length : plotW;

            const coords = pts.map((pt, idx) => {
              const cx = padL + stepX * idx + stepX / 2;
              const barH = Math.max(8, (pt.amount / maxCum) * plotH);
              const barY = padT + plotH - barH;
              const cumY = padT + plotH - (pt.cumulative_amount / maxCum) * plotH;
              return { cx, barH, barY, cumY, pt, idx };
            });

            const linePath = coords
              .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.cx.toFixed(1)} ${c.cumY.toFixed(1)}`)
              .join(' ');
            const areaPath =
              coords.length > 0
                ? `${linePath} L ${coords[coords.length - 1].cx.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].cx.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
                : '';

            const activeIdx =
              hoveredTxIdx !== null && hoveredTxIdx < pts.length ? hoveredTxIdx : pts.length - 1;
            const activeTx = pts[activeIdx];

            return (
              <div className="grid gap-4 lg:grid-cols-3 items-stretch">
                <div className="lg:col-span-2 rounded-xl border border-rule bg-canvas p-4 space-y-2 overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                        {storeDrilldown.selected_store} — Order Cost Bars &amp; Cumulative Spend
                      </h3>
                      <p className="text-[11px] text-ink-soft">
                        Hover or click any bar/node to inspect that order
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px]">
                      <span className="flex items-center gap-1 text-ink">
                        <span className="h-2.5 w-2.5 rounded-xs bg-navy inline-block" /> Order Cost
                      </span>
                      <span className="flex items-center gap-1 text-emerald-700 font-semibold">
                        <span className="h-2.5 w-2.5 rounded-full bg-emerald-600 inline-block" />{' '}
                        Cumulative Spend
                      </span>
                    </div>
                  </div>

                  <svg
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    className="w-full max-w-full h-auto max-h-56 overflow-hidden select-none"
                    role="img"
                    aria-label={`Transactions graph for ${storeDrilldown.selected_store}`}
                  >
                    <defs>
                      <linearGradient id="storeCumGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#059669" stopOpacity="0.24" />
                        <stop offset="100%" stopColor="#059669" stopOpacity="0.02" />
                      </linearGradient>
                    </defs>

                    {[0, 0.5, 1].map((frac) => {
                      const y = padT + plotH * (1 - frac);
                      const val = Math.round(maxCum * frac);
                      return (
                        <g key={frac}>
                          <line
                            x1={padL}
                            y1={y}
                            x2={svgW - padR}
                            y2={y}
                            stroke="#E5E0D5"
                            strokeDasharray="3 3"
                          />
                          <text
                            x={padL - 6}
                            y={y + 4}
                            textAnchor="end"
                            className="fill-ink-faint text-[10px] font-mono"
                          >
                            ₹{val.toLocaleString('en-IN')}
                          </text>
                        </g>
                      );
                    })}

                    {areaPath && <path d={areaPath} fill="url(#storeCumGrad)" />}

                    {coords.map((c) => {
                      const isSelected = c.idx === activeIdx;
                      const barW = Math.min(44, Math.max(18, stepX * 0.42));
                      return (
                        <g
                          key={c.pt.id}
                          className="cursor-pointer"
                          onMouseEnter={() => onHoverTxIdx(c.idx)}
                          onClick={() => onHoverTxIdx(c.idx)}
                        >
                          <rect
                            x={c.cx - barW / 2}
                            y={c.barY}
                            width={barW}
                            height={c.barH}
                            rx={4}
                            fill={isSelected ? '#059669' : '#0057d2'}
                            opacity={isSelected ? 0.95 : 0.78}
                          />
                          <text
                            x={c.cx}
                            y={c.barY - 5}
                            textAnchor="middle"
                            className="fill-ink text-[10px] font-bold font-mono"
                          >
                            ₹{c.pt.amount.toLocaleString('en-IN')}
                          </text>
                          <text
                            x={c.cx}
                            y={padT + plotH + 15}
                            textAnchor="middle"
                            className="fill-ink-soft text-[10px] font-semibold"
                          >
                            {c.pt.date.slice(5)}
                          </text>
                          <text
                            x={c.cx}
                            y={padT + plotH + 28}
                            textAnchor="middle"
                            className="fill-ink-faint text-[9px] font-mono"
                          >
                            #{c.pt.order_id.slice(0, 7)}
                          </text>
                        </g>
                      );
                    })}

                    {linePath && (
                      <path
                        d={linePath}
                        fill="none"
                        stroke="#059669"
                        strokeWidth={2.5}
                        strokeLinecap="round"
                      />
                    )}
                    {coords.map((c) => {
                      const isSelected = c.idx === activeIdx;
                      return (
                        <circle
                          key={`dot-${c.pt.id}`}
                          cx={c.cx}
                          cy={c.cumY}
                          r={isSelected ? 6 : 4}
                          fill={isSelected ? '#047857' : '#10B981'}
                          stroke="#FFFFFF"
                          strokeWidth={2}
                          className="cursor-pointer"
                          onMouseEnter={() => onHoverTxIdx(c.idx)}
                          onClick={() => onHoverTxIdx(c.idx)}
                        />
                      );
                    })}
                  </svg>
                </div>

                {activeTx && (
                  <div className="rounded-xl border border-rule bg-canvas p-4 flex flex-col justify-between space-y-3">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded bg-navy-tint px-2 py-0.5 text-[10px] font-bold text-navy truncate">
                          Order #{activeIdx + 1} of {pts.length}
                        </span>
                        <span className="text-[11px] font-semibold text-ink-soft shrink-0">
                          {activeTx.date}
                        </span>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-ink-faint">
                          Order Cost Incurred
                        </p>
                        <p className="num text-2xl font-extrabold text-ink">
                          {formatINRPrecise(activeTx.amount)}
                        </p>
                      </div>
                      <div className="rounded-lg bg-canvas-sunk p-2.5 border border-rule space-y-1 text-xs">
                        <p className="font-semibold text-ink flex items-center gap-1 break-words">
                          <Lock className="h-3 w-3 text-emerald-600 shrink-0" />
                          <span>{activeTx.items_note}</span>
                        </p>
                        <p className="text-[11px] font-mono text-ink-soft break-all">
                          Order ID: {activeTx.order_id}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-rule text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-ink-soft">Paid Via:</span>
                        <span className="font-semibold text-ink">{activeTx.payment_method}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-ink-soft">Category:</span>
                        <span className="font-semibold text-ink">{activeTx.category}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-dashed border-rule">
                        <span className="font-semibold text-emerald-800">Cumulative:</span>
                        <span className="num font-extrabold text-emerald-700">
                          {formatINRPrecise(activeTx.cumulative_amount)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Store Money-Flow Subgraph + Method & Category Split */}
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2 rounded-xl border border-rule bg-canvas p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink flex items-center gap-1.5">
                  <Network className="h-4 w-4 text-navy shrink-0" />
                  <span>Store Money-Flow: Bank ➔ UPI ➔ {storeDrilldown.selected_store}</span>
                </h3>
                <span className="text-[10px] text-ink-soft">
                  {storeDrilldown.store_flow_edges.length} verified flow edges
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-3 items-center pt-1">
                <div className="space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                    1. UPI App(s) Used
                  </p>
                  {storeDrilldown.store_flow_nodes
                    .filter((n) => n.type === 'GATEWAY')
                    .map((gw) => (
                      <div
                        key={gw.id}
                        className="rounded-lg border border-rule bg-canvas-raised p-2.5 text-xs shadow-2xs"
                      >
                        <div className="flex items-center justify-between font-bold text-ink">
                          <span className="truncate">{gw.label}</span>
                          <ArrowRight className="h-3.5 w-3.5 text-navy shrink-0" />
                        </div>
                        <p className="num text-navy font-extrabold mt-0.5">
                          {formatINR(gw.total_volume)}
                        </p>
                        <p className="text-[10px] text-ink-faint">{gw.subtext}</p>
                      </div>
                    ))}
                </div>

                <div className="rounded-xl border-2 border-navy bg-navy-tint/40 p-3.5 text-center space-y-1">
                  <span className="rounded-full bg-navy px-2.5 py-0.5 text-[9px] font-bold uppercase text-white">
                    2. Selected Store Hub
                  </span>
                  <h4 className="text-sm font-extrabold text-ink pt-1 break-words">
                    {storeDrilldown.selected_store}
                  </h4>
                  <p className="num text-lg font-extrabold text-navy">
                    {formatINRPrecise(storeDrilldown.total_spent)}
                  </p>
                  <p className="text-[10px] text-ink-soft">
                    {storeDrilldown.transaction_count} settled transactions
                  </p>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                    3. Store Order Nodes
                  </p>
                  {storeDrilldown.store_flow_nodes
                    .filter((n) => n.type === 'ORDER')
                    .map((ordNode, oIdx) => (
                      <div
                        key={ordNode.id}
                        onClick={() => onHoverTxIdx(oIdx)}
                        className="cursor-pointer rounded-lg border border-rule bg-canvas-raised px-2.5 py-1.5 text-xs hover:border-emerald-500 transition-colors flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-mono text-[11px] font-bold text-ink truncate">
                            {ordNode.label}
                          </p>
                          <p className="text-[10px] text-ink-faint truncate">{ordNode.subtext}</p>
                        </div>
                        <span className="num font-bold text-emerald-700 shrink-0">
                          {formatINR(ordNode.total_volume)}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-rule bg-canvas p-4 space-y-4">
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                  Payment Apps Used
                </h3>
                {storeDrilldown.payment_method_split.map((m) => (
                  <div key={m.method} className="space-y-1 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-ink truncate">
                        {m.method} <span className="text-ink-faint">({m.count})</span>
                      </span>
                      <span className="num font-bold text-navy shrink-0">
                        {formatINR(m.amount)} ({m.percentage}%)
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-canvas-sunk overflow-hidden">
                      <div
                        style={{ width: `${Math.min(100, m.percentage)}%` }}
                        className="h-full bg-navy rounded-full"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-2 pt-2 border-t border-rule">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink">
                  Categories Bought
                </h3>
                {storeDrilldown.category_split.map((c) => (
                  <div key={c.category} className="space-y-1 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-ink truncate">
                        {c.category} <span className="text-ink-faint">({c.count})</span>
                      </span>
                      <span className="num font-bold text-emerald-700 shrink-0">
                        {formatINR(c.amount)} ({c.percentage}%)
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-canvas-sunk overflow-hidden">
                      <div
                        style={{ width: `${Math.min(100, c.percentage)}%` }}
                        className="h-full bg-emerald-600 rounded-full"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Real-Time Payment Routing Network */}
      <section className="rounded-xl border border-rule bg-canvas-raised p-5 shadow-sm space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Network className="h-5 w-5 text-navy shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-ink">
                Real-Time Payment Network &amp; Transaction Flow Graph
              </h2>
              <p className="text-xs text-ink-soft">
                Live money-flow routing between your bank, UPI apps, and merchants.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 self-start sm:self-auto rounded-full border border-blue-300 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-800">
            <Shield className="h-3 w-3 text-blue-600" /> Verified TLS + HMAC Routing
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-3 items-stretch pt-2">
          <div className="rounded-xl border border-rule bg-canvas p-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                  Stage 1: Payer Node
                </span>
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              </div>
              <div className="flex items-center gap-2.5">
                <div className="rounded-lg bg-navy-tint p-2 text-navy">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-ink">Primary Bank A/c</h3>
                  <p className="text-[11px] text-ink-soft">UPI Auto-Debit Source</p>
                </div>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-rule">
              <p className="text-[10px] text-ink-faint">Total Debited Volume</p>
              <p className="num text-xl font-extrabold text-ink">
                {formatINR(graphData?.total_routed_volume ?? todayCost)}
              </p>
              <p className="text-[10px] text-ink-soft mt-0.5">
                {(graphData?.edges.length ?? 0) > 0
                  ? `${graphData?.edges.length} active routes`
                  : 'No active routes yet'}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-rule bg-canvas p-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                  Stage 2: Payment PSP Gateways
                </span>
                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[9px] font-bold text-blue-800">
                  NPCI UPI
                </span>
              </div>

              <div className="space-y-2">
                {gatewayNodes.length > 0 ? (
                  gatewayNodes.map((gw) => (
                    <div
                      key={gw.id}
                      className="rounded-lg border border-rule bg-canvas-raised p-2.5 flex items-center justify-between gap-2 shadow-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Smartphone className="h-4 w-4 text-navy shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-ink truncate">{gw.label}</p>
                          <p className="text-[10px] text-ink-faint">
                            {gw.order_count} transactions
                          </p>
                        </div>
                      </div>
                      <span className="num text-xs font-bold text-navy shrink-0">
                        {formatINR(gw.total_volume)}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-ink-faint py-3">
                    Record purchases or sync UPI SMS to map payment gateways.
                  </p>
                )}
              </div>
            </div>

            <div className="mt-3 pt-2 text-[10px] text-ink-soft flex items-center gap-1">
              <Shield className="h-3 w-3 text-blue-600 shrink-0" />
              <span>TLS 1.3 + HMAC-SHA256 Payload Signature</span>
            </div>
          </div>

          <div className="rounded-xl border border-rule bg-canvas p-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                  Stage 3: Verified Merchants
                </span>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-800">
                  Settled
                </span>
              </div>

              <div className="space-y-2">
                {merchantNodes.length > 0 ? (
                  merchantNodes.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-lg border border-rule bg-canvas-raised p-2.5 flex items-center justify-between gap-2 shadow-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <ShoppingBag className="h-4 w-4 text-emerald-700 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-ink truncate">{m.label}</p>
                          <p className="text-[10px] text-ink-faint">
                            {m.order_count} orders confirmed
                          </p>
                        </div>
                      </div>
                      <span className="num text-xs font-bold text-emerald-700 shrink-0">
                        {formatINR(m.total_volume)}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-ink-faint py-3">
                    Merchants appear here once transactions are recorded.
                  </p>
                )}
              </div>
            </div>

            <div className="mt-3 pt-2 text-[10px] text-ink-soft flex items-center gap-1">
              <Lock className="h-3 w-3 text-emerald-600 shrink-0" />
              <span>AES-128 Blind-Indexed at Rest</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
