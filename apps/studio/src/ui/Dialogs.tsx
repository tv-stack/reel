// The dialogs: new project (from template or pasted/imported code), export with its progress, the
// problems, the keyboard shortcuts, and the questions only the user can answer.
import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack, type Element } from "solid-js";
import { Box, Focusable, HostList, useActiveNode, useFocus, useViewport, type Color, type HostLayout, type HostNode } from "@tv-ui/base";
import { Button, ColorPicker, Dialog, Input, NumberInput, Popover, Progress, Select, Tabs, ThemeProvider, useTheme } from "@tv-ui/component";
import { tabsIndicator } from "@tv-ui/component/tabs/indicator";
import { dragToClose } from "@tv-ui/component/dialog/drag";
import { dialogResize } from "@tv-ui/component/dialog/resize";
import { ApiError } from "../api/client.ts";
import type { ExportKind, ExportQuality, ProjectTemplate, RenderJob, RenderRequest } from "../api/types.ts";
import { t, type MessageKey } from "../i18n/index.ts";
import { baseName, EXPORT_KINDS, EXPORT_QUALITIES, EXPORT_SCALES, exportRequest, GIF_FPS, hasQuality, isRange, outputName, retarget } from "../model/export.ts";
import {
  buildCreateRequest,
  FPS_OPTIONS,
  isValidHex,
  presetOf,
  RESOLUTION_PRESETS,
  stemFromFileName,
  validateDimensions,
  validateProjectName,
  type ResolutionPreset,
} from "../model/project.ts";
import { parseColor, shortColor } from "../model/props.ts";
import type { Question, Studio } from "../studio.ts";
import { keys } from "./Bars.tsx";
import { parseGitHubUrl } from "../lib/github.ts";
import { COARSE } from "../lib/device.ts";
import { download, ready, shareFile } from "../lib/download.ts";
import { Label } from "./parts.tsx";
import { fieldStyle, LINE, metrics, MONO, pickerFrame, useLook } from "../theme.ts";

const WIDTH = metrics.dialog;
const PAD = metrics.dialogPad;
/** Duration of tv-ui's drag-to-close fall animation (`FALL` in `@tv-ui/base/dialog/drag`). */
const DRAG_FALL_MS = 220;

/**
 * A dialog's width on this screen, and its body's: the width asked for in a window that has room,
 * the window less a margin in a narrow one, and the whole stage on a touch screen, where a dialog
 * docks at the bottom as a sheet (tv-ui's `dragToClose`). Read once, as the dialog opens.
 */
export function useDialogFit(width: number, pad: number = PAD): DialogFit {
  const theme = useTheme();
  const viewport = useViewport();
  const stage = untrack(viewport);
  const w = COARSE ? stage.width : Math.min(width, stage.width - 16);
  // What the panel holds besides its body (the pill, the title, the footer, the padding), measured
  // from its layout, and the body's height it was laid out with. With the room above the panel, the
  // body's height is what keeps the whole panel on the screen: a phone held sideways, the keyboard up.
  const [chrome, setChrome] = createSignal(0, { ownedWrite: true });
  const [content, setContent] = createSignal(0, { ownedWrite: true });
  let shown: number | undefined;
  const room = () => Math.max(metrics.dialogBody, viewport().height - theme.spacing.xl - chrome());
  const give = (height: number | undefined) => (shown = height);
  return {
    width: w,
    inner: w - 2 * pad,
    // A body that scrolls keeps under 70% of the stage, so its header and its pill stay in view.
    body: (height: number) => give(Math.max(metrics.dialogBody, Math.min(height, Math.round(stage.height * 0.7), room()))) as number,
    fits: () => give(content() > room() ? room() : undefined),
    layout: (l: HostLayout) => setChrome(Math.max(0, l.height - (shown ?? content()))),
    content: (l: HostLayout) => setContent(l.height),
  };
}

/**
 * The eased height of a dialog, where a mouse works it. A touch screen docks it at the bottom as a
 * sheet whose body `useDialogFit` keeps on the screen; it measures the panel's height around the body,
 * which an eased panel caps at the screen's height and so hides. There the height follows at once.
 */
const RESIZE = () => (COARSE ? undefined : dialogResize());

/** A dialog's size on this screen (`useDialogFit`). */
export interface DialogFit {
  /** The panel's width. */
  width: number;
  /** The body's width, inside the padding. */
  inner: number;
  /** The height of a body that scrolls, `height` at most: no more than the screen has room for. */
  body: (height: number) => number;
  /** For a body that scrolls only when the panel would not fit the screen: its height then, else undefined. */
  fits: () => number | undefined;
  /** The panel's `onLayout`, for `body` and `fits`. */
  layout: (layout: HostLayout) => void;
  /** The body content's `onLayout`, for `fits`. */
  content: (layout: HostLayout) => void;
}

