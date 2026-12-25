import React from 'react';
import { Fingerprint, Lock, Unlock } from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { RustButton } from './RustButton';

interface PcLockOverlayProps {
  session: RustySessionApi;
}

export const PcLockOverlay: React.FC<PcLockOverlayProps> = ({ session }) => {
  const prox = session.state?.proximity;
  if (!prox?.locked) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#08080C]/92 backdrop-blur-xl flex items-center justify-center p-6 text-center animate-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="PC Locked"
    >
      <div className="w-full max-w-[320px] rounded-[22px] surface-elevated border border-[var(--border-hairline)] p-6 flex flex-col items-center">
        <div className="w-11 h-11 rounded-2xl bg-[var(--bg-subtle)] flex items-center justify-center mb-4">
          <Lock className="w-4.5 h-4.5 text-[var(--text-secondary)]" />
        </div>

        <h2 className="font-display text-base font-semibold text-[var(--text-primary)] tracking-tight">
          PC Locked
        </h2>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Approve from your paired phone to unlock
        </p>

        <div className="w-full mt-5 space-y-2">
          <RustButton variant="primary" size="md" fullWidth onClick={session.requestUnlock}>
            <Fingerprint className="w-4 h-4" />
            {prox.unlockRequestPending ? 'Waiting for Phone…' : 'Unlock with Phone'}
          </RustButton>

          <RustButton
            variant="secondary"
            size="md"
            fullWidth
            onClick={() => session.approveUnlock('Manual')}
          >
            <Unlock className="w-3.5 h-3.5" />
            Unlock Here
          </RustButton>
        </div>
      </div>
    </div>
  );
};
