// The two bars: the top one picks the composition and holds undo, problems, theme, language and the
// export; the one under the preview plays the video and zooms the picture and the timeline.
import { Show, type Element } from "solid-js";
import { Box, createMenuTrigger, Focusable, HostList, type HostKeyEvent, type HostNode } from "@tv-ui/base";
import { Button, Menu, Select, Tooltip, useTheme, type IconData, type MenuEntry } from "@tv-ui/component";
import { bookmark, chevronLeft, chevronRight, circleHelp, ellipsisVertical, maximize, minus, moon, pause, play, plus, repeat, skipBack, skipForward, sun, volume1, volume2, volumeX } from "@tv-ui/component/icons";
import { lang, problems, setLang, t } from "../i18n/index.ts";
import type { Cell } from "../lib/cell.ts";
import { timecode } from "../model/time.ts";
import type { FormFactor } from "../model/layout.ts";
import { FIT, placeOf, zoomView, type View } from "../model/view.ts";
import { PREVIEW_QUALITIES, type PreviewQuality, type Studio } from "../studio.ts";
import { cursors, fieldStyle, LINE, metrics, setTheme, themeName, TOUCH, useLook } from "../theme.ts";
import { createDrag, IconButton, Label } from "./parts.tsx";
import { zoomTimeline, type TimelineView } from "./Timeline.tsx";

export const TOP = metrics.topBar;
export const TRANSPORT = metrics.transport;
export type DialogName = "new-project" | "import-code" | "export" | "problems" | "shortcuts" | "projects" | "gallery" | "share" | "import-github";

const MAC = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
/** A shortcut as it is written on this machine. */
export const keys = (text: string) => text.replaceAll("Mod+", MAC ? "⌘" : "Ctrl+").replaceAll("Shift+", MAC ? "⇧" : "Shift+");

const svg = (body: string): IconData => ({ body });
const UNDO = svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>');
const REDO = svg('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>');
const MAGNET = svg('<path d="m6 15-4-4 6.75-6.77a7.79 7.79 0 0 1 11 11L13 22l-4-4 6.39-6.36a2.14 2.14 0 0 0-3-3L6 15"/><path d="m5 8 4 4"/><path d="m12 15 4 4"/>');
const FOLDER_PLUS = svg('<path d="M12 10v6"/><path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>');
const SAFE_AREA = svg('<rect x="3" y="4" width="18" height="16"/><rect x="7" y="8" width="10" height="8"/>');
/** The desktop's composition field, and its menu: wider, so the paths in it show more. */
const COMPOSITION = 220;
const COMPOSITION_MENU = 420;
const SCISSORS = svg('<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88"/><path d="M14.47 14.48 20 20"/><path d="M8.12 8.12 12 12"/>');

