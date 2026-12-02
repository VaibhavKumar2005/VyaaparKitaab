import { useState } from 'react';
import { Building2, ShieldCheck } from 'lucide-react';
import { API_BASE } from '../../lib/api';

export const SUPPORTED_BANKS = [
  { id: 'sbi_yono', name: 'SBI YONO', fullName: 'State Bank of India (YONO)', color: 'bg-blue-600' },
  { id: 'hdfc_bank', name: 'HDFC Bank', fullName: 'HDFC Bank MobileBanking', color: 'bg-navy' },
  { id: 'icici_imobile', name: 'ICICI iMobile', fullName: 'ICICI Bank iMobile Pay', color: 'bg-amber-600' },
  { id: 'axis_bank', name: 'Axis Mobile', fullName: 'Axis Mobile Banking', color: 'bg-rose-700' },
  { id: 'phonepe_aa', name: 'PhonePe AA', fullName: 'PhonePe Account Aggregator', color: 'bg-purple-600' },
] as const;

interface AccountAggregatorModalProps {
  open: boolean;
  selectedBankId: string;
  isAaSandbox: boolean;
  onSelectBank: (bankId: string) => void;
  onClose: () => void;
  onConnectBank: (fipId: string, phoneInput: string, vuaInput?: string) => void;
}

