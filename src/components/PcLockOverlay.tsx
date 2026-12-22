import React from 'react';
import { Fingerprint, Lock, Unlock } from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { BrandLogo } from './BrandLogo';
import { RustButton } from './RustButton';

interface PcLockOverlayProps {
  session: RustySessionApi;
}

export const PcLockOverlay: React.FC<PcLockOverlayProps> = ({ session }) => {
  const prox = session.state?.proximity;
  if (!prox?.locked) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#09090B]/95 flex items-center justify-center p-6 text-center animate-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="PC Locked"
    >
      <div className="w-full max-w-xs rounded-2xl surface-elevated p-7 flex flex-col items-center">
        <BrandLogo size={46} className="mb-5" />

        <div className="flex items-center gap-1.5 text-zinc-400 text-xs font-medium mb-1">
          <Lock className="w-3.5 h-3.5 text-[#EA580C]" />
          Locked
        </div>

        <h2 className="text-lg font-semibold text-white">Approve on Phone</h2>

        <div className="w-full mt-6 space-y-2.5">
          <RustButton variant="primary" size="lg" fullWidth onClick={session.requestUnlock}>
            <Fingerprint className="w-4 h-4" />
            {prox.unlockRequestPending ? 'Waiting...' : 'Ping Phone'}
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
