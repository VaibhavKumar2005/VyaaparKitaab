import { useState } from 'react';
import { ChevronDown, ChevronUp, Shield, Smartphone, XCircle } from 'lucide-react';
import { SUPPORTED_BANKS } from './AccountAggregatorModal';

interface OptionalAccountAggregatorBarProps {
  isConnected: boolean;
  isAaSandbox: boolean;
  activeFipId?: string | null;
  activeMaskedAcc?: string | null;
  revoking: boolean;
  onOpenModal: (bankId?: string) => void;
  onRevoke: () => void;
}

export function OptionalAccountAggregatorBar({
  isConnected,
  isAaSandbox,
  activeFipId,
  activeMaskedAcc,
  revoking,
  onOpenModal,
  onRevoke,
}: OptionalAccountAggregatorBarProps) {
  const [expanded, setExpanded] = useState<boolean>(Boolean(isConnected && activeFipId));

  return (
    <div className="rounded-xl border border-rule bg-canvas-sunk/70 px-4 py-3 space-y-3">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full flex flex-wrap items-center justify-between gap-2 text-left"
      >
        <div className="flex items-center gap-2 flex-wrap">
          <Shield className="h-4 w-4 text-navy shrink-0" />
          <span className="text-xs font-bold text-ink">
            Optional / Enterprise: RBI Account Aggregator (Setu FIU)
          </span>
          <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-900">
            {isAaSandbox ? 'AA Sandbox (FIU License Required for Live)' : 'Setu FIU Configured'}
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-navy">
          {expanded ? 'Hide AA Options' : 'Configure AA'}
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </span>
      </button>

      {expanded && (
        <div className="space-y-3 border-t border-rule pt-3">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-soft">
            <p className="max-w-2xl">
              Live RBI Account Aggregator streaming requires an approved NBFC-AA FIU license (configured via{' '}
              <code className="font-mono text-ink">BANK_DATA_PROVIDER=setu_aa</code>). For immediate real bank
              data without FIU onboarding, use <strong>Auto-Sync GPay / Paytm SMS</strong> or{' '}
              <strong>Upload Statement (PDF / CSV)</strong> above.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenModal()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-navy bg-canvas px-3 py-1.5 text-xs font-bold text-navy hover:bg-navy-tint"
              >
                <Smartphone className="h-3.5 w-3.5" />
                {isConnected && activeFipId ? 'Switch AA Bank' : 'Connect Banking App (AA)'}
              </button>
              {isConnected && activeFipId && (
                <button
                  type="button"
                  onClick={onRevoke}
                  disabled={revoking}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {SUPPORTED_BANKS.map((bank) => {
              const isActive = activeFipId === bank.id;
              return (
                <button
                  key={bank.id}
                  type="button"
                  onClick={() => onOpenModal(bank.id)}
                  className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all border ${
                    isActive
                      ? 'bg-navy text-white border-navy shadow-sm'
                      : 'bg-canvas text-ink hover:bg-canvas-raised border-rule'
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${isActive ? 'bg-emerald-400' : 'bg-ink-faint'}`} />
                  <span>{bank.name}</span>
                  {isActive && activeMaskedAcc && (
                    <span className="rounded-full bg-white/20 px-1.5 text-[10px] font-mono">
                      {activeMaskedAcc}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
