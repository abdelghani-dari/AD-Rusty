import React from 'react';
import { Palette, Snowflake, Smartphone } from 'lucide-react';
import { APP_THEMES, useAppPreferences } from '../hooks/useAppPreferences';
import { isNativeCapacitorApp } from '../hooks/useBackStack';
import { useSharedUpdater } from '../lib/appVersion';
import { BrandLogo } from './BrandLogo';
import { LiquidSwitch } from './LiquidSwitch';
import { ArcSpinner, OrangeCheckCircle } from './CustomIcons';

interface LiteSettingsViewProps {
  isHandset: boolean;
}

function readLiteVersion(): string {
  if (typeof window !== 'undefined') {
    const bridge = (window as unknown as { AdRustyAndroid?: { getAppVersion?: () => string } })
      .AdRustyAndroid;
    try {
      const nativeVer = bridge?.getAppVersion?.();
      if (nativeVer && nativeVer.trim()) return nativeVer.trim().replace(/^v/i, '');
    } catch {
      // Fallback to build version
    }
  }
  const envMeta = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};
  return (envMeta.VITE_APP_VERSION || '1.2.0').replace(/^v/i, '');
}

export const LiteSettingsView: React.FC<LiteSettingsViewProps> = ({ isHandset }) => {
  const {
    appTheme,
    setAppTheme,
    snowMode,
    setSnowMode,
    snowFrostEnabled,
    setSnowFrostEnabled,
    snowFallingEnabled,
    setSnowFallingEnabled,
    snow3dDepthEnabled,
    setSnow3dDepthEnabled,
    snowShakeEnabled,
    setSnowShakeEnabled,
    statusBarSpace,
    setStatusBarSpace,
  } = useAppPreferences();

  const currentThemeMeta = APP_THEMES.find((t) => t.id === appTheme) || APP_THEMES[0];
  const appVersion = readLiteVersion();
  const isNativeAndroid = isNativeCapacitorApp();
  const showStatusBarOption = isHandset || isNativeAndroid;
  const updater = useSharedUpdater('mobile');
  const isBusy =
    updater.phase === 'checking' ||
    updater.phase === 'downloading' ||
    updater.phase === 'installing';
  const hasUpdate = Boolean(updater.info?.updateAvailable);

  return (
    <div className="w-full max-w-xl mx-auto space-y-4 pb-8">
      {/* Appearance / Theme */}
      <section className="surface-card rounded-[18px] p-4 space-y-3.5">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-[11px] bg-[var(--bg-subtle)] text-[#EA580C] flex items-center justify-center shrink-0">
            <Palette className="w-[18px] h-[18px]" strokeWidth={2.1} />
          </div>
          <div className="min-w-0">
            <h2 className="text-[13.5px] font-semibold text-[var(--text-primary)] leading-tight">
              Appearance
            </h2>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
              {currentThemeMeta.label} theme
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {APP_THEMES.map((theme) => {
            const selected = appTheme === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                data-snow-frost="card"
                onClick={() => setAppTheme(theme.id)}
                className={`relative h-[78px] rounded-[14px] overflow-hidden text-left transition-all active:scale-[0.98] cursor-pointer ${
                  selected ? 'ring-2 ring-[#EA580C] brightness-105' : 'opacity-85 hover:opacity-100'
                }`}
                style={{ backgroundColor: theme.previewBg }}
              >
                <img
                  src={theme.artwork}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-55"
                />
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${theme.cardOverlay}`}
                />
                <div className="relative z-10 h-full p-2.5 flex flex-col justify-between">
                  <div className="flex items-center justify-end min-h-[20px]">
                    {selected && <OrangeCheckCircle checked size="sm" />}
                  </div>
                  <p
                    className={`text-[12px] font-semibold leading-tight truncate ${
                      theme.id === 'light' ? 'text-zinc-900' : 'text-white'
                    }`}
                  >
                    {theme.label}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Snow Effect */}
      <section className="surface-card rounded-[18px] p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-[11px] bg-[var(--bg-subtle)] flex items-center justify-center shrink-0 transition-colors ${
                snowMode ? 'text-sky-400' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Snowflake className="w-[18px] h-[18px]" strokeWidth={2.1} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[13.5px] font-semibold text-[var(--text-primary)] leading-tight">
                Snow Effect
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                {snowMode ? 'Falling snow & frost active' : 'Realistic winter overlay'}
              </p>
            </div>
          </div>

          <LiquidSwitch
            checked={snowMode}
            onChange={setSnowMode}
            label="Toggle realistic snow mode"
          />
        </div>

        {snowMode && (
          <div className="pt-3 border-t border-[var(--border-hairline)] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium text-[var(--text-primary)]">Freezing Ice</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Frost on cards, headers &amp; buttons
                </p>
              </div>
              <LiquidSwitch
                checked={snowFrostEnabled}
                onChange={setSnowFrostEnabled}
                label="Toggle freezing ice frost"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium text-[var(--text-primary)]">Snow Falling</p>
                <p className="text-[11px] text-[var(--text-muted)]">Animated snowflakes</p>
              </div>
              <LiquidSwitch
                checked={snowFallingEnabled}
                onChange={setSnowFallingEnabled}
                label="Toggle falling snowflakes"
              />
            </div>

            {snowFallingEnabled && (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      3D Snow &amp; Stacking
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {snow3dDepthEnabled
                        ? 'In-front flakes & snow piles on cards'
                        : 'Background-only snow'}
                    </p>
                  </div>
                  <LiquidSwitch
                    checked={snow3dDepthEnabled}
                    onChange={setSnow3dDepthEnabled}
                    label="Toggle 3D snow and card stacking"
                  />
                </div>

                {snow3dDepthEnabled && (
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-medium text-[var(--text-primary)]">
                        Shake to Scatter
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Shake device to clear piled snow
                      </p>
                    </div>
                    <LiquidSwitch
                      checked={snowShakeEnabled}
                      onChange={setSnowShakeEnabled}
                      label="Toggle shake to scatter snow"
                    />
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {/* Display safe area (mobile/native) */}
      {showStatusBarOption && (
        <section className="surface-card rounded-[18px] p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-[11px] bg-[var(--bg-subtle)] text-[var(--text-secondary)] flex items-center justify-center shrink-0">
                <Smartphone className="w-[18px] h-[18px]" strokeWidth={2.1} />
              </div>
              <div className="min-w-0">
                <h2 className="text-[13px] font-semibold text-[var(--text-primary)] leading-tight">
                  Top Status Bar Space
                </h2>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Keep header clear of system status bar
                </p>
              </div>
            </div>
            <LiquidSwitch
              checked={statusBarSpace}
              onChange={setStatusBarSpace}
              label="Toggle top status bar space"
            />
          </div>
        </section>
      )}

      {/* AD Lite Version & Direct 1-Tap Self-Updater */}
      <section className="surface-card rounded-[18px] p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo size={32} />
            <div className="min-w-0">
              <p className="font-display text-[14px] font-semibold text-[var(--text-primary)] leading-tight">
                AD Lite <span className="text-[11.5px] font-normal text-[var(--text-muted)]">v{appVersion}</span>
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                {updater.phase === 'checking'
                  ? 'Checking AD Lite releases...'
                  : updater.phase === 'downloading'
                    ? `Downloading AD Lite · ${updater.percent}%`
                    : updater.phase === 'installing'
                      ? 'Opening Android installer...'
                      : updater.phase === 'permission_required'
                        ? 'Allow install permission, then tap Update'
                        : updater.phase === 'error'
                          ? updater.errorMessage || 'Update check failed'
                          : hasUpdate && updater.info?.latestVersion
                            ? `AD Lite v${updater.info.latestVersion} available`
                            : 'Up to date'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isNativeAndroid && (
              <>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void updater.checkForUpdates()}
                  className="h-9 px-3 rounded-xl bg-[var(--bg-subtle)] hover:brightness-110 text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                >
                  {updater.phase === 'checking' ? <ArcSpinner size={14} /> : null}
                  <span>{updater.phase === 'checking' ? 'Checking' : 'Check'}</span>
                </button>

                {hasUpdate && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void updater.installUpdateNow()}
                    className="btn-primary-rust h-9 px-3.5 rounded-xl text-xs font-semibold text-white flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {updater.phase === 'downloading' || updater.phase === 'installing' ? (
                      <>
                        <ArcSpinner size={14} />
                        <span>{updater.percent}%</span>
                      </>
                    ) : (
                      <span>Update</span>
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {updater.phase === 'permission_required' && (
          <p className="text-[11px] text-amber-400">
            Enable &ldquo;Allow from this source&rdquo; for AD Lite in Android settings, then return and tap Update again.
          </p>
        )}

        {updater.phase === 'error' && updater.errorMessage && hasUpdate && (
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
            <p className="text-[11px] text-red-400 truncate">{updater.errorMessage}</p>
            <button
              type="button"
              onClick={updater.downloadFullInstaller}
              className="text-[11px] font-semibold text-[#FF9442] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Download APK
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
