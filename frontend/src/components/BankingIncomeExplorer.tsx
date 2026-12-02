import React, { useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Download,
  FileText,
  Lock,
  RefreshCw,
  ShieldCheck,
  Upload,
  Zap,
} from 'lucide-react';
import {
  useIncomeStream,
  useIncomeGraph,
  useInitiateBankingConsent,
  useRevokeBankingConsent,
  useImportStatement,
  createSampleStatementPdfFile,
  downloadSampleStatementPdf,
} from '../hooks/useBankingIncome';
import { isDemoMode } from '../mock/mockStore';
import { usePaymentGatewayStatus } from '../hooks/usePayments';
import { usePaymentStream } from '../hooks/usePaymentStream';
import { formatINR, formatINRPrecise } from '../lib/format';
import { LiveBankFeed } from './LiveBankFeed';
import { UpiAutoSyncModal } from './UpiAutoSyncModal';
import { CashflowTimeSeriesPanel } from './CashflowTimeSeriesPanel';
import { ReconcilePromptBanner } from './ReconcilePromptBanner';
import { AccountAggregatorModal } from './banking/AccountAggregatorModal';
import { BankingFlowAndCharts } from './banking/BankingFlowAndCharts';
import { OptionalAccountAggregatorBar } from './banking/OptionalAccountAggregatorBar';

