import React, { useState } from 'react';
import {
  Bluetooth,
  Check,
  Headphones,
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
      <section className="lg:col-span-7 rounded-3xl glass-panel p-5 sm:p-6 space-y-5">
        {/* Master */}
        <div className="flex items-center gap-3.5 pb-4 border-b border-white/[0.06]">
          <button
            type="button"
            onClick={() => session.updateMasterAudio({ muted: !audio.masterMuted })}
            aria-label="Toggle master mute"
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
              audio.masterMuted
                ? 'bg-[#EA580C]/20 text-[#FF8A3D]'
                : 'bg-white/[0.06] text-white hover:bg-white/[0.1]'
            }`}
          >
            {audio.masterMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <div className="flex-1 min-w-0">
            <div className="flex justify-between items-baseline mb-2">
              <span className="text-sm font-semibold text-white">Master</span>
              <span className="text-xs font-mono tabular-nums text-[#FF8A3D]">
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

        {/* Individual Apps */}
        <div className="space-y-4">
          {audio.channels.map((ch) => (
            <div key={ch.id} className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={() => session.updateAudioChannel(ch.id, { muted: !ch.muted })}
                aria-label={`Mute ${ch.name}`}
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                  ch.muted
                    ? 'bg-[#EA580C]/18 text-[#FF8A3D]'
                    : 'bg-white/[0.04] text-zinc-400 hover:text-white'
                }`}
              >
                {ch.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-baseline gap-2 mb-1.5">
                  <span className="text-xs font-medium text-zinc-100 truncate">{ch.name}</span>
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
      <section className="lg:col-span-5 rounded-3xl glass-panel p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-300">Devices</span>
          <div className="inline-flex p-1 rounded-xl bg-white/[0.04]">
            <button
              type="button"
              onClick={() => setHost('pc')}
              className={`h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                host === 'pc' ? 'bg-[#EA580C] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Laptop className="w-3.5 h-3.5" />
              PC
            </button>
            <button
              type="button"
              onClick={() => setHost('phone')}
              className={`h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                host === 'phone' ? 'bg-[#EA580C] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              Phone
            </button>
          </div>
        </div>

        {/* Output Devices */}
        <div className="space-y-2">
          <p className="text-[11px] text-zinc-500 flex items-center gap-1.5 px-1">
            <Headphones className="w-3.5 h-3.5 text-[#FF8A3D]" />
            Output
          </p>
          {outputs.map((dev) => {
            const active = dev.id === activeOut;
            return (
              <button
                key={dev.id}
                type="button"
                onClick={() => session.selectAudioDevice(host, 'output', dev.id)}
                className={`w-full px-3.5 py-2.5 rounded-2xl text-left flex items-center justify-between gap-3 transition-all ${
                  active
                    ? 'bg-[#EA580C]/16 text-white shadow-[inset_0_1px_0_rgba(255,138,61,0.28)]'
                    : 'bg-white/[0.03] hover:bg-white/[0.06] text-zinc-300'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {dev.transport === 'Bluetooth' ? (
                    <Bluetooth className={`w-4 h-4 shrink-0 ${active ? 'text-[#FF8A3D]' : 'text-zinc-500'}`} />
                  ) : (
                    <Speaker className={`w-4 h-4 shrink-0 ${active ? 'text-[#FF8A3D]' : 'text-zinc-500'}`} />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-medium truncate">{dev.name}</p>
                    <p className="text-[10px] font-mono tabular-nums text-zinc-500">
                      {dev.transport}
                      {typeof dev.batteryPercent === 'number' ? ` · ${dev.batteryPercent}%` : ''}
                    </p>
                  </div>
                </div>
                {active && <Check className="w-4 h-4 text-[#FF8A3D] shrink-0" />}
              </button>
            );
          })}
        </div>

        {/* Input Devices */}
        <div className="space-y-2 pt-2">
          <p className="text-[11px] text-zinc-500 flex items-center gap-1.5 px-1">
            <Mic className="w-3.5 h-3.5 text-[#FF8A3D]" />
            Input
          </p>
          {inputs.map((dev) => {
            const active = dev.id === activeIn;
            return (
              <button
                key={dev.id}
                type="button"
                onClick={() => session.selectAudioDevice(host, 'input', dev.id)}
                className={`w-full px-3.5 py-2.5 rounded-2xl text-left flex items-center justify-between gap-3 transition-all ${
                  active
                    ? 'bg-[#EA580C]/16 text-white shadow-[inset_0_1px_0_rgba(255,138,61,0.28)]'
                    : 'bg-white/[0.03] hover:bg-white/[0.06] text-zinc-300'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Mic className={`w-4 h-4 shrink-0 ${active ? 'text-[#FF8A3D]' : 'text-zinc-500'}`} />
                  <p className="text-xs font-medium truncate">{dev.name}</p>
                </div>
                {active && <Check className="w-4 h-4 text-[#FF8A3D] shrink-0" />}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
