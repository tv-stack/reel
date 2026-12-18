// @js-stack/reel/video: a video clip inside the video. Each frame of the composition shows the
// picture of the clip at the matching time, decoded with WebCodecs (demuxed with mediabunny) in
// software and converted to RGBA on the CPU, so the same frame gives the same pixels in every
// page, process and parallel run. The clip's sound joins the soundtrack. Import it from
// "@js-stack/reel/video"; the core never imports it.
import type { Node } from "@js-stack/renderer";
import type { Stage, StageNodeProps } from "./draw/stage.ts";

/** Where a clip plays on the timeline and which part of the file. */
export interface VideoTiming {
  /** Frame (of the stage it is made on) where the clip starts. Default 0. */
  from?: number;
  /** Seconds cut from the start of the file. Default 0. */
  trimStart?: number;
  /** Seconds of the file to play after `trimStart`. Default: to the end of the file. */
  duration?: number;
  /** Speed: 2 plays the file twice as fast, 0.5 at half speed. Default 1. */
  playbackRate?: number;
  /** Play the part again from `trimStart` when it ends, until the clip's node is hidden. Default false. */
  loop?: boolean;
  /** Gain of the clip's sound (1: as in the file, 0: silent). Default 1. */
  volume?: number;
  /** Leave the clip's sound out of the soundtrack. Default false. */
  muted?: boolean;
  /** Seconds of fade in and fade out of the clip's sound. Default 0. */
  fadeIn?: number;
  fadeOut?: number;
}

/** A loaded clip: its size and length, and the image URL of its picture at any frame. */
export interface VideoClip {
  readonly src: string;
  /** The picture's size in pixels. */
  readonly width: number;
  readonly height: number;
  /** Seconds of the file. */
  readonly fileDuration: number;
  /** Frames of the composition the clip plays before it ends (Infinity when it loops, or when it did not load). */
  readonly durationInFrames: number;
  /** Whether the file has a sound track (added to the soundtrack unless muted or at volume 0). */
  readonly hasAudio: boolean;
  /** Seconds into the file shown `frame` frames after the clip's start (`from`). */
  time(frame: number): number;
  /**
   * The image URL of the picture shown `frame` frames after the clip's start, for a node's `src`
   * (the last picture once the clip has ended, the first one before it starts).
   */
  at(frame: number): string;
}

/** A clip with an image node on the stage that follows the timeline on its own. */
export interface VideoNode extends VideoClip {
  readonly node: Node;
}

/** Props of {@link video}: where the clip plays, and the node's place and look. */
export interface VideoProps extends VideoTiming, Omit<StageNodeProps, "src" | "text"> {}

const PREFIX = "reel-video:";
let clips = 0;

/** What one stage knows of the clips loaded on it: the decoders behind the image URLs. */
interface Registry {
  decoders: Map<string, ClipDecoder>;
}
const registries = new WeakMap<object, Registry>();

/**
 * Loads a clip and returns how to show it: `clip.at(frame)` is the image URL of its picture
 * `frame` frames after its start. Use it for a node's `src` in a pose or in JSX. To place a node
 * that follows the timeline by itself, use {@link video}.
 */
