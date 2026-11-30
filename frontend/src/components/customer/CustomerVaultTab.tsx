import {
  Lock,
  Plus,
  Receipt,
  ScanLine,
  ShoppingBag,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { PersonalPurchase } from '../../hooks/usePurchases';
import { formatDate, formatINRPrecise } from '../../lib/format';

interface CustomerVaultTabProps {
  purchases: PersonalPurchase[];
  isDeleting: boolean;
  onOpenModal: (tab: 'form' | 'ocr' | 'paste') => void;
  onDeletePurchase: (purchaseId: string) => void;
}

export function CustomerVaultTab({
  purchases,
  isDeleting,
  onOpenModal,
  onDeletePurchase,
}: CustomerVaultTabProps) {
  return (
    <div className="space-y-6">
      {/* Quick Capture Action Bar */}
      <section className="rounded-xl border border-rule bg-canvas-raised p-5 shadow-sm space-y-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-ink">Add to Encrypted Receipt Vault</h2>
            <p className="text-xs text-ink-soft">
              Capture bills via in-memory OCR, paste order confirmation text, or enter purchases
              manually.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 self-start sm:self-auto rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
            <Lock className="h-3 w-3" /> AES-128 Fernet + Blind HMAC
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => onOpenModal('ocr')}
            className="flex items-center gap-2.5 rounded-lg border border-navy/30 bg-navy-tint/40 px-4 py-3 text-left hover:bg-navy-tint/70 transition-colors"
          >
            <ScanLine className="h-5 w-5 text-navy shrink-0" />
            <div>
              <p className="text-xs font-bold text-ink">Scan Receipt / PDF (OCR)</p>
              <p className="text-[11px] text-ink-soft">GST invoices &amp; Hindi kirana bills</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenModal('paste')}
            className="flex items-center gap-2.5 rounded-lg border border-rule bg-canvas px-4 py-3 text-left hover:border-navy transition-colors"
          >
            <Sparkles className="h-5 w-5 text-navy shrink-0" />
            <div>
              <p className="text-xs font-bold text-ink">Paste Order Text / SMS</p>
              <p className="text-[11px] text-ink-soft">Auto-extract merchant, ID &amp; total</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenModal('form')}
            className="flex items-center gap-2.5 rounded-lg border border-rule bg-canvas px-4 py-3 text-left hover:border-navy transition-colors"
          >
            <Plus className="h-5 w-5 text-navy shrink-0" />
            <div>
              <p className="text-xs font-bold text-ink">Record Purchase Manually</p>
              <p className="text-[11px] text-ink-soft">Enter marketplace, category &amp; amount</p>
            </div>
          </button>
        </div>
      </section>

      {/* Encrypted Purchases Ledger Table */}
      <section className="rounded-xl border border-rule bg-canvas-raised p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-navy" />
            <h2 className="text-base font-semibold text-ink">
              Encrypted Personal Purchases Ledger
            </h2>
          </div>
          <span className="text-xs text-ink-faint">
            {purchases.length} {purchases.length === 1 ? 'record' : 'records'} · Decrypted securely
            in-session
          </span>
        </div>

        {purchases.length === 0 ? (
          <div className="py-12 px-4 text-center rounded-lg border border-dashed border-rule">
            <ShoppingBag className="mx-auto h-8 w-8 text-ink-faint" />
            <p className="mt-2 text-sm font-semibold text-ink">No purchases recorded yet</p>
            <p className="text-xs text-ink-soft mt-1">
              Scan a receipt or record your Amazon, Flipkart, Blinkit, or local shop orders to start
              your private ledger.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => onOpenModal('ocr')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-navy px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy/90"
              >
                <ScanLine className="h-3.5 w-3.5" /> Scan Receipt (OCR)
              </button>
              <button
                type="button"
                onClick={() => onOpenModal('form')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-canvas px-3.5 py-2 text-xs font-semibold text-ink hover:bg-canvas-sunk"
              >
                <Plus className="h-3.5 w-3.5" /> Record Manually
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-rule">
            <table className="min-w-full divide-y divide-rule text-sm">
              <thead className="bg-canvas-sunk text-xs font-semibold uppercase tracking-wider text-ink-soft">
                <tr>
                  <th scope="col" className="px-4 py-3 text-left whitespace-nowrap">
                    Date
                  </th>
                  <th scope="col" className="px-4 py-3 text-left whitespace-nowrap">
                    Marketplace
                  </th>
                  <th scope="col" className="px-4 py-3 text-left whitespace-nowrap">
                    Item Details
                  </th>
                  <th scope="col" className="px-4 py-3 text-left whitespace-nowrap">
                    Order ID
                  </th>
                  <th scope="col" className="px-4 py-3 text-left whitespace-nowrap">
                    Payment
                  </th>
                  <th scope="col" className="px-4 py-3 text-right whitespace-nowrap">
                    Cost Incurred
                  </th>
                  <th scope="col" className="px-4 py-3 text-center whitespace-nowrap">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule bg-canvas-raised">
                {purchases.map((purchase) => (
                  <tr key={purchase.id} className="hover:bg-canvas transition-colors">
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-ink-soft">
                      {formatDate(purchase.purchased_at)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className="inline-flex items-center gap-1 rounded-md bg-canvas-sunk px-2 py-0.5 text-xs font-bold text-ink border border-rule">
                        {purchase.marketplace}
                      </span>
                    </td>
                    <td className="px-4 py-3 max-w-xs truncate text-xs text-ink">
                      <div className="flex items-center gap-1">
                        <span title="Decrypted from AES-128 ciphertext">
                          <Lock className="h-3 w-3 shrink-0 text-emerald-600" />
                        </span>
                        <span className="truncate">{purchase.items_note || 'General Purchase'}</span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs font-mono text-ink-soft">
                      {purchase.order_id}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-ink-soft">
                      {purchase.payment_method || 'UPI (Google Pay)'}
                    </td>
                    <td className="num whitespace-nowrap px-4 py-3 text-right text-xs font-bold text-ink">
                      {formatINRPrecise(purchase.amount)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-center">
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => onDeletePurchase(purchase.id)}
                        className="rounded p-1 text-ink-faint hover:bg-red-50 hover:text-red-600 transition-colors disabled:opacity-50"
                        title="Delete purchase"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
