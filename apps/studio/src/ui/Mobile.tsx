// The studio on a phone and a tablet. A phone is one column: the picture as wide as the screen, the
// transport, a compact timeline, and a tab bar along the bottom whose tabs open the panels in a
// bottom sheet (dragged down by its pill to close). A tablet keeps the stage on the left (picture,
// transport, timeline) and one panel column on the right. Both draw the same panels as the
// desktop, at their sizes; the arithmetic is model/layout.ts.
import { createMemo, Show, type Element } from "solid-js";
import { Box, Focusable, HostList, useFocusVisible, type HostNode } from "@tv-ui/base";
import { Icon, Sheet, Tabs, useTheme, type IconData } from "@tv-ui/component";
import { tabsIndicator } from "@tv-ui/component/tabs/indicator";
import { dragToClose } from "@tv-ui/component/dialog/drag";
import { layoutGrid, sparkles, upload } from "@tv-ui/component/icons";
import { t, type MessageKey } from "../i18n/index.ts";
import type { Cell } from "../lib/cell.ts";
import type { Device } from "../lib/device.ts";
import { phoneLayout, tabletLayout, tabletStage } from "../model/layout.ts";
import type { View } from "../model/view.ts";
import type { Screen } from "../player/screen.ts";
import type { Studio } from "../studio.ts";
import { cursors, metrics, useLook } from "../theme.ts";
import { AskAI } from "./AskAI.tsx";
import { Assets } from "./Assets.tsx";
import { TopBar, type DialogName, TransportBar } from "./Bars.tsx";
import { CodePane } from "./CodePane.tsx";
import { Files } from "./Files.tsx";
import { Inputs } from "./Inputs.tsx";
import { Inspector } from "./Inspector.tsx";
import { Layers } from "./Layers.tsx";
import { CLEAR, Label } from "./parts.tsx";
import { Presets } from "./Presets.tsx";
import { Preview } from "./Preview.tsx";
import { Timeline, type TimelineView } from "./Timeline.tsx";

/** Every panel a phone's sheet or a tablet's column shows, in the order of their tabs. */
export const PANELS = ["layers", "inspector", "inputs", "presets", "ai", "code", "assets", "files"] as const;
export type PanelName = (typeof PANELS)[number];
export const isPanel = (v: unknown): v is PanelName => PANELS.includes(v as PanelName);

const PANEL_LABEL: Record<PanelName, MessageKey> = {
  layers: "layers",
  inspector: "tab_inspector",
  inputs: "tab_inputs",
  presets: "tab_presets",
  ai: "tab_ai",
  code: "code",
  assets: "assets",
  files: "files",
};

/** What the phone and the tablet share with the shell. */
export interface CompactProps {
  studio: Studio;
  screen: Screen;
  device: Device;
  view: Cell<View>;
  timeline: TimelineView;
  width: number;
  height: number;
  open: (dialog: DialogName) => void;
  /** The panel in view: the phone's open sheet (null when none), the tablet's column. */
  panel: Cell<PanelName | null>;
  /** Registers a pane for Tab. */
  at: (name: "layers" | "preview" | "timeline" | "inspector" | "code", node: HostNode) => void;
}

/** The panels' tabs in one row that swipes sideways when it is wider than the panel; the selected fill slides with it. */
function PanelTabs(props: { width: number; value: PanelName; onChange: (panel: PanelName) => void }): Element {
  const theme = useTheme();
  return (
    <Box width={props.width} height={metrics.header} direction="row" align="center" padding={[0, 8]} color={theme.colors.surface}>
      <Tabs
        size="sm"
        variant="pill"
        gap={4}
        width={props.width - 16}
        clip
        indicator={tabsIndicator()}
        items={PANELS.map((p) => ({ value: p, label: t(PANEL_LABEL[p]) }))}
        value={props.value}
        onValueChange={(v) => isPanel(v) && props.onChange(v)}
      />
    </Box>
  );
}

