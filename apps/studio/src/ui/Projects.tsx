// The Projects dialog of the static studio: the projects this browser keeps (open, rename, download
// as a zip, delete), and the ways to start one (a template, a zip, a folder on the computer, a copy
// of an example the site ships). It is shown only when the backend keeps projects itself.
import { createSignal, For, Show, type Element } from "solid-js";
import { Box, Focusable, HostList } from "@tv-ui/base";
import { Button, Dialog, Icon, Input, useTheme } from "@tv-ui/component";
import { dragToClose } from "@tv-ui/component/dialog/drag";
import { download, film, pencil, trash2 } from "@tv-ui/component/icons";
import type { ExampleSummary, ProjectSummary } from "../api/projects.ts";
import { lang, t } from "../i18n/index.ts";
import type { Studio } from "../studio.ts";
import { cursors, LINE, metrics, useLook } from "../theme.ts";
import { useDialogFit, useDialogPresence } from "./Dialogs.tsx";
import { IconButton, Label } from "./parts.tsx";

const WIDTH = 600;
const PAD = 20;
const CLEAR = "#00000000";

/** Opens the system's file dialog for one `.zip` file. */
function pickZip(done: (file: { name: string; data: Blob }) => void): void {
  if (typeof document === "undefined") return;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".zip,application/zip";
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (file) done({ name: file.name, data: file });
  });
  input.click();
}

const when = (ms: number) => new Date(ms).toLocaleString(lang.now() === "vi" ? "vi-VN" : "en-US", { dateStyle: "medium", timeStyle: "short" });

