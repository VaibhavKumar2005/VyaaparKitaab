import { Sparkles } from 'lucide-react';
import type {
  OutgoingPaymentsSummaryResponse,
  StoreDrilldownResponse,
  TransactionGraphResponse,
} from '../../hooks/usePurchases';
import { formatINR, formatINRPrecise } from '../../lib/format';
import { CashflowTimeSeriesPanel } from '../CashflowTimeSeriesPanel';
import { CustomerPayeeExplorer } from './CustomerPayeeExplorer';

interface CustomerForecastTabProps {
  isDemo: boolean;
  todayCost: number;
  paymentsSummary: OutgoingPaymentsSummaryResponse | undefined;
  storeDrilldown: StoreDrilldownResponse | undefined;
  graphData: TransactionGraphResponse | undefined;
  selectedStore: string | null;
  hoveredTxIdx: number | null;
  onSelectStore: (store: string) => void;
  onHoverTxIdx: (idx: number | null) => void;
}

export function CustomerForecastTab({
  isDemo,
  todayCost,
  paymentsSummary,
  storeDrilldown,
  graphData,
  selectedStore,
  hoveredTxIdx,
  onSelectStore,
  onHoverTxIdx,
}: CustomerForecastTabProps) {
  return (
    <div className="space-y-6">
      {/* 4-Model Walk-Forward Cashflow Time-Series & Weekday Seasonality */}
      {isDemo ? (
        <section className="rounded-xl border border-rule bg-canvas-raised p-5 text-xs text-ink-soft">
          <p className="font-semibold text-ink">
            Personal Cashflow Time-Series &amp; Multi-Model Forecast
          </p>
          <p className="mt-1">
            The 4-model walk-forward forecasting engine (Holt-Winters, Ridge, SARIMAX, and
            Moving-Average) runs on live PostgreSQL data. Sign into a live account to generate
            forecasts from your real SMS, bank statement, and OCR receipt history.
          </p>
        </section>
      ) : (
        <CashflowTimeSeriesPanel
          view="customer"
          title="Personal Cashflow Time-Series & Multi-Model Forecast"
        />
      )}

      {/* Summary of Payments Made to Others (ML Payee Intelligence) */}
      {paymentsSummary && (
        <section className="rounded-xl border border-rule bg-canvas-raised p-5 shadow-sm space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-navy shrink-0" />
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Summary of Payments Made to Others
                </h2>
                <p className="text-xs text-ink-soft">
                  Outflow regression &amp; payee clustering (
                  {paymentsSummary.ml_models_used.regression_model ?? 'RidgeRegression'} &amp; KMeans
                  Payee Clustering)
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-md bg-canvas-sunk px-3 py-1 border border-rule">
                Total Paid to Others:{' '}
                <strong className="num font-bold text-ink">
                  {formatINR(paymentsSummary.total_paid_to_others)}
                </strong>
              </span>
              <span className="rounded-md bg-navy-tint px-3 py-1 border border-navy/20 text-navy">
                ML 7d Projected Outflow:{' '}
                <strong className="num font-bold">
                  {formatINR(paymentsSummary.predicted_7d_outflow)}
                </strong>
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-navy/20 bg-canvas-sunk p-3.5 text-xs text-ink leading-relaxed">
            <strong className="text-navy">AI Executive Summary: </strong>
            {paymentsSummary.ai_summary_text}
          </div>

          {paymentsSummary.payee_summary.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-rule">
              <table className="min-w-full text-xs">
                <thead className="border-b border-rule bg-canvas-sunk text-left uppercase tracking-wider text-ink-soft">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold whitespace-nowrap">
                      Recipient / Payee
                    </th>
                    <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Type</th>
                    <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Primary Channel</th>
                    <th className="px-3 py-2.5 font-semibold whitespace-nowrap">
                      ML Cluster Tier
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                      Payments
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                      Avg Ticket
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                      Total Paid &amp; Share
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule bg-canvas">
                  {paymentsSummary.payee_summary.map((payee) => {
                    const activeStoreName = selectedStore ?? storeDrilldown?.selected_store ?? '';
                    const isFocusedStore =
                      activeStoreName.toLowerCase() === payee.payee_name.toLowerCase();
                    return (
                      <tr
                        key={payee.payee_name}
                        onClick={() => {
                          onSelectStore(payee.payee_name);
                          onHoverTxIdx(null);
                        }}
                        className={`cursor-pointer transition-colors ${
                          isFocusedStore ? 'bg-navy-tint/60' : 'hover:bg-canvas-raised'
                        }`}
                        title={`Click to view graphical transactions from ${payee.payee_name}`}
                      >
                        <td className="px-3 py-2.5 font-bold text-ink whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <span>{payee.payee_name}</span>
                            <span className="rounded bg-navy/10 px-1.5 py-0.5 text-[9px] font-semibold text-navy">
                              View Graph ➔
                            </span>
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-ink-soft whitespace-nowrap">
                          {payee.payee_type}
                        </td>
                        <td className="px-3 py-2.5 text-ink-soft whitespace-nowrap">
                          {payee.primary_channel}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="inline-block rounded-full bg-navy-tint px-2.5 py-0.5 text-[10px] font-semibold text-navy">
                            {payee.ml_cluster_label}
                          </span>
                        </td>
                        <td className="num px-3 py-2.5 text-right font-medium text-ink whitespace-nowrap">
                          {payee.payment_count}
                        </td>
                        <td className="num px-3 py-2.5 text-right text-ink-soft whitespace-nowrap">
                          {formatINR(payee.avg_payment)}
                        </td>
                        <td className="num px-3 py-2.5 text-right font-bold text-ink whitespace-nowrap">
                          {formatINRPrecise(payee.total_paid)}{' '}
                          <span className="text-[10px] font-normal text-ink-soft">
                            ({payee.share_percentage}%)
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {paymentsSummary.payment_app_summary.length > 0 && (
            <div className="grid gap-2.5 sm:grid-cols-3 pt-1">
              {paymentsSummary.payment_app_summary.map((ch) => (
                <div
                  key={ch.channel}
                  className="rounded-lg border border-rule bg-canvas px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-ink truncate">{ch.channel}</p>
                    <p className="text-[10px] text-ink-faint">{ch.transaction_count} payment(s)</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="num font-bold text-navy">{formatINR(ch.total_paid)}</p>
                    <p className="text-[10px] text-ink-soft">{ch.percentage}% of total</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Store-Specific Drill-Down & Payment Routing Graph */}
      <CustomerPayeeExplorer
        todayCost={todayCost}
        storeDrilldown={storeDrilldown}
        graphData={graphData}
        hoveredTxIdx={hoveredTxIdx}
        onSelectStore={onSelectStore}
        onHoverTxIdx={onHoverTxIdx}
      />
    </div>
  );
}
