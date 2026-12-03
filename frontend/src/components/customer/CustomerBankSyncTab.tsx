import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  ClipboardPaste,
  Download,
  MessageSquareText,
  Radio,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Webhook,
} from 'lucide-react';
import {
  type SmsBatchImportResult,
  useImportSmsMessages,
  useUpiBridgeConfig,
} from '../../hooks/useBankingIncome';
import { formatINRPrecise } from '../../lib/format';
import { LiveBankFeed } from '../LiveBankFeed';

interface CustomerBankSyncTabProps {
  onOpenWebhookBridge: (tab: 'sms_paste' | 'android' | 'ios' | 'gmail') => void;
}

const SAMPLE_BANK_SMS_BATCH = [
  'AD-HDFCBK: Sent Rs.485.50 From HDFC Bank A/C *4821 To SWIGGY On 22/11/26 Ref 432610011223. Avl Bal: Rs 45,200.00',
  'VM-SBIUPI: Dear UPI user A/C X3421 debited by 640.0 on date 23Nov26 trf to INDIANOIL Refno 432710022334',
  'JX-ICICIB: ICICI Bank Acct XX1029 debited for Rs 1299.00 on 24-Nov-26; BLINKIT credited. UPI:432810033445. Avl Bal: INR 18,900.00',
  'AD-HDFCBK: 849201 is your OTP for Rs 5,000 txn. Do not share OTP with anyone.',
].join('\n\n');

