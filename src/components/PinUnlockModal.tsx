import React, { useState } from 'react';
import { ArrowLeft, Lock, ShieldCheck } from 'lucide-react';
import { RustButton } from './RustButton';

interface PinUnlockModalProps {
  roomId: string;
  onSubmitPin: (pin: string) => Promise<{ ok: boolean; error?: string }>;
  onCancel?: () => void;
}

export const PinUnlockModal: React.FC<PinUnlockModalProps> = ({
  roomId,
  onSubmitPin,
  onCancel,
}) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.trim().length < 4) return;
    setSubmitting(true);
    setError('');
    const res = await onSubmitPin(pin.trim());
    if (!res.ok) {
      setError(res.error || 'Incorrect password');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[#09090B] text-zinc-100 flex flex-col">
      <header className="h-[54px] px-3 bg-[#0C0C0F] border-b border-white/[0.06] flex items-center gap-2 shrink-0">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Back"
            className="w-9 h-9 rounded-full hover:bg-white/[0.06] text-zinc-200 flex items-center justify-center transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        )}
        <span className="text-sm font-semibold text-white">Pairing Password</span>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center px-6 py-8">
        <div className="w-full max-w-xs surface-card rounded-2xl p-6 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#18181E] flex items-center justify-center">
            <Lock className="w-5 h-5 text-[#EA580C]" />
          </div>

          <div>
            <h1 className="text-base font-semibold text-white">Enter 6-Digit Password</h1>
            <p className="text-xs text-zinc-500 mt-1">
              Shown on your PC for room <span className="font-mono text-zinc-300">{roomId}</span>
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <input
              type="password"
              inputMode="numeric"
              maxLength={12}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              placeholder="••••••"
              autoFocus
              className="w-full h-12 px-4 rounded-xl bg-[#09090B] border border-white/[0.1] text-center text-xl font-mono tracking-[0.35em] text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#EA580C]"
            />

            {error && <p className="text-xs text-red-400">{error}</p>}

            <RustButton
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              disabled={submitting || pin.length < 4}
            >
              <ShieldCheck className="w-4 h-4" />
              {submitting ? 'Verifying...' : 'Connect Securely'}
            </RustButton>
          </form>
        </div>
      </main>
    </div>
  );
};
