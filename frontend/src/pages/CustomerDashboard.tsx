import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  LayoutGrid,
  Lock,
  MessageSquareText,
  Plus,
  Receipt,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  useDeletePersonalPurchase,
  usePaymentsToOthersSummary,
  usePersonalSpendingAnalytics,
  useStoreDrilldown,
  useTransactionGraph,
} from '../hooks/usePurchases';
import { useUnifiedTransactions } from '../hooks/useUnifiedLedger';
import { isDemoMode } from '../mock/mockStore';
import { type BridgeTab, UpiAutoSyncModal } from '../components/UpiAutoSyncModal';
import {
  CATEGORIES,
  CATEGORY_TAXONOMY,
  type CustomerTab,
  MARKETPLACES,
  parseCustomerTab,
  PAYMENT_METHODS,
} from '../components/customer/constants';
import { CustomerOverviewTab } from '../components/customer/CustomerOverviewTab';
import { CustomerForecastTab } from '../components/customer/CustomerForecastTab';
import { CustomerBankSyncTab } from '../components/customer/CustomerBankSyncTab';
import { CustomerVaultTab } from '../components/customer/CustomerVaultTab';
import {
  RecordPurchaseModal,
  type RecordPurchaseModalTab,
} from '../components/customer/RecordPurchaseModal';

export { CATEGORY_TAXONOMY, CATEGORIES, MARKETPLACES, PAYMENT_METHODS };

const WORKSPACE_TABS: Array<{ id: CustomerTab; label: string; icon: typeof LayoutGrid }> = [
  { id: 'overview', label: 'Overview & Categories', icon: LayoutGrid },
  { id: 'forecast', label: 'Cashflow Forecast', icon: Activity },
  { id: 'sync', label: 'Bank & SMS Sync', icon: MessageSquareText },
  { id: 'vault', label: 'Receipt OCR & Vault', icon: Receipt },
];

