import React, { useState } from 'react';
import {
  Bluetooth,
  Laptop,
  Mic,
  Smartphone,
  Speaker,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';
import { OrangeCheckCircle } from '../components/CustomIcons';

interface AudioMixerViewProps {
  session: RustySessionApi;
}

function sliderFillStyle(value: number): React.CSSProperties {
  const pct = Math.max(0, Math.min(100, value));
  return {
    background: `linear-gradient(90deg, #9A3412 0%, #EA580C ${Math.round(pct * 0.7)}%, #FF7A33 ${pct}%, rgba(255,255,255,0.09) ${pct}%)`,
  };
}

export const AudioMixerView: React.FC<AudioMixerViewProps> = ({ session }) => {
  const [host, setHost] = useState<'pc' | 'phone'>('pc');
  const audio = session.state?.audio;

  if (!audio) return null;

  const outputs = audio.devices.filter((d) => d.host === host && d.kind === 'output');
  const inputs = audio.devices.filter((d) => d.host === host && d.kind === 'input');
  const activeOut = host === 'pc' ? audio.activePcOutputId : audio.activePhoneOutputId;
  const activeIn = host === 'pc' ? audio.activePcInputId : audio.activePhoneInputId;
  const masterVal = audio.masterMuted ? 0 : audio.masterVolume;

  return (
    <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* Bento Tile 1 (Top Left / Wide): Master Output Fader */}
      <section className="lg:col-span-7 surface-card rounded-2xl p-5 space-y-5">
        <div className="flex items-center gap-3.5 pb-4 border-b border-white/[0.06]">
          <button
            type="button"
            onClick={() => session.updateMasterAudio({ muted: !audio.masterMuted })}
            aria-label="Toggle master mute"
            className={`w-10 h-10 rounded-xl bg-[#18181E] flex items-center justify-center shrink-0 interactive-card ${
              audio.masterMuted ? 'text-[#EA580C]' : 'text-zinc-100'
            }`}
          >
            {audio.masterMuted ? (
              <VolumeX className="w-[18px] h-[18px]" />
            ) : (
              <Volume2 className="w-[18px] h-[18px]" />
            )}
          </button>

          <div className="flex-1 min-w-0">
            <div className="flex justify-between items-baseline mb-2.5">
              <span className="text-sm font-semibold text-white">Master Volume</span>
              <span className="text-xs font-mono font-semibold tabular-nums text-zinc-200">
                {masterVal}%
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              value={masterVal}
              onChange={(e) =>
                session.updateMasterAudio({ volume: Number(e.target.value), muted: false })
              }
              aria-label="Master Volume"
              style={sliderFillStyle(masterVal)}
              className="w-full rusty-audio-slider"
            />
          </div>
        </div>

        {/* Per-App Channels in Bento Sub-Grid on Desktop */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {audio.channels.map((ch) => {
            const val = ch.muted ? 0 : ch.volume;
            return (
              <div
                key={ch.id}
                className="rounded-xl bg-[#0C0C10] border border-white/[0.05] p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => session.updateAudioChannel(ch.id, { muted: !ch.muted })}
                      aria-label={`Mute ${ch.name}`}
                      className={`w-8 h-8 rounded-lg bg-[#16161C] flex items-center justify-center shrink-0 interactive-card ${
                        ch.muted ? 'text-[#EA580C]' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {ch.muted ? (
                        <VolumeX className="w-4 h-4" />
                      ) : (
                        <Volume2 className="w-4 h-4" />
                      )}
                    </button>
                    <span className="text-xs font-medium text-zinc-100 truncate">{ch.name}</span>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-zinc-400 shrink-0">
                    {val}%
                  </span>
                </div>

                <input
                  type="range"
                  min="0"
                  max="100"
                  value={val}
                  onChange={(e) =>
                    session.updateAudioChannel(ch.id, {
                      volume: Number(e.target.value),
                      muted: false,
                    })
                  }
                  aria-label={`${ch.name} volume`}
                  style={sliderFillStyle(val)}
                  className="w-full rusty-audio-slider"
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* Bento Tile 2 (Right Column): PC / Phone I/O Device Router */}
      <div className="lg:col-span-5 grid grid-cols-1 gap-4">
        {/* Host Switcher + Outputs Bento Card */}
        <section className="surface-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">Output Devices</span>
            <div className="inline-flex p-0.5 rounded-xl bg-[#09090B]">
              <button
                type="button"
                onClick={() => setHost('pc')}
                className={`h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  host === 'pc' ? 'bg-[#1D1D24] text-white' : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <Laptop className="w-3.5 h-3.5" />
                PC
              </button>
              <button
                type="button"
                onClick={() => setHost('phone')}
                className={`h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  host === 'phone' ? 'bg-[#1D1D24] text-white' : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                Phone
              </button>
            </div>
          </div>

          <div className="space-y-2">
            {outputs.map((dev) => {
              const active = dev.id === activeOut;
              return (
                <button
                  key={dev.id}
                  type="button"
                  onClick={() => session.selectAudioDevice(host, 'output', dev.id)}
                  className={`w-full px-3.5 py-2.5 rounded-xl text-left flex items-center justify-between gap-3 interactive-card ${
                    active
                      ? 'bg-[#1B1B22] border border-[#EA580C]/35 text-white'
                      : 'bg-[#0C0C10] border border-white/[0.04] text-zinc-400 hover:text-zinc-200 hover:bg-[#14141A]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {dev.transport === 'Bluetooth' ? (
                      <Bluetooth className="w-4 h-4 shrink-0 text-zinc-400" />
                    ) : (
                      <Speaker className="w-4 h-4 shrink-0 text-zinc-400" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-medium truncate">{dev.name}</p>
                      <p className="text-[10px] font-mono tabular-nums text-zinc-500">
                        {dev.transport}
                        {typeof dev.batteryPercent === 'number' ? ` · ${dev.batteryPercent}%` : ''}
                      </p>
                    </div>
                  </div>
                  <OrangeCheckCircle checked={active} size="sm" />
                </button>
              );
            })}
          </div>
        </section>

        {/* Inputs Bento Card */}
        <section className="surface-card rounded-2xl p-5 space-y-3">
          <span className="text-xs font-semibold text-white block">Input Microphones</span>
          <div className="space-y-2">
            {inputs.map((dev) => {
              const active = dev.id === activeIn;
              return (
                <button
                  key={dev.id}
                  type="button"
                  onClick={() => session.selectAudioDevice(host, 'input', dev.id)}
                  className={`w-full px-3.5 py-2.5 rounded-xl text-left flex items-center justify-between gap-3 interactive-card ${
                    active
                      ? 'bg-[#1B1B22] border border-[#EA580C]/35 text-white'
                      : 'bg-[#0C0C10] border border-white/[0.04] text-zinc-400 hover:text-zinc-200 hover:bg-[#14141A]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Mic className="w-4 h-4 shrink-0 text-zinc-400" />
                    <p className="text-xs font-medium truncate">{dev.name}</p>
                  </div>
                  <OrangeCheckCircle checked={active} size="sm" />
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
