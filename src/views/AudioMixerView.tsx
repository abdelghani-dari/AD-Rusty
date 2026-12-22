import React, { useState } from 'react';
import {
  Bluetooth,
  Check,
  Laptop,
  Mic,
  Smartphone,
  Speaker,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RustySessionApi } from '../hooks/useRustySession';

interface AudioMixerViewProps {
  session: RustySessionApi;
}

export const AudioMixerView: React.FC<AudioMixerViewProps> = ({ session }) => {
  const [host, setHost] = useState<'pc' | 'phone'>('pc');
  const audio = session.state?.audio;

  if (!audio) return null;

  const outputs = audio.devices.filter((d) => d.host === host && d.kind === 'output');
  const inputs = audio.devices.filter((d) => d.host === host && d.kind === 'input');
  const activeOut = host === 'pc' ? audio.activePcOutputId : audio.activePhoneOutputId;
  const activeIn = host === 'pc' ? audio.activePcInputId : audio.activePhoneInputId;

  return (
    <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Per-App Faders */}
      <section className="lg:col-span-7 rounded-2xl surface-card p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-3.5 pb-4 border-b border-white/[0.06]">
          <button
            type="button"
            onClick={() => session.updateMasterAudio({ muted: !audio.masterMuted })}
            aria-label="Toggle master mute"
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
              audio.masterMuted ? 'text-[#EA580C]' : 'text-zinc-200 hover:text-white'
            }`}
          >
            {audio.masterMuted ? <VolumeX className="w-[18px] h-[18px]" /> : <Volume2 className="w-[18px] h-[18px]" />}
          </button>

          <div className="flex-1 min-w-0">
            <div className="flex justify-between items-baseline mb-2">
              <span className="text-sm font-semibold text-white">Master</span>
              <span className="text-xs font-mono tabular-nums text-zinc-300">
                {audio.masterMuted ? '0%' : `${audio.masterVolume}%`}
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              value={audio.masterMuted ? 0 : audio.masterVolume}
              onChange={(e) =>
                session.updateMasterAudio({ volume: Number(e.target.value), muted: false })
              }
              aria-label="Master Volume"
              className="w-full rusty-slider"
            />
          </div>
        </div>

        <div className="space-y-4">
          {audio.channels.map((ch) => (
            <div key={ch.id} className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={() => session.updateAudioChannel(ch.id, { muted: !ch.muted })}
                aria-label={`Mute ${ch.name}`}
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                  ch.muted ? 'text-[#EA580C]' : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                {ch.muted ? <VolumeX className="w-[18px] h-[18px]" /> : <Volume2 className="w-[18px] h-[18px]" />}
              </button>

              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-baseline gap-2 mb-1.5">
                  <span className="text-xs font-medium text-zinc-200 truncate">{ch.name}</span>
                  <span className="text-xs font-mono tabular-nums text-zinc-400 shrink-0">
                    {ch.muted ? '0%' : `${ch.volume}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={ch.muted ? 0 : ch.volume}
                  onChange={(e) =>
                    session.updateAudioChannel(ch.id, {
                      volume: Number(e.target.value),
                      muted: false,
                    })
                  }
                  aria-label={`${ch.name} volume`}
                  className="w-full rusty-slider"
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Bidirectional I/O Device Router */}
      <section className="lg:col-span-5 rounded-2xl surface-card p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-zinc-400">Devices</span>
          <div className="inline-flex p-0.5 rounded-xl bg-[#09090B]">
            <button
              type="button"
              onClick={() => setHost('pc')}
              className={`h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                host === 'pc' ? 'bg-white/[0.1] text-white' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Laptop className="w-3.5 h-3.5" />
              PC
            </button>
            <button
              type="button"
              onClick={() => setHost('phone')}
              className={`h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                host === 'phone' ? 'bg-white/[0.1] text-white' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              Phone
            </button>
          </div>
        </div>

        <div className="space-y-1">
          <p className="text-[11px] text-zinc-500 px-2 pb-1">Output</p>
          {outputs.map((dev) => {
            const active = dev.id === activeOut;
            return (
              <button
                key={dev.id}
                type="button"
                onClick={() => session.selectAudioDevice(host, 'output', dev.id)}
                className={`w-full px-3 py-2.5 rounded-xl text-left flex items-center justify-between gap-3 transition-colors ${
                  active ? 'bg-white/[0.07] text-white' : 'hover:bg-white/[0.03] text-zinc-400 hover:text-zinc-200'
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
                {active && <Check className="w-4 h-4 text-[#EA580C] shrink-0" />}
              </button>
            );
          })}
        </div>

        <div className="space-y-1 pt-2 border-t border-white/[0.06]">
          <p className="text-[11px] text-zinc-500 px-2 pb-1">Input</p>
          {inputs.map((dev) => {
            const active = dev.id === activeIn;
            return (
              <button
                key={dev.id}
                type="button"
                onClick={() => session.selectAudioDevice(host, 'input', dev.id)}
                className={`w-full px-3 py-2.5 rounded-xl text-left flex items-center justify-between gap-3 transition-colors ${
                  active ? 'bg-white/[0.07] text-white' : 'hover:bg-white/[0.03] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Mic className="w-4 h-4 shrink-0 text-zinc-400" />
                  <p className="text-xs font-medium truncate">{dev.name}</p>
                </div>
                {active && <Check className="w-4 h-4 text-[#EA580C] shrink-0" />}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
