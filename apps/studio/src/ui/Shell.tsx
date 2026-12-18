// The whole window: the bars, the panes between their dividers (sizes kept for the next visit), the
// dialogs and the notices, and the keys that work wherever the focus is.
import { createEffect, createMemo, createSignal, Show, untrack, type Element } from "solid-js";
import { Box, FocusScope, HostList, useActiveNode, useFocus, useHost, useIsEditingText, useViewport, type HostKeyEvent, type HostNode } from "@tv-ui/base";
import { Button, createToaster, Tabs, Toaster, useTheme } from "@tv-ui/component";
import { tabsIndicator } from "@tv-ui/component/tabs/indicator";
import { t, type MessageKey } from "../i18n/index.ts";
import { cell, isNumber, stored } from "../lib/cell.ts";
import { lazyComponent } from "../lib/lazy.tsx";
import type { Device } from "../lib/device.ts";
import { formFactor } from "../model/layout.ts";
import { FIT, type View } from "../model/view.ts";
import type { Screen } from "../player/screen.ts";
import type { Studio } from "../studio.ts";
import { metrics, TOUCH, useLook } from "../theme.ts";
import { Assets } from "./Assets.tsx";
import { TOP, TopBar, TRANSPORT, TransportBar, type DialogName } from "./Bars.tsx";
import { CodePane } from "./CodePane.tsx";
import { Files } from "./Files.tsx";
import { Inspector } from "./Inspector.tsx";
import { AskAI } from "./AskAI.tsx";
import { Inputs } from "./Inputs.tsx";
import { Presets } from "./Presets.tsx";
import { Layers, removeSelected } from "./Layers.tsx";
import { createLayerMenu } from "./LayerMenu.tsx";
import { isPanel, PhoneShell, TabletShell, type PanelName } from "./Mobile.tsx";
import { HeaderSpace, HeaderTabs, headerTabsRoom, Note, Split } from "./parts.tsx";
import { Preview } from "./Preview.tsx";
import { createTimelineView, Timeline, zoomTimeline } from "./Timeline.tsx";

const BAR = metrics.splitter;
const PANES = ["layers", "preview", "timeline", "inspector", "code"] as const;
type Pane = (typeof PANES)[number];

const loadDialogs = () => import("./Dialogs.tsx");
const NewProjectDialog = lazyComponent(async () => ({ default: (await loadDialogs()).NewProjectDialog }));
const ExportDialog = lazyComponent(async () => ({ default: (await loadDialogs()).ExportDialog }));
const ProblemsDialog = lazyComponent(async () => ({ default: (await loadDialogs()).ProblemsDialog }));
const ShortcutsDialog = lazyComponent(async () => ({ default: (await loadDialogs()).ShortcutsDialog }));
const loadGallery = () => import("./Gallery.tsx");
const GalleryDialog = lazyComponent(async () => ({ default: (await loadGallery()).GalleryDialog }));
const ShareDialog = lazyComponent(async () => ({ default: (await loadGallery()).ShareDialog }));
const ProjectsDialog = lazyComponent(async () => ({ default: (await import("./Projects.tsx")).ProjectsDialog }));
const QuestionDialog = lazyComponent(async () => ({ default: (await loadDialogs()).QuestionDialog }));
/** The studios whose projects were already offered since they were last left with none. */
const offered = new WeakSet<Studio>();