export function CustomerDashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseCustomerTab(searchParams.get('tab'));
  const isDemo = isDemoMode();

  const analyticsQuery = usePersonalSpendingAnalytics();
  const unifiedLedger = useUnifiedTransactions({ view: 'customer' });
  const { data: graphData } = useTransactionGraph();
  const { data: paymentsSummary } = usePaymentsToOthersSummary();
  const [selectedStore, setSelectedStore] = useState<string | null>(null);
  const [hoveredTxIdx, setHoveredTxIdx] = useState<number | null>(null);
  const { data: storeDrilldown } = useStoreDrilldown(selectedStore);
  const deletePurchaseMutation = useDeletePersonalPurchase();

  const [showSecurityInfo, setShowSecurityInfo] = useState(false);
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [purchaseModalTab, setPurchaseModalTab] = useState<RecordPurchaseModalTab>('form');
  const [bridgeModalOpen, setBridgeModalOpen] = useState(false);
  const [bridgeModalTab, setBridgeModalTab] = useState<BridgeTab>('sms_paste');

  const setActiveTab = useCallback(
    (tab: CustomerTab) => {
      const next = new URLSearchParams(searchParams);
      next.set('tab', tab);
      setSearchParams(next);
    },
    [searchParams, setSearchParams],
  );

  const openPurchaseModal = useCallback((tab: RecordPurchaseModalTab = 'form') => {
    setPurchaseModalTab(tab);
    setPurchaseModalOpen(true);
  }, []);

  const openWebhookBridge = useCallback((tab: BridgeTab = 'android') => {
    setBridgeModalTab(tab);
    setBridgeModalOpen(true);
  }, []);

  const handleDeletePurchase = useCallback(
    async (purchaseId: string) => {
      if (!window.confirm('Delete this purchase record from your private ledger?')) return;
      try {
        await deletePurchaseMutation.mutateAsync(purchaseId);
      } catch (err: unknown) {
        window.alert(`Delete error: ${err instanceof Error ? err.message : 'Failed to delete'}`);
      }
    },
    [deletePurchaseMutation],
  );

  const todayCost = analyticsQuery.data?.today_cost ?? 0;
  const recentPurchases = analyticsQuery.data?.recent_purchases ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-ink">Personal Spending &amp; Cost Tracker</h1>
            <button
              type="button"
              onClick={() => setShowSecurityInfo((prev) => !prev)}
              className="flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors"
              title="Toggle encryption & vault details"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              <span>AES-128 Fernet Encrypted</span>
            </button>
          </div>
          <p className="mt-1 text-sm text-ink-soft">
            Private, leak-proof ledger tracking your marketplace purchases, OCR receipts, bank SMS
            alerts, and cashflow forecast.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openPurchaseModal('form')}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-navy px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-navy/90 transition-colors shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Record / Scan Purchase</span>
        </button>
      </div>

      {showSecurityInfo && (
        <div className="rounded-lg border border-navy/20 bg-navy-tint/60 p-3.5 text-xs text-navy flex items-start gap-3">
          <Lock className="h-4 w-4 shrink-0 text-navy mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold">Closed &amp; Isolated Personal Vault</p>
            <p className="text-ink-soft mt-0.5 text-[11px]">
              Purchase amounts, order numbers, and item notes are encrypted at rest with AES-128 and
              isolated per account via PostgreSQL Row-Level Security. Duplicate checks use
              deterministic HMAC blind indexes without exposing plaintext IDs.
            </p>
          </div>
        </div>
      )}

      {analyticsQuery.isError && !isDemo && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-red-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
            <span>
              Could not load live spending analytics:{' '}
              {analyticsQuery.error instanceof Error
                ? analyticsQuery.error.message
                : 'Server unreachable'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void analyticsQuery.refetch()}
            className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-white px-3 py-1.5 font-semibold text-red-700 hover:bg-red-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      )}

      <nav
        className="no-print flex items-center gap-1 overflow-x-auto whitespace-nowrap rounded-xl border border-rule bg-canvas-sunk p-1.5"
        aria-label="Customer Spending Workspace Tabs"
      >
        {WORKSPACE_TABS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-all whitespace-nowrap ${
                isActive
                  ? 'bg-navy text-white shadow-xs'
                  : 'text-ink-soft hover:bg-canvas hover:text-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {activeTab === 'overview' && (
        <CustomerOverviewTab
          analytics={analyticsQuery.data}
          isLoading={analyticsQuery.isLoading}
          isError={analyticsQuery.isError}
          unifiedCount={unifiedLedger.data?.total_count ?? 0}
          unifiedLoading={unifiedLedger.isLoading}
          isDemo={isDemo}
          onOpenOcr={() => openPurchaseModal('ocr')}
          onOpenManual={() => openPurchaseModal('form')}
          onJumpToSmsSync={() => setActiveTab('sync')}
        />
      )}

      {activeTab === 'forecast' && (
        <CustomerForecastTab
          isDemo={isDemo}
          todayCost={todayCost}
          paymentsSummary={paymentsSummary}
          storeDrilldown={storeDrilldown}
          graphData={graphData}
          selectedStore={selectedStore}
          hoveredTxIdx={hoveredTxIdx}
          onSelectStore={setSelectedStore}
          onHoverTxIdx={setHoveredTxIdx}
        />
      )}

      {activeTab === 'sync' && (
        <CustomerBankSyncTab onOpenWebhookBridge={(tab) => openWebhookBridge(tab)} />
      )}

      {activeTab === 'vault' && (
        <CustomerVaultTab
          purchases={recentPurchases}
          isDeleting={deletePurchaseMutation.isPending}
          onOpenModal={(tab) => openPurchaseModal(tab)}
          onDeletePurchase={(id) => void handleDeletePurchase(id)}
        />
      )}

      <RecordPurchaseModal
        open={purchaseModalOpen}
        initialTab={purchaseModalTab}
        todayCost={todayCost}
        onClose={() => setPurchaseModalOpen(false)}
        onSaved={() => void analyticsQuery.refetch()}
      />

      <UpiAutoSyncModal
        open={bridgeModalOpen}
        initialTab={bridgeModalTab}
        onClose={() => setBridgeModalOpen(false)}
        onSynced={() => void analyticsQuery.refetch()}
      />
    </div>
  );
}
