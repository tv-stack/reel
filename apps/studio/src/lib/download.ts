// Hands a file to the user: a download through a link the page clicks (the one DOM element the
// studio makes for it; the UI itself is drawn with tv-ui), or, on a touch device that can share
// files, the system's share sheet (save to the photos, send to an app), with the download as the
// fallback. A share needs the user's own press, so a finished export waits in `ready` for the
// Share button of the export dialog instead of opening the sheet by itself.
import { cell } from "./cell.ts";
import { COARSE } from "./device.ts";

export function download(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const fileOf = (name: string, blob: Blob) => new File([blob], name.split("/").pop() || name, { type: blob.type || "application/octet-stream" });

/** Whether this browser's share sheet takes this file (the Web Share API with files). */
export function canShareFile(name: string, blob: Blob): boolean {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
  try {
    return navigator.canShare({ files: [fileOf(name, blob)] });
  } catch {
    return false;
  }
}

/** The last export that waits to be shared, by its file name. */
export const ready = cell<{ name: string; blob: Blob } | null>(null);

/**
 * Hands a finished export over: on a touch device whose share sheet takes it, it waits in `ready`
 * for the Share button; elsewhere it downloads at once.
 */
export function deliver(name: string, blob: Blob): void {
  if (COARSE && canShareFile(name, blob)) ready.set({ name, blob });
  else download(name, blob);
}

/**
 * Opens the share sheet with the file, from a press. Resolves "shared", "canceled" (the person closed
 * the sheet) or "downloaded" (no share sheet, or it failed: the file downloads instead).
 */
export async function shareFile(name: string, blob: Blob): Promise<"shared" | "canceled" | "downloaded"> {
  if (canShareFile(name, blob)) {
    try {
      await navigator.share({ files: [fileOf(name, blob)], title: name });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "canceled";
    }
  }
  download(name, blob);
  return "downloaded";
}
