import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  Lock,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  type CreatePurchasePayload,
  ocrInvoiceApi,
  type ParsedLineItem,
  parseInvoiceTextApi,
  useCreatePersonalPurchase,
  useOcrCapabilities,
} from '../../hooks/usePurchases';
import { formatINR, formatINRPrecise } from '../../lib/format';
import {
  getOcrCapabilityStatusText,
  OCR_MODE_OPTIONS,
  type OcrMode,
} from '../ReceiptOcrModal';
import {
  CATEGORIES,
  CATEGORY_TAXONOMY,
  MARKETPLACES,
  PAYMENT_METHODS,
} from './constants';

export type RecordPurchaseModalTab = 'form' | 'ocr' | 'paste';

interface RecordPurchaseModalProps {
  open: boolean;
  initialTab: RecordPurchaseModalTab;
  todayCost: number;
  onClose: () => void;
  onSaved?: () => void;
}

export function RecordPurchaseModal({
  open,
  initialTab,
  todayCost,
  onClose,
  onSaved,
}: RecordPurchaseModalProps) {
  const createPurchaseMutation = useCreatePersonalPurchase();
  const { data: ocrCapabilities } = useOcrCapabilities();
  const ocrCapText = getOcrCapabilityStatusText(ocrCapabilities);
  const ocrFileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<RecordPurchaseModalTab>(initialTab);
  const [ocrMode, setOcrMode] = useState<OcrMode>('auto');

  const [marketplace, setMarketplace] = useState('Amazon');
  const [category, setCategory] = useState('Shopping');
  const [subcategory, setSubcategory] = useState('General Shopping');
  const [amount, setAmount] = useState('');
  const [orderId, setOrderId] = useState('');
  const [itemsNote, setItemsNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('UPI (Google Pay)');
  const [purchasedDate, setPurchasedDate] = useState(
    () => new Date().toISOString().split('T')[0],
  );

  const [rawInvoiceText, setRawInvoiceText] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractSuccessMsg, setExtractSuccessMsg] = useState<string | null>(null);
  const [extractedMeta, setExtractedMeta] = useState<{
    gstin?: string | null;
    gstin_valid?: boolean;
    tax_amount?: number;
    discount_amount?: number;
    subcategory?: string;
    line_items?: ParsedLineItem[];
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const resetForm = () => {
    setMarketplace('Amazon');
    setCategory('Shopping');
    setSubcategory('General Shopping');
    setAmount('');
    setOrderId('');
    setItemsNote('');
    setPaymentMethod('UPI (Google Pay)');
    setPurchasedDate(new Date().toISOString().split('T')[0]);
    setRawInvoiceText('');
    setExtractSuccessMsg(null);
    setExtractedMeta(null);
    setFormError(null);
  };

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        resetForm();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, initialTab, onClose]);

  if (!open) return null;

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const applyParsedInvoice = (
    parsed: Awaited<ReturnType<typeof parseInvoiceTextApi>>,
    sourceLabel: string,
  ) => {
    if (parsed.marketplace && parsed.marketplace !== 'Unknown Merchant') {
      setMarketplace(parsed.marketplace);
    } else if (parsed.marketplace === 'Unknown Merchant') {
      setMarketplace('');
    }
    if (parsed.order_id) setOrderId(parsed.order_id);
    if (parsed.amount) setAmount(parsed.amount.toString());
    if (parsed.items_summary) setItemsNote(parsed.items_summary);
    const resolvedCat =
      parsed.category && CATEGORY_TAXONOMY[parsed.category] ? parsed.category : 'Shopping';
    setCategory(resolvedCat);
    const validSubs = CATEGORY_TAXONOMY[resolvedCat] ?? ['General'];
    const resolvedSub =
      parsed.subcategory && validSubs.includes(parsed.subcategory)
        ? parsed.subcategory
        : validSubs[validSubs.length - 1];
    setSubcategory(resolvedSub);
    if (parsed.payment_method) setPaymentMethod(parsed.payment_method);
    if (parsed.purchased_at) {
      setPurchasedDate(new Date(parsed.purchased_at).toISOString().split('T')[0]);
    }
    setExtractedMeta({
      gstin: parsed.gstin,
      gstin_valid: parsed.gstin_valid,
      tax_amount: parsed.tax_amount,
      discount_amount: parsed.discount_amount,
      subcategory: resolvedSub,
      line_items: parsed.line_items,
    });
    const gstNote = parsed.gstin ? ` · GSTIN ${parsed.gstin}` : '';
    const subNote = ` (${resolvedCat} → ${resolvedSub})`;
    setExtractSuccessMsg(
      `${sourceLabel}: ${parsed.marketplace} · Ref #${parsed.order_id ?? 'N/A'} · ₹${parsed.amount ?? 0}${subNote}${gstNote}`,
    );
    setActiveTab('form');
  };

  const handleAutoExtract = async () => {
    if (!rawInvoiceText.trim()) {
      setFormError('Please paste order confirmation text, receipt, or SMS first.');
      return;
    }
    setIsExtracting(true);
    setFormError(null);
    setExtractSuccessMsg(null);
    try {
      const parsed = await parseInvoiceTextApi(rawInvoiceText);
      applyParsedInvoice(parsed, 'Extracted from text');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to extract invoice text';
      setFormError(`Extraction failed: ${msg}. You can enter details manually.`);
    } finally {
      setIsExtracting(false);
    }
  };

  const handleOcrFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setIsExtracting(true);
    setFormError(null);
    setExtractSuccessMsg(null);
    try {
      const ocrRes = await ocrInvoiceApi(file, {
        lang: ocrMode === 'auto' ? 'auto' : 'hin+eng',
        handwriting: ocrMode === 'handwriting',
      });
      setRawInvoiceText(ocrRes.extracted_text || '');
      applyParsedInvoice(ocrRes, `OCR scanned ${file.name}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to run OCR on file';
      setFormError(`OCR failed: ${msg}. Try pasting receipt text or entering details manually.`);
    } finally {
      setIsExtracting(false);
    }
  };

  const handleSubmitPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsedAmount = parseFloat(amount);
    if (Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setFormError('Please enter a valid purchase amount greater than ₹0.');
      return;
    }
    if (!orderId.trim()) {
      setFormError('Please enter the Marketplace Order ID.');
      return;
    }

    const parsedDate = purchasedDate ? new Date(purchasedDate) : new Date();
    if (Number.isNaN(parsedDate.getTime())) {
      setFormError('Please enter a valid purchase date.');
      return;
    }

    const payload: CreatePurchasePayload = {
      marketplace: marketplace.trim(),
      category: category.trim() || 'Shopping',
      subcategory: subcategory.trim() || undefined,
      amount: parsedAmount,
      currency: 'INR',
      purchased_at: parsedDate.toISOString(),
      order_id: orderId.trim(),
      items_note: itemsNote.trim() || undefined,
      payment_method: paymentMethod.trim() || 'UPI (Google Pay)',
    };

    try {
      await createPurchaseMutation.mutateAsync(payload);
      onSaved?.();
      handleClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not save purchase';
      setFormError(msg);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm overflow-y-auto">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-rule bg-canvas-raised p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-rule pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            <h3 className="text-lg font-bold text-ink">Record Marketplace Purchase</h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-ink-soft hover:bg-canvas-sunk hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex rounded-lg border border-rule bg-canvas-sunk p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveTab('form')}
            className={`flex-1 rounded-md py-1.5 text-center transition-all ${
              activeTab === 'form'
                ? 'bg-canvas-raised text-navy shadow-sm'
                : 'text-ink-soft hover:text-ink'
            }`}
          >
            Manual Form
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ocr')}
            className={`flex-1 rounded-md py-1.5 text-center transition-all flex items-center justify-center gap-1.5 ${
              activeTab === 'ocr'
                ? 'bg-canvas-raised text-navy shadow-sm'
                : 'text-ink-soft hover:text-ink'
            }`}
          >
            <Upload className="h-3.5 w-3.5 text-navy" />
            <span>Upload Bill (OCR)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('paste')}
            className={`flex-1 rounded-md py-1.5 text-center transition-all flex items-center justify-center gap-1.5 ${
              activeTab === 'paste'
                ? 'bg-canvas-raised text-navy shadow-sm'
                : 'text-ink-soft hover:text-ink'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-navy" />
            <span>Paste Text</span>
          </button>
        </div>

        {formError && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
            {formError}
          </div>
        )}

        {extractSuccessMsg && (
          <div className="space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-800">
            <div className="flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>{extractSuccessMsg}</span>
            </div>
            {extractedMeta && (
              <div className="flex flex-wrap gap-1.5 pl-5 text-[11px]">
                {extractedMeta.gstin && (
                  <span className="rounded bg-white px-2 py-0.5 border border-emerald-300 font-mono">
                    GSTIN: {extractedMeta.gstin} (
                    {extractedMeta.gstin_valid ? 'Valid Checksum' : 'Check Format'})
                  </span>
                )}
                {(extractedMeta.tax_amount ?? 0) > 0 && (
                  <span className="rounded bg-white px-2 py-0.5 border border-emerald-300 num">
                    GST/Tax: {formatINRPrecise(extractedMeta.tax_amount ?? 0)}
                  </span>
                )}
                {(extractedMeta.discount_amount ?? 0) > 0 && (
                  <span className="rounded bg-white px-2 py-0.5 border border-emerald-300 num">
                    Discount: {formatINRPrecise(extractedMeta.discount_amount ?? 0)}
                  </span>
                )}
                {extractedMeta.line_items && extractedMeta.line_items.length > 0 && (
                  <span className="rounded bg-white px-2 py-0.5 border border-emerald-300">
                    {extractedMeta.line_items.length} line item(s) parsed
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'ocr' && (
          <div className="space-y-3">
            <div className="rounded-lg border border-rule bg-canvas px-3 py-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-ink">Bill Script / Mode</span>
                {ocrCapText && <span className="text-[10px] text-ink-soft">{ocrCapText}</span>}
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                {OCR_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setOcrMode(opt.id)}
                    className={`rounded-md border px-2 py-1.5 font-semibold transition-colors ${
                      ocrMode === opt.id
                        ? 'border-navy bg-navy text-white'
                        : 'border-rule bg-canvas-raised text-ink-soft hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <input
              ref={ocrFileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/tiff,image/bmp,application/pdf,.pdf"
              onChange={handleOcrFileUpload}
              className="hidden"
            />
            <div className="rounded-xl border-2 border-dashed border-rule bg-canvas p-6 text-center space-y-3">
              <FileText className="mx-auto h-8 w-8 text-navy" />
              <div>
                <p className="text-xs font-bold text-ink">
                  Upload GST Tax Invoice, Hindi Kirana Parchaa, or Marketplace Receipt
                </p>
                <p className="mt-1 text-[11px] text-ink-soft">
                  Supports PDF, PNG, JPEG, WebP, TIFF, BMP (up to 10 MB). Normalizes Devanagari
                  digits (०-९) and extracts store, bill no, GST split, items, and totals.
                </p>
              </div>
              <button
                type="button"
                onClick={() => ocrFileInputRef.current?.click()}
                disabled={isExtracting}
                className="inline-flex items-center gap-2 rounded-lg bg-navy px-4 py-2 text-xs font-semibold text-white hover:bg-navy/90 disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                <span>
                  {isExtracting ? 'Running OCR & GST Extraction...' : 'Select Invoice Image / PDF'}
                </span>
              </button>
            </div>
            <p className="text-[11px] text-ink-faint text-center">
              Zero-persistence OCR: image and extracted text are processed in memory and never
              stored on disk.
            </p>
          </div>
        )}

        {activeTab === 'paste' && (
          <div className="space-y-3">
            <p className="text-xs text-ink-soft">
              Paste raw text copied from your Amazon / Flipkart confirmation email, web order
              details, or Google Pay UPI SMS:
            </p>
            <textarea
              rows={6}
              value={rawInvoiceText}
              onChange={(e) => setRawInvoiceText(e.target.value)}
              placeholder="e.g. Order #404-7123456-7890123&#10;Order Total: ₹1,499.00&#10;Items: boAt Rockerz 450 Bluetooth On Ear Headphones..."
              className="w-full rounded-lg border border-rule bg-canvas p-3 font-mono text-xs text-ink focus:border-navy focus:outline-none"
            />
            <button
              type="button"
              onClick={handleAutoExtract}
              disabled={isExtracting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-navy px-4 py-2 text-xs font-semibold text-white hover:bg-navy/90 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              <span>{isExtracting ? 'Extracting In-Memory...' : 'Auto-Extract Details & Review'}</span>
            </button>
            <p className="text-[11px] text-ink-faint text-center">
              Zero-persistence: parsed strictly in memory; no raw text saved to disk.
            </p>
          </div>
        )}

        {activeTab === 'form' && (
          <form onSubmit={handleSubmitPurchase} className="space-y-3 text-xs">
            <div className="space-y-1.5">
              <label className="font-semibold text-ink block">Merchant / Marketplace</label>
              <div className="flex flex-wrap gap-1.5">
                {MARKETPLACES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMarketplace(m)}
                    className={`rounded-md px-2.5 py-1 font-medium transition-all ${
                      marketplace === m
                        ? 'bg-navy text-white'
                        : 'bg-canvas-sunk text-ink-soft hover:bg-canvas border border-rule'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <input
                type="text"
                required
                value={marketplace}
                onChange={(e) => setMarketplace(e.target.value)}
                placeholder="Or type store / merchant name (e.g. Sharma Kirana & General Store)"
                className="w-full rounded-lg border border-rule bg-canvas px-3 py-1.5 text-ink focus:border-navy focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-ink block mb-1">Cost Incurred (₹)</label>
                <div className="relative">
                  <span className="absolute left-3 top-2 text-ink-soft font-bold">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="1499.00"
                    className="w-full rounded-lg border border-rule bg-canvas pl-7 pr-3 py-1.5 font-bold text-ink focus:border-navy focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="font-semibold text-ink block mb-1">Purchase Date</label>
                <input
                  type="date"
                  required
                  value={purchasedDate}
                  onChange={(e) => setPurchasedDate(e.target.value)}
                  className="w-full rounded-lg border border-rule bg-canvas px-3 py-1.5 text-ink focus:border-navy focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="font-semibold text-ink block mb-1 flex items-center justify-between">
                <span>Marketplace Order ID</span>
                <span className="text-[10px] text-emerald-700 font-normal flex items-center gap-1">
                  <Lock className="h-3 w-3" /> AES-128 Encrypted at Rest
                </span>
              </label>
              <input
                type="text"
                required
                value={orderId}
                onChange={(e) => setOrderId(e.target.value)}
                placeholder="e.g. 404-7123456-7890123"
                className="w-full rounded-lg border border-rule bg-canvas px-3 py-1.5 font-mono text-ink focus:border-navy focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-semibold text-ink block mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    setCategory(nextCat);
                    const subs = CATEGORY_TAXONOMY[nextCat] ?? ['General'];
                    setSubcategory(subs[subs.length - 1]);
                  }}
                  className="w-full rounded-lg border border-rule bg-canvas px-2.5 py-1.5 text-ink focus:border-navy focus:outline-none"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-semibold text-ink block mb-1">Subcategory</label>
                <select
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                  className="w-full rounded-lg border border-rule bg-canvas px-2.5 py-1.5 text-ink focus:border-navy focus:outline-none"
                >
                  {(CATEGORY_TAXONOMY[category] ?? ['General']).map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-semibold text-ink block mb-1">Payment Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full rounded-lg border border-rule bg-canvas px-2.5 py-1.5 text-ink focus:border-navy focus:outline-none"
                >
                  {PAYMENT_METHODS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="font-semibold text-ink block mb-1 flex items-center justify-between">
                <span>Items Note / Purchased Goods</span>
                <span className="text-[10px] text-emerald-700 font-normal flex items-center gap-1">
                  <Lock className="h-3 w-3" /> Encrypted
                </span>
              </label>
              <input
                type="text"
                value={itemsNote}
                onChange={(e) => setItemsNote(e.target.value)}
                placeholder="e.g. boAt Rockerz 450 Bluetooth On Ear Headphones (Luscious Black)"
                className="w-full rounded-lg border border-rule bg-canvas px-3 py-1.5 text-ink focus:border-navy focus:outline-none"
              />
            </div>

            {Number(amount) > 0 && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between font-bold text-emerald-950">
                  <span className="flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                    Live Transaction Cost Preview ({marketplace})
                  </span>
                  <span className="num">{formatINRPrecise(Number(amount))}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] text-emerald-900">
                  <div>
                    Today&apos;s Spend Impact:{' '}
                    <strong className="num">
                      {formatINR(todayCost)} ➔ {formatINR(todayCost + Number(amount))}
                    </strong>
                  </div>
                  <div>
                    UPI MDR Fee: <strong className="num">₹0.00 (Zero-Fee NPCI)</strong>
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-rule">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg border border-rule px-4 py-2 text-xs font-semibold text-ink-soft hover:bg-canvas-sunk"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={createPurchaseMutation.isPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-navy px-4 py-2 text-xs font-semibold text-white hover:bg-navy/90 disabled:opacity-50"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>
                  {createPurchaseMutation.isPending
                    ? 'Encrypting & Saving...'
                    : 'Save & Encrypt Purchase'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
