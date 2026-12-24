import React from 'react';
import { Fingerprint, Laptop, Lock, Radio, Smartphone, Unlock } from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import type { PeerRole } from '../types/rusty';
import { RustButton } from '../components/RustButton';
import {
  checkBiometricAvailable,
  getBiometricAppLockEnabled,
  promptNativeBiometric,
} from '../lib/nativePermissions';

interface ProximityLockViewProps {
  session: RustySessionApi;
  selfRole?: PeerRole;
}

export const ProximityLockView: React.FC<ProximityLockViewProps> = ({ session, selfRole }) => {
  const prox = session.state?.proximity;
  if (!prox) return null;

  const resolvedRole: PeerRole =
    selfRole ||
    (session.state?.peers.find((p) => p.id === session.clientId)?.role === 'mobile'
      ? 'mobile'
      : 'pc');

  // Role-aware target device: PC controls Phone lock; Phone controls PC lock!
  const isControllingPhone = resolvedRole === 'pc';
  const targetLocked = isControllingPhone ? Boolean(prox.phoneLocked) : Boolean(prox.locked);
  const targetLabel = isControllingPhone ? 'Phone' : 'PC';

  const strengthPct = Math.max(4, Math.min(100, Math.round(((prox.signalDbm + 95) / 65) * 100)));
  const outOfRange = prox.signalDbm <= prox.thresholdDbm;

  const handlePrimaryToggle = async () => {
    if (isControllingPhone) {
      if (targetLocked) session.unlockPhone();
      else session.lockPhone();
    } else {
      if (targetLocked) {
        if (getBiometricAppLockEnabled() && checkBiometricAvailable()) {
          const res = await promptNativeBiometric(
            'Unlock Windows PC',
            'Verify your fingerprint to unlock your PC'
          );
          if (!res.ok) return;
        }
        session.approveUnlock('Biometric');
      } else {
        session.lockPc();
      }
    }
  };

  return (
    <div className="max-w-md mx-auto min-h-[calc(100vh-200px)] flex flex-col items-center justify-center py-4 select-none">
      <div className="w-full rounded-[22px] surface-card p-6 sm:p-7 flex flex-col items-center text-center space-y-6">
        <div className="relative w-16 h-16 rounded-2xl bg-[var(--bg-subtle)] flex items-center justify-center">
          {targetLocked ? (
            <Lock className="w-7 h-7 text-[#EA580C]" strokeWidth={1.9} />
          ) : (
            <Unlock className="w-7 h-7 text-[var(--text-primary)]" strokeWidth={1.8} />
          )}
          <span className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--text-secondary)]">
            {isControllingPhone ? (
              <Smartphone className="w-3.5 h-3.5" />
            ) : (
              <Laptop className="w-3.5 h-3.5" />
            )}
          </span>
        </div>

        <div>
          <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
            {targetLocked ? `${targetLabel} Locked` : `${targetLabel} Unlocked`}
          </h2>
          <p className="text-xs font-mono tabular-nums text-[var(--text-muted)] mt-1">
            {prox.signalDbm} dBm · Auto-lock {prox.thresholdDbm} dBm
          </p>
        </div>

        <div className="w-full space-y-4 text-left">
          <div className="h-1.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
            <div
              style={{ width: `${strengthPct}%` }}
              className={`h-full rounded-full transition-all duration-200 ${
                outOfRange ? 'bg-red-500' : 'bg-[#EA580C]'
              }`}
            />
          </div>

          <div className="space-y-3 pt-1">
            <div>
              <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1.5">
                <span className="flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5" />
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
                aria-label="Signal strength"
                className="w-full rusty-slider"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1.5">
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

          <RustButton variant="primary" size="lg" fullWidth onClick={handlePrimaryToggle}>
            {targetLocked ? (
              <>
                <Fingerprint className="w-4 h-4" />
                Unlock {targetLabel}
              </>
            ) : (
              <>
                <Lock className="w-4 h-4" />
                Lock {targetLabel}
              </>
            )}
          </RustButton>
        </div>
      </div>
    </div>
  );
};
