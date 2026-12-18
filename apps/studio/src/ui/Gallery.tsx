// The gallery's two dialogs. Gallery lists the entries of the gallery repository (a thumbnail, the
// title, the author and a line about it) and opens a copy of one with the same pull as a GitHub
// address. Share to gallery walks through the three steps of adding an entry: put the project in
// a public repository of one's own (the studio downloads it with a README), describe it (the
// thumbnail is the frame at the playhead), and propose the entry's two files on GitHub's upload
// page, which opens the pull request. The studio holds no token.
import { createMemo, createSignal, For, Show, untrack, type Element } from "solid-js";
import { Box, Focusable, HostList } from "@tv-ui/base";
import { Button, Dialog, Image, Input, useTheme } from "@tv-ui/component";
import { dragToClose } from "@tv-ui/component/dialog/drag";
import { t, type MessageKey } from "../i18n/index.ts";
import { checkShare, entryJson, projectReadme, slugOf, THUMBNAIL, uploadPage, type GalleryEntry, type ShareForm } from "../lib/gallery.ts";
import type { Studio } from "../studio.ts";
import { cursors, LINE, useLook } from "../theme.ts";
import { githubMessage, useDialogFit, useDialogPresence } from "./Dialogs.tsx";
import { Label } from "./parts.tsx";

const WIDTH = 640;
const PAD = 20;
const CLEAR = "#00000000";
const THUMB_WIDE = { width: 160, height: 90 };

export function GalleryDialog(props: { studio: Studio; onClose: () => void; onShare: () => void }): Element {
  const fit = useDialogFit(WIDTH, PAD);
  const INNER = fit.inner;
  // A phone's row is too narrow for a 160 wide picture beside the text: it gets a smaller one.
  const THUMB = INNER < 480 ? { width: 96, height: 54 } : THUMB_WIDE;
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const s = props.studio;
  const g = s.gallery;
  const [opening, setOpening] = createSignal<string | null>(null);
  const [failed, setFailed] = createSignal<{ slug: string; message: string } | null>(null);
  const presence = useDialogPresence(() => props.onClose(), () => !opening());
  // The answer arrives after setup, so no signal is written while the dialog is set up.
  void g.read();
  const list = createMemo(() => g.entries());
  const open = async (e: GalleryEntry) => {
    if (opening()) return;
    setOpening(e.slug);
    setFailed(null);
    try {
      await g.open(e);
      setOpening(null);
      // A signal shows its write only after a flush, so `opening()` still names the entry here and
      // the presence's own check would keep the dialog open: the copy is open, so it closes.
      presence.close(undefined, true);
    } catch (err) {
      setOpening(null);
      setFailed({ slug: e.slug, message: githubMessage(err) });
    }
  };
  const text = INNER - THUMB.width - 2 * LINE - 12 - 16 - 14;
  return (
    <Dialog
      open={presence.open()}
      onOpenChange={presence.onOpenChange}
      entrance="slide"
      title={t("galleryTitle")}
      titleAlign="center"
      drag={dragToClose({ pointer: true, label: t("close") })}
      closeLabel={t("close")}
      width={fit.width}
      padding={PAD}
      bodyHeight={fit.body(480)}
      onLayout={fit.layout}
    >
      <Box direction="column" gap={12} width={INNER}>
        <Label width={INNER} maxLines={3} color={c.mutedForeground}>{t("galleryNote", { repo: `${g.repo.owner}/${g.repo.repo}` })}</Label>
        <HostList orientation="horizontal" scroll="none" gap={8}>
          <Button size="sm" disabled={!s.config() || !s.local} onPress={() => props.onShare()}>
            {t("shareToGallery")}
          </Button>
        </HostList>
        <Box width={INNER} height={1} color={look.frame} />
        <Show when={list() !== null} fallback={<Label width={INNER} color={c.mutedForeground}>{t("galleryLoading")}</Label>}>
          <Show when={typeof list() !== "string"} fallback={<Label width={INNER} maxLines={3} color={c.warning}>{t("galleryFailed", { error: String(list()) })}</Label>}>
            <Show when={(list() as readonly GalleryEntry[]).length} fallback={<Label width={INNER} color={c.mutedForeground}>{t("galleryEmpty")}</Label>}>
              <Box direction="column" gap={4} width={INNER}>
                <For each={list() as readonly GalleryEntry[]} keyed={(e) => e.slug}>
                  {(e) => (
                    <Box direction="column" gap={4} width={INNER - 14}>
                      <Focusable
                        width={INNER - 14}
                        direction="row"
                        align="center"
                        gap={12}
                        padding={[6, 8]}
                        label={`${t("galleryOpen")}: ${e().title}`}
                        disabled={!!opening() || !s.local}
                        onPress={() => void open(e())}
                        cursor={cursors.action}
                        style={{ radius: theme.radius.sm, color: CLEAR, alpha: 1, $hover: { color: c.muted }, $focus: { color: c.focus }, $disabled: { alpha: 0.4 } }}
                      >
                        <Box width={THUMB.width + 2 * LINE} height={THUMB.height + 2 * LINE} color={c.muted} border={{ width: LINE, color: look.frame }} clip>
                          <Image x={LINE} y={LINE} width={THUMB.width} height={THUMB.height} src={g.thumbnail(e())} fit="cover" radius={theme.radius.sm} color={c.muted} alt={e().title} />
                        </Box>
                        <Box width={text} direction="column" gap={3}>
                          <Label width={text} color={c.foreground}>{e().title}</Label>
                          <Label width={text} color={c.mutedForeground}>{t("galleryBy", { author: e().author })}</Label>
                          <Label width={text} maxLines={2} color={c.mutedForeground}>{opening() === e().slug ? t("importingGitHub") : e().description}</Label>
                        </Box>
                      </Focusable>
                      <Show when={failed()?.slug === e().slug}>
                        <Label width={INNER - 14} maxLines={4} color={c.warning}>{failed()!.message}</Label>
                      </Show>
                    </Box>
                  )}
                </For>
              </Box>
            </Show>
          </Show>
        </Show>
      </Box>
    </Dialog>
  );
}