/** One panel at a size, under the tabs that pick it. */
function PanelBody(props: CompactProps & { which: PanelName; panelWidth: number; panelHeight: number; onChange: (panel: PanelName) => void }): Element {
  const look = useLook();
  const s = props.studio;
  const h = () => Math.max(0, props.panelHeight - metrics.header - 1);
  return (
    <Box width={props.panelWidth} height={props.panelHeight} direction="column">
      <PanelTabs width={props.panelWidth} value={props.which} onChange={props.onChange} />
      <Box width={props.panelWidth} height={1} color={look.hairline} />
      <Box width={props.panelWidth} height={h()}>
        <Show when={props.which === "layers"}>
          <Layers studio={s} width={props.panelWidth} height={h()} ref={(n: HostNode) => props.at("layers", n)} />
        </Show>
        <Show when={props.which === "inspector"}>
          <Inspector studio={s} width={props.panelWidth} height={h()} ref={(n: HostNode) => props.at("inspector", n)} />
        </Show>
        <Show when={props.which === "inputs"}>
          <Inputs studio={s} width={props.panelWidth} height={h()} ref={(n: HostNode) => props.at("inspector", n)} />
        </Show>
        <Show when={props.which === "presets"}>
          <Presets studio={s} width={props.panelWidth} height={h()} ref={(n: HostNode) => props.at("inspector", n)} />
        </Show>
        <Show when={props.which === "ai"}>
          <AskAI studio={s} width={props.panelWidth} height={h()} onPaste={() => props.open("import-code")} ref={(n: HostNode) => props.at("inspector", n)} />
        </Show>
        <Show when={props.which === "code"}>
          <CodePane studio={s} width={props.panelWidth} height={h()} ref={(n: HostNode) => props.at("code", n)} />
        </Show>
        <Show when={props.which === "assets"}>
          <Assets studio={s} width={props.panelWidth} height={h()} ref={(n: HostNode) => props.at("layers", n)} />
        </Show>
        <Show when={props.which === "files"}>
          <Files studio={s} width={props.panelWidth} height={h()} ref={(n: HostNode) => props.at("layers", n)} />
        </Show>
      </Box>
    </Box>
  );
}