export function ProjectsDialog(props: { studio: Studio; onClose: () => void; onNew: () => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const s = props.studio;
  const p = s.projects!;
  const [examples, setExamples] = createSignal<readonly ExampleSummary[]>([]);
  const [renaming, setRenaming] = createSignal<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);
  const presence = useDialogPresence(() => props.onClose(), () => !busy());
  const fit = useDialogFit(WIDTH, PAD);
  const INNER = fit.inner;
  // Both answers arrive after setup, so no signal is written while the dialog is set up.
  void p.read();
  void p.api.examples().then(setExamples, () => setExamples([]));
  /** Runs an action that ends on a project: the dialog closes on it. */
  const run = async (fn: () => Promise<unknown>, close = true) => {
    if (busy()) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
    // `busy()` still reads true until the next flush, so the presence's own check is skipped.
    if (close && s.currentId.now()) presence.close(undefined, true);
  };
  const rename = async () => {
    const r = renaming();
    if (!r || !r.name.trim()) return;
    if (await p.rename(r.id, r.name)) setRenaming(null);
  };

  const Row = (row: { project: ProjectSummary }) => {
    const id = row.project.id;
    const open = () => s.currentId() === id;
    // The name column leaves room for three icon buttons, their gaps, and the body's scroll bar.
    const text = INNER - 3 * (metrics.icon + 4) - 24 - 14;
    return (
      <Show
        when={renaming()?.id !== id}
        fallback={
          <HostList orientation="horizontal" scroll="none" gap={8} align="end">
            <Input size="sm" width={Math.max(140, INNER - 210)} label={t("projectName")} value={renaming()!.name} onValueChange={(name) => setRenaming({ id, name })} onSubmit={() => void rename()} />
            <Button size="sm" variant="secondary" onPress={() => setRenaming(null)}>
              {t("cancel")}
            </Button>
            <Button size="sm" disabled={!renaming()!.name.trim()} onPress={() => void rename()}>
              {t("renameProject")}
            </Button>
          </HostList>
        }
      >
        <Box direction="column" gap={6} width={INNER}>
          <HostList orientation="horizontal" scroll="none" gap={4} align="center">
            <Focusable
              width={text + 24}
              direction="row"
              align="center"
              gap={8}
              padding={[6, 8]}
              label={row.project.name}
              onPress={() => void run(() => s.open(id))}
              cursor={cursors.action}
              style={{ radius: theme.radius.sm, color: open() ? c.muted : CLEAR, $hover: { color: c.muted }, $focus: { color: c.focus } }}
            >
              <Box width={text} direction="column" gap={2}>
                <Label width={text} color={c.foreground}>{row.project.name}</Label>
                <Label width={text} color={c.mutedForeground}>
                  {[open() ? t("currentProject") : "", row.project.folder ? t("folderProject") : t("browserProject"), t("updatedAt", { when: when(row.project.updated) })].filter(Boolean).join("  ·  ")}
                </Label>
              </Box>
            </Focusable>
            <IconButton icon={pencil} label={t("renameProject")} onPress={() => setRenaming({ id, name: row.project.name })} />
            <IconButton icon={download} label={t("downloadZip")} onPress={() => void run(() => p.download(id), false)} />
            <IconButton icon={trash2} label={t("deleteProject")} onPress={() => setDeleting(deleting() === id ? null : id)} />
          </HostList>
          <Show when={deleting() === id}>
            <Box direction="column" gap={8} width={INNER - 14} padding={[8, 8]} border={{ width: LINE, color: c.warning! }}>
              <Label width={INNER - 30} color={c.foreground}>{t("deleteProjectTitle", { name: row.project.name })}</Label>
              <Label width={INNER - 30} maxLines={3} color={c.mutedForeground}>{t(row.project.folder ? "deleteProjectFolderText" : "deleteProjectText")}</Label>
              <HostList orientation="horizontal" scroll="none" gap={8}>
                <Button size="sm" variant="secondary" onPress={() => setDeleting(null)}>
                  {t("cancel")}
                </Button>
                <Button size="sm" variant="danger" onPress={() => void run(async () => (setDeleting(null), await p.remove(id)), false)}>
                  {t("deleteProject")}
                </Button>
              </HostList>
            </Box>
          </Show>
        </Box>
      </Show>
    );
  };

  return (
    <Dialog
      open={presence.open()}
      onOpenChange={presence.onOpenChange}
      entrance="slide"
      title={t("projectsTitle")}
      titleAlign="center"
      drag={dragToClose({ pointer: true, label: t("close") })}
      closeLabel={t("close")}
      width={fit.width}
      padding={PAD}
      bodyHeight={fit.body(460)}
      onLayout={fit.layout}
    >
      <Box direction="column" gap={12} width={INNER}>
        <Label width={INNER} maxLines={3} color={c.mutedForeground}>{t("projectsNote")}</Label>
        <HostList orientation="horizontal" scroll="none" gap={8}>
          <Button size="sm" disabled={busy()} onPress={() => props.onNew()}>
            {t("newProject")}
          </Button>
          <Button size="sm" variant="secondary" disabled={busy()} onPress={() => pickZip((file) => void run(() => p.importZip(file)))}>
            {t("importZip")}
          </Button>
          <Show when={p.api.canOpenFolder}>
            <Button size="sm" variant="secondary" disabled={busy()} onPress={() => void run(() => p.openFolder())}>
              {t("openFolder")}
            </Button>
          </Show>
        </HostList>
        <Box width={INNER} height={1} color={look.frame} />
        <Label width={INNER} color={c.foreground}>{t("yourProjects")}</Label>
        <Show when={p.list().length} fallback={<Label width={INNER} maxLines={2} color={c.mutedForeground}>{t("noProjects")}</Label>}>
          <Box direction="column" gap={2} width={INNER}>
            <For each={p.list()} keyed={(x) => x.id}>
              {(x) => <Row project={x()} />}
            </For>
          </Box>
        </Show>
        <Show when={examples().length}>
          <Box width={INNER} height={1} color={look.frame} />
          <Label width={INNER} color={c.foreground}>{t("examples")}</Label>
          <Box direction="column" gap={2} width={INNER}>
            <For each={examples()} keyed={(x) => x.id}>
              {(x) => (
                <Focusable
                  width={INNER}
                  direction="row"
                  align="center"
                  justify="space-between"
                  padding={[6, 8]}
                  label={`${t("openCopy")}: ${x().name}`}
                  disabled={busy()}
                  onPress={() => void run(() => p.copyExample(x().id))}
                  cursor={cursors.action}
                  style={{ radius: theme.radius.sm, color: CLEAR, alpha: 1, $hover: { color: c.muted }, $focus: { color: c.focus }, $disabled: { alpha: 0.4 } }}
                >
                  <HostList orientation="horizontal" scroll="none" gap={8} align="center">
                    <Icon icon={film} size={14} color={c.mutedForeground} />
                    <Label width={INNER - 200} color={c.foreground}>{x().name}</Label>
                  </HostList>
                  <Label color={c.mutedForeground}>{t("openCopy")}</Label>
                </Focusable>
              )}
            </For>
          </Box>
        </Show>
      </Box>
    </Dialog>
  );
}