export function BankingIncomeExplorer() {
  const { data: incomeData, isLoading, isError, refetch } = useIncomeStream();
  const { data: graphData } = useIncomeGraph();
  const { data: gatewayStatus } = usePaymentGatewayStatus();
  const initiateConsentMutation = useInitiateBankingConsent();
  const revokeConsentMutation = useRevokeBankingConsent();
  const importStatementMutation = useImportStatement();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  usePaymentStream({
    url: '/streams/payments',
    onReconnect: () => {
      void refetch();
    },
  });

  const [selectedBankId, setSelectedBankId] = useState<string>('sbi_yono');
  const [showConsentModal, setShowConsentModal] = useState<boolean>(false);
  const [showBridgeModal, setShowBridgeModal] = useState<boolean>(false);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [lockedPdfFile, setLockedPdfFile] = useState<File | null>(null);
  const [pdfPassword, setPdfPassword] = useState<string>('');
  const [pdfError, setPdfError] = useState<string | null>(null);

  const flashToast = (msg: string, durationMs = 6000) => {
    setSuccessToast(msg);
    setTimeout(() => setSuccessToast(null), durationMs);
  };

  const runStatementImport = (file: File, password?: string) => {
    setPdfError(null);
    importStatementMutation.mutate(password ? { file, pdfPassword: password } : file, {
      onSuccess: (res) => {
        setLockedPdfFile(null);
        setPdfPassword('');
        setPdfError(null);
        flashToast(
          `Imported ${res.imported_count} real transactions (${res.credits_count} credits, ${res.debits_count} debits) from ${res.filename}!`,
        );
      },
      onError: (err) => {
        const msg = err instanceof Error ? err.message : 'Statement import failed';
        if (/password/i.test(msg)) {
          setLockedPdfFile(file);
          setPdfError(msg);
        } else {
          flashToast(msg);
        }
      },
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    runStatementImport(file);
    e.target.value = '';
  };

  const handleLoadSamplePdf = () => {
    runStatementImport(createSampleStatementPdfFile());
  };

  const handleConnectBank = (fipId: string, phoneInput: string, vuaInput?: string) => {
    setSelectedBankId(fipId);
    initiateConsentMutation.mutate(
      { fip_id: fipId, phone: phoneInput, vua: vuaInput, data_life_months: 6 },
      {
        onSuccess: (data) => {
          setShowConsentModal(false);
          if (data.status === 'PENDING' && data.redirect_url) {
            flashToast(`Consent initiated (${data.consent_id}). Complete approval at Setu AA.`);
            window.open(data.redirect_url, '_blank', 'noopener,noreferrer');
          } else {
            flashToast(`Connected ${data.fip_name} via Account Aggregator.`);
          }
        },
        onError: (err) => {
          flashToast(err instanceof Error ? err.message : 'Unable to initiate bank consent');
        },
      },
    );
  };

  const handleRevoke = () => {
    revokeConsentMutation.mutate(undefined, {
      onSuccess: () => {
        flashToast('Account Aggregator consent revoked. No further AA data will be fetched.', 5000);
      },
    });
  };

  if (isLoading) {
    return (
      <div className="rounded-xl border border-rule bg-canvas-raised p-6 text-center text-xs text-ink-soft">
        Loading banking inflow status…
      </div>
    );
  }
  if (isError || !incomeData) {
    return (
      <div className="rounded-xl border border-due/30 bg-due-tint p-6 text-center text-xs text-due space-y-2">
        <p>Could not load live banking inflows from the backend.</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="rounded-md bg-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy-dark"
        >
          Retry
        </button>
      </div>
    );
  }

  const activeConsent = incomeData.active_consent;
  const isConnected = Boolean(incomeData.is_connected && activeConsent?.status === 'APPROVED');
  const dataMode = incomeData.security_metadata?.data_mode;
  const showingLiveImportedData = !isDemoMode() && dataMode === 'LIVE_IMPORTED';
  const isAaSandbox = isDemoMode() || gatewayStatus?.is_aa_sandbox !== false;

  return (
    <section className="rounded-2xl border border-rule bg-canvas-raised p-5 shadow-sm space-y-6">
      {successToast && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 shadow-sm">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{successToast}</span>
        </div>
      )}

      {lockedPdfFile && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (pdfPassword.trim()) runStatementImport(lockedPdfFile, pdfPassword.trim());
          }}
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-0.5 text-xs">
            <p className="font-bold text-amber-950 flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-amber-700" />
              Unlock Encrypted PDF: {lockedPdfFile.name}
            </p>
            <p className="text-amber-900">
              {pdfError || 'Enter your bank PDF password (e.g. PAN / DOB / Customer ID). Used in-memory only and never stored.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="password"
              value={pdfPassword}
              onChange={(e) => setPdfPassword(e.target.value)}
              placeholder="PDF Password"
              className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-navy"
            />
            <button
              type="submit"
              disabled={!pdfPassword.trim() || importStatementMutation.isPending}
              className="rounded-md bg-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy-dark disabled:opacity-50"
            >
              {importStatementMutation.isPending ? 'Unlocking…' : 'Unlock & Import'}
            </button>
            <button
              type="button"
              onClick={() => {
                setLockedPdfFile(null);
                setPdfPassword('');
                setPdfError(null);
              }}
              className="rounded-md border border-amber-300 px-2.5 py-1.5 text-xs text-amber-900 hover:bg-amber-100"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Honest Data-Path Banner */}
      {showingLiveImportedData ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs text-emerald-950">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
              LIVE DATA
            </span>
            <span>Showing your real imported Bank SMS, Statement, or Razorpay transactions in PostgreSQL.</span>
          </div>
          {isAaSandbox && (
            <span className="text-[11px] text-emerald-800">Optional Setu AA remains in enterprise sandbox mode.</span>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-navy/25 bg-navy-tint/60 px-4 py-2.5 text-xs text-ink">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center rounded-full bg-navy px-2 py-0.5 text-[10px] font-bold text-white">
              SMS + STATEMENTS READY
            </span>
            <span>
              Paste real <strong>Bank / UPI SMS alerts</strong> or upload a <strong>PDF / CSV / GPay Takeout HTML</strong> statement below to track real inflows with zero bank credentials.
            </span>
          </div>
        </div>
      )}

      {/* Main Header Strip — SMS & Statement Import as Primary Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-rule pb-4">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-navy p-2.5 text-white shadow-xs">
            <Building2 className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-ink">
                Bank SMS, UPI &amp; Statement Inflow Explorer
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-300 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Zero Bank Passwords
              </span>
            </div>
            <p className="text-xs text-ink-soft mt-0.5">
              Streamlines real Indian bank SMS alerts and PDF/CSV statements into PostgreSQL—automatically scrubbing OTPs, PAN, and balances.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.csv,.tsv,.txt,.json,.html,.htm,application/pdf,text/html"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => setShowBridgeModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-navy px-3.5 py-1.5 text-xs font-bold text-white hover:bg-navy-dark shadow-xs transition-colors"
            title="Paste Indian bank SMS alerts or connect zero-credential Android / Gmail forwarder"
          >
            <Zap className="h-3.5 w-3.5 text-amber-300" />
            Auto-Sync GPay / Paytm
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={importStatementMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg border border-navy bg-canvas px-3 py-1.5 text-xs font-bold text-navy hover:bg-navy-tint transition-colors"
            title="Upload real Bank, Google Pay (CSV/JSON/Takeout HTML), PhonePe, or Paytm PDF statements"
          >
            <Upload className="h-3.5 w-3.5" />
            {importStatementMutation.isPending ? 'Importing…' : 'Upload Statement (PDF / CSV / GPay HTML)'}
          </button>
          <button
            type="button"
            onClick={handleLoadSamplePdf}
            disabled={importStatementMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/40 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100 transition-colors"
          >
            <FileText className="h-3.5 w-3.5 text-emerald-700" />
            Load Realistic PDF
          </button>
          <button
            type="button"
            onClick={downloadSampleStatementPdf}
            className="inline-flex items-center gap-1 rounded-lg border border-rule bg-canvas px-2.5 py-1.5 text-xs font-semibold text-ink-soft hover:text-ink hover:bg-canvas-sunk transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            Sample PDF
          </button>
          <button
            type="button"
            onClick={() => void refetch()}
            className="rounded-lg border border-rule p-1.5 text-ink-soft hover:bg-canvas hover:text-ink"
            title="Refresh Inflow Stream"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Empty-state CTA focused on live SMS & Statement upload */}
      {!incomeData.is_connected && (
        <div className="rounded-xl border-2 border-dashed border-navy/30 bg-navy-tint/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-ink">Import Real Bank SMS or Statements to Begin</h3>
            <p className="text-xs text-ink-soft">
              Paste HDFC, SBI, ICICI, Axis, or Kotak SMS alerts via <strong>Auto-Sync GPay / Paytm</strong>, or
              upload a Bank PDF, CSV, or Google Takeout <code>My Activity.html</code> file.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowBridgeModal(true)}
              className="rounded-lg bg-navy px-4 py-2 text-xs font-bold text-white hover:bg-navy-dark"
            >
              Paste Bank SMS
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-lg border border-navy bg-canvas px-3.5 py-2 text-xs font-bold text-navy hover:bg-navy-tint"
            >
              Upload PDF / CSV
            </button>
          </div>
        </div>
      )}

      {/* KPI Metrics Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-rule bg-canvas p-4 shadow-2xs">
          <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">Total Inward Income</p>
          <p className="num mt-1 text-2xl font-extrabold text-emerald-700">
            +{formatINRPrecise(incomeData.total_inward_income)}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-soft">
            Across {incomeData.total_credits_count} bank/UPI credits
          </p>
        </div>

        <div className="rounded-xl border border-rule bg-canvas p-4 shadow-2xs">
          <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">Average Inflow Ticket</p>
          <p className="num mt-1 text-2xl font-extrabold text-ink">{formatINR(incomeData.avg_ticket_size)}</p>
          <p className="mt-0.5 text-[11px] text-ink-soft">Average single deposit</p>
        </div>

        <div className="rounded-xl border border-rule bg-canvas p-4 shadow-2xs">
          <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">Active Data Source</p>
          <p className="mt-1 text-sm font-bold text-ink truncate">
            {showingLiveImportedData
              ? 'Bank SMS / Statement Feed'
              : activeConsent?.fip_name || 'No Data Imported Yet'}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-soft flex items-center gap-1 font-mono">
            <Lock className="h-3 w-3 text-emerald-600" />
            {activeConsent?.masked_acc
              ? `Masked: ${activeConsent.masked_acc}`
              : showingLiveImportedData
                ? 'Account Masked'
                : 'Ready for SMS / CSV'}
          </p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 shadow-2xs">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-900">Privacy Guarantee</p>
          <p className="mt-1 text-sm font-extrabold text-emerald-950 flex items-center gap-1">
            <ShieldCheck className="h-4 w-4 text-emerald-600" /> Read-Only Ingestion
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-800">Zero bank passwords or OTP retention</p>
        </div>
      </div>

      {/* 1-Click Bank Credit <-> Open Invoice Reconciliation (shared component) */}
      <ReconcilePromptBanner maxItems={5} />

      {/* Inward Flow Graph + Monthly Chart + Recent Credits */}
      <BankingFlowAndCharts
        totalInwardIncome={incomeData.total_inward_income}
        activeFipName={activeConsent?.fip_name}
        activeMaskedAcc={activeConsent?.masked_acc}
        showingLiveImportedData={showingLiveImportedData}
        edgeCount={graphData?.edges.length ?? 0}
        monthlyTrend={incomeData.monthly_trend || []}
        categoryBreakdown={incomeData.category_breakdown || []}
        recentInflows={incomeData.recent_inflows || []}
      />

      <LiveBankFeed />

      <CashflowTimeSeriesPanel view="all" />

      {/* Optional / Enterprise Account Aggregator Controls (tucked cleanly below live SMS/Statement flow) */}
      <OptionalAccountAggregatorBar
        isConnected={isConnected}
        isAaSandbox={isAaSandbox}
        activeFipId={activeConsent?.fip_id}
        activeMaskedAcc={activeConsent?.masked_acc}
        revoking={revokeConsentMutation.isPending}
        onOpenModal={(bankId) => {
          if (bankId) setSelectedBankId(bankId);
          setShowConsentModal(true);
        }}
        onRevoke={handleRevoke}
      />

      <AccountAggregatorModal
        open={showConsentModal}
        selectedBankId={selectedBankId}
        isAaSandbox={isAaSandbox}
        onSelectBank={setSelectedBankId}
        onClose={() => setShowConsentModal(false)}
        onConnectBank={handleConnectBank}
      />

      <UpiAutoSyncModal
        open={showBridgeModal}
        onClose={() => setShowBridgeModal(false)}
        onSynced={(summary) => {
          flashToast(summary);
          void refetch();
        }}
      />
    </section>
  );
}
