// Synced Web Audio preview playback and waveform peak extraction for Reel Studio.
// Decodes audio tracks lazily (via OfflineAudioContext so waveforms render even before a user
// gesture), caches decoded buffers by resolved URL, schedules tracks with trimStart, playbackRate,
// loop, volume and fadeIn/fadeOut in sync with the playhead, and fails gracefully in headless or
// audio-less environments.
import type { AudioTrackSnapshot } from "../api/types.ts";

/** Normalized amplitude peaks (0..1) extracted from an audio file, plus its full duration in seconds. */
export interface WaveformData {
  readonly peaks: readonly number[];
  readonly duration: number;
}

/** Resolves a composition audio `src` (e.g. `"/music.mp3"`) against the composition player's URL. */
export function resolveAudioUrl(src: string, baseUrl: string): string {
  if (/^(?:https?:|blob:|data:)/i.test(src)) return src;
  try {
    return new URL(src.replace(/^\/+/, ""), baseUrl).href;
  } catch {
    return src;
  }
}

/** Extracts `buckets` normalized peak amplitudes (0..1) across all channels of `buffer`. */
export function extractPeaks(
  buffer: { numberOfChannels: number; length: number; duration: number; getChannelData(ch: number): Float32Array },
  buckets = 512,
): WaveformData {
  const count = Math.max(1, Math.min(buckets, buffer.length || 1));
  const peaks = Array.from({ length: count }, () => 0);
  const channels = Math.max(0, buffer.numberOfChannels);
  if (!channels || !buffer.length) return { peaks, duration: buffer.duration || 0 };
  const step = buffer.length / count;
  let globalMax = 0;
  for (let ch = 0; ch < channels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < count; i++) {
      const start = Math.floor(i * step);
      const end = Math.max(start + 1, Math.min(data.length, Math.floor((i + 1) * step)));
      // Stride long buckets so decoding a multi-minute song stays instant on the main thread.
      const stride = Math.max(1, Math.floor((end - start) / 64));
      let peak = 0;
      for (let j = start; j < end; j += stride) {
        const v = Math.abs(data[j]!);
        if (v > peak) peak = v;
      }
      if (peak > peaks[i]!) peaks[i] = peak;
      if (peak > globalMax) globalMax = peak;
    }
  }
  if (globalMax > 0) {
    const scale = 1 / globalMax;
    for (let i = 0; i < count; i++) peaks[i] = Math.min(1, peaks[i]! * scale);
  }
  return { peaks, duration: buffer.duration };
}

/**
 * Samples `bars` peak amplitudes (0..1) from `data` for a timeline clip's trimmed/looped window.
 * Pure arithmetic so the timeline draws accurate trimmed waveforms at any zoom level.
 */
export function sampleWaveform(
  data: WaveformData,
  trimStart: number,
  clipDurationSec: number,
  playbackRate: number,
  loop: boolean,
  loopLength: number | undefined,
  bars: number,
): number[] {
  const n = Math.max(0, Math.floor(bars));
  if (!n) return [];
  const out = Array.from({ length: n }, () => 0);
  if (!data.peaks.length || data.duration <= 0 || clipDurationSec <= 0) return out;
  const rate = playbackRate > 0 ? playbackRate : 1;
  const fileLeft = Math.max(0, data.duration - trimStart);
  const loopSpan = loop ? Math.min(fileLeft, loopLength ?? fileLeft) : 0;
  const peaks = data.peaks;
  const total = peaks.length;
  for (let i = 0; i < n; i++) {
    const t0 = ((i / n) * clipDurationSec) * rate;
    const t1 = (((i + 1) / n) * clipDurationSec) * rate;
    const mapTime = (t: number): number | null => {
      if (loop && loopSpan > 0) return trimStart + (t % loopSpan);
      const pos = trimStart + t;
      return pos <= data.duration ? pos : null;
    };
    const p0 = mapTime(t0);
    if (p0 === null) continue;
    const p1 = mapTime(t1) ?? data.duration;
    const a = Math.max(0, Math.min(total - 1, Math.floor((p0 / data.duration) * total)));
    const b = Math.max(a + 1, Math.min(total, Math.ceil((Math.max(p0, p1) / data.duration) * total)));
    let max = 0;
    for (let j = a; j < b; j++) if (peaks[j]! > max) max = peaks[j]!;
    out[i] = max;
  }
  return out;
}