export function AccountAggregatorModal({
  open,
  selectedBankId,
  isAaSandbox,
  onSelectBank,
  onClose,
  onConnectBank,
}: AccountAggregatorModalProps) {
  const [aaPhone, setAaPhone] = useState('');
  const [aaHandle, setAaHandle] = useState<'@onemoney' | '@finvu' | '@anumati' | 'custom'>('@onemoney');
  const [aaCustomVua, setAaCustomVua] = useState('');
  const [aaEmail, setAaEmail] = useState('');
  const [aaOtpSent, setAaOtpSent] = useState(false);
  const [aaOtpCode, setAaOtpCode] = useState('');
  const [aaOtpHint, setAaOtpHint] = useState('');
  const [aaError, setAaError] = useState<string | null>(null);

  if (!open) return null;

  const handleClose = () => {
    setAaOtpSent(false);
    setAaError(null);
    onClose();
  };

  const handleSendConsentOtp = async () => {
    setAaError(null);
    setAaOtpCode('');
    const boundTarget = aaEmail.trim() || aaPhone.trim();
    if (!boundTarget || (!boundTarget.includes('@') && boundTarget.replace(/\D/g, '').length < 10)) {
      setAaError('Enter your 10-digit bank-linked mobile number (or email for verification)');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/v1/auth/otp/send`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: boundTarget, purpose: 'AA_CONSENT' }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: 'Failed to send OTP' }));
        throw new Error(err.detail || 'Failed to send OTP');
      }
      const data = await res.json();
      if (data.channel === 'email') {
        setAaOtpHint(`OTP sent to ${boundTarget} via Gmail SMTP`);
      } else if (data.dev_otp) {
        setAaOtpHint(`OTP generated (Sandbox): ${data.dev_otp}`);
      } else {
        setAaOtpHint('Enter 6-digit OTP');
      }
      setAaOtpSent(true);
    } catch (err) {
      setAaError(err instanceof Error ? err.message : 'Failed to send OTP');
    }
  };

  const handleVerifyAndConnect = async () => {
    setAaError(null);
    if (!aaOtpCode || aaOtpCode.length < 6) {
      setAaError('Please enter the 6-digit OTP');
      return;
    }
    const boundTarget = aaEmail.trim() || aaPhone.trim();
    try {
      const verifyRes = await fetch(`${API_BASE}/api/v1/auth/otp/verify`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: boundTarget,
          otp: aaOtpCode.trim(),
          purpose: 'AA_CONSENT',
        }),
      });
      if (!verifyRes.ok) {
        const err = await verifyRes.json().catch(() => ({ detail: 'Invalid or expired OTP' }));
        throw new Error(err.detail || 'Invalid or expired OTP');
      }
      const cleanPhone = aaPhone.trim().replace(/\D/g, '');
      const resolvedVua =
        aaHandle === 'custom'
          ? aaCustomVua.trim() || undefined
          : cleanPhone
            ? `${cleanPhone}${aaHandle}`
            : undefined;
      onConnectBank(selectedBankId, cleanPhone || aaEmail.trim(), resolvedVua);
      setAaOtpSent(false);
      setAaOtpCode('');
    } catch (err) {
      setAaError(err instanceof Error ? err.message : 'OTP verification failed');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-rule bg-canvas-raised p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between border-b border-rule pb-3">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-emerald-600" />
            <div>
              <h3 className="text-base font-bold text-ink">Optional RBI Account Aggregator</h3>
              {isAaSandbox && (
                <span className="text-[10px] font-bold text-amber-800 bg-amber-100 rounded px-1.5 py-0.5">
                  Sandbox / Enterprise FIU Mode
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="text-ink-soft hover:text-ink text-sm font-bold"
            aria-label="Close AA modal"
          >
            ✕
          </button>
        </div>

        <p className="text-xs text-ink-soft leading-relaxed">
          Select an FIP bank and verify consent via 6-digit OTP.{' '}
          <strong>VyaparKitaab never asks for or stores bank passwords or account numbers.</strong>{' '}
          For live data without an RBI FIU license, use Bank SMS Scrubber or PDF/CSV Upload.
        </p>

        <div className="grid grid-cols-2 gap-2">
          {SUPPORTED_BANKS.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onSelectBank(b.id)}
              className={`flex items-center gap-2 rounded-lg border p-2.5 text-xs font-semibold transition-all ${
                selectedBankId === b.id
                  ? 'border-navy bg-navy-tint text-navy'
                  : 'border-rule bg-canvas text-ink hover:bg-canvas-sunk'
              }`}
            >
              <span className={`h-2.5 w-2.5 rounded-full ${b.color}`} />
              <span className="truncate font-bold">{b.name}</span>
            </button>
          ))}
        </div>

        <div className="space-y-2.5 pt-1">
          <div>
            <label className="text-xs font-semibold text-ink">Linked Mobile Number (+91)</label>
            <input
              type="tel"
              maxLength={10}
              value={aaPhone}
              onChange={(e) => setAaPhone(e.target.value)}
              placeholder="10-digit mobile number"
              className="mt-1 w-full rounded border border-rule bg-canvas px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-ink">Account Aggregator (AA) Handle</label>
            <select
              value={aaHandle}
              onChange={(e) => setAaHandle(e.target.value as '@onemoney' | '@finvu' | '@anumati' | 'custom')}
              className="mt-1 w-full rounded border border-rule bg-canvas px-3 py-2 text-xs"
            >
              <option value="@onemoney">@onemoney (OneMoney / Setu Sandbox)</option>
              <option value="@finvu">@finvu (Finvu AA)</option>
              <option value="@anumati">@anumati (Perfios Anumati)</option>
              <option value="custom">Custom AA VUA Handle</option>
            </select>
            {aaHandle === 'custom' && (
              <input
                type="text"
                value={aaCustomVua}
                onChange={(e) => setAaCustomVua(e.target.value)}
                placeholder="yourname@upi"
                className="mt-1.5 w-full rounded border border-rule bg-canvas px-3 py-2 text-xs font-mono"
              />
            )}
          </div>
          <div>
            <label className="text-xs font-semibold text-ink">Email for OTP Verification (Optional)</label>
            <input
              type="email"
              value={aaEmail}
              onChange={(e) => setAaEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1 w-full rounded border border-rule bg-canvas px-3 py-2 text-xs"
            />
          </div>

          {!aaOtpSent ? (
            <button
              type="button"
              onClick={handleSendConsentOtp}
              className="w-full rounded-lg bg-navy px-4 py-2.5 text-xs font-bold text-white hover:bg-navy-dark"
            >
              Send Consent Verification OTP
            </button>
          ) : (
            <div className="space-y-2 rounded-lg border border-navy/30 bg-navy-tint p-3">
              <div className="text-[11px] font-semibold text-navy">{aaOtpHint}</div>
              <input
                type="text"
                maxLength={6}
                value={aaOtpCode}
                onChange={(e) => setAaOtpCode(e.target.value)}
                placeholder="Enter 6-digit OTP"
                className="num w-full rounded border border-rule bg-canvas-raised px-3 py-2 text-center text-base font-bold tracking-widest"
              />
              <button
                type="button"
                onClick={handleVerifyAndConnect}
                className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                Verify OTP &amp; Authorize Read-Only Consent
              </button>
            </div>
          )}

          {aaError && <p className="rounded bg-due-tint p-2 text-xs text-due">{aaError}</p>}
        </div>

        <div className="rounded-lg bg-emerald-50/70 p-2.5 border border-emerald-200 text-[11px] text-emerald-900 flex items-start gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
          <span>
            Supports RBI NBFC-AA (Setu FIU v2) when enterprise FIU credentials are configured via{' '}
            <code className="font-mono">BANK_DATA_PROVIDER=setu_aa</code>.
          </span>
        </div>
      </div>
    </div>
  );
}