export function TopBar(props: { studio: Studio; width: number; open: (dialog: DialogName) => void; /** The window's form: a phone and a tablet get the compact bar. Default desktop. */ form?: FormFactor }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const { studio: s } = props;
  const label = (what: string | undefined) => (what === "code" ? t("edit_code") : (what ?? ""));
  const past = () => s.history().past.at(-1);
  const future = () => s.history().future[0];
  const count = () => (s.report() ? s.report()!.problems.length : 0) + (s.error() ? 1 : 0);
  const bad = () => !!s.error() || (s.report()?.summary.errors ?? 0) > 0;
  const current = () => s.compositions().find((x) => x.id === s.currentId())?.name ?? "";
  const newProject = () => (s.local ? props.open("new-project") : s.say("demo", "info", t("demoOnly", { what: t("demoCreate") })));
  if (props.form === "phone" || props.form === "tablet") return <CompactTopBar {...props} newProject={newProject} label={label} count={count} bad={bad} />;
  return (
    <Box width={props.width} height={TOP} direction="row" align="center" justify="space-between" padding={[0, 10, 0, 12]} color={c.surface}>
      <HostList orientation="horizontal" scroll="none" gap={8} align="center">
        {/* A long path is cut with an ellipsis in the field (tv-ui's Select keeps its value to one
            line), shown whole in a tooltip on hover, and the menu is wider so the paths in it show more. */}
        <Tooltip content={current()} hover side="bottom" maxWidth={560} disabled={current().length <= fitRoom(COMPOSITION)}>
          <Select
            size="sm"
            width={COMPOSITION}
            menuWidth={COMPOSITION_MENU}
            items={s.compositions().map((x) => ({ value: x.id, label: x.name }))}
            value={s.currentId()}
            placeholder={t("composition")}
            onValueChange={(id) => id !== null && void s.open(id)}
          />
        </Tooltip>
        <Show when={s.projects}>
          <Button size="sm" variant="ghost" onPress={() => props.open("projects")}>
            {t("projects")}
          </Button>
        </Show>
        <Button size="sm" variant="ghost" onPress={() => props.open("gallery")}>
          {t("gallery")}
        </Button>
        <IconButton
          icon={FOLDER_PLUS}
          label={t("newProject")}
          onPress={newProject}
        />
        <IconButton icon={UNDO} label={past() ? t("undoOf", { what: label(past()!.label) }) : t("undo")} shortcut={keys("Mod+Z")} disabled={!past()} onPress={s.undo} />
        <IconButton icon={REDO} label={future() ? t("redoOf", { what: label(future()!.label) }) : t("redo")} shortcut={keys("Shift+Mod+Z")} disabled={!future()} onPress={s.redo} />
        <Label width={90} color={c.mutedForeground}>{s.busy() ? t("saving") : ""}</Label>
      </HostList>
      <HostList orientation="horizontal" scroll="none" gap={6} align="center">
        <Show when={!s.local}>
          <Label color={c.mutedForeground}>{t("demoBadge")}</Label>
        </Show>
        <Show when={!s.online()}>
          <Label color={c.warning}>{t("offline")}</Label>
        </Show>
        <Button size="sm" variant={bad() ? "danger" : "ghost"} onPress={() => props.open("problems")}>
          {count() ? problems(count()) : t("noProblems")}
        </Button>
        <Button size="sm" variant="ghost" label={t("language")} onPress={() => setLang(lang.now() === "en" ? "vi" : "en")}>
          {lang() === "en" ? "EN" : "VI"}
        </Button>
        <IconButton icon={themeName() === "dark" ? sun : moon} label={t(themeName() === "dark" ? "themeLight" : "themeDark")} onPress={() => setTheme(themeName.now() === "dark" ? "light" : "dark")} />
        <IconButton icon={circleHelp} label={t("shortcuts")} shortcut="?" onPress={() => props.open("shortcuts")} />
        <Button size="sm" disabled={!s.config()} onPress={() => (s.local ? props.open("export") : void s.startExport({ kind: "video" }))}>
          {t("export")}
        </Button>
      </HostList>
    </Box>
  );
}

/** About how many characters a field `width` wide shows beside its chevron. */
const fitRoom = (width: number) => Math.max(6, Math.floor((width - 44) / 8));

/** A name cut from its start to about what a field `width` wide shows: the end of a path says the most. */
export const fitName = (name: string, width: number) => {
  const room = fitRoom(width);
  return name.length <= room ? name : `…${name.slice(name.length - room + 1)}`;
};

/**
 * The top bar of a phone or a tablet: the composition, undo and redo, and a menu with the rest
 * (projects, the gallery, a new project, problems, the language and the theme). A tablet keeps
 * Problems and Export in view; a phone's Export is in its tab bar.
 */
function CompactTopBar(props: {
  studio: Studio;
  width: number;
  form?: FormFactor;
  open: (dialog: DialogName) => void;
  newProject: () => void;
  label: (what: string | undefined) => string;
  count: () => number;
  bad: () => boolean;
}): Element {
  const theme = useTheme();
  const c = theme.colors;
  const { studio: s } = props;
  const past = () => s.history().past.at(-1);
  const future = () => s.history().future[0];
  const phone = () => props.form === "phone";
  const gap = 4;
  const pad = 8;
  const icon = metrics.icon;
  // The tablet's Problems and Export buttons: about what their text takes.
  const tabletRight = () => (phone() ? 0 : 230);
  const select = () => Math.max(120, Math.min(260, props.width - 2 * pad - 3 * (icon + gap) - tabletRight()));
  const more = createMenuTrigger();
  const entries = (): MenuEntry[] => [
    ...(s.projects ? [{ label: t("projects"), onSelect: () => props.open("projects") }] : []),
    { label: t("newProject"), onSelect: props.newProject },
    { label: t("gallery"), onSelect: () => props.open("gallery") },
    ...(phone() ? [{ label: props.count() ? problems(props.count()) : t("noProblems"), onSelect: () => props.open("problems") }] : []),
    { label: `${t("language")}: ${lang.now() === "en" ? "Tiếng Việt" : "English"}`, onSelect: () => setLang(lang.now() === "en" ? "vi" : "en") },
    { label: t(themeName.now() === "dark" ? "themeLight" : "themeDark"), onSelect: () => setTheme(themeName.now() === "dark" ? "light" : "dark") },
    ...(TOUCH ? [] : [{ label: t("shortcuts"), onSelect: () => props.open("shortcuts") }]),
  ];
  return (
    <Box width={props.width} height={TOP} direction="row" align="center" justify="space-between" padding={[0, pad]} color={c.surface}>
      <HostList orientation="horizontal" scroll="none" gap={gap} align="center">
        <Select
          size="sm"
          width={select()}
          items={s.compositions().map((x) => ({ value: x.id, label: fitName(x.name, select()) }))}
          value={s.currentId()}
          placeholder={t("composition")}
          onValueChange={(id) => id !== null && void s.open(id)}
        />
        <IconButton icon={UNDO} label={past() ? t("undoOf", { what: props.label(past()!.label) }) : t("undo")} disabled={!past()} onPress={s.undo} />
        <IconButton icon={REDO} label={future() ? t("redoOf", { what: props.label(future()!.label) }) : t("redo")} disabled={!future()} onPress={s.redo} />
      </HostList>
      <HostList orientation="horizontal" scroll="none" gap={gap} align="center">
        <Show when={!phone()}>
          <Button size="sm" variant={props.bad() ? "danger" : "ghost"} onPress={() => props.open("problems")}>
            {props.count() ? problems(props.count()) : t("noProblems")}
          </Button>
          <Button size="sm" disabled={!s.config()} onPress={() => (s.local ? props.open("export") : void s.startExport({ kind: "video" }))}>
            {t("export")}
          </Button>
        </Show>
        <IconButton icon={ellipsisVertical} label={t("more")} ref={(n: HostNode) => more.button.ref(n)} onPress={() => more.show()} />
        <Menu {...more.menu} onClose={more.close} items={entries()} width={220} label={t("more")} placement="bottom-end" />
      </HostList>
    </Box>
  );
}

