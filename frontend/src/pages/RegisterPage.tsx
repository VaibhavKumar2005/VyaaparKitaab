import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ShieldCheck, Store, Smartphone, Building2, Landmark } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { registerSchema, RegisterValues } from '../schemas/auth';
import { apiFetch } from '../lib/api';

const inputClass =
  'mt-1.5 w-full rounded-md border border-rule bg-canvas-raised px-3.5 py-2.5 text-sm outline-none focus:border-navy';

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const GSTIN_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const BANK_ACC_RE = /^[0-9]{9,18}$/;

function isValidGstinChecksum(gstin: string): boolean {
  if (!GSTIN_RE.test(gstin)) return false;
  const stateNum = Number(gstin.slice(0, 2));
  if (!((stateNum >= 1 && stateNum <= 38) || stateNum === 97)) return false;
  let total = 0;
  for (let i = 0; i < 14; i += 1) {
    const code = GSTIN_CHARSET.indexOf(gstin[i]) * (i % 2 === 1 ? 2 : 1);
    total += Math.floor(code / 36) + (code % 36);
  }
  const checkIdx = (36 - (total % 36)) % 36;
  return gstin[14] === GSTIN_CHARSET[checkIdx];
}

export function RegisterPage() {
  const { register: registerAccount } = useAuth();
  const navigate = useNavigate();

  const [role, setRole] = useState<'STORE_OWNER' | 'CUSTOMER'>('STORE_OWNER');
  const [businessName, setBusinessName] = useState('');
  const [businessAddress, setBusinessAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [upiVpa, setUpiVpa] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [ifsc, setIfsc] = useState('');

  const cleanGstin = gstin.trim().toUpperCase();
  const cleanIfsc = ifsc.trim().toUpperCase();
  const cleanBankAcc = bankAccount.trim().replace(/\s+/g, '');
  const gstinValid = cleanGstin.length > 0 && isValidGstinChecksum(cleanGstin);
  const ifscValid = cleanIfsc.length > 0 && IFSC_RE.test(cleanIfsc);
  const bankValid = cleanBankAcc.length > 0 && BANK_ACC_RE.test(cleanBankAcc);
  const extractedPan = gstinValid ? cleanGstin.slice(2, 12) : null;

  const {
    register: field,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { email: '', password: '', full_name: '', phone: '' },
  });

  const onSubmit = async (values: RegisterValues) => {
    if (role === 'STORE_OWNER') {
      if (cleanGstin && !gstinValid) {
        setError('root', { message: 'Enter a valid 15-character GSTIN with a valid check digit (e.g. 27AAPFU0939F1ZV) or leave it blank.' });
        return;
      }
      if ((cleanBankAcc || cleanIfsc) && (!bankValid || !ifscValid)) {
        setError('root', { message: 'Provide both a valid 9-18 digit bank account number and an 11-character IFSC code.' });
        return;
      }
    }
    try {
      await registerAccount({
        ...values,
        role,
        business_name: role === 'STORE_OWNER' ? businessName : undefined,
        gstin: role === 'STORE_OWNER' && cleanGstin ? cleanGstin : undefined,
        address: role === 'STORE_OWNER' ? businessAddress : undefined,
        upi_vpa: role === 'STORE_OWNER' ? upiVpa.trim() || undefined : undefined,
      });
      if (role === 'STORE_OWNER' && gstinValid && bankValid && ifscValid) {
        try {
          await apiFetch('/auth/business/verify-kyc', {
            method: 'POST',
            body: JSON.stringify({
              gstin: cleanGstin,
              bank_account: cleanBankAcc,
              ifsc: cleanIfsc,
            }),
          });
        } catch {
          // Account creation succeeded; merchant can re-verify KYC inside store settings if needed.
        }
      }
      navigate(role === 'CUSTOMER' ? '/portal/bills' : '/app/dashboard');
    } catch (err) {
      setError('root', { message: err instanceof Error ? err.message : 'Unable to register' });
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 py-10">
      <div className="text-center">
        <Link to="/" className="font-display text-2xl font-bold text-navy">
          VyaparKitaab
        </Link>
        <h1 className="mt-4 font-display text-3xl font-bold">Create account & KYC</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Onboard your GST-compliant MSME store or create a customer passbook account.
        </p>
      </div>

      {/* Role Switcher */}
      <div className="mt-6 flex rounded-lg border border-rule bg-canvas-sunk p-1 text-xs font-semibold">
        <button
          type="button"
          onClick={() => setRole('STORE_OWNER')}
          className={`flex flex-1 items-center justify-center gap-2 rounded-md py-2.5 transition-colors ${
            role === 'STORE_OWNER'
              ? 'bg-canvas-raised text-navy shadow-sm border border-rule'
              : 'text-ink-soft hover:text-ink'
          }`}
        >
          <Store className="h-4 w-4" />
          <span>Merchant Store Owner (GST KYC)</span>
        </button>
        <button
          type="button"
          onClick={() => setRole('CUSTOMER')}
          className={`flex flex-1 items-center justify-center gap-2 rounded-md py-2.5 transition-colors ${
            role === 'CUSTOMER'
              ? 'bg-canvas-raised text-navy shadow-sm border border-rule'
              : 'text-ink-soft hover:text-ink'
          }`}
        >
          <Smartphone className="h-4 w-4" />
          <span>Retail Customer (Passbook)</span>
        </button>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-5" noValidate>
        {/* Step 1: Personal Credentials */}
        <div className="rounded-lg border border-rule bg-canvas-raised p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-rule pb-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-navy">
              1. Account Credentials
            </span>
            <span className="text-[11px] text-ink-faint">Role: {role}</span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="full_name" className="text-xs font-semibold">
                Full Name
              </label>
              <input
                {...field('full_name')}
                id="full_name"
                placeholder="Your full name"
                autoComplete="name"
                className={inputClass}
              />
              {errors.full_name ? <p className="mt-1 text-xs text-due">{errors.full_name.message}</p> : null}
            </div>
            <div>
              <label htmlFor="phone" className="text-xs font-semibold">
                Mobile Number (+91)
              </label>
              <input
                {...field('phone')}
                id="phone"
                type="tel"
                placeholder="10-digit mobile number"
                autoComplete="tel"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="email" className="text-xs font-semibold">
                Email Address
              </label>
              <input
                {...field('email')}
                id="email"
                type="email"
                placeholder="you@example.com"
                autoComplete="email"
                className={inputClass}
              />
              {errors.email ? <p className="mt-1 text-xs text-due">{errors.email.message}</p> : null}
            </div>
            <div>
              <label htmlFor="password" className="text-xs font-semibold">
                Password (min 8 chars)
              </label>
              <input
                {...field('password')}
                id="password"
                type="password"
                placeholder="••••••••"
                autoComplete="new-password"
                className={inputClass}
              />
              {errors.password ? <p className="mt-1 text-xs text-due">{errors.password.message}</p> : null}
            </div>
          </div>
        </div>

        {/* Step 2: Merchant KYC Application Scheme */}
        {role === 'STORE_OWNER' ? (
          <div className="rounded-lg border border-rule bg-canvas-raised p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-rule pb-2.5">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-navy">
                <ShieldCheck className="h-4 w-4 text-positive" />
                2. Merchant KYC & Settlement Scheme
              </span>
              <span className="rounded bg-positive-tint px-2 py-0.5 text-[10px] font-bold text-positive">
                GSTIN Checksum + RBI IFSC
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold flex items-center gap-1">
                  <Building2 className="h-3.5 w-3.5 text-ink-soft" />
                  Shop / Trade Name
                </label>
                <input
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Your registered store or trade name"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="text-xs font-semibold">15-Digit GSTIN</label>
                <input
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  maxLength={15}
                  placeholder="15-character GSTIN"
                  className={`${inputClass} font-mono uppercase`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold">Registered Shop Address</label>
                <input
                  value={businessAddress}
                  onChange={(e) => setBusinessAddress(e.target.value)}
                  placeholder="Shop address, city, and state"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="text-xs font-semibold">Store UPI ID (For Invoice QR)</label>
                <input
                  value={upiVpa}
                  onChange={(e) => setUpiVpa(e.target.value)}
                  placeholder="yourname@upi (optional)"
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold flex items-center gap-1">
                  <Landmark className="h-3.5 w-3.5 text-ink-soft" />
                  Settlement Bank A/C No.
                </label>
                <input
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value)}
                  placeholder="Bank account number"
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className="text-xs font-semibold">Bank IFSC Code</label>
                <input
                  value={ifsc}
                  onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                  maxLength={11}
                  placeholder="11-character IFSC code"
                  className={`${inputClass} font-mono uppercase`}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] text-ink-faint">
                GSTIN State Code, 10-char PAN &amp; IMPS settlement are validated live and verified automatically on signup.
              </p>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                {cleanGstin && (
                  <span
                    className={`rounded px-2 py-0.5 ${
                      gstinValid ? 'bg-positive-tint text-positive' : 'bg-due-tint text-due'
                    }`}
                  >
                    {gstinValid ? `GSTIN Ready · PAN ${extractedPan}` : 'GSTIN incomplete'}
                  </span>
                )}
                {cleanBankAcc && cleanIfsc && (
                  <span
                    className={`rounded px-2 py-0.5 ${
                      bankValid && ifscValid ? 'bg-positive-tint text-positive' : 'bg-due-tint text-due'
                    }`}
                  >
                    {bankValid && ifscValid ? `IMPS Ready · ${cleanIfsc}` : 'Check A/C or IFSC'}
                  </span>
                )}
              </div>
            </div>
          </div>
        ) : null}

        {errors.root ? (
          <p role="alert" className="rounded-md bg-due-tint p-3 text-sm text-due">
            {errors.root.message}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full rounded-md bg-navy px-4 py-2.5 font-semibold text-white hover:bg-navy-dark disabled:opacity-60"
        >
          {isSubmitting
            ? 'Creating account…'
            : role === 'STORE_OWNER'
              ? 'Complete KYC & Open Store Books'
              : 'Create Customer Account'}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-ink-soft">
        Already registered?{' '}
        <Link to="/login" className="font-semibold text-navy hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
