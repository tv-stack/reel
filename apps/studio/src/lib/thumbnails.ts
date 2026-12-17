// Small pictures of the composition's files for the asset list and the timeline. An image is shown
// from its own address; a video gets a frame taken once from a hidden <video> (near its start) and
// kept as a small JPEG data URL, so every row and clip that shows it shares one decode.
import { createSignal, createEffect, type Accessor } from "solid-js";

/** The longest side of a video thumbnail, in pixels: crisp at the timeline's and the asset list's sizes on a 2× screen. */
const THUMB = 160;
/** How long a video may take to give its first picture before it gets an icon instead. */
const TIMEOUT = 8000;

const videos = new Map<string, Promise<string | null>>();

/** A frame near the start of the video at `url`, as a JPEG data URL, or null when it cannot be read here. */
export function videoThumbnail(url: string): Promise<string | null> {
  let made = videos.get(url);
  if (!made) {
    made = grab(url);
    videos.set(url, made);
  }
  return made;
}

function grab(url: string): Promise<string | null> {
  if (typeof document === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const video = document.createElement("video");
    let settled = false;
    const done = (value: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      resolve(value);
    };
    const timer = setTimeout(() => done(null), TIMEOUT);
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    // The file comes from the composition's own server, which allows the studio's origin: the
    // canvas stays readable.
    video.crossOrigin = "anonymous";
    video.addEventListener("error", () => done(null), { once: true });
    video.addEventListener(
      "loadedmetadata",
      () => {
        // A little way in: the very first frame of many clips is black.
        video.currentTime = Math.min(0.5, (video.duration || 0) / 10);
      },
      { once: true },
    );
    video.addEventListener(
      "seeked",
      () => {
        try {
          const k = Math.min(1, THUMB / Math.max(video.videoWidth, video.videoHeight, 1));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(video.videoWidth * k));
          canvas.height = Math.max(1, Math.round(video.videoHeight * k));
          canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
          done(canvas.toDataURL("image/jpeg", 0.82));
        } catch {
          done(null);
        }
      },
      { once: true },
    );
    video.src = url;
  });
}

/** What a thumbnail shows: an image's address, a video's captured frame, or null (an icon then). */
export function createThumbnail(source: Accessor<{ kind: string; url: string | null } | null>): Accessor<string | null> {
  const [thumb, setThumb] = createSignal<string | null>(null, { ownedWrite: true });
  let turn = 0;
  createEffect(source, (s) => {
    const mine = ++turn;
    if (!s?.url) return void setThumb(null);
    if (s.kind === "image") return void setThumb(s.url);
    if (s.kind !== "video") return void setThumb(null);
    setThumb(null);
    void videoThumbnail(s.url).then((data) => {
      if (mine === turn) setThumb(data);
    });
  });
  return thumb;
}