export async function loadVideo(stage: Stage, src: string, timing: VideoTiming = {}): Promise<VideoClip> {
  const rate = timing.playbackRate ?? 1;
  if (!(rate > 0)) throw new Error(`video: playbackRate must be > 0 (got ${rate})`);
  const trimStart = timing.trimStart ?? 0;
  if (!(trimStart >= 0)) throw new Error(`video: trimStart must be >= 0 (got ${trimStart})`);
  if (timing.duration !== undefined && !(timing.duration > 0)) throw new Error(`video: duration must be > 0 (got ${timing.duration})`);
  const from = timing.from ?? 0;
  if (!Number.isInteger(from) || from < 0) throw new Error(`video: from must be a frame >= 0 (got ${from})`);
  const at = new Error().stack;
  const { fps } = stage.config;

  let registry = registries.get(stage.renderer);
  if (!registry) {
    const r: Registry = { decoders: new Map() };
    registries.set(stage.renderer, (registry = r));
    stage.source(PREFIX, (url) => {
      const rest = url.slice(PREFIX.length);
      const slash = rest.lastIndexOf("/");
      const decoder = r.decoders.get(rest.slice(0, slash));
      if (!decoder) return Promise.reject(new Error(`no clip for ${url}`));
      return decoder.picture(Number(rest.slice(slash + 1)));
    });
  }

  const id = String(clips++);
  const decoder = new ClipDecoder(src);
  registry.decoders.set(id, decoder);
  const info = await stage.ready(
    decoder.open().catch((e: Error) => {
      stage.fail({ code: "asset-failed", kind: "video", src, at, message: `video ${JSON.stringify(src)} did not load: ${e.message}` });
      return null;
    }),
  );
  const times = info?.times ?? [0];
  const first = times[0]!;
  const fileDuration = info?.duration ?? 0;
  const playable = Math.max(0, Math.min(fileDuration - trimStart, timing.duration ?? Infinity));
  const loop = timing.loop === true && playable > 0;
  // A clip that did not load (already an asset-failed) has no known end.
  const durationInFrames = loop || !info ? Infinity : Math.max(1, Math.round((playable / rate) * fps));

  /** Seconds into the file at `frame` frames after the start. */
  const time = (frame: number) => {
    let t = (Math.max(0, frame) / fps) * rate;
    if (loop) t %= playable;
    else t = Math.min(t, Math.max(0, playable - 1e-6));
    return trimStart + t;
  };
  /** The index of the picture shown at `t` seconds: the last one that starts at or before it. */
  const index = (t: number) => {
    // A frame's time is rounded in the file (to its time scale): a margin of 1 µs keeps a
    // picture that starts at exactly `t` from losing to rounding.
    const want = Math.max(t, first) + 1e-6;
    let lo = 0;
    let hi = times.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (times[mid]! <= want) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  const volume = timing.volume ?? 1;
  if (info?.hasAudio && !timing.muted && volume > 0) {
    // The sound plays while the clip does, and stops where the stage's timeline ends (a
    // sequence's end): seconds of the video.
    const left = Math.max(0, (stage.durationInFrames - from) / fps);
    const seconds = Math.min(left, loop ? Infinity : playable / rate);
    if (seconds > 0) {
      stage.audio({
        src,
        from,
        trimStart,
        volume,
        fadeIn: timing.fadeIn ?? 0,
        fadeOut: timing.fadeOut ?? 0,
        playbackRate: rate,
        duration: seconds,
        ...(loop ? { loop: true, loopLength: playable } : {}),
      });
    }
  }

  return {
    src,
    width: info?.width ?? 0,
    height: info?.height ?? 0,
    fileDuration,
    durationInFrames,
    hasAudio: info?.hasAudio ?? false,
    time,
    at: (frame) => `${PREFIX}${id}/${index(time(frame))}`,
  };
}

/**
 * A clip on an image node that follows the timeline of `stage` by itself: hidden before `from`,
 * then the picture of each frame (looped, or held on its last picture once it ends). Props place
 * the node (default: the clip's own size at 0, 0) and set its look (`fit`, `radius`, `alpha`...).
 */
export async function video(stage: Stage, src: string, props: VideoProps = {}, parent?: Node): Promise<VideoNode> {
  const { from, trimStart, duration, playbackRate, loop, volume, muted, fadeIn, fadeOut, ...look } = props;
  const clip = await loadVideo(stage, src, { from, trimStart, duration, playbackRate, loop, volume, muted, fadeIn, fadeOut });
  const start = from ?? 0;
  const node = stage.node(
    { w: clip.width, h: clip.height, name: `video ${src}`, ...look, hidden: true },
    parent,
  );
  // `reel check` reads when the clip has no new picture (a node shown past it shows a still).
  stage.annotate(node, { kind: "video", video: { src, end: stage.offset + start + clip.durationInFrames } });
  const hidden = look.hidden === true;
  stage.onFrame((frame) => {
    const on = !hidden && frame >= start;
    node.hidden = !on;
    if (on) node.src = clip.at(frame - start);
  });
  return Object.assign(clip, { node });
}

/** A decoder walking forward through the file, and the time of the last picture it gave. */
interface Cursor {
  samples: AsyncGenerator<import("mediabunny").VideoSample, void, unknown>;
  last: number;
  used: number;
}

/** At most this many decoders walk one file at once (one per run of a parallel render). */
const CURSORS = 8;

/** The pictures of one file: its frame times, and decoders that walk forward through them. */
class ClipDecoder {
  declare src: string;
  declare times: number[];
  declare input: import("mediabunny").Input | null;
  declare sink: import("mediabunny").VideoSampleSink | null;
  declare cursors: Cursor[];
  declare uses: number;
  declare queue: Promise<unknown>;

  constructor(src: string) {
    this.src = src;
    this.times = [];
    this.input = null;
    this.sink = null;
    this.cursors = [];
    this.uses = 0;
    this.queue = Promise.resolve();
  }

  async open(): Promise<{ times: number[]; duration: number; width: number; height: number; hasAudio: boolean }> {
    const { ALL_FORMATS, BlobSource, EncodedPacketSink, Input, VideoSampleSink } = await import("mediabunny");
    const res = await fetch(this.src);
    if (!res.ok) throw new Error(`could not load ${this.src} (${res.status})`);
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(await res.blob()) });
    this.input = input;
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("the file has no video track");
    if (!(await track.canDecode())) throw new Error(`this browser cannot decode its video (${await track.getCodecParameterString()})`);
    // Every picture's start time, in presentation order: a composition frame shows the last
    // picture that starts at or before its time.
    const times: number[] = [];
    for await (const p of new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) times.push(p.timestamp);
    times.sort((a, b) => a - b);
    if (!times.length) throw new Error("the file has no pictures");
    this.times = times;
    // Software decoding: a hardware decoder may give other pixels on another machine or process.
    this.sink = new VideoSampleSink(track, { hardwareAcceleration: "prefer-software" });
    const audio = await input.getPrimaryAudioTrack();
    return {
      times,
      duration: await track.computeDuration(),
      width: track.displayWidth,
      height: track.displayHeight,
      hasAudio: audio !== null,
    };
  }

  /** The picture at index `i`, as RGBA pixels. One at a time, in the order asked. */
  picture(i: number): Promise<{ source: ImageData; opaque: boolean }> {
    const work = this.queue.then(() => this.decode(i));
    this.queue = work.catch(() => {});
    return work;
  }

  async decode(i: number): Promise<{ source: ImageData; opaque: boolean }> {
    const sink = this.sink;
    const t = this.times[Math.max(0, Math.min(this.times.length - 1, i))];
    if (!sink || t === undefined) throw new Error(`video ${this.src} is not open`);
    // Walk on with the decoder whose last picture is closest before this one when it is a little
    // later (the next frames of a run); otherwise start a new one at it (it starts at the key frame
    // before it), closing the one used longest ago when there are too many. The runs of a
    // parallel render in one page ask in turn, each in order: each keeps its own decoder. Any
    // decoder gives the same pixels for a picture, so which one does changes nothing.
    let cursor: Cursor | undefined;
    for (const c of this.cursors) if (t > c.last && t - c.last <= 2 && (!cursor || c.last > cursor.last)) cursor = c;
    if (!cursor) {
      if (this.cursors.length >= CURSORS) {
        const old = this.cursors.reduce((a, b) => (b.used < a.used ? b : a));
        this.cursors.splice(this.cursors.indexOf(old), 1);
        await old.samples.return();
      }
      cursor = { samples: sink.samples(t), last: -Infinity, used: 0 };
      this.cursors.push(cursor);
    }
    cursor.used = ++this.uses;
    for (;;) {
      const next = await cursor.samples.next();
      if (next.done) {
        this.cursors.splice(this.cursors.indexOf(cursor), 1);
        throw new Error(`video ${this.src} has no picture at ${t} s`);
      }
      const sample = next.value;
      cursor.last = sample.timestamp;
      if (sample.timestamp + 1e-6 < t) {
        sample.close();
        continue;
      }
      const frame = sample.toVideoFrame();
      try {
        // RGBA on the CPU (the same bytes in every process), in sRGB.
        const { width, height } = frame.visibleRect!;
        const data = new Uint8ClampedArray(width * height * 4);
        await frame.copyTo(data, { format: "RGBA", colorSpace: "srgb" });
        return { source: new ImageData(data, width, height), opaque: true };
      } finally {
        frame.close();
        sample.close();
      }
    }
  }
}
