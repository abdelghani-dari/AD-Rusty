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
  const [deviceHost, setDeviceHost] = useState<'pc' | 'phone'>('pc');
  const audio = session.state?.audio;

  if (!audio) {
    return (
      <div className="max-w-6xl mx-auto py-16 text-center text-sm text-zinc-500">
        Syncing audio channels...
      </div>
    );
  }

  const hostOutputs = audio.devices.filter((d) => d.host === deviceHost && d.kind === 'output');
  const hostInputs = audio.devices.filter((d) => d.host === deviceHost && d.kind === 'input');
  const activeOutputId = deviceHost === 'pc' ? audio.activePcOutputId : audio.activePhoneOutputId;
  const activeInputId = deviceHost === 'pc' ? audio.activePcInputId : audio.activePhoneInputId;

  return (
    <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Per-App Windows Audio Mixer */}
      <section className="lg:col-span-7 rounded-2xl bg-[#121215] border border-white/[0.07] p-6">
        <div className="flex items-center justify-between gap-4 pb-5 border-b border-white/[0.07]">
          <div>
            <h2 className="text-base font-semibold text-white">Per-App Windows Mixer</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Adjust individual apps without alt-tabbing out of full-screen games or video
            </p>
          </div>

          <button
            type="button"
            onClick={() => session.updateMasterAudio({ muted: !audio.masterMuted })}
            className={`h-9 px-3.5 rounded-xl border text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap ${
              audio.masterMuted
                ? 'bg-[#EA580C]/20 border-[#EA580C]/50 text-[#FF8A3D]'
                : 'bg-white/[0.04] border-white/[0.08] text-zinc-200 hover:bg-white/[0.08]'
            }`}
          >
            {audio.masterMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            {audio.masterMuted ? 'Unmute Master' : 'Mute Master'}
          </button>
        </div>

        {/* Master Fader */}
        <div className="py-5 border-b border-white/[0.07]">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-sm font-semibold text-white">Master Output</span>
            <span className="text-xs font-mono tabular-nums text-[#FF8A3D]">
              {audio.masterMuted ? 'MUTED' : `${audio.masterVolume}%`}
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

        {/* Per-App Channels */}
        <div className="divide-y divide-white/[0.06]">
          {audio.channels.map((ch) => (
            <div key={ch.id} className="py-4 flex items-center gap-4">
              <button
                type="button"
                onClick={() => session.updateAudioChannel(ch.id, { muted: !ch.muted })}
                aria-label={ch.muted ? `Unmute ${ch.name}` : `Mute ${ch.name}`}
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                  ch.muted
                    ? 'bg-[#EA580C]/15 border-[#EA580C]/40 text-[#FF8A3D]'
                    : 'bg-[#18181D] border-white/[0.07] text-zinc-300 hover:text-white'
                }`}
              >
                {ch.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <div className="flex-1 min-w-0">
                <div className="flex items-baseline justify-between gap-3 mb-2">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <span className="text-sm font-medium text-zinc-100 truncate">{ch.name}</span>
                    <span className="text-xs font-mono text-zinc-500 hidden sm:inline truncate">
                      {ch.processName}
                    </span>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-zinc-300 shrink-0">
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

      {/* Bidirectional Input & Output Device Router (PC <-> Phone) */}
      <section className="lg:col-span-5 rounded-2xl bg-[#121215] border border-white/[0.07] p-6 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-white">Input &amp; Output Devices</h2>

          <div className="flex items-center p-1 rounded-xl bg-[#09090B] border border-white/[0.07]">
            <button
              type="button"
              onClick={() => setDeviceHost('pc')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                deviceHost === 'pc'
                  ? 'bg-gradient-to-r from-[#EA580C] to-[#C2410C] text-white'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <Laptop className="w-3.5 h-3.5" />
              PC
            </button>
            <button
              type="button"
              onClick={() => setDeviceHost('phone')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                deviceHost === 'phone'
                  ? 'bg-gradient-to-r from-[#EA580C] to-[#C2410C] text-white'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              Phone
            </button>
          </div>
        </div>

        {/* Outputs */}
        <div>
          <p className="text-xs font-medium text-zinc-400 mb-2.5 flex items-center gap-1.5">
            <Headphones className="w-3.5 h-3.5 text-[#FF7A33]" />
            Output Playback ({deviceHost === 'pc' ? 'Windows PC' : 'Android Phone'})
          </p>
          <div className="space-y-2">
            {hostOutputs.map((dev) => {
              const active = dev.id === activeOutputId;
              return (
                <button
                  key={dev.id}
                  type="button"
                  onClick={() => session.selectAudioDevice(deviceHost, 'output', dev.id)}
                  className={`w-full px-3.5 py-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                    active
                      ? 'bg-[#EA580C]/12 border-[#EA580C]/45 text-white'
                      : 'bg-[#18181D] border-white/[0.06] text-zinc-300 hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {dev.transport === 'Bluetooth' ? (
                      <Bluetooth className={`w-4 h-4 shrink-0 ${active ? 'text-[#FF8A3D]' : 'text-zinc-500'}`} />
                    ) : (
                      <Speaker className={`w-4 h-4 shrink-0 ${active ? 'text-[#FF8A3D]' : 'text-zinc-500'}`} />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{dev.name}</p>
                      <p className="text-[11px] text-zinc-500 font-mono tabular-nums mt-0.5">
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
        </div>

        {/* Inputs */}
        <div className="pt-5 border-t border-white/[0.07]">
          <p className="text-xs font-medium text-zinc-400 mb-2.5 flex items-center gap-1.5">
            <Mic className="w-3.5 h-3.5 text-[#FF7A33]" />
            Input Microphone ({deviceHost === 'pc' ? 'Windows PC' : 'Android Phone'})
          </p>
          <div className="space-y-2">
            {hostInputs.map((dev) => {
              const active = dev.id === activeInputId;
              return (
                <button
                  key={dev.id}
                  type="button"
                  onClick={() => session.selectAudioDevice(deviceHost, 'input', dev.id)}
                  className={`w-full px-3.5 py-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                    active
                      ? 'bg-[#EA580C]/12 border-[#EA580C]/45 text-white'
                      : 'bg-[#18181D] border-white/[0.06] text-zinc-300 hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Mic className={`w-4 h-4 shrink-0 ${active ? 'text-[#FF8A3D]' : 'text-zinc-500'}`} />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{dev.name}</p>
                      <p className="text-[11px] text-zinc-500 font-mono tabular-nums mt-0.5">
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
        </div>
      </section>
    </div>
  );
};
