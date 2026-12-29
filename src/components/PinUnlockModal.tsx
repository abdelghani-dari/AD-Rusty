import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ArcSpinner } from './CustomIcons';
import { useBackHandler } from '../hooks/useBackStack';

interface PinUnlockModalProps {
  roomId: string;
  onSubmitPin: (pin: string) => Promise<{ ok: boolean; error?: string }>;
  onCancel?: () => void;
}

const OTP_LENGTH = 6;

export const PinUnlockModal: React.FC<PinUnlockModalProps> = ({
  roomId,
  onSubmitPin,
  onCancel,
}) => {
  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(''));
  const [error, setError] = useState('');
  const [shaking, setShaking] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const verifyingRef = useRef(false);

  useBackHandler(Boolean(onCancel), () => {
    onCancel?.();
  });

  useEffect(() => {
    inputRefs.current[0]?.focus();
  }, []);

  const verifyCode = async (code: string) => {
    if (verifyingRef.current || code.length !== OTP_LENGTH) return;
    verifyingRef.current = true;
    setSubmitting(true);
    setError('');
    const res = await onSubmitPin(code);
    if (!res.ok) {
      setError(res.error || 'Incorrect code');
      setShaking(true);
      setSubmitting(false);
      verifyingRef.current = false;
      window.setTimeout(() => {
        setShaking(false);
        setDigits(Array(OTP_LENGTH).fill(''));
        inputRefs.current[0]?.focus();
      }, 360);
    }
  };

  const handleChange = (index: number, raw: string) => {
    if (submitting) return;
    const clean = raw.replace(/\D/g, '');
    if (!clean) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    // Handle paste or multi-char autofill across boxes
    if (clean.length > 1) {
      const next = [...digits];
      let cursor = index;
      for (const ch of clean) {
        if (cursor >= OTP_LENGTH) break;
        next[cursor] = ch;
        cursor += 1;
      }
      setDigits(next);
      setError('');
      const joined = next.join('');
      if (joined.length === OTP_LENGTH && next.every((d) => d !== '')) {
        void verifyCode(joined);
      } else {
        inputRefs.current[Math.min(OTP_LENGTH - 1, cursor)]?.focus();
      }
      return;
    }

    const next = [...digits];
    next[index] = clean;
    setDigits(next);
    setError('');

    if (index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }

    const joined = next.join('');
    if (joined.length === OTP_LENGTH && next.every((d) => d !== '')) {
      void verifyCode(joined);
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (submitting) return;
    if (e.key === 'Backspace') {
      if (digits[index]) {
        const next = [...digits];
        next[index] = '';
        setDigits(next);
      } else if (index > 0) {
        const next = [...digits];
        next[index - 1] = '';
        setDigits(next);
        inputRefs.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  return (
    <div className="min-h-dvh w-full app-canvas flex flex-col no-mobile-select">
      <header className="app-header rounded-b-[18px] shrink-0 mobile-status-safe-top">
        <div className="h-[54px] px-3 flex items-center gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Back"
              className="w-10 h-10 rounded-full hover:bg-[var(--bg-subtle)] flex items-center justify-center transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <span className="font-display text-[15px] font-semibold">Security Code</span>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center px-5 py-8">
        <div className="w-full max-w-[340px] surface-card rounded-[22px] p-6 text-center space-y-6">
          <div className="w-12 h-12 mx-auto flex items-center justify-center">
            {submitting ? (
              <ArcSpinner className="w-6 h-6 text-[var(--accent-core)]" />
            ) : (
              <svg viewBox="0 0 28 28" className="w-9 h-9" fill="none" aria-hidden="true">
                <path
                  d="M9.5 12V8.8a4.5 4.5 0 0 1 9 0V12"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  className="text-[var(--text-primary)] opacity-85"
                />
                <rect
                  x="6"
                  y="12"
                  width="16"
                  height="11.5"
                  rx="3.5"
                  style={{ fill: 'var(--accent-soft)', stroke: 'var(--accent-core)' }}
                  strokeWidth="1.9"
                />
                <circle cx="14" cy="17.6" r="1.4" style={{ fill: 'var(--accent-grad-from)' }} />
              </svg>
            )}
          </div>

          <div className="space-y-1">
            <h1 className="font-display text-[17px] font-semibold tracking-tight">
              Enter 6-Digit Code
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              Room <span className="font-mono text-[var(--text-secondary)]">{roomId}</span> · Verifies automatically
            </p>
          </div>

          <div
            className={`grid grid-cols-6 gap-2 ${shaking ? 'animate-otp-shake' : ''}`}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, OTP_LENGTH);
              if (!pasted) return;
              e.preventDefault();
              handleChange(0, pasted);
            }}
          >
            {digits.map((digit, idx) => {
              const filled = digit !== '';
              return (
                <input
                  key={idx}
                  ref={(el) => {
                    inputRefs.current[idx] = el;
                  }}
                  type="tel"
                  inputMode="numeric"
                  autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                  maxLength={6}
                  disabled={submitting}
                  value={digit}
                  placeholder=" "
                  aria-label={`Digit ${idx + 1}`}
                  onChange={(e) => handleChange(idx, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(idx, e)}
                  className={`pin-digit-box h-[52px] w-full rounded-[13px] text-center text-xl font-mono font-bold border-0 outline-none focus:outline-none focus:ring-0 transition-all ${
                    error ? 'pin-digit-error' : ''
                  }`}
                />
              );
            })}
          </div>

          <div className="min-h-[20px]">
            {submitting ? (
              <p className="text-xs font-medium text-[var(--accent-core)]">Verifying code...</p>
            ) : error ? (
              <p className="text-xs font-medium text-red-400">{error}</p>
            ) : (
              <p className="text-[11px] text-[var(--text-muted)]">
                Check the 6-digit code shown on your PC
              </p>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
