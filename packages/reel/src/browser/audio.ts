// The soundtrack: the composition's audio tracks decoded, placed, trimmed, faded and mixed with an
// OfflineAudioContext (exact and the same on every run), then encoded with WebCodecs.
import { normalizeAudioTrack, type AudioTrack } from "../core/audio.ts";

export const SAMPLE_RATE = 48000;
const CHANNELS = 2;

/**
 * Mixes `tracks` into one stereo buffer as long as the frames `from` to `to` of the video
 * (`fps`), or `null` when there is no track.
 */
export async function mixAudio(
  tracks: readonly AudioTrack[],
  fps: number,
  from: number,
  to: number,
): Promise<AudioBuffer | null> {
  if (!tracks.length) return null;
  const length = Math.max(1, Math.round(((to - from) / fps) * SAMPLE_RATE));
  const ctx = new OfflineAudioContext({ numberOfChannels: CHANNELS, length, sampleRate: SAMPLE_RATE });
  const files = new Map<string, Promise<AudioBuffer>>();
  const decode = (src: string) => {
    let p = files.get(src);
    if (!p) {
      p = fetch(src).then(async (res) => {
        if (!res.ok) throw new Error(`reel: could not load audio ${src} (${res.status})`);
        return ctx.decodeAudioData(await res.arrayBuffer());
      });
      files.set(src, p);
    }
    return p;
  };
  const videoEnd = (to - from) / fps;
  for (const raw of tracks) {
    const t = normalizeAudioTrack(raw);
    const buffer = await decode(t.src);
    // Where the track starts in this render, and how much of the file it plays.
    let start = (t.from - from) / fps;
    let offset = t.trimStart;
    let playable = Math.max(0, buffer.duration - t.trimStart);
    if (t.duration !== null) playable = Math.min(playable, t.duration);
    const trackLength = playable; // the track's own length, which the fades are counted on
    if (start < 0) {
      offset -= start;
      playable += start;
      start = 0;
    }
    playable = Math.min(playable, videoEnd - start);
    if (playable <= 0) continue;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    // The fades are on the track's own timeline: a render of a part of the video hears the same
    // gain at the same frame as the whole video.
    const at = (trackTime: number) => start + (trackTime - (offset - t.trimStart));
    const g = gain.gain;
    g.setValueAtTime(t.volume, 0);
    if (t.fadeIn > 0) {
      g.setValueAtTime(0, Math.max(0, at(0)));
      g.linearRampToValueAtTime(t.volume, Math.max(0, at(t.fadeIn)));
    }
    if (t.fadeOut > 0) {
      g.setValueAtTime(t.volume, Math.max(0, at(trackLength - t.fadeOut)));
      g.linearRampToValueAtTime(0, Math.max(0, at(trackLength)));
    }
    source.connect(gain).connect(ctx.destination);
    source.start(start, offset, playable);
  }
  return ctx.startRendering();
}

/** One encoded audio packet. */
export interface EncodedAudio {
  data: Uint8Array;
  key: boolean;
  /** Microseconds. */
  timestamp: number;
  duration: number;
}

export interface AudioEncodeResult {
  /** `aac` (when the browser has an AAC encoder) or `opus`. */
  codec: "aac" | "opus";
  /** The WebCodecs codec string. */
  codecString: string;
  sampleRate: number;
  numberOfChannels: number;
  description: Uint8Array | null;
}

/** Encodes a mixed buffer (AAC if the browser can, else Opus); `emit` gets the packets in order. */
export async function encodeAudio(
  buffer: AudioBuffer,
  bitrate: number,
  emit: (packets: EncodedAudio[]) => void | Promise<void>,
): Promise<AudioEncodeResult> {
  const base = { sampleRate: buffer.sampleRate, numberOfChannels: buffer.numberOfChannels, bitrate };
  let codec: AudioEncodeResult["codec"] = "aac";
  let config: AudioEncoderConfig = { ...base, codec: "mp4a.40.2" };
  if (!(await AudioEncoder.isConfigSupported(config)).supported) {
    codec = "opus";
    config = { ...base, codec: "opus" };
    if (!(await AudioEncoder.isConfigSupported(config)).supported) {
      throw new Error("reel: this browser can encode neither AAC nor Opus audio");
    }
  }
  let description: Uint8Array | null = null;
  let failed: Error | null = null;
  const out: EncodedAudio[] = [];
  const encoder = new AudioEncoder({
    output(chunk, meta) {
      const d = meta?.decoderConfig?.description;
      if (d && !description) {
        description = ArrayBuffer.isView(d)
          ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice()
          : new Uint8Array(d).slice();
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      out.push({ data, key: chunk.type === "key", timestamp: chunk.timestamp, duration: chunk.duration ?? 0 });
    },
    error(e) {
      failed = e instanceof Error ? e : new Error(String(e));
    },
  });
  encoder.configure(config);
  const channels = buffer.numberOfChannels;
  const step = 4800;
  for (let i = 0; i < buffer.length; i += step) {
    const frames = Math.min(step, buffer.length - i);
    const planar = new Float32Array(frames * channels);
    for (let c = 0; c < channels; c++) planar.set(buffer.getChannelData(c).subarray(i, i + frames), c * frames);
    const data = new AudioData({
      format: "f32-planar",
      sampleRate: buffer.sampleRate,
      numberOfFrames: frames,
      numberOfChannels: channels,
      timestamp: Math.round((i / buffer.sampleRate) * 1e6),
      data: planar,
    });
    encoder.encode(data);
    data.close();
    if (failed) throw failed;
  }
  await encoder.flush();
  encoder.close();
  if (failed) throw failed;
  await emit(out);
  return {
    codec,
    codecString: String(config.codec),
    sampleRate: buffer.sampleRate,
    numberOfChannels: channels,
    description,
  };
}