export interface AudioEngine {
  /** Decodes unseen audio tracks and emits waveform peaks as each completes. */
  prepare(tracks: readonly AudioTrackSnapshot[], baseUrl: string, onWaveform: (src: string, data: WaveformData) => void): void;
  /** Starts Web Audio playback synced to `frame` at `fps`. */
  play(
    tracks: readonly AudioTrackSnapshot[],
    baseUrl: string,
    frame: number,
    fps: number,
    durationInFrames: number,
    mutedIndices: ReadonlySet<number>,
  ): void;
  /** Stops all currently playing audio nodes. */
  stop(): void;
  /** Updates master volume (`0..1`) and mute immediately. */
  setMaster(volume: number, muted: boolean): void;
  /** Updates per-track mute gains immediately while playing. */
  setMutedTracks(mutedIndices: ReadonlySet<number>): void;
  /** Plays a brief (~60ms) audio scrub preview at `frame` when AudioContext is active and unmuted. */
  scrub(tracks: readonly AudioTrackSnapshot[], baseUrl: string, frame: number, fps: number, mutedIndices: ReadonlySet<number>): void;
  /** Disposes the AudioContext and clears cached buffers. */
  dispose(): void;
}

interface ActiveSource {
  trackIndex: number;
  source: AudioBufferSourceNode;
  muteGain: GainNode;
}

const AudioCtor = (): (typeof AudioContext) | null => {
  const g = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
};

const OfflineCtor = (): (typeof OfflineAudioContext) | null => {
  const g = globalThis as unknown as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext };
  return g.OfflineAudioContext ?? g.webkitOfflineAudioContext ?? null;
};

