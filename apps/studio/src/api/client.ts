// The studio server's API. Every call resolves to what the server answered or rejects with an
// `ApiError` that keeps the server's code and details (the etag on disk after a conflict).
import type {
  Asset,
  CompositionInfo,
  CreateCompositionRequest,
  FileText,
  PatchOp,
  PatchResult,
  ReelProblem,
  RenderJob,
  RenderRequest,
  Scene,
  SceneSnapshot,
  StudioEvent,
} from "./types.ts";

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, unknown>;
  constructor(code: string, message: string, status: number, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/** Whether a call failed because a file changed on disk since it was read. */
export const isConflict = (e: unknown): e is ApiError => e instanceof ApiError && e.code === "etag-mismatch";

export interface Etags {
  etag?: string;
  dataEtag?: string;
}

export interface StudioApi {
  compositions(): Promise<CompositionInfo[]>;
  createComposition(request: CreateCompositionRequest): Promise<CompositionInfo>;
  inspect(id: string, snapshot: SceneSnapshot): Promise<Scene>;
  readFile(id: string, path: string): Promise<FileText>;
  writeFile(id: string, path: string, text: string, etag: string): Promise<{ path: string; etag: string; version: number }>;
  patch(id: string, op: PatchOp, etags: Etags): Promise<PatchResult>;
  assets(id: string): Promise<Asset[]>;
  upload(id: string, name: string, data: Blob, overwrite?: boolean): Promise<Asset>;
  mapError(id: string, error: ReelProblem): Promise<ReelProblem>;
  render(id: string, request: RenderRequest): Promise<RenderJob>;
  cancelRender(id: string, jobId: string): Promise<void>;
  /** Follows the server's events; `onOpen` runs on each (re)connection. Returns the function that stops. */
  events(onEvent: (event: StudioEvent) => void, onOpen: () => void, onLost: () => void): () => void;
}

export function createApi(base = "", fetcher: typeof fetch = (...a) => fetch(...a)): StudioApi {
  async function call<T>(path: string, params: Record<string, string | undefined>, init?: RequestInit): Promise<T> {
    const query = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined) query.set(k, v);
    const q = query.toString();
    let res: Response;
    try {
      res = await fetcher(`${base}${path}${q ? `?${q}` : ""}`, init);
    } catch (e) {
      throw new ApiError("offline", (e as Error).message, 0);
    }
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      const error = (body?.error ?? {}) as Record<string, unknown>;
      throw new ApiError(String(error.code ?? "internal"), String(error.message ?? res.statusText), res.status, error);
    }
    return body as T;
  }
  const post = (value: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value) });
  // Consume an early `<head>` prefetch of `/api/compositions` once when no custom base/fetcher was passed.
  const takeBoot = () => {
    if (base || typeof globalThis === "undefined") return null;
    const g = globalThis as { reelBoot?: Promise<unknown> };
    const p = g.reelBoot;
    if (!p) return null;
    g.reelBoot = undefined;
    return p;
  };

  return {
    compositions: async () => {
      const boot = takeBoot();
      if (boot) {
        const list = await boot.catch(() => null);
        if (Array.isArray(list)) return list as CompositionInfo[];
      }
      return call("/api/compositions", {});
    },
    createComposition: async (request) => (await call<{ composition: CompositionInfo }>("/api/compositions", {}, post(request))).composition,
    inspect: (id, snapshot) => call("/api/inspect", { id }, post({ snapshot })),
    readFile: (id, path) => call("/api/file", { id, path }),
    writeFile: (id, path, text, etag) => call("/api/file", { id, path }, post({ text, etag })),
    patch: (id, op, etags) => call("/api/patch", { id }, post({ ...op, ...etags })),
    assets: async (id) => (await call<{ assets: Asset[] }>("/api/assets", { id })).assets,
    upload: async (id, name, data, overwrite) =>
      (
        await call<{ asset: Asset }>(
          "/api/assets",
          { id, name, overwrite: overwrite ? "1" : undefined },
          { method: "POST", headers: { "content-type": data.type && data.type !== "application/json" ? data.type : "application/octet-stream" }, body: data },
        )
      ).asset,
    mapError: (id, error) => call("/api/error", { id }, post(error)),
    render: (id, request) => call("/api/render", { id }, post(request)),
    cancelRender: async (id, jobId) => void (await call("/api/render", { id, jobId }, { method: "DELETE" })),
    events(onEvent, onOpen, onLost) {
      const source = new EventSource(`${base}/events`);
      source.addEventListener("open", onOpen);
      source.addEventListener("error", onLost);
      source.addEventListener("message", (e) => onEvent(JSON.parse(e.data as string) as StudioEvent));
      return () => source.close();
    },
  };
}
