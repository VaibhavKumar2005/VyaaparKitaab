import { useState } from 'react';
import { Plus, UserPlus, PackagePlus, X } from 'lucide-react';
import {
  type Customer,
  type Product,
  useCreateCustomer,
  useCreateProduct,
} from '../hooks/useBusinessData';

interface QuickAddCustomerProps {
  businessId?: string;
  disabled?: boolean;
  onCreated: (customer: Customer) => void;
}

export function QuickAddCustomerBox({ businessId, disabled, onCreated }: QuickAddCustomerProps) {
  const createCustomer = useCreateCustomer();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  if (disabled || !businessId) return null;

  const handleSave = async () => {
    setErrMsg(null);
    if (!name.trim()) {
      setErrMsg('Customer name is required.');
      return;
    }
    try {
      const created = await createCustomer.mutateAsync({
        business_id: businessId,
        name: name.trim(),
        phone: phone.trim() || null,
        email: email.trim() || null,
      });
      setName('');
      setPhone('');
      setEmail('');
      setOpen(false);
      onCreated(created);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save customer');
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setErrMsg(null);
          setOpen(true);
        }}
        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-navy hover:underline"
      >
        <UserPlus className="h-3 w-3" /> Quick-add new customer
      </button>
    );
  }

  return (
    <div className="mt-2 rounded-md border border-navy/25 bg-navy-tint/40 p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold text-navy flex items-center gap-1">
          <UserPlus className="h-3.5 w-3.5" /> New Customer (Inline)
        </span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-ink-soft hover:text-ink"
          aria-label="Close inline customer form"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Customer full name"
          className="rounded border border-rule bg-canvas px-2.5 py-1.5 text-xs outline-none focus:border-navy"
        />
        <input
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="10-digit mobile (optional)"
          className="rounded border border-rule bg-canvas px-2.5 py-1.5 text-xs outline-none focus:border-navy"
        />
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="customer@example.com (optional)"
          className="rounded border border-rule bg-canvas px-2.5 py-1.5 text-xs outline-none focus:border-navy"
        />
      </div>
      {errMsg && <p className="text-[11px] text-due">{errMsg}</p>}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded border border-rule bg-canvas px-2.5 py-1 text-[11px] font-semibold text-ink-soft hover:bg-canvas-sunk"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={createCustomer.isPending}
          className="inline-flex items-center gap-1 rounded bg-navy px-3 py-1 text-[11px] font-semibold text-white hover:bg-navy-dark disabled:opacity-50"
        >
          <Plus className="h-3 w-3" />
          {createCustomer.isPending ? 'Saving…' : 'Save & Select Customer'}
        </button>
      </div>
    </div>
  );
}

interface QuickAddProductProps {
  businessId?: string;
  disabled?: boolean;
  open: boolean;
  onToggleOpen: (next: boolean) => void;
  onCreated: (product: Product) => void;
}

export function QuickAddProductBox({
  businessId,
  disabled,
  open,
  onToggleOpen,
  onCreated,
}: QuickAddProductProps) {
  const createProduct = useCreateProduct();
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [unit, setUnit] = useState('Pcs');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('25');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  if (disabled || !businessId || !open) return null;

  const handleSave = async () => {
    setErrMsg(null);
    const numPrice = Number(price);
    if (!name.trim() || !Number.isFinite(numPrice) || numPrice <= 0) {
      setErrMsg('Enter a product name and positive selling price.');
      return;
    }
    try {
      const created = await createProduct.mutateAsync({
        business_id: businessId,
        name: name.trim(),
        sku: sku.trim() || null,
        unit: unit.trim() || 'Pcs',
        selling_price: numPrice,
        cost_price: null,
        stock_qty: Number(stock) || 0,
      });
      setName('');
      setSku('');
      setUnit('Pcs');
      setPrice('');
      setStock('25');
      onToggleOpen(false);
      onCreated(created);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save product');
    }
  };

  return (
    <div className="rounded-md border border-navy/25 bg-navy-tint/40 p-3.5 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-navy flex items-center gap-1.5">
          <PackagePlus className="h-3.5 w-3.5" /> Quick-Add Product to Catalog
        </span>
        <button
          type="button"
          onClick={() => onToggleOpen(false)}
          className="text-ink-soft hover:text-ink"
          aria-label="Close inline product form"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-5">
        <div className="sm:col-span-2">
          <label className="text-[11px] font-semibold text-ink-soft">Product Name *</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Basmati Rice 5kg"
            className="mt-1 w-full rounded border border-rule bg-canvas px-2.5 py-1.5 text-xs outline-none focus:border-navy"
          />
        </div>
        <div>
          <label className="text-[11px] font-semibold text-ink-soft">Selling Price (₹) *</label>
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="0.00"
            className="num mt-1 w-full rounded border border-rule bg-canvas px-2.5 py-1.5 text-xs outline-none focus:border-navy"
          />
        </div>
        <div>
          <label className="text-[11px] font-semibold text-ink-soft">Stock Qty</label>
          <input
            type="number"
            min="0"
            value={stock}
            onChange={(e) => setStock(e.target.value)}
            className="num mt-1 w-full rounded border border-rule bg-canvas px-2.5 py-1.5 text-xs outline-none focus:border-navy"
          />
        </div>
        <div>
          <label className="text-[11px] font-semibold text-ink-soft">Unit / SKU</label>
          <div className="mt-1 flex gap-1.5">
            <input
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="Pcs"
              className="w-16 rounded border border-rule bg-canvas px-2 py-1.5 text-xs outline-none focus:border-navy"
            />
            <input
              type="text"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="SKU"
              className="w-full rounded border border-rule bg-canvas px-2 py-1.5 text-xs outline-none focus:border-navy"
            />
          </div>
        </div>
      </div>
      {errMsg && <p className="text-xs text-due">{errMsg}</p>}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => onToggleOpen(false)}
          className="rounded border border-rule bg-canvas px-3 py-1 text-xs font-semibold text-ink-soft hover:bg-canvas-sunk"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={createProduct.isPending}
          className="inline-flex items-center gap-1 rounded bg-navy px-3.5 py-1 text-xs font-semibold text-white hover:bg-navy-dark disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          {createProduct.isPending ? 'Saving…' : 'Save & Add to Bill'}
        </button>
      </div>
    </div>
  );
}