/**
 * Keeps a `<Dialog>` mounted across its enter and exit transitions before calling `onDone`:
 * - Starts with `open = false` and flips to `true` right after mount so `createPresence` plays the
 *   slide-in enter animation.
 * - On close (button, Escape, outside press, or drag-to-close pill), sets `open = false` and waits
 *   for tv-ui's exit transition (`theme.motion.duration`, or `DRAG_FALL_MS` on `"dismiss"`) to
 *   finish before invoking `onDone` so `<Show>` does not unmount the dialog mid-animation.
 */
export function useDialogPresence(onDone: () => void, canClose?: () => boolean) {
  const theme = useTheme();
  const [open, setOpen] = createSignal(false, { ownedWrite: true });
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  queueMicrotask(() => {
    if (!closed) setOpen(true);
  });
  onCleanup(() => {
    closed = true;
    clearTimeout(timer);
  });

  const finish = (after: () => void, reason?: string, force = false) => {
    if (closed || (!force && canClose?.() === false)) return;
    closed = true;
    setOpen(false);
    const ms = Math.max(theme.motion.duration ?? 0, reason === "dismiss" ? DRAG_FALL_MS : 0);
    if (ms > 0) timer = setTimeout(after, ms + 20);
    else after();
  };

  return {
    open,
    close: (after: () => void = onDone, force = false) => finish(after, "close", force),
    onOpenChange: (next: boolean, reason?: string) => {
      if (!next) finish(onDone, reason);
    },
  };
}

/** Opens the system's file dialog for a single `.ts` / `.tsx` / `.js` / `.jsx` composition file. */
function pickCodeFile(done: (file: { name: string; text: string }) => void): void {
  if (typeof document === "undefined") return;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".ts,.tsx,.js,.jsx,.mts,.mjs";
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (!file) return;
    void file.text().then((text) => done({ name: file.name, text }));
  });
  input.click();
}

/** What a failed GitHub import says: the error's code picks the sentence, its time the reset. */
export function githubMessage(e: unknown): string {
  const code = (e as { code?: string } | null)?.code;
  if (code === "github-rate-limit") {
    const reset = (e as { reset?: number }).reset;
    return t("github_rateLimit", { time: reset ? new Date(reset).toLocaleTimeString() : t("github_later") });
  }
  if (code === "github-url" || code === "github-not-found" || code === "github-no-scene" || code === "github-too-big") {
    return `${t(`github_${code.slice(7).replace(/-(\w)/g, (_, ch: string) => ch.toUpperCase())}` as MessageKey)} (${(e as Error).message})`;
  }
  return e instanceof Error ? e.message : String(e);
}

type NewMode = "template" | "code" | "github";