/** Creates a browser Web Audio engine for synced studio playback and waveform decoding. */
export function createAudioEngine(): AudioEngine {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let volume = 1;
  let muted = false;
  let playToken = 0;
  let lastScrubAt = 0;

  const buffers = new Map<string, AudioBuffer>();
  const waveforms = new Map<string, WaveformData>();
  const loading = new Map<string, Promise<AudioBuffer | null>>();
  const active: ActiveSource[] = [];

  const ensureContext = (): AudioContext | null => {
    if (ctx) return ctx;
    const Ctor = AudioCtor();
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      master.connect(ctx.destination);
      return ctx;
    } catch {
      ctx = null;
      master = null;
      return null;
    }
  };

  const decodeBytes = async (bytes: ArrayBuffer): Promise<AudioBuffer | null> => {
    // Prefer OfflineAudioContext for decoding so waveforms load without needing a user gesture or hardware output.
    const Off = OfflineCtor();
    if (Off) {
      try {
        const offline = new Off(1, 1, 44100);
        return await offline.decodeAudioData(bytes.slice(0));
      } catch {
        // Fall through to AudioContext if OfflineAudioContext fails.
      }
    }
    const c = ensureContext();
    if (!c) return null;
    try {
      return await c.decodeAudioData(bytes.slice(0));
    } catch {
      return null;
    }
  };

  const loadBuffer = (url: string): Promise<AudioBuffer | null> => {
    const cached = buffers.get(url);
    if (cached) return Promise.resolve(cached);
    let inflight = loading.get(url);
    if (!inflight) {
      inflight = (async () => {
        try {
          if (typeof fetch !== "function") return null;
          const res = await fetch(url);
          if (!res.ok) return null;
          const decoded = await decodeBytes(await res.arrayBuffer());
          if (!decoded) return null;
          buffers.set(url, decoded);
          waveforms.set(url, extractPeaks(decoded));
          return decoded;
        } catch {
          return null;
        } finally {
          loading.delete(url);
        }
      })();
      loading.set(url, inflight);
    }
    return inflight;
  };

  const stopActive = () => {
    for (const entry of active.splice(0)) {
      try {
        entry.source.stop();
      } catch {
        // Already stopped.
      }
      try {
        entry.source.disconnect();
        entry.muteGain.disconnect();
      } catch {
        // Ignore disconnect errors.
      }
    }
  };

  const scheduleTrack = (
    c: AudioContext,
    dest: AudioNode,
    track: AudioTrackSnapshot,
    trackIndex: number,
    buffer: AudioBuffer,
    tNow: number,
    videoDuration: number,
    isMuted: boolean,
    maxPlaySec?: number,
  ) => {
    const rate = track.playbackRate && track.playbackRate > 0 ? track.playbackRate : 1;
    const trimStart = Math.max(0, track.trimStart ?? 0);
    const fileLeft = Math.max(0, buffer.duration - trimStart);
    const loopLength = track.loop ? Math.min(fileLeft, track.loopLength ?? fileLeft) : 0;
    const trackStart = Math.max(0, track.from) / (videoDuration > 0 ? 1 : 1); // trackStart passed in seconds by caller
    void trackStart;
    const baseVol = Math.max(0, track.volume ?? 1);
    const fadeIn = Math.max(0, track.fadeIn ?? 0);
    const fadeOut = Math.max(0, track.fadeOut ?? 0);

    let playLength = track.loop && loopLength > 0 ? Infinity : fileLeft / rate;
    if (track.duration !== undefined && Number.isFinite(track.duration)) playLength = Math.min(playLength, Math.max(0, track.duration));
    if (!Number.isFinite(playLength)) playLength = Math.max(0, videoDuration - track.from);
    const trackLength = playLength;

    let startDelay = track.from - tNow;
    let skipped = 0;
    if (startDelay < 0) {
      skipped = -startDelay;
      startDelay = 0;
    }
    let playable = Math.min(playLength - skipped, Math.max(0, videoDuration - (tNow + startDelay)));
    if (maxPlaySec !== undefined) playable = Math.min(playable, maxPlaySec);
    if (playable <= 0.002) return;

    const source = c.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    let offset = trimStart + skipped * rate;
    if (track.loop && loopLength > 0) {
      source.loop = true;
      source.loopStart = trimStart;
      source.loopEnd = trimStart + loopLength;
      offset = trimStart + ((skipped * rate) % loopLength);
    } else if (offset >= buffer.duration) {
      return;
    }

    const envGain = c.createGain();
    const muteGain = c.createGain();
    muteGain.gain.value = isMuted ? 0 : 1;

    const nowTime = c.currentTime;
    const startAt = nowTime + startDelay;
    const at = (trackTime: number) => nowTime + startDelay + (trackTime - skipped);
    const g = envGain.gain;
    g.setValueAtTime(baseVol, nowTime);
    if (fadeIn > 0 && skipped < fadeIn) {
      const startVol = skipped > 0 ? (skipped / fadeIn) * baseVol : 0;
      g.setValueAtTime(startVol, Math.max(nowTime, startAt));
      g.linearRampToValueAtTime(baseVol, Math.max(nowTime, at(fadeIn)));
    }
    if (fadeOut > 0 && trackLength > 0) {
      const fadeStart = Math.max(0, trackLength - fadeOut);
      if (skipped < trackLength) {
        const rampFrom = Math.max(nowTime, at(fadeStart));
        const rampTo = Math.max(rampFrom, at(trackLength));
        if (skipped > fadeStart) {
          const curVol = Math.max(0, (1 - (skipped - fadeStart) / fadeOut) * baseVol);
          g.setValueAtTime(curVol, nowTime);
        } else {
          g.setValueAtTime(baseVol, rampFrom);
        }
        g.linearRampToValueAtTime(0, rampTo);
      }
    }

    source.connect(envGain);
    envGain.connect(muteGain);
    muteGain.connect(dest);

    try {
      if (source.loop) {
        source.start(startAt, offset);
        source.stop(startAt + playable);
      } else {
        source.start(startAt, offset, playable * rate);
      }
      const entry: ActiveSource = { trackIndex, source, muteGain };
      active.push(entry);
      source.addEventListener("ended", () => {
        const idx = active.indexOf(entry);
        if (idx >= 0) active.splice(idx, 1);
        try {
          source.disconnect();
          envGain.disconnect();
          muteGain.disconnect();
        } catch {
          // Ignore.
        }
      }, { once: true });
    } catch {
      // Ignore Web Audio scheduling errors in restricted environments.
    }
  };

  return {
    prepare(tracks, baseUrl, onWaveform) {
      const seen = new Set<string>();
      for (const track of tracks) {
        if (!track.src || seen.has(track.src)) continue;
        seen.add(track.src);
        const url = resolveAudioUrl(track.src, baseUrl);
        const existing = waveforms.get(url);
        if (existing) {
          onWaveform(track.src, existing);
          continue;
        }
        void loadBuffer(url).then((buf) => {
          if (!buf) return;
          const wf = waveforms.get(url);
          if (wf) onWaveform(track.src, wf);
        });
      }
    },

    play(tracks, baseUrl, frame, fps, durationInFrames, mutedIndices) {
      const token = ++playToken;
      stopActive();
      if (!tracks.length) return;
      const c = ensureContext();
      if (!c || !master) return;
      const safeFps = Math.max(1, fps);
      const tStart = frame / safeFps;
      const videoDuration = durationInFrames / safeFps;
      const startedWall = performance.now();

      if (c.state === "suspended") void c.resume().catch(() => {});

      const readyNow: { track: AudioTrackSnapshot; index: number; buffer: AudioBuffer }[] = [];
      const pending: { track: AudioTrackSnapshot; index: number; url: string }[] = [];
      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i]!;
        const url = resolveAudioUrl(track.src, baseUrl);
        const buf = buffers.get(url);
        if (buf) readyNow.push({ track, index: i, buffer: buf });
        else pending.push({ track, index: i, url });
      }
      for (const item of readyNow) {
        scheduleTrack(
          c,
          master,
          { ...item.track, from: item.track.from / safeFps },
          item.index,
          item.buffer,
          tStart,
          videoDuration,
          mutedIndices.has(item.index),
        );
      }
      for (const item of pending) {
        void loadBuffer(item.url).then((buf) => {
          if (!buf || token !== playToken || !ctx || !master) return;
          const elapsed = (performance.now() - startedWall) / 1000;
          scheduleTrack(
            ctx,
            master,
            { ...item.track, from: item.track.from / safeFps },
            item.index,
            buf,
            tStart + elapsed,
            videoDuration,
            mutedIndices.has(item.index),
          );
        });
      }
    },

    stop() {
      playToken++;
      stopActive();
    },

    setMaster(nextVolume, nextMuted) {
      volume = Math.max(0, Math.min(1, nextVolume));
      muted = nextMuted;
      if (master && ctx) {
        try {
          master.gain.setValueAtTime(muted ? 0 : volume, ctx.currentTime);
        } catch {
          master.gain.value = muted ? 0 : volume;
        }
      }
    },

    setMutedTracks(mutedIndices) {
      if (!ctx) return;
      for (const entry of active) {
        const next = mutedIndices.has(entry.trackIndex) ? 0 : 1;
        try {
          entry.muteGain.gain.setValueAtTime(next, ctx.currentTime);
        } catch {
          entry.muteGain.gain.value = next;
        }
      }
    },

    scrub(tracks, baseUrl, frame, fps, mutedIndices) {
      if (muted || volume <= 0 || !tracks.length || !ctx || !master || ctx.state !== "running") return;
      const now = performance.now();
      if (now - lastScrubAt < 55) return;
      lastScrubAt = now;
      stopActive();
      const safeFps = Math.max(1, fps);
      const tNow = frame / safeFps;
      for (let i = 0; i < tracks.length; i++) {
        if (mutedIndices.has(i)) continue;
        const track = tracks[i]!;
        const buf = buffers.get(resolveAudioUrl(track.src, baseUrl));
        if (!buf) continue;
        const trackStart = track.from / safeFps;
        if (tNow < trackStart) continue;
        scheduleTrack(ctx, master, { ...track, from: trackStart }, i, buf, tNow, tNow + 0.08, false, 0.06);
      }
    },

    dispose() {
      playToken++;
      stopActive();
      buffers.clear();
      waveforms.clear();
      loading.clear();
      if (ctx) {
        void ctx.close().catch(() => {});
        ctx = null;
        master = null;
      }
    },
  };
}
