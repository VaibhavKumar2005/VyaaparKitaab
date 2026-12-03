import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardPaste,
  FileImage,
  MessageSquareText,
  ScanLine,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { type SmsBatchImportResult, useImportSmsMessages } from '../hooks/useBankingIncome';
import { ocrInvoiceApi, useCreatePersonalPurchase } from '../hooks/usePurchases';
import { formatINRPrecise } from '../lib/format';
import { buildCombinedSharedText, consumeSharedInbox } from '../lib/shareInbox';
import { TAXONOMY_CATEGORIES } from '../lib/taxonomy';

type CaptureMode = 'sms' | 'receipt';

export function ShareTargetPage() {
  const { user } = useAuth();
  const homePath = user?.role === 'STORE_OWNER' ? '/app/dashboard' : '/portal/spending';

  const smsImportMutation = useImportSmsMessages();
  const createPurchase = useCreatePersonalPurchase();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<CaptureMode>('sms');
  const [smsDraft, setSmsDraft] = useState('');
  const [smsPreview, setSmsPreview] = useState<SmsBatchImportResult | null>(null);
  const [smsStatus, setSmsStatus] = useState<string | null>(null);
  const [smsError, setSmsError] = useState<string | null>(null);

  const [sharedFile, setSharedFile] = useState<File | null>(null);
  const [ocrMode, setOcrMode] = useState<'auto' | 'hin' | 'handwriting'>('handwriting');
  const [scanning, setScanning] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrSavedMsg, setOcrSavedMsg] = useState<string | null>(null);

  const [vendor, setVendor] = useState('');
  const [billNo, setBillNo] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Shopping');
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [itemsNote, setItemsNote] = useState('');
  const [rawOcrText, setRawOcrText] = useState('');

  const runSmsScrub = async (rawText: string, dryRun: boolean) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setSmsError('Paste or share a bank SMS / GPay / PhonePe alert first.');
      return;
    }
    setSmsError(null);
    setSmsStatus(null);
    try {
      const res = await smsImportMutation.mutateAsync({
        raw_text: trimmed,
        dry_run: dryRun,
        source_channel: 'pwa_share_target',
      });
      setSmsPreview(res);
      if (dryRun) {
        setSmsStatus(
          `Guardrail check complete: ${res.transactions.length} transaction(s) ready, ${res.ignored_count} OTP/promo alert(s) dropped. Review below before saving.`,
        );
      } else {
        setSmsStatus(
          `Saved ${res.imported_count} live transaction(s) (${res.debits_count} debit, ${res.credits_count} credit, ${res.duplicates_skipped} duplicate skipped).`,
        );
      }
    } catch (err) {
      setSmsError(err instanceof Error ? err.message : 'Unable to scrub shared alert.');
    }
  };

  const scanReceiptFile = async (
    file: File,
    scriptMode: 'auto' | 'hin' | 'handwriting' = ocrMode,
  ) => {
    setSharedFile(file);
    setScanning(true);
    setOcrError(null);
    setOcrSavedMsg(null);
    try {
      const res = await ocrInvoiceApi(file, {
        lang: scriptMode === 'auto' ? 'auto' : 'hin+eng',
        handwriting: scriptMode === 'handwriting',
      });
      setVendor(res.marketplace || 'Kirana / Store');
      setBillNo(res.order_id || `SHARE-${Date.now().toString().slice(-6)}`);
      setAmount(res.amount != null ? String(res.amount) : '');
      setCategory(res.category || 'Shopping');
      setPaymentMethod(res.payment_method || 'UPI');
      setItemsNote(res.items_summary || '');
      setRawOcrText(res.extracted_text || '');
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Could not read receipt image.');
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const payload = await consumeSharedInbox(window.location.search);
      if (!payload || cancelled) return;

      if (payload.file) {
        setMode('receipt');
        await scanReceiptFile(payload.file, 'handwriting');
        return;
      }

      const combined = buildCombinedSharedText(payload);
      if (combined) {
        setMode('sms');
        setSmsDraft(combined);
        await runSmsScrub(combined, true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Initial mount hydration only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePasteClipboard = async () => {
    setSmsError(null);
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setSmsError('Clipboard is empty. Copy a bank/UPI SMS or receipt text first.');
        return;
      }
      setSmsDraft(clip.trim());
      await runSmsScrub(clip.trim(), true);
    } catch {
      setSmsError('Browser blocked clipboard access. Paste the transaction alert below instead.');
    }
  };

  const handleSaveReceipt = async (e: FormEvent) => {
    e.preventDefault();
    setOcrError(null);
    const numAmt = Number(amount);
    if (!vendor.trim() || !Number.isFinite(numAmt) || numAmt <= 0) {
      setOcrError('Enter a valid merchant name and positive amount before saving.');
      return;
    }
    try {
      await createPurchase.mutateAsync({
        marketplace: vendor.trim(),
        order_id: billNo.trim() || `SHARE-${Date.now().toString().slice(-6)}`,
        amount: numAmt,
        category,
        payment_method: paymentMethod,
        items_note: itemsNote.trim() || undefined,
      });
      setOcrSavedMsg(`Saved ${vendor.trim()} (${formatINRPrecise(numAmt)}) into your encrypted vault.`);
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Unable to save scanned receipt.');
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
            <ShieldCheck className="h-3.5 w-3.5" />
            Zero-Setup Guardrail Capture
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold text-ink">
            1-Tap Transaction &amp; Receipt Sync
          </h1>
          <p className="mt-0.5 text-xs text-ink-soft">
            Shared alerts and handwritten bills are scrubbed for OTPs/card digits and reviewed before saving.
          </p>
        </div>

        <Link
          to={homePath}
          className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-canvas-raised px-3 py-2 text-xs font-semibold text-ink hover:bg-canvas-sunk"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Dashboard</span>
        </Link>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-rule bg-canvas-sunk p-1 text-xs font-semibold">
        <button
          type="button"
          onClick={() => setMode('sms')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 transition-colors ${
            mode === 'sms' ? 'bg-navy text-white shadow-xs' : 'text-ink-soft hover:text-ink'
          }`}
        >
          <MessageSquareText className="h-4 w-4" />
          <span>UPI / Bank Alert Text</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('receipt')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 transition-colors ${
            mode === 'receipt' ? 'bg-navy text-white shadow-xs' : 'text-ink-soft hover:text-ink'
          }`}
        >
          <FileImage className="h-4 w-4" />
          <span>Receipt Photo / Handwriting</span>
        </button>
      </div>

      {mode === 'sms' ? (
        <section className="rounded-xl border border-rule bg-canvas-raised p-4 sm:p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-ink">
              Shared GPay / PhonePe / Paytm / Bank SMS Text
            </p>
            <button
              type="button"
              onClick={() => void handlePasteClipboard()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-canvas px-2.5 py-1.5 text-xs font-semibold text-navy hover:bg-canvas-sunk"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              <span>Paste &amp; Scrub Clipboard</span>
            </button>
          </div>

          <textarea
            rows={4}
            value={smsDraft}
            onChange={(e) => {
              setSmsDraft(e.target.value);
              setSmsPreview(null);
              setSmsStatus(null);
            }}
            placeholder="Share an alert from GPay/PhonePe/SMS or paste today's debit/credit alert here..."
            className="w-full rounded-lg border border-rule bg-canvas p-3 font-mono text-xs text-ink outline-none focus:border-navy"
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={smsImportMutation.isPending}
              onClick={() => void runSmsScrub(smsDraft, true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-navy bg-canvas px-3.5 py-2 text-xs font-semibold text-navy hover:bg-navy-tint/60 disabled:opacity-50"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Dry-Run Scrub (Preview)</span>
            </button>
            <button
              type="button"
              disabled={smsImportMutation.isPending || !smsDraft.trim()}
              onClick={() => void runSmsScrub(smsDraft, false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-navy px-4 py-2 text-xs font-semibold text-white hover:bg-navy/90 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Confirm &amp; Save Transaction</span>
            </button>
          </div>

          {smsError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {smsError}
            </div>
          )}
          {smsStatus && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
              {smsStatus}
            </div>
          )}

          {smsPreview && smsPreview.transactions.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-rule">
              <table className="min-w-full text-xs">
                <thead className="border-b border-rule bg-canvas-sunk text-left uppercase tracking-wider text-ink-soft">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Type</th>
                    <th className="px-3 py-2 font-semibold">Counterparty</th>
                    <th className="px-3 py-2 font-semibold">Category</th>
                    <th className="px-3 py-2 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule bg-canvas">
                  {smsPreview.transactions.map((txn) => (
                    <tr key={txn.txn_id}>
                      <td className="px-3 py-2 font-bold">{txn.type}</td>
                      <td className="px-3 py-2 font-semibold text-ink">{txn.counterparty}</td>
                      <td className="px-3 py-2 text-ink-soft">{txn.category}</td>
                      <td className="num px-3 py-2 text-right font-bold">
                        {formatINRPrecise(txn.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className="rounded-xl border border-rule bg-canvas-raised p-4 sm:p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs">
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'hin', label: 'Hindi Printed' },
                  { id: 'handwriting', label: 'Hindi Handwriting' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setOcrMode(m.id);
                    if (sharedFile) {
                      void scanReceiptFile(sharedFile, m.id);
                    }
                  }}
                  className={`rounded-md border px-2.5 py-1 font-semibold ${
                    ocrMode === m.id
                      ? 'border-navy bg-navy text-white'
                      : 'border-rule bg-canvas text-ink-soft'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-canvas px-3 py-1.5 text-xs font-semibold text-navy hover:bg-canvas-sunk"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{sharedFile ? 'Choose Different Bill' : 'Upload Receipt / Parcha'}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) {
                  void scanReceiptFile(file, ocrMode);
                }
              }}
            />
          </div>

          {scanning && (
            <div className="flex items-center gap-2 rounded-lg border border-navy/20 bg-navy-tint p-3 text-xs font-semibold text-navy">
              <ScanLine className="h-4 w-4 animate-pulse" />
              <span>Running multi-pass receipt &amp; handwriting OCR...</span>
            </div>
          )}

          {ocrError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {ocrError}
            </div>
          )}
          {ocrSavedMsg && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
              {ocrSavedMsg}
            </div>
          )}

          <form onSubmit={handleSaveReceipt} className="space-y-3 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="font-semibold text-ink">Merchant / Kirana Store</span>
                <input
                  value={vendor}
                  onChange={(e) => setVendor(e.target.value)}
                  placeholder="Sharma Kirana Store"
                  className="w-full rounded-lg border border-rule bg-canvas px-3 py-2 text-ink"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-ink">Total Amount (₹)</span>
                <input
                  type="number"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="135.00"
                  className="w-full rounded-lg border border-rule bg-canvas px-3 py-2 text-ink"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-ink">Category</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-lg border border-rule bg-canvas px-3 py-2 text-ink"
                >
                  {TAXONOMY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-ink">Bill / Ref ID</span>
                <input
                  value={billNo}
                  onChange={(e) => setBillNo(e.target.value)}
                  className="w-full rounded-lg border border-rule bg-canvas px-3 py-2 text-ink"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="font-semibold text-ink">Items / Notes</span>
              <input
                value={itemsNote}
                onChange={(e) => setItemsNote(e.target.value)}
                placeholder="Atta 5kg, Chini 2kg..."
                className="w-full rounded-lg border border-rule bg-canvas px-3 py-2 text-ink"
              />
            </label>

            {rawOcrText && (
              <details className="rounded-lg border border-rule bg-canvas p-2.5">
                <summary className="cursor-pointer font-semibold text-ink-soft">
                  Extracted OCR Text
                </summary>
                <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] text-ink">
                  {rawOcrText}
                </pre>
              </details>
            )}

            <button
              type="submit"
              disabled={createPurchase.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-navy px-4 py-2 text-xs font-semibold text-white hover:bg-navy/90 disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{createPurchase.isPending ? 'Saving...' : 'Save Scanned Bill'}</span>
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
