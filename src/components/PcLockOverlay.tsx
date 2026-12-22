import React from 'react';
import { Fingerprint, Lock, Unlock } from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { BrandLogo } from './BrandLogo';

interface PcLockOverlayProps {
  session: RustySessionApi;
}

export const PcLockOverlay: React.FC<PcLockOverlayProps> = ({ session }) => {
  const prox = session.state?.proximity;
  if (!prox?.locked) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#09090B]/95 backdrop-blur-xl flex flex-col items-center justify-center p-6 text-center"
      role="dialog"
      aria-modal="true"
      aria-label="PC Proximity Lock Active"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#121215] border border-white/[0.08] p-8 flex flex-col items-center shadow-2xl">
        <BrandLogo size={56} className="mb-5" />

        <div className="flex items-center gap-2 text-[#FF8A3D] text-xs font-semibold mb-2">
          <Lock className="w-3.5 h-3.5" />
          Proximity Guard Locked
        </div>

        <h2 className="text-xl font-bold text-white">Workstation Locked</h2>
        <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
          {prox.unlockRequestPending
            ? 'Unlock prompt sent to your paired phone. Approve with one tap.'
            : 'Return within range or approve one-tap biometric unlock from your paired AD Rusty phone app.'}
        </p>

        <div className="w-full mt-6 space-y-2.5">
          <button
            type="button"
            onClick={session.requestUnlock}
            className="w-full h-11 rounded-xl bg-gradient-to-r from-[#FF6B2B] via-[#EA580C] to-[#B83B0A] hover:brightness-110 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-all"
          >
            <Fingerprint className="w-4 h-4" />
            {prox.unlockRequestPending ? 'Waiting for Phone Approval...' : 'Ping Phone to Unlock'}
          </button>

          <button
            type="button"
            onClick={() => session.approveUnlock('Manual')}
            className="w-full h-10 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-300 flex items-center justify-center gap-2 transition-colors"
          >
            <Unlock className="w-3.5 h-3.5" />
            Unlock Locally on PC
          </button>
        </div>
      </div>
    </div>
  );
};
