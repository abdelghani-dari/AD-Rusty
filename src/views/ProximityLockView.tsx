import React from 'react';
import { Fingerprint, Lock, Radio, Unlock } from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { RustButton } from '../components/RustButton';

interface ProximityLockViewProps {
  session: RustySessionApi;
}

export const ProximityLockView: React.FC<ProximityLockViewProps> = ({ session }) => {
  const prox = session.state?.proximity;
  if (!prox) return null;

  const strengthPct = Math.max(4, Math.min(100, Math.round(((prox.signalDbm + 95) / 65) * 100)));
  const outOfRange = prox.signalDbm <= prox.thresholdDbm;

  const handleBiometricUnlock = () => {
    session.approveUnlock('Biometric');
  };

  return (
    <div className="max-w-md mx-auto min-h-[calc(100vh-180px)] flex flex-col items-center justify-center py-4">
      <div className="w-full rounded-2xl surface-card p-6 sm:p-7 flex flex-col items-center text-center space-y-6">
        <div className="w-14 h-14 rounded-2xl bg-[#18181D] flex items-center justify-center">
          {prox.locked ? (
            <Lock className="w-6 h-6 text-[#EA580C]" />
          ) : (
            <Unlock className="w-6 h-6 text-zinc-200" />
          )}
        </div>

        <div>
          <h2 className="text-lg font-semibold text-white">
            {prox.locked ? 'PC Locked' : 'In Trusted Range'}
          </h2>
          <p className="text-xs font-mono tabular-nums text-zinc-500 mt-1">
            {prox.signalDbm} dBm · Lock at {prox.thresholdDbm} dBm
          </p>
        </div>

        <div className="w-full space-y-4 text-left">
          <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
            <div
              style={{ width: `${strengthPct}%` }}
              className={`h-full rounded-full transition-all duration-200 ${
                outOfRange ? 'bg-red-500' : 'bg-[#EA580C]'
              }`}
            />
          </div>

          <div className="space-y-3 pt-1">
            <div>
              <div className="flex justify-between text-[11px] text-zinc-400 mb-1.5">
                <span className="flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 text-zinc-400" />
                  Signal Distance
                </span>
                <span className="font-mono tabular-nums">{prox.signalDbm} dBm</span>
              </div>
              <input
                type="range"
                min="-95"
                max="-30"
                value={prox.signalDbm}
                onChange={(e) => session.updateProximity({ signalDbm: Number(e.target.value) })}
                aria-label="Phone signal strength"
                className="w-full rusty-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-zinc-400 mb-1.5">
                <span>Auto-Lock Threshold</span>
                <span className="font-mono tabular-nums">{prox.thresholdDbm} dBm</span>
              </div>
              <input
                type="range"
                min="-92"
                max="-55"
                value={prox.thresholdDbm}
                onChange={(e) => session.updateProximity({ thresholdDbm: Number(e.target.value) })}
                aria-label="Auto-lock threshold"
                className="w-full rusty-slider"
              />
            </div>
          </div>
        </div>

        <div className="w-full grid grid-cols-2 gap-2.5 pt-1">
          <RustButton
            variant="secondary"
            size="lg"
            fullWidth
            onClick={() => session.updateProximity({ enabled: !prox.enabled })}
          >
            {prox.enabled ? 'Auto: On' : 'Auto: Off'}
          </RustButton>

          {prox.locked ? (
            <RustButton
              variant="primary"
              size="lg"
              fullWidth
              onClick={handleBiometricUnlock}
            >
              <Fingerprint className="w-4 h-4" />
              Unlock
            </RustButton>
          ) : (
            <RustButton variant="primary" size="lg" fullWidth onClick={session.lockPc}>
              <Lock className="w-4 h-4" />
              Lock PC
            </RustButton>
          )}
        </div>
      </div>
    </div>
  );
};