export function NewProjectDialog(props: { studio: Studio; onClose: () => void; /** Opens on a tab: a template, code to import (an AI chat's answer), or a GitHub address. Read once. */ mode?: NewMode }): Element {
  const fit = useDialogFit(540);
  const NEW_WIDTH = fit.width;
  const NEW_INNER = fit.inner;
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const mono = { ...theme, typography: { ...theme.typography, fontFamily: MONO } };
  const gap = metrics.formGap;
  const half = (NEW_INNER - gap) / 2;
  // Three fields to a row while each has room for its number and both steppers; on a phone, the rate
  // and the seconds share a row and the frames go below.
  const narrow = (NEW_INNER - 2 * gap) / 3 < metrics.fieldMin;
  const third = narrow ? half : (NEW_INNER - 2 * gap) / 3;

  const [mode, setMode] = createSignal<NewMode>(untrack(() => props.mode) ?? "template");
  const [address, setAddress] = createSignal("");
  const [name, setName] = createSignal("");
  const [touchedName, setTouchedName] = createSignal(false);
  const [template, setTemplate] = createSignal<Exclude<ProjectTemplate, "code">>("title");
  const [width, setWidth] = createSignal(1920);
  const [height, setHeight] = createSignal(1080);
  const [fps, setFps] = createSignal(30);
  const [durationSec, setDurationSec] = createSignal(5);
  const [frames, setFrames] = createSignal(150);
  const [background, setBackground] = createSignal("#101014");
  const [swatch, setSwatch] = createSignal<{ node: HostNode } | null>(null, { ownedWrite: true });
  const [code, setCode] = createSignal("");
  const [touchedCode, setTouchedCode] = createSignal(false);
  const [fileName, setFileName] = createSignal<string | undefined>(undefined);
  const [submitting, setSubmitting] = createSignal(false);
  const [serverError, setServerError] = createSignal<{ message: string; line?: number; column?: number; hint?: string } | null>(null);
  const presence = useDialogPresence(() => props.onClose(), () => !submitting());

  const preset = createMemo<ResolutionPreset>(() => presetOf(width(), height()));
  const nameProblem = createMemo(() => validateProjectName(name()));
  const nameError = createMemo(() => {
    const p = nameProblem();
    if (!p) return undefined;
    if (p === "empty" && !touchedName()) return undefined;
    return t(`projectName_${p}` as MessageKey);
  });
  const dimProblem = createMemo(() => (mode() === "template" ? validateDimensions(width(), height()) : null));
  const dimError = createMemo(() => {
    const p = dimProblem();
    return p ? t(`projectDim_${p}` as MessageKey) : undefined;
  });
  const colorError = createMemo(() => (mode() === "template" && !isValidHex(background()) ? t("projectColorInvalid") : undefined));
  const codeError = createMemo(() => (mode() === "code" && touchedCode() && !code().trim() ? t("projectCodeEmpty") : undefined));
  const addressOk = createMemo(() => parseGitHubUrl(address()) !== null);
  const canSubmit = createMemo(() => {
    if (mode() === "github") return !submitting() && addressOk();
    if (submitting() || nameProblem() !== null) return false;
    if (mode() === "code") return code().trim().length > 0;
    return dimProblem() === null && isValidHex(background()) && frames() >= 1 && frames() <= 36000;
  });

  const pickPreset = (next: ResolutionPreset) => {
    if (next === "custom") return;
    const dims = RESOLUTION_PRESETS[next];
    setWidth(dims.width);
    setHeight(dims.height);
    setServerError(null);
  };
  const changeFps = (next: number) => {
    setFps(next);
    setFrames(Math.max(1, Math.min(36000, Math.round(durationSec() * next))));
    setServerError(null);
  };
  const changeSeconds = (next: number) => {
    setDurationSec(next);
    setFrames(Math.max(1, Math.min(36000, Math.round(next * fps()))));
    setServerError(null);
  };
  const changeFrames = (next: number) => {
    const clamped = Math.max(1, Math.min(36000, Math.round(next)));
    setFrames(clamped);
    setDurationSec(Number((clamped / fps()).toFixed(2)));
    setServerError(null);
  };
  const framesField = () => (
    <NumberInput
      size="sm"
      width={third}
      label={t("durationFrames")}
      min={1}
      max={36000}
      step={1}
      decimals={0}
      value={frames()}
      onValueChange={(v) => v !== null && changeFrames(v)}
    />
  );

  const loadFile = () => {
    pickCodeFile((file) => {
      setCode(file.text);
      setFileName(file.name);
      setTouchedCode(true);
      setServerError(null);
      if (!name().trim()) setName(stemFromFileName(file.name));
    });
  };

  const swatchColor = () => (parseColor(background()) ?? "#101014ff") as Color;

  const submit = async () => {
    if (mode() === "github") {
      if (!canSubmit()) return;
      setSubmitting(true);
      setServerError(null);
      try {
        await props.studio.importFromGitHub(address());
        presence.close(props.onClose, true);
      } catch (e) {
        setServerError({ message: githubMessage(e) });
      } finally {
        setSubmitting(false);
      }
      return;
    }
    setTouchedName(true);
    if (mode() === "code") setTouchedCode(true);
    if (!canSubmit()) return;
    setSubmitting(true);
    setServerError(null);
    try {
      const request = buildCreateRequest({
        mode: mode() as "template" | "code",
        name: name(),
        template: template(),
        width: width(),
        height: height(),
        fps: fps(),
        durationInFrames: frames(),
        background: background(),
        code: code(),
        fileName: fileName(),
      });
      const created = await props.studio.createComposition(request);
      if (created) presence.close(props.onClose, true);
    } catch (e) {
      if (e instanceof ApiError) {
        const line = typeof e.details.line === "number" ? e.details.line : undefined;
        const column = typeof e.details.column === "number" ? e.details.column : undefined;
        const hint = typeof e.details.hint === "string" ? e.details.hint : undefined;
        setServerError({ message: e.message, ...(line ? { line } : {}), ...(column ? { column } : {}), ...(hint ? { hint } : {}) });
      } else {
        setServerError({ message: e instanceof Error ? e.message : String(e) });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={presence.open()}
      onOpenChange={presence.onOpenChange}
      onBeforeClose={() => !submitting()}
      entrance="slide"
      title={t("newProjectTitle")}
      titleAlign="center"
      drag={dragToClose({ pointer: true, label: t("close") })}
      // Its height changes with its tab or its list: eased on the theme's motion, not a jump (see RESIZE).
      resize={RESIZE()}
      closeLabel={t("close")}
      width={NEW_WIDTH}
      padding={PAD}
      bodyHeight={fit.fits()}
      onLayout={fit.layout}
      footer={
        <>
          <Button size="sm" variant="secondary" disabled={submitting()} onPress={() => presence.close()}>
            {t("cancel")}
          </Button>
          <Button size="sm" disabled={!canSubmit()} onPress={() => void submit()}>
            {submitting() ? t(mode() === "github" ? "importingGitHub" : "creatingProject") : t(mode() === "code" ? "importProject" : mode() === "github" ? "importGitHub" : "createProject")}
          </Button>
        </>
      }
    >
      <Box direction="column" gap={gap} width={NEW_INNER} onLayout={fit.content}>
        <Tabs
          size="sm"
          variant="pill"
          indicator={tabsIndicator()}
          items={[
            { value: "template", label: t("newProjectTabTemplate") },
            { value: "code", label: t("newProjectTabCode") },
            { value: "github", label: t("newProjectTabGitHub") },
          ]}
          value={mode()}
          onValueChange={(v) => {
            setMode(v as NewMode);
            setServerError(null);
          }}
        />
        <Show when={mode() === "github"}>
          <Label width={NEW_INNER} maxLines={3} color={c.mutedForeground}>{t("githubNote")}</Label>
          <Input
            size="sm"
            label={t("githubAddress")}
            placeholder="https://github.com/owner/repo/tree/main/my-video"
            width={NEW_INNER}
            value={address()}
            error={address().trim() && !addressOk() ? t("github_url") : undefined}
            onValueChange={(v) => {
              setAddress(v);
              setServerError(null);
            }}
            onSubmit={() => void submit()}
          />
        </Show>
        <Show when={mode() !== "github"}>
        <Input
          size="sm"
          label={t("projectName")}
          placeholder={t("projectNamePlaceholder")}
          description={t("projectNameHint")}
          error={nameError()}
          width={NEW_INNER}
          value={name()}
          onValueChange={(v) => {
            setName(v);
            setTouchedName(true);
            setServerError(null);
          }}
          onSubmit={() => mode() === "template" && void submit()}
        />
        </Show>
        <Show when={mode() === "template"}>
          <HostList orientation="horizontal" scroll="none" gap={metrics.formGap}>
            <Select
              size="sm"
              width={half}
              label={t("projectTemplate")}
              items={[
                { value: "title", label: t("templateTitle") },
                { value: "motion", label: t("templateMotion") },
                { value: "blank", label: t("templateBlank") },
              ]}
              value={template()}
              onValueChange={(v) => v && setTemplate(v as Exclude<ProjectTemplate, "code">)}
            />
            <Select
              size="sm"
              width={half}
              label={t("resolutionPreset")}
              items={[
                { value: "16:9", label: t("preset16x9") },
                { value: "9:16", label: t("preset9x16") },
                { value: "1:1", label: t("preset1x1") },
                { value: "custom", label: t("presetCustom") },
              ]}
              value={preset()}
              onValueChange={(v) => v && pickPreset(v as ResolutionPreset)}
            />
          </HostList>
          <ThemeProvider theme={mono}>
            <HostList orientation="horizontal" scroll="none" gap={metrics.formGap}>
              <NumberInput
                size="sm"
                width={half}
                label={t("prop_width")}
                min={64}
                max={7680}
                step={2}
                decimals={0}
                value={width()}
                onValueChange={(v) => {
                  if (v !== null) {
                    setWidth(v);
                    setServerError(null);
                  }
                }}
              />
              <NumberInput
                size="sm"
                width={half}
                label={t("prop_height")}
                min={64}
                max={4320}
                step={2}
                decimals={0}
                value={height()}
                onValueChange={(v) => {
                  if (v !== null) {
                    setHeight(v);
                    setServerError(null);
                  }
                }}
              />
            </HostList>
          </ThemeProvider>
          <Show when={dimError()}>{(msg) => <Label width={NEW_INNER} color={c.destructive}>{msg()}</Label>}</Show>
          <HostList orientation="horizontal" scroll="none" gap={metrics.formGap}>
            <Select
              size="sm"
              width={third}
              label={t("prop_fps")}
              items={FPS_OPTIONS.map((f) => ({ value: String(f), label: t("playbackRate", { fps: f }) }))}
              value={String(fps())}
              onValueChange={(v) => v && changeFps(Number(v))}
            />
            <ThemeProvider theme={mono}>
              <NumberInput
                size="sm"
                width={third}
                label={t("durationSeconds")}
                min={0.1}
                max={600}
                step={0.5}
                decimals={1}
                value={durationSec()}
                onValueChange={(v) => v !== null && changeSeconds(v)}
              />
              <Show when={!narrow}>{framesField()}</Show>
            </ThemeProvider>
          </HostList>
          <Show when={narrow}>
            <ThemeProvider theme={mono}>{framesField()}</ThemeProvider>
          </Show>
          <Box direction="row" align="end" gap={theme.spacing.xs} width={NEW_INNER}>
            {/* The field first, so its label lines up with the fields above; the swatch beside it opens the picker. */}
            <ThemeProvider theme={mono}>
              <Input
                size="sm"
                label={t("backgroundColor")}
                error={colorError()}
                width={NEW_INNER - metrics.row - theme.spacing.xs}
                value={background()}
                onValueChange={(v) => {
                  setBackground(v);
                  setServerError(null);
                }}
              />
            </ThemeProvider>
            <Popover
              width={metrics.picker}
              padding={0}
              side="top"
              align="end"
              offset={8}
              margin={8}
              title={undefined}
              anchor={swatch()?.node}
              trigger={(control) => (
                <Focusable
                  ref={(n: HostNode) => void setSwatch({ node: n })}
                  width={metrics.row}
                  height={metrics.row}
                  label={`${t("pickColor")}: ${t("backgroundColor")}`}
                  onPress={() => control.open()}
                  style={fieldStyle(theme)}
                >
                  <Box x={3} y={3} width={metrics.row - 6} height={metrics.row - 6} color={swatchColor()} />
                </Focusable>
              )}
            >
              <ColorPicker
                size="sm"
                showInput={false}
                {...pickerFrame(theme, look)}
                value={swatchColor()}
                swatches={["#101014ff", "#000000ff", "#1e293bff", "#ffffffff", "#f8fafcff", "#18181bff"]}
                onValueChange={(v) => {
                  setBackground(shortColor(String(v)));
                  setServerError(null);
                }}
              />
            </Popover>
          </Box>
        </Show>
        <Show when={mode() === "code"}>
          <Label width={NEW_INNER} maxLines={3} color={c.mutedForeground}>{t("importCodeNote")}</Label>
          <Box direction="row" align="center" gap={8} width={NEW_INNER}>
            <Button size="sm" variant="secondary" onPress={loadFile}>
              {t("loadCodeFile")}
            </Button>
            <Show when={fileName()}>
              {(f) => <Label width={NEW_INNER - 160} mono color={c.mutedForeground}>{t("loadedFile", { file: f() })}</Label>}
            </Show>
          </Box>
          <ThemeProvider theme={mono}>
            <Input
              size="sm"
              label={t("importCodeLabel")}
              placeholder={t("importCodePlaceholder")}
              multiline
              rows={9}
              error={codeError()}
              width={NEW_INNER}
              value={code()}
              onValueChange={(v) => {
                setCode(v);
                setTouchedCode(true);
                setServerError(null);
              }}
            />
          </ThemeProvider>
        </Show>
        <Show when={serverError()}>
          {(err) => (
            <Box
              width={NEW_INNER}
              direction="column"
              gap={4}
              padding={[8, 10]}
              color={c.muted}
              border={{ width: LINE, color: c.destructive }}
            >
              <Label width={NEW_INNER - 20} maxLines={4} color={c.destructive}>{err().message}</Label>
              <Show when={err().line}>
                <Label width={NEW_INNER - 20} mono color={c.mutedForeground}>
                  {t("projectErrorLocation", { line: err().line!, column: err().column ?? 1 })}
                </Label>
              </Show>
              <Show when={err().hint}>
                {(hint) => <Label width={NEW_INNER - 20} maxLines={3} color={c.mutedForeground}>{hint()}</Label>}
              </Show>
            </Box>
          )}
        </Show>
      </Box>
    </Dialog>
  );
}

export function ExportDialog(props: { studio: Studio; onClose: () => void }): Element {
  const fit = useDialogFit(WIDTH);
  const INNER = fit.inner;
  const theme = useTheme();
  const c = theme.colors;
  const { studio: s } = props;
  const name = untrack(() => baseName(s.current()?.name ?? ""));
  const last = untrack(() => (s.config()?.durationInFrames ?? 1) - 1);
  const videoFps = untrack(() => s.config()?.fps ?? 30);
  const [kind, setKind] = createSignal<ExportKind>("video");
  const [output, setOutput] = createSignal(outputName(name, "video"));
  const [range, setRange] = createSignal<"all" | "part">("all");
  const [from, setFrom] = createSignal(0);
  const [to, setTo] = createSignal(last);
  const [frame, setFrame] = createSignal(untrack(() => s.frame()));
  const [count, setCount] = createSignal(12);
  const [content, setContent] = createSignal<"default" | "detail">("default");
  const [quality, setQuality] = createSignal<ExportQuality>("high");
  const [gifFps, setGifFps] = createSignal(Math.min(15, videoFps));
  const [gifScale, setGifScale] = createSignal(0.5);
  const [seqScale, setSeqScale] = createSignal(1);
  const [alpha, setAlpha] = createSignal(true);
  const half = (INNER - metrics.formGap) / 2;
  const running = createMemo(() => s.jobs().some((j) => j.status === "running"));
  // Stop goes away when the export ends. If it had the focus, Close takes it, so the keys stay in the dialog.
  const active = useActiveNode();
  const focus = useFocus();
  let closeButton: HostNode | undefined;
  createEffect(running, (on, was) => {
    if (was && !on) queueMicrotask(() => closeButton && !untrack(active) && focus(closeButton));
  });
  const pick = (next: ExportKind) => {
    // A name of one's own stays, with the ending of the new kind.
    setOutput((was) => retarget(was, name, untrack(kind), next));
    setKind(next);
  };
  const start = () => {
    const k = kind();
    const request: RenderRequest = exportRequest(
      {
        kind: k,
        output: output(),
        range: range(),
        from: from(),
        to: to(),
        frame: frame(),
        count: count(),
        content: content(),
        quality: quality(),
        fps: gifFps(),
        scale: k === "gif" ? gifScale() : seqScale(),
        alpha: alpha(),
      },
      last,
    );
    void s.startExport(request);
  };
  const NOTE: Record<ExportKind, MessageKey> = {
    video: "exportVideoNote",
    webm: "exportWebmNote",
    gif: "exportGifNote",
    sequence: "exportSequenceNote",
    still: "exportStillNote",
    sheet: "exportSheetNote",
  };
  const qualityItems = () => EXPORT_QUALITIES.map((q) => ({ value: q, label: t(`preset_${q}` as MessageKey) }));
  const scaleItems = () => EXPORT_SCALES.map((v) => ({ value: String(v), label: t(v === 1 ? "scaleFull" : v === 0.5 ? "scaleHalf" : "scaleQuarter") }));
  const QualitySelect = () => (
    <Select size="sm" width={half} label={t("preset")} items={qualityItems()} value={quality()} onValueChange={(v) => v && setQuality(v as ExportQuality)} />
  );
  const presence = useDialogPresence(() => props.onClose());
  return (
    <Dialog
      open={presence.open()}
      onOpenChange={presence.onOpenChange}
      entrance="slide"
      title={t("exportTitle")}
      titleAlign="center"
      drag={dragToClose({ pointer: true, label: t("close") })}
      // Its height changes with its tab or its list: eased on the theme's motion, not a jump (see RESIZE).
      resize={RESIZE()}
      closeLabel={t("close")}
      width={fit.width}
      padding={PAD}
      bodyHeight={fit.fits()}
      onLayout={fit.layout}
      footer={
        <>
          <Button ref={(n: HostNode) => void (closeButton = n)} size="sm" variant="secondary" onPress={() => presence.close()}>
            {t("close")}
          </Button>
          <Button size="sm" disabled={running() || !output().trim()} onPress={start}>
            {t("startExport")}
          </Button>
        </>
      }
    >
      <Box direction="column" gap={metrics.formGap} width={INNER} onLayout={fit.content}>
        <Tabs
          size="sm"
          variant="pill"
          indicator={tabsIndicator()}
          width={INNER}
          clip
          items={EXPORT_KINDS.map((k) => ({ value: k, label: t(TAB[k]) }))}
          value={kind()}
          onValueChange={(v) => pick(v as ExportKind)}
        />
        <Label width={INNER} maxLines={2} color={c.mutedForeground}>{t(NOTE[kind()])}</Label>
        <Show when={s.projects && (kind() === "video" || kind() === "webm") && typeof VideoEncoder === "undefined"}>
          <Label width={INNER} maxLines={3} color={c.warning}>{t("webCodecsMissing")}</Label>
        </Show>
        <Show when={s.projects}>
          <Label width={INNER} maxLines={2} color={c.mutedForeground}>{t("exportDownloads")}</Label>
        </Show>
        <Input size="sm" label={t(kind() === "sequence" ? "outputFolder" : "output")} width={INNER} value={output()} onValueChange={setOutput} />
        <Show when={isRange(kind())}>
          <HostList orientation="horizontal" scroll="none" gap={metrics.formGap}>
            <Select
              size="sm"
              width={half}
              label={t("range")}
              items={[
                { value: "all", label: t("rangeAll") },
                { value: "part", label: t("rangePart") },
              ]}
              value={range()}
              onValueChange={(v) => v && setRange(v as "all" | "part")}
            />
            <Show when={hasQuality(kind())} fallback={<Select size="sm" width={half} label={t("exportScale")} items={scaleItems()} value={String(seqScale())} onValueChange={(v) => v && setSeqScale(Number(v))} />}>
              <QualitySelect />
            </Show>
          </HostList>
          <Show when={range() === "part"}>
            <HostList orientation="horizontal" scroll="none" gap={metrics.formGap}>
              <NumberInput size="sm" width={half} label={t("fromFrame")} min={0} max={last} decimals={0} value={from()} onValueChange={(v) => v !== null && setFrom(v)} />
              <NumberInput size="sm" width={half} label={t("toFrame")} min={0} max={last} decimals={0} value={to()} onValueChange={(v) => v !== null && setTo(v)} />
            </HostList>
          </Show>
        </Show>
        <Show when={kind() === "video"}>
          <Select
            size="sm"
            width={half}
            label={t("quality")}
            items={[
              { value: "default", label: t("qualityDefault") },
              { value: "detail", label: t("qualityDetail") },
            ]}
            value={content()}
            onValueChange={(v) => v && setContent(v as "default" | "detail")}
          />
        </Show>
        <Show when={kind() === "webm"}>
          <Select
            size="sm"
            width={half}
            label={t("alphaLabel")}
            items={[
              { value: "keep", label: t("alphaKeep") },
              { value: "drop", label: t("alphaDrop") },
            ]}
            value={alpha() ? "keep" : "drop"}
            onValueChange={(v) => v && setAlpha(v === "keep")}
          />
        </Show>
        <Show when={kind() === "gif"}>
          <HostList orientation="horizontal" scroll="none" gap={metrics.formGap}>
            <Select
              size="sm"
              width={half}
              label={t("gifFps")}
              items={GIF_FPS.filter((f) => f <= videoFps).map((f) => ({ value: String(f), label: t("fpsValue", { fps: f }) }))}
              value={String(gifFps())}
              onValueChange={(v) => v && setGifFps(Number(v))}
            />
            <Select size="sm" width={half} label={t("exportScale")} items={scaleItems()} value={String(gifScale())} onValueChange={(v) => v && setGifScale(Number(v))} />
          </HostList>
        </Show>
        <Show when={kind() === "still"}>
          <HostList orientation="horizontal" scroll="none" gap={metrics.formGap}>
            <NumberInput size="sm" width={half} label={t("frameNumber")} min={0} max={last} decimals={0} value={frame()} onValueChange={(v) => v !== null && setFrame(v)} />
            <QualitySelect />
          </HostList>
        </Show>
        <Show when={kind() === "sheet"}>
          <NumberInput size="sm" width={half} label={t("sheetCount")} min={1} max={60} decimals={0} value={count()} onValueChange={(v) => v !== null && setCount(v)} />
        </Show>
        <For each={s.jobs().slice(-3)} keyed={(j) => j.jobId}>
          {(job) => <Job studio={s} job={job()} width={INNER} />}
        </For>
        <Show when={ready()}>
          {(file) => (
            <Box direction="column" gap={8} width={INNER}>
              <Label width={INNER} maxLines={3} color={c.foreground}>{t("exportReady", { file: file().name.split("/").pop() ?? file().name })}</Label>
              <HostList orientation="horizontal" scroll="none" gap={8}>
                {/* It takes the focus as it comes, so a body that scrolls (a phone) brings it into view. */}
                <Button size="sm" autofocus onPress={() => void shareFile(file().name, file().blob).then((how) => how !== "canceled" && ready.set(null))}>
                  {t("shareFile")}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    download(file().name, file().blob);
                    ready.set(null);
                  }}
                >
                  {t("saveToDevice")}
                </Button>
              </HostList>
            </Box>
          )}
        </Show>
      </Box>
    </Dialog>
  );
}

