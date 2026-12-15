// The dialogs: export with its progress, the problems, the keyboard shortcuts, and the questions
// only the user can answer (a file that changed under an edit, unsaved code).
import { createEffect, createMemo, createSignal, For, Show, untrack, type Element } from "solid-js";
import { Box, Focusable, HostList, useActiveNode, useFocus, type HostNode } from "@tv-ui/base";
import { Button, Dialog, Input, NumberInput, Progress, Select, Tabs, useTheme } from "@tv-ui/component";
import type { ExportKind, RenderJob, RenderRequest } from "../api/types.ts";
import { t, type MessageKey } from "../i18n/index.ts";
import { baseName, exportRequest, outputName } from "../model/export.ts";
import type { Question, Studio } from "../studio.ts";
import { keys } from "./Bars.tsx";
import { Label } from "./parts.tsx";

const WIDTH = 480;
const PAD = 24;
const INNER = WIDTH - 2 * PAD;

export function ExportDialog(props: { studio: Studio; onClose: () => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const { studio: s } = props;
  const name = untrack(() => baseName(s.current()?.name ?? ""));
  const last = untrack(() => (s.config()?.durationInFrames ?? 1) - 1);
  const [kind, setKind] = createSignal<ExportKind>("video");
  const [output, setOutput] = createSignal(outputName(name, "video"));
  const [range, setRange] = createSignal<"all" | "part">("all");
  const [from, setFrom] = createSignal(0);
  const [to, setTo] = createSignal(last);
  const [frame, setFrame] = createSignal(untrack(() => s.frame()));
  const [count, setCount] = createSignal(12);
  const [content, setContent] = createSignal<"default" | "detail">("default");
  const half = (INNER - 12) / 2;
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
    setOutput((was) => (was === outputName(name, untrack(kind)) ? outputName(name, next) : was.replace(/\.[^.]*$/, outputName("", next).slice(outputName("", next).lastIndexOf(".")))));
    setKind(next);
  };
  const start = () => {
    const request: RenderRequest = exportRequest({ kind: kind(), output: output(), range: range(), from: from(), to: to(), frame: frame(), count: count(), content: content() }, last);
    void s.startExport(request);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && props.onClose()}
      title={t("exportTitle")}
      closeLabel={t("close")}
      width={WIDTH}
      padding={PAD}
      footer={
        <>
          <Button ref={(n: HostNode) => void (closeButton = n)} size="sm" variant="secondary" onPress={props.onClose}>
            {t("close")}
          </Button>
          <Button size="sm" disabled={running() || !output().trim()} onPress={start}>
            {t("startExport")}
          </Button>
        </>
      }
    >
      <Box direction="column" gap={12} width={INNER}>
        <Tabs
          size="sm"
          variant="pill"
          items={[
            { value: "video", label: t("exportVideo") },
            { value: "still", label: t("exportStill") },
            { value: "sheet", label: t("exportSheet") },
          ]}
          value={kind()}
          onValueChange={(v) => pick(v as ExportKind)}
        />
        <Label width={INNER} color={c.mutedForeground}>{t(kind() === "video" ? "exportVideoNote" : kind() === "still" ? "exportStillNote" : "exportSheetNote")}</Label>
        <Input size="sm" label={t("output")} width={INNER} value={output()} onValueChange={setOutput} />
        <Show when={kind() === "video"}>
          <HostList orientation="horizontal" scroll="none" gap={12}>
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
          </HostList>
          <Show when={range() === "part"}>
            <HostList orientation="horizontal" scroll="none" gap={12}>
              <NumberInput size="sm" width={half} label={t("fromFrame")} min={0} max={last} decimals={0} value={from()} onValueChange={(v) => v !== null && setFrom(v)} />
              <NumberInput size="sm" width={half} label={t("toFrame")} min={0} max={last} decimals={0} value={to()} onValueChange={(v) => v !== null && setTo(v)} />
            </HostList>
          </Show>
        </Show>
        <Show when={kind() === "still"}>
          <NumberInput size="sm" width={half} label={t("frameNumber")} min={0} max={last} decimals={0} value={frame()} onValueChange={(v) => v !== null && setFrame(v)} />
        </Show>
        <Show when={kind() === "sheet"}>
          <NumberInput size="sm" width={half} label={t("sheetCount")} min={1} max={60} decimals={0} value={count()} onValueChange={(v) => v !== null && setCount(v)} />
        </Show>
        <For each={s.jobs().slice(-3)} keyed={(j) => j.jobId}>
          {(job) => <Job studio={s} job={job()} />}
        </For>
      </Box>
    </Dialog>
  );
}

function Job(props: { studio: Studio; job: RenderJob }): Element {
  const c = useTheme().colors;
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
  const W = 620;
  const inner = W - 2 * PAD;
  const all = createMemo(() => [...(s.error() ? [{ ...s.error()!, severity: "error" as const, suggestion: s.error()!.hint ?? "", frames: null }] : []), ...(s.report()?.problems ?? [])]);
  const go = (p: { frames: [number, number] | null; file?: string; line?: number; column?: number }) => {
    if (p.frames) {
      s.pause();
      s.seek(p.frames[0]);
    }
    if (p.file) void s.openFile(p.file, p.line ? { line: p.line, column: p.column ?? 1 } : undefined);
    props.onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()} title={t("problemsTitle")} closeLabel={t("close")} width={W} padding={PAD} bodyHeight={all().length > 5 ? 420 : undefined}>
      <Box direction="column" gap={6} width={inner}>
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
                style={{ radius: 0, color: c.muted, border: { width: 1, color: c.border }, $hover: { color: c.secondary, border: { width: 1, color: c.mutedForeground } }, $focus: { border: { width: 1, color: c.ring } } }}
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
  ["Esc", "key_escape"],
];
export function ShortcutsDialog(props: { onClose: () => void }): Element {
  const c = useTheme().colors;
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()} title={t("shortcuts")} closeLabel={t("close")} width={WIDTH} padding={PAD}>
      <Box direction="column" gap={6} width={INNER}>
        <For each={SHORTCUTS}>
          {([key, what]) => (
            <Box direction="row" width={INNER}>
              <Label width={140} mono>{keys(key)}</Label>
              <Label width={INNER - 140} color={c.foreground} maxLines={2}>{t(what)}</Label>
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
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && parts.escape()}
      title={t(parts.title)}
      closeButton={false}
      closeOnPressOutside={false}
      width={560}
      padding={PAD}
      footer={
        <For each={parts.choices}>
          {(choice, i) => (
            <Button size="sm" variant={choice.danger ? "danger" : i() === main ? "primary" : "secondary"} onPress={choice.run}>
              {t(choice.label)}
            </Button>
          )}
        </For>
      }
    >
      <Label size="md" width={560 - 2 * PAD} maxLines={5} color={c.foreground}>{t(parts.text, { file })}</Label>
    </Dialog>
  );
}