const ERRORS: Record<string, MessageKey> = { required: "err_required", tooLong: "err_tooLong", notGitHub: "err_notGitHub", badAuthor: "err_badAuthor" };

export function ShareDialog(props: { studio: Studio; onClose: () => void }): Element {
  const fit = useDialogFit(WIDTH, PAD);
  const INNER = fit.inner;
  const THUMB = INNER < 480 ? { width: 96, height: 54 } : THUMB_WIDE;
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const s = props.studio;
  const info = untrack(s.current);
  const project = (info?.name.includes("/") ? info.name.split("/").at(-2)! : (info?.name ?? "")).replace(/\.[jt]sx?$/, "");
  const [form, setForm] = createSignal<ShareForm>({ title: project, author: "", description: "", url: "" });
  const [touched, setTouched] = createSignal(false);
  const [thumb, setThumb] = createSignal<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = createSignal(false);
  const presence = useDialogPresence(() => props.onClose(), () => !busy());
  const problems = createMemo(() => checkShare(form()));
  const ok = createMemo(() => !Object.keys(problems()).length && !!thumb());
  const error = (field: keyof ShareForm) => (touched() || form()[field] ? (problems()[field] ? t(ERRORS[problems()[field]!]!) : undefined) : undefined);
  const set = (field: keyof ShareForm) => (v: string) => setForm((f) => ({ ...f, [field]: v }));
  const take = async () => {
    const blob = await s.share.captureFrame(THUMBNAIL);
    if (!blob) return;
    const was = thumb();
    if (was) URL.revokeObjectURL(was.url);
    setThumb({ blob, url: URL.createObjectURL(blob) });
  };
  // The first thumbnail comes after setup: no signal is written while the dialog is set up.
  void take();
  const slug = () => slugOf(form().title, form().author);
  const run = async (fn: () => Promise<void>) => {
    if (busy()) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const downloadProject = () =>
    run(async () => {
      const readme = projectReadme({ title: form().title.trim() || project, description: form().description, entry: info?.entry ?? "scene.ts" });
      const zip = await s.share.projectZip(readme);
      if (zip) s.share.download(zip.name, zip.blob);
    });
  const downloadEntry = () =>
    run(async () => {
      setTouched(true);
      const shot = thumb();
      if (!ok() || !shot) return;
      s.share.download(`${slug()}.json`, new Blob([entryJson(form(), `${slug()}.jpg`)], { type: "application/json" }));
      s.share.download(`${slug()}.jpg`, shot.blob);
    });
  const half = (INNER - 12) / 2;
  const Step = (p: { title: MessageKey; note: MessageKey }) => (
    <Box direction="column" gap={4} width={INNER - 14}>
      <Label width={INNER - 14} color={c.foreground}>{t(p.title)}</Label>
      <Label width={INNER - 14} maxLines={3} color={c.mutedForeground}>{t(p.note)}</Label>
    </Box>
  );
  return (
    <Dialog
      open={presence.open()}
      onOpenChange={presence.onOpenChange}
      entrance="slide"
      title={t("shareTitle")}
      titleAlign="center"
      drag={dragToClose({ pointer: true, label: t("close") })}
      closeLabel={t("close")}
      width={fit.width}
      padding={PAD}
      bodyHeight={fit.body(520)}
      onLayout={fit.layout}
      footer={
        <>
          <Button size="sm" variant="secondary" disabled={!ok()} onPress={() => s.share.openUrl(uploadPage(s.gallery.repo))}>
            {t("openUpload")}
          </Button>
          <Button size="sm" disabled={busy() || (touched() && !ok())} onPress={() => void downloadEntry()}>
            {t("downloadEntry")}
          </Button>
        </>
      }
    >
      <Box direction="column" gap={12} width={INNER - 14}>
        <Step title="shareStep1" note="shareStep1Note" />
        <HostList orientation="horizontal" scroll="none" gap={8}>
          <Button size="sm" variant="secondary" disabled={busy()} onPress={() => void downloadProject()}>
            {t("downloadProject")}
          </Button>
          <Button size="sm" variant="secondary" onPress={() => s.share.openUrl("https://github.com/new")}>
            {t("createRepo")}
          </Button>
        </HostList>
        <Box width={INNER - 14} height={1} color={look.frame} />
        <Step title="shareStep2" note="shareStep2Note" />
        <HostList orientation="horizontal" scroll="none" gap={12}>
          <Input size="sm" width={half - 7} label={t("entryTitle")} value={form().title} error={error("title")} onValueChange={set("title")} />
          <Input size="sm" width={half - 7} label={t("entryAuthor")} value={form().author} error={error("author")} onValueChange={set("author")} />
        </HostList>
        <Input size="sm" width={INNER - 14} label={t("entryUrl")} placeholder="https://github.com/you/my-video" value={form().url} error={error("url")} onValueChange={set("url")} />
        <Input size="sm" width={INNER - 14} label={t("entryDescription")} value={form().description} error={error("description")} onValueChange={set("description")} />
        <HostList orientation="horizontal" scroll="none" gap={12} align="start">
          <Box width={THUMB.width + 2 * LINE} height={THUMB.height + 2 * LINE} color={c.muted} border={{ width: LINE, color: look.frame }} clip>
            <Show when={thumb()}>{(shot) => <Image x={LINE} y={LINE} width={THUMB.width} height={THUMB.height} src={shot().url} fit="cover" radius={theme.radius.sm} color={c.muted} alt={t("shareThumb")} />}</Show>
          </Box>
          <Box direction="column" gap={6} width={INNER - 14 - THUMB.width - 2 * LINE - 12}>
            <Label width={INNER - 14 - THUMB.width - 2 * LINE - 12} maxLines={3} color={c.mutedForeground}>
              {t("shareThumb", { size: `${THUMBNAIL.width}×${THUMBNAIL.height}`, kb: thumb() ? Math.ceil(thumb()!.blob.size / 1024) : 0 })}
            </Label>
            <HostList orientation="horizontal" scroll="none">
              <Button size="sm" variant="secondary" disabled={busy()} onPress={() => void run(take)}>
                {t("retakeThumb")}
              </Button>
            </HostList>
          </Box>
        </HostList>
        <Box width={INNER - 14} height={1} color={look.frame} />
        <Step title="shareStep3" note="shareStep3Note" />
        <Label width={INNER - 14} mono color={c.mutedForeground}>{`entries/${slug()}.json  ·  entries/${slug()}.jpg`}</Label>
      </Box>
    </Dialog>
  );
}