/** The label of each kind's tab. */
const TAB: Record<ExportKind, MessageKey> = {
  video: "exportVideo",
  webm: "exportWebm",
  gif: "exportGif",
  sequence: "exportSequence",
  still: "exportStill",
  sheet: "exportSheet",
};

function Job(props: { studio: Studio; job: RenderJob; width: number }): Element {
  const c = useTheme().colors;
  const INNER = untrack(() => props.width);
  const words = () => {
    const j = props.job;
    if (j.status === "running") return j.totalFrames ? t("exportRunning", { done: j.encodedFrames ?? 0, total: j.totalFrames }) : t("exporting", { output: j.output });
    return j.status === "done" ? t("jobDone") : j.status === "cancelled" ? t("jobCancelled") : `${t("jobFailed")}: ${j.error?.message ?? ""}`;
  };
  return (
    <Box direction="column" gap={4} width={INNER} padding={[8, 0, 0, 0]}>
      <HostList orientation="horizontal" scroll="none" align="center" gap={8}>
        <Box direction="column" width={INNER - 80}>
          <Label width={INNER - 80}>{props.job.output}</Label>
          <Label width={INNER - 80} maxLines={3} color={props.job.status === "error" ? c.warning : c.mutedForeground}>{words()}</Label>
        </Box>
        <Show when={props.job.status === "running"}>
          <Button size="sm" variant="secondary" onPress={() => props.studio.cancelExport(props.job)}>
            {t("stopExport")}
          </Button>
        </Show>
      </HostList>
      <Show when={props.job.status === "running"}>
        <Progress label={t("exporting", { output: props.job.output })} width={INNER} size="sm" value={props.job.percent ?? 0} />
      </Show>
    </Box>
  );
}