/** The phone's bottom tabs: five panels and Export. */
const TABS: readonly { id: PanelName | "export"; icon: IconData; label: MessageKey }[] = [
  { id: "layers", icon: { body: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 12 10 5 10-5"/><path d="m2 17 10 5 10-5"/>' }, label: "layers" },
  { id: "inputs", icon: { body: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>' }, label: "tab_inputs" },
  { id: "presets", icon: layoutGrid, label: "tab_presets" },
  { id: "ai", icon: sparkles, label: "tab_ai" },
  { id: "code", icon: { body: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>' }, label: "code" },
  { id: "export", icon: upload, label: "export" },
];

function TabBar(props: { studio: Studio; y: number; width: number; height: number; bottom: number; active: PanelName | null; onTab: (id: PanelName | "export") => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const visible = useFocusVisible();
  const each = () => Math.floor(props.width / TABS.length);
  const bar = () => props.height - props.bottom;
  return (
    <Box y={props.y} width={props.width} height={props.height} color={c.surface}>
      <Box width={props.width} height={1} color={look.frame} />
      <HostList y={1} orientation="horizontal" scroll="none" width={props.width} height={bar() - 1}>
        {TABS.map((tab) => {
          // Panels under the Layers tab (the inspector, assets, files) light it too.
          const on = () => (tab.id === "layers" ? props.active === "layers" || props.active === "inspector" || props.active === "assets" || props.active === "files" : props.active === tab.id);
          const disabled = () => tab.id === "export" && !props.studio.config();
          return (
            <Focusable
              width={each()}
              height={bar() - 1}
              direction="column"
              align="center"
              justify="center"
              gap={2}
              label={t(tab.label)}
              disabled={disabled()}
              cursor={cursors.action}
              onPress={() => props.onTab(tab.id)}
              style={{ color: CLEAR, alpha: 1, $hover: { color: c.muted }, $focus: visible() ? { color: c.focus } : {}, $disabled: { alpha: 0.4 } }}
            >
              <Icon icon={tab.icon} size={22} color={on() ? look.accent : c.mutedForeground} />
              <Label color={on() ? c.foreground : c.mutedForeground}>{t(tab.label)}</Label>
            </Focusable>
          );
        })}
      </HostList>
    </Box>
  );
}

/** The phone: one column, the panels in a bottom sheet. */
export function PhoneShell(props: CompactProps): Element {
  const theme = useTheme();
  const look = useLook();
  const s = props.studio;
  const aspect = () => {
    const cfg = s.config();
    return cfg ? cfg.width / cfg.height : 16 / 9;
  };
  const layout = createMemo(() => phoneLayout(props.width, props.height, aspect(), { top: metrics.topBar, transport: metrics.transport, tabs: metrics.tabBar }, props.device.insets()));
  const sheetPad = 8;
  const onTab = (id: PanelName | "export") => {
    if (id === "export") {
      props.panel.set(null);
      if (s.local) props.open("export");
      else void s.startExport({ kind: "video" });
      return;
    }
    props.panel.set(props.panel.now() === id ? null : id);
  };
  const sheetHeight = () => Math.min(layout().sheet, props.height - 48);
  return (
    <Box width={props.width} height={props.height} color={theme.colors.background}>
      <Box x={layout().top.x} y={layout().top.y}>
        <TopBar studio={s} width={layout().top.width} open={props.open} form="phone" />
      </Box>
      <Box y={layout().top.y + layout().top.height} width={props.width} height={1} color={look.frame} />
      <Box x={layout().preview.x} y={layout().preview.y}>
        <Preview studio={s} screen={props.screen} view={props.view} width={layout().preview.width} height={layout().preview.height} ref={(n: HostNode) => props.at("preview", n)} />
      </Box>
      <Box x={layout().transport.x} y={layout().transport.y}>
        <TransportBar studio={s} width={layout().transport.width} view={props.view} timeline={props.timeline} pane={() => ({ width: layout().preview.width, height: layout().preview.height })} form="phone" />
      </Box>
      <Box y={layout().timeline.y - 1} width={props.width} height={1} color={look.frame} />
      <Box x={layout().timeline.x} y={layout().timeline.y}>
        <Timeline studio={s} view={props.timeline} width={layout().timeline.width} height={layout().timeline.height} ref={(n: HostNode) => props.at("timeline", n)} />
      </Box>
      <TabBar studio={s} y={layout().tabs.y} width={props.width} height={layout().tabs.height} bottom={props.device.insets().bottom} active={props.panel()} onTab={onTab} />
      <Sheet
        open={props.panel() !== null}
        onOpenChange={(open: boolean) => !open && props.panel.set(null)}
        side="bottom"
        size={sheetHeight()}
        drag={dragToClose({ pointer: true, distance: 120, label: t("close") })}
        // No shade over the preview, which plays on above the sheet. The sheet is modal all the
        // same (tv-ui's Sheet catches every press outside it), so a tap above closes it.
        scrim={false}
        trap={false}
        closeButton={false}
        padding={[0, 0, sheetPad + props.device.insets().bottom, 0]}
      >
        <Show when={props.panel()}>
          {(which) => (
            <PanelBody
              {...props}
              which={which()}
              panelWidth={props.width}
              panelHeight={Math.max(0, sheetHeight() - 3 * sheetPad - props.device.insets().bottom)}
              onChange={(p) => props.panel.set(p)}
            />
          )}
        </Show>
      </Sheet>
    </Box>
  );
}

/** The tablet: the stage on the left, one panel column on the right. */
export function TabletShell(props: CompactProps): Element {
  const theme = useTheme();
  const look = useLook();
  const s = props.studio;
  const layout = createMemo(() => tabletLayout(props.width, props.height, { top: metrics.topBar, transport: metrics.transport, tabs: 0 }, props.device.insets()));
  const stage = createMemo(() => tabletStage(layout().stage.height, metrics.transport));
  return (
    <Box width={props.width} height={props.height} color={theme.colors.background}>
      <Box x={layout().top.x} y={layout().top.y}>
        <TopBar studio={s} width={layout().top.width} open={props.open} form="tablet" />
      </Box>
      <Box y={layout().stage.y - 1} width={props.width} height={1} color={look.frame} />
      <Box x={layout().stage.x} y={layout().stage.y} width={layout().stage.width} height={layout().stage.height}>
        <Preview studio={s} screen={props.screen} view={props.view} width={layout().stage.width} height={stage().preview} ref={(n: HostNode) => props.at("preview", n)} />
        <Box y={stage().preview}>
          <TransportBar studio={s} width={layout().stage.width} view={props.view} timeline={props.timeline} pane={() => ({ width: layout().stage.width, height: stage().preview })} form="tablet" />
        </Box>
        <Box y={stage().preview + metrics.transport} width={layout().stage.width} height={1} color={look.frame} />
        <Box y={stage().preview + metrics.transport + 1}>
          <Timeline studio={s} view={props.timeline} width={layout().stage.width} height={stage().timeline} ref={(n: HostNode) => props.at("timeline", n)} />
        </Box>
      </Box>
      <Box x={layout().panel.x - 1} y={layout().panel.y} width={1} height={layout().panel.height} color={look.frame} />
      <Box x={layout().panel.x} y={layout().panel.y}>
        <PanelBody {...props} which={props.panel() ?? "layers"} panelWidth={layout().panel.width} panelHeight={layout().panel.height} onChange={(p) => props.panel.set(p)} />
      </Box>
    </Box>
  );
}