export function CustomerBankSyncTab({ onOpenWebhookBridge }: CustomerBankSyncTabProps) {
  const { data: bridgeConfig } = useUpiBridgeConfig(true);
  const smsImportMutation = useImportSmsMessages();

  const [smsDraft, setSmsDraft] = useState('');
  const [smsResult, setSmsResult] = useState<SmsBatchImportResult | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void> } | null>(null);

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as unknown as { prompt: () => Promise<void> });
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const runSmsAction = (dryRun: boolean, overrideText?: string) => {
    const trimmed = (overrideText ?? smsDraft).trim();
    if (!trimmed) {
      setErrorMsg('Paste one or more Indian bank or UPI SMS alerts first.');
      return;
    }
    setErrorMsg(null);
    setStatusBanner(null);

    smsImportMutation.mutate(
      { raw_text: trimmed, dry_run: dryRun, source_channel: 'customer_sms_scrubber' },
      {
        onSuccess: (res) => {
          setSmsResult(res);
          if (dryRun) {
            setStatusBanner(
              `Dry-run scrub complete: ${res.transactions.length} transaction(s) detected, ${res.ignored_count} OTP/non-transaction message(s) dropped. Nothing written to DB yet.`,
            );
          } else {
            setStatusBanner(
              `Streamlined ${res.imported_count} live transaction(s) into PostgreSQL (${res.debits_count} debit, ${res.credits_count} credit, ${res.duplicates_skipped} duplicate skipped, ${res.ignored_count} ignored).`,
            );
          }
        },
        onError: (err: unknown) => {
          setErrorMsg(err instanceof Error ? err.message : 'SMS scrubber failed.');
        },
      },
    );
  };

  const handlePasteClipboardScrub = async () => {
    setErrorMsg(null);
    setStatusBanner(null);
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setErrorMsg('Clipboard is empty. Copy a bank or UPI SMS alert first.');
        return;
      }
      setSmsDraft(text.trim());
      runSmsAction(true, text.trim());
    } catch {
      setErrorMsg('Clipboard permission blocked by browser. Paste the SMS alert directly below.');
    }
  };

  return (
    <div className="space-y-6">
      {/* 1-Tap Zero-Setup Phone Share & PWA Capture Bar */}
      <section className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <div className="rounded-lg bg-emerald-600 p-2 text-white shrink-0">
            <Share2 className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-emerald-950">
              1-Tap Phone Share Sync (Zero Script / Macro Setup)
            </h2>
            <p className="mt-0.5 text-xs text-emerald-900/90">
              Install VyaparKitaab on Android Chrome, then tap <strong>Share → VyaparKitaab</strong>{' '}
              on any GPay/PhonePe receipt, screenshot, or bank SMS to scrub &amp; save in 1 tap.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {installPrompt && (
            <button
              type="button"
              onClick={() => {
                void installPrompt.prompt().finally(() => setInstallPrompt(null));
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Install App</span>
            </button>
          )}
          <Link
            to="/share-target"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>Open 1-Tap Capture</span>
          </Link>
        </div>
      </section>

      {/* Inline Zero-Leak Bank / UPI SMS Scrubber */}
      <section className="rounded-xl border border-rule bg-canvas-raised p-5 shadow-sm space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-2.5">
            <div className="rounded-lg bg-navy-tint p-2 text-navy shrink-0">
              <MessageSquareText className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-ink">
                Bank &amp; UPI SMS Zero-Leak Scrubber
              </h2>
              <p className="mt-0.5 text-xs text-ink-soft">
                Paste TRAI DLT bank SMS alerts (HDFC, SBI, ICICI, Axis, Kotak, PhonePe, GPay).
                Dry-run first to inspect what is extracted—OTPs and promotional messages are
                strictly ignored with zero netbanking passwords.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handlePasteClipboardScrub()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-navy/30 bg-navy-tint px-3 py-1.5 text-xs font-semibold text-navy hover:bg-navy hover:text-white"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              <span>Paste &amp; Scrub Clipboard</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSmsDraft(SAMPLE_BANK_SMS_BATCH);
                setErrorMsg(null);
                setSmsResult(null);
                setStatusBanner(null);
              }}
              className="inline-flex items-center gap-1.5 self-start rounded-lg border border-rule bg-canvas px-3 py-1.5 text-xs font-semibold text-navy hover:bg-canvas-sunk shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Load Sample SMS</span>
            </button>
          </div>
        </div>

        <textarea
          rows={5}
          value={smsDraft}
          onChange={(e) => setSmsDraft(e.target.value)}
          placeholder="Paste bank debit/credit SMS alerts separated by blank lines..."
          className="w-full rounded-lg border border-rule bg-canvas p-3 font-mono text-xs text-ink focus:border-navy focus:outline-none"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={smsImportMutation.isPending}
            onClick={() => runSmsAction(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-navy bg-canvas px-3.5 py-2 text-xs font-semibold text-navy hover:bg-navy-tint/60 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{smsImportMutation.isPending ? 'Scrubbing...' : 'Dry-Run Scrub (Preview)'}</span>
          </button>

          <button
            type="button"
            disabled={smsImportMutation.isPending}
            onClick={() => runSmsAction(false)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-navy px-4 py-2 text-xs font-semibold text-white hover:bg-navy/90 disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>
              {smsImportMutation.isPending ? 'Streamlining...' : 'Streamline & Save to Ledger'}
            </span>
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        {statusBanner && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
            {statusBanner}
          </div>
        )}

        {smsResult && smsResult.transactions.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-rule">
            <table className="min-w-full text-xs">
              <thead className="border-b border-rule bg-canvas-sunk text-left uppercase tracking-wider text-ink-soft">
                <tr>
                  <th className="px-3 py-2 font-semibold whitespace-nowrap">Date</th>
                  <th className="px-3 py-2 font-semibold whitespace-nowrap">Type</th>
                  <th className="px-3 py-2 font-semibold whitespace-nowrap">Counterparty</th>
                  <th className="px-3 py-2 font-semibold whitespace-nowrap">Category</th>
                  <th className="px-3 py-2 font-semibold whitespace-nowrap">App / Mode</th>
                  <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule bg-canvas">
                {smsResult.transactions.map((t) => (
                  <tr key={t.txn_id}>
                    <td className="px-3 py-2 whitespace-nowrap text-ink-soft">{t.date}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          t.type === 'CREDIT'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}
                      >
                        {t.type}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-semibold text-ink whitespace-nowrap">
                      {t.counterparty}
                    </td>
                    <td className="px-3 py-2 text-ink-soft whitespace-nowrap">{t.category}</td>
                    <td className="px-3 py-2 text-ink-soft whitespace-nowrap">
                      {t.app} ({t.mode})
                    </td>
                    <td className="num px-3 py-2 text-right font-bold text-ink whitespace-nowrap">
                      {formatINRPrecise(t.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* MacroDroid / iOS / Gmail Webhook Bridge Card */}
      <section className="rounded-xl border border-rule bg-canvas-raised p-5 shadow-sm space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <div className="rounded-lg bg-navy-tint p-2 text-navy shrink-0">
              <Webhook className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-ink">
                MacroDroid, iOS Shortcut &amp; Gmail Webhook Bridge
              </h2>
              <p className="mt-0.5 text-xs text-ink-soft">
                Auto-forward real-time UPI payment alerts to your private tokenised webhook—no
                screen-scraping, no credentials stored.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenWebhookBridge('android')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-navy px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy/90"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>Setup Android / MacroDroid</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenWebhookBridge('ios')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-canvas px-3 py-2 text-xs font-semibold text-ink hover:bg-canvas-sunk"
            >
              <Radio className="h-3.5 w-3.5 text-navy" />
              <span>iOS Shortcut / Gmail</span>
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3 text-xs">
          <div className="rounded-lg border border-rule bg-canvas p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
              Bridge Token Status
            </p>
            <p className="mt-1 font-mono font-semibold text-ink truncate">
              {bridgeConfig?.masked_token ?? 'Ready to configure'}
            </p>
          </div>
          <div className="rounded-lg border border-rule bg-canvas p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
              Synced Webhook Events
            </p>
            <p className="num mt-1 font-bold text-navy">{bridgeConfig?.ingest_count ?? 0} events</p>
          </div>
          <div className="rounded-lg border border-rule bg-canvas p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
              Last Detected App
            </p>
            <p className="mt-1 font-semibold text-ink">
              {bridgeConfig?.last_app ?? 'No events yet'}
            </p>
          </div>
        </div>
      </section>

      {/* Live Bank Feed */}
      <LiveBankFeed />
    </div>
  );
}