export function ProblemsDialog(props: { studio: Studio; onClose: () => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const { studio: s } = props;
  const fit = useDialogFit(620);
  const W = fit.width;
  const inner = fit.inner;
  const all = createMemo(() => [...(s.error() ? [{ ...s.error()!, severity: "error" as const, suggestion: s.error()!.hint ?? "", frames: null }] : []), ...(s.report()?.problems ?? [])]);
  const presence = useDialogPresence(() => props.onClose());
  const go = (p: { frames: [number, number] | null; file?: string; line?: number; column?: number }) => {
    if (p.frames) {
      s.pause();
      s.seek(p.frames[0]);
    }
    if (p.file) void s.openFile(p.file, p.line ? { line: p.line, column: p.column ?? 1 } : undefined);
    presence.close();
  };
  return (
    <Dialog
      open={presence.open()}
      onOpenChange={presence.onOpenChange}
      entrance="slide"
      title={t("problemsTitle")}
      titleAlign="center"
      drag={dragToClose({ pointer: true, label: t("close") })}
      // Its height changes with its tab or its list: eased on the theme's motion, not a jump (see RESIZE).
      resize={RESIZE()}
      closeLabel={t("close")}
      width={W}
      padding={PAD}
      bodyHeight={all().length > 5 ? fit.body(420) : fit.fits()}
      onLayout={fit.layout}
    >
      <Box direction="column" gap={6} width={inner} onLayout={fit.content}>
        <Show when={all().length} fallback={<Label color={c.mutedForeground}>{t("noProblems")}</Label>}>
          <For each={all()} keyed={false}>
            {(p) => (
              <Focusable
                width={inner}
                direction="column"
                gap={2}
                padding={[8, 10]}
                label={`${p().message} ${t("goToProblem")}`}
                onPress={() => go(p())}
                style={fieldStyle(theme, c.secondary)}
              >
                <Label width={inner - 20} maxLines={4}>{p().message}</Label>
                <Label width={inner - 20} maxLines={3} color={c.mutedForeground}>{p().suggestion}</Label>
                <Label width={inner - 20} color={p().severity === "info" ? c.mutedForeground : c.warning}>
                  {[p().code, p().frames ? `${p().frames![0]}–${p().frames![1]}` : "", p().file ? `${p().file}${p().line ? `:${p().line}` : ""}` : ""].filter(Boolean).join("  ·  ")}
                </Label>
              </Focusable>
            )}
          </For>
        </Show>
      </Box>
    </Dialog>
  );
}

const SHORTCUTS: [string, MessageKey][] = [
  ["Space", "key_play"],
  ["← →", "key_step"],
  ["Shift+← →", "key_second"],
  ["Home End", "key_ends"],
  ["L", "key_loop"],
  ["Mod+Z  Shift+Mod+Z", "key_undo"],
  ["Mod+S", "key_save"],
  ["Mod+E", "key_export"],
  ["Delete", "key_delete"],
  ["+ - F", "key_zoom"],
  ["Tab  Shift+Tab", "key_panes"],
  ["← → ↑ ↓", "key_nudge"],
  ["Alt+← →", "key_clip"],
  ["Alt+Shift+← →", "key_trim"],
  ["B", "key_split"],
  ["M", "key_marker"],
  ["K", "key_keyframe"],
  ["G", "key_safeArea"],
  ["Esc", "key_escape"],
];
export function ShortcutsDialog(props: { onClose: () => void }): Element {
  const c = useTheme().colors;
  const fit = useDialogFit(WIDTH);
  const W = fit.width;
  const INNER = fit.inner;
  const presence = useDialogPresence(() => props.onClose());
  return (
    <Dialog
      open={presence.open()}
      onOpenChange={presence.onOpenChange}
      entrance="slide"
      title={t("shortcuts")}
      titleAlign="center"
      drag={dragToClose({ pointer: true, label: t("close") })}
      closeLabel={t("close")}
      width={W}
      bodyHeight={fit.body(560)}
      onLayout={fit.layout}
      padding={PAD}
    >
      <Box direction="column" gap={6} width={INNER}>
        <For each={SHORTCUTS}>
          {([key, what]) => (
            <Box direction="row" width={INNER}>
              <Label width={Math.min(140, INNER / 3)} mono>{keys(key)}</Label>
              <Label width={INNER - Math.min(140, INNER / 3)} color={c.foreground} maxLines={2}>{t(what)}</Label>
            </Box>
          )}
        </For>
      </Box>
    </Dialog>
  );
}

/** Nothing is written before an answer; Escape takes the one that loses the least. */
export function QuestionDialog(props: { question: Question }): Element {
  const c = useTheme().colors;
  const q = untrack(() => props.question);
  const file = q.file;
  type Choice = { label: MessageKey; run: () => void; danger?: boolean };
  const parts: { title: MessageKey; text: MessageKey; choices: Choice[]; escape: () => void } =
    q.kind === "edit-conflict"
      ? { title: "conflictTitle", text: "conflictEdit", choices: [{ label: "applyAgain", run: q.reapply }, { label: "useDisk", run: q.useDisk }], escape: q.useDisk }
      : q.kind === "save-conflict"
        ? { title: "conflictTitle", text: "conflictSave", choices: [{ label: "cancel", run: q.cancel }, { label: "useDisk", run: q.useDisk }, { label: "overwrite", run: q.overwrite, danger: true }], escape: q.cancel }
        : q.kind === "undo-conflict"
          ? { title: "conflictTitle", text: "conflictUndo", choices: [{ label: "useDisk", run: q.useDisk }, { label: "overwrite", run: q.overwrite, danger: true }], escape: q.useDisk }
          : { title: "unsavedTitle", text: "unsavedText", choices: [{ label: "cancel", run: q.cancel }, { label: "discardThenGo", run: q.discard, danger: true }, { label: "saveThenGo", run: q.save }], escape: q.cancel };
  const main = parts.choices.length === 3 && q.kind === "unsaved" ? 2 : 0;
  const presence = useDialogPresence(parts.escape);
  const fit = useDialogFit(560);
  return (
    <Dialog
      open={presence.open()}
      onOpenChange={presence.onOpenChange}
      entrance="slide"
      title={t(parts.title)}
      titleAlign="center"
      drag={dragToClose({ pointer: true, label: t("close") })}
      closeButton={false}
      closeOnPressOutside={false}
      width={fit.width}
      padding={PAD}
      bodyHeight={fit.fits()}
      onLayout={fit.layout}
      footer={
        <For each={parts.choices}>
          {(choice, i) => (
            <Button size="sm" variant={choice.danger ? "danger" : i() === main ? "primary" : "secondary"} onPress={() => presence.close(choice.run)}>
              {t(choice.label)}
            </Button>
          )}
        </For>
      }
    >
      <Box width={fit.inner} onLayout={fit.content}>
        <Label size="md" width={fit.inner} maxLines={8} color={c.foreground}>{t(parts.text, { file })}</Label>
      </Box>
    </Dialog>
  );
}