export function Shell(props: { studio: Studio; screen: Screen; device: Device }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const { studio: s } = props;
  const viewport = useViewport();
  const editing = useIsEditingText();
  const focus = useFocus();
  const active = useActiveNode();

  const view = cell<View>(FIT);
  const timeline = createTimelineView();
  const roomy = untrack(() => viewport().width) >= 1700;
  const size = (name: string, initial: number) => stored(`reel-studio.size.${name}`, initial, isNumber);
  const sizes = { side: size("side", 250), right: size("right", roomy ? 520 : 400), timeline: size("timeline", roomy ? 260 : 220), inspector: size("inspector", 0.48) };
  const [dialog, setDialog] = createSignal<DialogName | null>(null, { ownedWrite: true });
  const [tab, setTab] = createSignal<"layers" | "assets" | "files">("layers");
  type SideTab = "inspector" | "inputs" | "presets" | "ai";
  const sideTab = stored<SideTab>("reel-studio.sideTab", "inspector", (v): v is SideTab => v === "inspector" || v === "inputs" || v === "presets" || v === "ai");

  const W = () => viewport().width;
  const H = () => viewport().height - TOP - 1;
  // A phone (under 600 wide) and a tablet (to 1024) get their own layouts (ui/Mobile.tsx).
  const form = createMemo(() => formFactor(W()));
  /** The panel a phone's sheet shows (null: closed) and a tablet's column; kept for the next visit on a tablet. */
  const panel = stored<PanelName | null>("reel-studio.panel", null, (v): v is PanelName | null => v === null || isPanel(v));
  // Opened on a phone, the sheet starts closed; a tablet's column shows layers until one is picked.
  if (untrack(form) === "phone") panel.set(null);
  else if (untrack(form) === "tablet" && panel.now() === null) panel.set("layers");
  // For the end-to-end tests: where the picture and the timeline are (a pinch, a pan), the form,
  // and the panel a phone's sheet or a tablet's column shows.
  Object.assign(globalThis, { __studioViews: { preview: view, timeline, panel, form: () => formFactor(untrack(viewport).width) } });
  const layerMenu = createLayerMenu(s, () => {
    if (untrack(form) !== "desktop") panel.set("code");
  });
  const clampSize = (v: number, min: number, max: number) => Math.round(Math.min(Math.max(v, min), Math.max(min, max)));
  const minLeft = () => Math.min(640, Math.max(0, W() - BAR - 280));
  const minRight = () => Math.min(280, Math.max(0, W() - BAR));
  const right = () => clampSize(sizes.right(), minRight(), W() - minLeft() - BAR);
  const leftWidth = () => Math.max(0, W() - right() - BAR);
  const below = () => clampSize(sizes.timeline(), 90, H() - 240);
  const above = () => H() - below() - BAR - TRANSPORT;
  // The side pane keeps room for its tabs and its header's tools (a finger's larger buttons, a longer language).
  const [tabsWidth, setTabsWidth] = createSignal(0, { ownedWrite: true });
  const sideMin = () => Math.max(240, headerTabsRoom(tabsWidth(), theme.spacing.sm));
  const side = () => clampSize(sizes.side(), sideMin(), leftWidth() - 320);
  const previewWidth = () => leftWidth() - side() - BAR;
  const inspector = () => clampSize(H() * sizes.inspector(), 140, H() - BAR - 160);

  // ---- The panes' order for Tab ----

  const nodes: Partial<Record<Pane, HostNode>> = {};
  const at = (name: Pane, n: HostNode) => void (nodes[name] = n);
  const host = useHost();
  let root: HostNode | undefined;
  const holds = (node: HostNode, inside: HostNode | null) => {
    for (let n = inside; n; n = host.parentNode?.(n) ?? null) if (n === node) return true;
    return false;
  };
  const nextPane = (by: number) => {
    // A pane that shows no list (no layers, no files) has nothing to focus.
    const order = PANES.map((p) => nodes[p]).filter((n): n is HostNode => !!n && !!root && holds(root, n));
    const now = untrack(active);
    const i = order.findIndex((n) => holds(n, now));
    const next = order[i < 0 ? (by > 0 ? 0 : order.length - 1) : (i + by + order.length) % order.length];
    if (next) focus(next);
  };

  const onKeyDown = (e: HostKeyEvent): boolean => {
    // A dialog has the keys to itself.
    if (untrack(dialog) || s.question.now()) return false;
    const command = e.meta || e.ctrl;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (command && !e.alt) {
      if (key === "s") {
        void s.save();
        return true;
      }
      if (key === "e") {
        // The demo has no exports: it says so instead of opening the dialog.
        if (s.config.now() && s.local) setDialog("export");
        else if (s.config.now()) void s.startExport({ kind: "video" });
        return true;
      }
      if (key === "z" && !editing()) {
        if (e.shift) s.redo();
        else s.undo();
        return true;
      }
      if (key === "b" && !editing()) {
        s.splitClip();
        return true;
      }
      return false;
    }
    if (key === "Tab") {
      nextPane(e.shift ? -1 : 1);
      return true;
    }
    if (editing() || e.alt || command) return false;
    const second = Math.round(s.config.now()?.fps ?? 30);
    switch (key) {
      case " ":
        s.toggle();
        return true;
      case "ArrowLeft":
      case "ArrowRight":
        s.step((key === "ArrowLeft" ? -1 : 1) * (e.shift ? second : 1));
        return true;
      case "Home":
        s.seek(0);
        return true;
      case "End":
        s.seek((s.config.now()?.durationInFrames ?? 1) - 1);
        return true;
      case "l":
        s.loop.update((on) => !on);
        return true;
      case "s":
        timeline.snap.update((on) => !on);
        return true;
      case "g":
        s.safeArea.update((on) => !on);
        return true;
      case "m":
        s.toggleMarker();
        return true;
      case "b":
        s.splitClip();
        return true;
      case "f":
        zoomTimeline(timeline, s, null);
        return true;
      case "+":
      case "=":
        zoomTimeline(timeline, s, 1.5);
        return true;
      case "-":
        zoomTimeline(timeline, s, 1 / 1.5);
        return true;
      case "Delete":
      case "Backspace": {
        // A picked keyframe goes first; then the layer it is on.
        const picked = s.keyframe.now();
        if (picked) s.removeKeyframe(picked);
        else removeSelected(s);
        return true;
      }
      case "k": {
        const picked = s.keyframe.now();
        if (picked) s.addKeyframe(picked.key, picked.prop);
        return true;
      }
      case "Escape":
        s.cancelDraft();
        s.select(null);
        return true;
      case "?":
        setDialog("shortcuts");
        return true;
      default:
        return false;
    }
  };

  // ---- Notices ----

  // Under a finger the notices come at the top: a dialog docks at the bottom as a sheet, with its
  // buttons there, and the phone's tab bar is there too.
  const toaster = createToaster({ placement: TOUCH ? "top-center" : "bottom-right", max: 3 });
  createEffect(
    () => s.notice(),
    (n) => {
      if (!n) return;
      const title = untrack(() => t(`notice_${n.key}` as MessageKey));
      toaster[n.tone](n.detail ?? title, { id: n.key, ...(n.detail ? { title } : {}), duration: n.tone === "error" ? 8000 : 3000 });
    },
  );

  const tabs = () => (
    <Tabs
      size="sm"
      variant="pill"
      indicator={tabsIndicator()}
      gap={4}
      items={[
        { value: "layers", label: t("layers") },
        { value: "assets", label: t("assets") },
        { value: "files", label: t("files") },
      ]}
      value={tab()}
      onValueChange={(v) => setTab(v as "layers" | "assets" | "files")}
    />
  );
  const sideTabs = () => (
    <Tabs
      size="sm"
      variant="pill"
      indicator={tabsIndicator()}
      gap={4}
      items={[
        { value: "inspector", label: t("tab_inspector") },
        { value: "inputs", label: t("tab_inputs") },
        { value: "presets", label: t("tab_presets") },
        { value: "ai", label: t("tab_ai") },
      ]}
      value={sideTab()}
      onValueChange={(v) => sideTab.set(v as SideTab)}
    />
  );
  const empty = createMemo(() => !s.loading() && !s.compositions().length);
  // With no project yet, the browser's studio opens on its projects: start one, or copy an example.
  // Once per time it is left with none: a theme or language switch draws the shell again (main.tsx),
  // and that must not open the dialog a person has closed.
  createEffect(empty, (none) => {
    if (!none) return void offered.delete(s);
    if (!s.projects || offered.has(s)) return;
    offered.add(s);
    if (!untrack(dialog)) setDialog("projects");
  });

  return (
    <FocusScope ref={(n: HostNode) => void (root = n)} global ignoreWhileEditing={false} width={W()} height={viewport().height} color={c.background} onKeyDown={onKeyDown}>
      <Show when={form() === "desktop" || empty()}>
        <TopBar studio={s} width={W()} open={setDialog} form={form()} />
        <Box y={TOP} width={W()} height={1} color={look.frame} />
      </Show>
      <Show
        when={!empty()}
        fallback={
          <Box y={TOP + 24} width={W()} direction="column" gap={12} padding={[0, 16]}>
            <Note y={0} width={W()} text={t(s.projects ? "noProjectOpen" : "noCompositions")} />
            <Show when={s.local}>
              <HostList x={16} orientation="horizontal" scroll="none" gap={8}>
                <Button size="sm" onPress={() => setDialog("new-project")}>
                  {t("newProject")}
                </Button>
                <Show when={s.projects}>
                  <Button size="sm" variant="secondary" onPress={() => setDialog("projects")}>
                    {t("projects")}
                  </Button>
                </Show>
              </HostList>
            </Show>
          </Box>
        }
      >
        <layerMenu.Provider>
        <Show
          when={form() === "desktop"}
          fallback={
            <Show
              when={form() === "phone"}
              fallback={<TabletShell studio={s} screen={props.screen} device={props.device} view={view} timeline={timeline} width={W()} height={viewport().height} open={setDialog} panel={panel} at={at} />}
            >
              <PhoneShell studio={s} screen={props.screen} device={props.device} view={view} timeline={timeline} width={W()} height={viewport().height} open={setDialog} panel={panel} at={at} />
            </Show>
          }
        >
        <Split
          y={TOP + 1}
          width={W()}
          height={H()}
          handleSize={BAR}
          label={t("resizePane")}
          size={leftWidth()}
          minSize={minLeft()}
          minSecondSize={minRight()}
          onSizeChange={(v) => sizes.right.set(W() - v - BAR)}
          first={
            <Split
              orientation="vertical"
              width={leftWidth()}
              height={H()}
              handleSize={BAR}
              label={t("resizePane")}
              size={above() + TRANSPORT}
              minSize={240}
              minSecondSize={90}
              onSizeChange={(v) => sizes.timeline.set(H() - v - BAR)}
              first={
                <Box width={leftWidth()} height={above() + TRANSPORT}>
                  <Split
                    width={leftWidth()}
                    height={above()}
                    handleSize={BAR}
                    label={t("resizePane")}
                    size={side()}
                    minSize={sideMin()}
                    minSecondSize={320}
                    onSizeChange={(v) => sizes.side.set(v)}
                    first={
                      <Box width={side()} height={above()}>
                        <Show
                          when={tab() === "layers"}
                          fallback={
                            <Show when={tab() === "assets"} fallback={<Files studio={s} width={side()} height={above()} header={<HeaderSpace />} ref={(n: HostNode) => at("layers", n)} />}>
                              <Assets studio={s} width={side()} height={above()} header={<HeaderSpace />} ref={(n: HostNode) => at("layers", n)} />
                            </Show>
                          }
                        >
                          <Layers studio={s} width={side()} height={above()} header={<HeaderSpace />} ref={(n: HostNode) => at("layers", n)} />
                        </Show>
                        <HeaderTabs onWidth={setTabsWidth}>{tabs()}</HeaderTabs>
                      </Box>
                    }
                    second={<Preview studio={s} screen={props.screen} view={view} width={previewWidth()} height={above()} ref={(n: HostNode) => at("preview", n)} />}
                  />
                  <Box y={above()}>
                    <TransportBar studio={s} width={leftWidth()} view={view} timeline={timeline} pane={() => ({ width: previewWidth(), height: above() })} />
                    <Box width={leftWidth()} height={1} color={look.frame} />
                  </Box>
                </Box>
              }
              second={<Timeline studio={s} view={timeline} width={leftWidth()} height={below()} ref={(n: HostNode) => at("timeline", n)} />}
            />
          }
          second={
            <Split
              orientation="vertical"
              width={right()}
              height={H()}
              handleSize={BAR}
              label={t("resizePane")}
              size={inspector()}
              minSize={140}
              minSecondSize={160}
              onSizeChange={(v) => sizes.inspector.set(v / H())}
              first={
                <Box width={right()} height={inspector()}>
                  <Show when={sideTab() === "inspector"}>
                    <Inspector studio={s} width={right()} height={inspector()} header={<HeaderSpace />} ref={(n: HostNode) => at("inspector", n)} />
                  </Show>
                  <Show when={sideTab() === "inputs"}>
                    <Inputs studio={s} width={right()} height={inspector()} header={<HeaderSpace />} ref={(n: HostNode) => at("inspector", n)} />
                  </Show>
                  <Show when={sideTab() === "presets"}>
                    <Presets studio={s} width={right()} height={inspector()} header={<HeaderSpace />} ref={(n: HostNode) => at("inspector", n)} />
                  </Show>
                  <Show when={sideTab() === "ai"}>
                    <AskAI studio={s} width={right()} height={inspector()} header={<HeaderSpace />} onPaste={() => setDialog("import-code")} ref={(n: HostNode) => at("inspector", n)} />
                  </Show>
                  <HeaderTabs>{sideTabs()}</HeaderTabs>
                </Box>
              }
              second={<CodePane studio={s} width={right()} height={H() - inspector() - BAR} ref={(n: HostNode) => at("code", n)} />}
            />
          }
        />
        </Show>
        {layerMenu.view()}
        </layerMenu.Provider>
      </Show>
      <Show when={dialog() === "new-project" || dialog() === "import-code" || dialog() === "import-github" ? dialog() : null} keyed>
        {(d) => <NewProjectDialog studio={s} mode={d === "import-code" ? "code" : d === "import-github" ? "github" : "template"} onClose={() => setDialog(null)} />}
      </Show>
      <Show when={dialog() === "gallery"}>
        <GalleryDialog studio={s} onClose={() => setDialog(null)} onShare={() => setDialog("share")} />
      </Show>
      <Show when={dialog() === "share"}>
        <ShareDialog studio={s} onClose={() => setDialog(null)} />
      </Show>
      <Show when={dialog() === "export"}>
        <ExportDialog studio={s} onClose={() => setDialog(null)} />
      </Show>
      <Show when={dialog() === "problems"}>
        <ProblemsDialog studio={s} onClose={() => setDialog(null)} />
      </Show>
      <Show when={dialog() === "projects" && s.projects}>
        <ProjectsDialog studio={s} onClose={() => setDialog(null)} onNew={() => setDialog("new-project")} />
      </Show>
      <Show when={dialog() === "shortcuts"}>
        <ShortcutsDialog onClose={() => setDialog(null)} />
      </Show>
      <Show when={s.question()} keyed>
        {(q) => <QuestionDialog question={q} />}
      </Show>
      <Toaster toaster={toaster} width={Math.min(340, W() - 32)} margin={16} />
    </FocusScope>
  );
}