export function TransportBar(props: { studio: Studio; width: number; view: Cell<View>; timeline: TimelineView; pane: () => { width: number; height: number }; /** A phone and a tablet: one row that swipes sideways. */ form?: FormFactor }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const { studio: s, timeline } = props;
  const picture = () => s.config.now() ?? { width: 1920, height: 1080 };
  const zoom = (factor: number) => props.view.update((v) => zoomView(v, factor, props.pane().width / 2, props.pane().height / 2, picture(), props.pane()));
  const percent = () => `${Math.round(placeOf(props.view(), s.config() ?? { width: 1920, height: 1080 }, props.pane()).scale * 100)}%`;
  const compact = () => props.form === "phone" || props.form === "tablet";
  const wide = () => props.width > 720 && !compact();
  const showVolBar = () => props.width > 820 && !TOUCH;
  const fps = () => s.config()?.fps ?? 30;
  const volIcon = () => (s.muted() || s.volume() <= 0 ? volumeX : s.volume() < 0.5 ? volume1 : volume2);
  const volBarW = 48;
  const volDrag = createDrag<true>({
    start(e) {
      s.setVolume(Math.max(0, Math.min(1, e.x / volBarW)));
      return true;
    },
    move(_on, _dx, _dy, e) {
      s.setVolume(Math.max(0, Math.min(1, e.x / volBarW)));
    },
  });
  const onVolKey = (e: HostKeyEvent): boolean => {
    if (e.key === "ArrowLeft") {
      s.setVolume(s.volume.now() - 0.1);
      return true;
    }
    if (e.key === "ArrowRight") {
      s.setVolume(s.volume.now() + 0.1);
      return true;
    }
    return false;
  };
  const hasMarkerHere = () => s.markers().some((m) => m.frame === s.frame());

  const start = () => (
    <HostList orientation="horizontal" scroll="none" gap={2} align="center">
      <IconButton side="top" icon={skipBack} label={t("toStart")} shortcut="Home" onPress={() => s.seek(0)} />
      <IconButton side="top" icon={chevronLeft} label={t("stepBack")} shortcut="←" onPress={() => s.step(-1)} />
      <IconButton side="top" primary icon={s.playing() ? pause : play} label={t(s.playing() ? "pause" : "play")} shortcut="Space" onPress={s.toggle} />
      <IconButton side="top" icon={chevronRight} label={t("stepForward")} shortcut="→" onPress={() => s.step(1)} />
      <IconButton side="top" icon={skipForward} label={t("toEnd")} shortcut="End" onPress={() => s.seek((s.config.now()?.durationInFrames ?? 1) - 1)} />
      <IconButton side="top" icon={repeat} active={s.loop()} label={t(s.loop() ? "loopOn" : "loopOff")} shortcut="L" onPress={() => s.loop.update((on) => !on)} />
      <IconButton side="top" icon={volIcon()} active={!s.muted() && s.volume() > 0 && s.playing()} label={t(s.muted() ? "unmuteAudio" : "muteAudio")} onPress={s.toggleMute} />
      <Show when={showVolBar()}>
        <Focusable
          width={volBarW}
          height={14}
          cursor={cursors.action}
          label={`${t("masterVolume")}: ${Math.round((s.muted() ? 0 : s.volume()) * 100)}%`}
          onKeyDown={onVolKey}
          {...volDrag}
          style={fieldStyle(theme)}
        >
          <Box x={LINE} y={LINE} width={Math.round((volBarW - 2 * LINE) * (s.muted() ? 0 : s.volume()))} height={14 - 2 * LINE} color={s.muted() ? c.mutedForeground : look.accent} />
        </Focusable>
      </Show>
      <Box width={6} height={1} />
      <Label mono>{`${timecode(s.frame(), fps())}  ${String(s.frame()).padStart(4)}`}</Label>
      <Show when={wide()}>
        <Label mono color={c.mutedForeground}>{` / ${s.config()?.durationInFrames ?? 0}`}</Label>
      </Show>
      <Show when={s.playing() && s.fps() > 0 && wide()}>
        <Box width={6} height={1} />
        <Label color={c.mutedForeground}>{t("playbackRate", { fps: s.fps() })}</Label>
      </Show>
    </HostList>
  );
  const rest = () => (
    <HostList orientation="horizontal" scroll="none" gap={2} align="center">
      <Show when={wide()}>
        <Label color={c.mutedForeground}>{t("preview")}</Label>
      </Show>
      <Select
        size="sm"
        width={64}
        menuWidth={96}
        items={PREVIEW_QUALITIES.map((q) => ({ value: String(q), label: t(q === 1 ? "previewQualityFull" : q === 0.5 ? "previewQualityHalf" : "previewQualityQuarter") }))}
        value={String(s.previewQuality())}
        placeholder={t("previewQuality")}
        onValueChange={(v) => v !== null && s.setPreviewQuality(Number(v) as PreviewQuality)}
      />
      <IconButton side="top" icon={SAFE_AREA} active={s.safeArea()} label={t(s.safeArea() ? "safeAreaOn" : "safeAreaOff")} shortcut="G" onPress={() => s.safeArea.update((on) => !on)} />
      <IconButton side="top" icon={minus} label={`${t("preview")}: ${t("zoomOut")}`} onPress={() => zoom(1 / 1.25)} />
      <Button size="sm" variant="ghost" width={48} label={t("fitPreview")} onPress={() => props.view.set(FIT)}>
        {percent()}
      </Button>
      <IconButton side="top" icon={plus} label={`${t("preview")}: ${t("zoomIn")}`} onPress={() => zoom(1.25)} />
      <Box width={8} height={1} />
      <Show when={wide()}>
        <Label color={c.mutedForeground}>{t("timeline")}</Label>
      </Show>
      <IconButton side="top" icon={SCISSORS} label={t("splitClip")} shortcut="B" disabled={!s.canSplit()} onPress={() => s.splitClip()} />
      <IconButton side="top" icon={bookmark} active={hasMarkerHere()} label={t("toggleMarker")} shortcut="M" onPress={() => s.toggleMarker()} />
      <IconButton side="top" icon={minus} label={`${t("timeline")}: ${t("zoomOut")}`} shortcut="-" onPress={() => zoomTimeline(timeline, s, 1 / 1.5)} />
      <IconButton side="top" icon={plus} label={`${t("timeline")}: ${t("zoomIn")}`} shortcut="+" onPress={() => zoomTimeline(timeline, s, 1.5)} />
      <IconButton side="top" icon={maximize} label={`${t("timeline")}: ${t("zoomFit")}`} shortcut="F" onPress={() => zoomTimeline(timeline, s, null)} />
      <IconButton side="top" icon={MAGNET} active={timeline.snap()} label={t(timeline.snap() ? "snapOn" : "snapOff")} shortcut="S" onPress={() => timeline.snap.update((on) => !on)} />
    </HostList>
  );
  // A phone or a tablet has no room for both halves, nor a touch screen's larger controls in the
  // desktop's panes: they are one row that a finger swipes.
  const swipes = () => compact() || TOUCH;
  return (
    <Box width={props.width} height={TRANSPORT} direction="row" align="center" justify="space-between" padding={[0, swipes() ? 4 : 10]} color={c.surface}>
      <Show
        when={swipes()}
        fallback={
          <>
            {start()}
            {rest()}
          </>
        }
      >
        <HostList orientation="horizontal" width={props.width - 8} height={TRANSPORT} scroll="auto" gap={8} align="center">
          {start()}
          {rest()}
        </HostList>
      </Show>
    </Box>
  );
}
