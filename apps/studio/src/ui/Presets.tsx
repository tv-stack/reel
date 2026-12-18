// The preset library: ready blocks (title, lower third, chart, highlight, subtitles) and transitions,
// each a row with a picture of it rendered by reel itself (apps/studio/scripts/presets.ts). A press
// writes its code into the scene's setup at the playhead and selects its layer; Undo takes it out.
import { createMemo, createSignal, For, Show, type Element } from "solid-js";
import { Box, Focusable, HostList, type HostNode } from "@tv-ui/base";
import { Image, useTheme } from "@tv-ui/component";
import { plus } from "@tv-ui/core/icons";
import { Icon } from "@tv-ui/component";
import { scrollBar } from "@tv-ui/component/scroll-bar";
import { t, type MessageKey } from "../i18n/index.ts";
import { presets, type Preset } from "../model/presets.ts";
import type { Studio } from "../studio.ts";
import { cursors, LINE, metrics, useLook } from "../theme.ts";
import { CLEAR, HEADER, Header, Label, Note } from "./parts.tsx";

/** The size of a preset's picture: 16:9. */
const THUMB = { width: 96, height: 54 };

/** Where a preset's picture is served: next to the app (its `public/presets/`). */
export const presetThumb = (id: string): string => `${import.meta.env.BASE_URL}presets/${id}.jpg`;

export function Presets(props: { studio: Studio; width: number; height: number; header?: Element; ref?: (node: HostNode) => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const { studio: s } = props;
  const [list, setList] = createSignal<HostNode | undefined>(undefined, { ownedWrite: true });
  const pad = 12;
  const inner = () => props.width - 2 * pad - 8;
  // A composition drawn with JSX builds its nodes in a component: blocks go into a stage's setup.
  const jsx = createMemo(() => !!s.index()?.all.some((i) => i.node.source?.syntax === "jsx" || i.node.source?.syntax === "jsx-sequence"));
  const disabled = () => !s.config() || jsx() || !!s.error();
  const group = (kind: Preset["kind"]) => presets().filter((p) => p.kind === kind);

  const Group = (g: { title: string; items: readonly Preset[] }) => (
    <>
      <Box width={inner()} height={20} direction="row" align="end">
        <Label color={c.foreground}>{g.title}</Label>
      </Box>
      <For each={g.items} keyed={(p) => p.id}>
        {(p) => <PresetRow preset={p()} width={inner()} disabled={disabled()} onPress={() => s.insertPreset(p().id)} />}
      </For>
    </>
  );

  return (
    <Box width={props.width} height={props.height} color={c.surface}>
      <Header title={t("tab_presets")} width={props.width} lead={props.header} />
      <Box y={HEADER} width={props.width} height={props.height - HEADER} clip>
        <Show when={s.config()} fallback={<Note y={12} width={props.width} text={t("loading")} />}>
          <HostList
            ref={(n: HostNode) => {
              setList(() => n);
              props.ref?.(n);
            }}
            orientation="vertical"
            scroll="edge"
            x={pad}
            width={inner()}
            height={props.height - HEADER}
            padding={[8, 0, 24, 0]}
            gap={6}
          >
            <Label width={inner()} maxLines={3} color={jsx() ? c.warning! : c.mutedForeground}>{jsx() ? t("presetsJsx") : t("presetsNote")}</Label>
            <Group title={t("presetsBlocks")} items={group("block")} />
            <Group title={t("presetsTransitions")} items={group("transition")} />
          </HostList>
          {scrollBar()({ target: list, orientation: "vertical", x: 0, y: 0, width: props.width, height: props.height - HEADER })}
        </Show>
      </Box>
    </Box>
  );
}

function PresetRow(props: { preset: Preset; width: number; disabled: boolean; onPress: () => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const name = () => t(`preset_${props.preset.id}` as MessageKey);
  const text = () => props.width - THUMB.width - 2 * LINE - 8 - 16 - 24;
  return (
    <Focusable
      width={props.width}
      height={THUMB.height + 2 * LINE + 8}
      direction="row"
      align="center"
      gap={8}
      padding={[4, 4]}
      label={t("presetInsert", { name: name() })}
      disabled={props.disabled}
      onPress={() => props.onPress()}
      cursor={props.disabled ? cursors.idle : cursors.action}
      style={{ radius: theme.radius.sm, color: CLEAR, alpha: 1, $hover: { color: c.muted }, $focus: { color: c.focus }, $disabled: { alpha: 0.4 } }}
    >
      <Box width={THUMB.width + 2 * LINE} height={THUMB.height + 2 * LINE} color={c.muted} border={{ width: LINE, color: look.frame }} clip>
        <Image x={LINE} y={LINE} width={THUMB.width} height={THUMB.height} src={presetThumb(props.preset.id)} fit="cover" radius={theme.radius.sm} color={c.muted} alt={name()} />
      </Box>
      <Box width={text()} direction="column" gap={2}>
        <Label width={text()} color={c.foreground}>{name()}</Label>
        <Label width={text()} maxLines={2} color={c.mutedForeground}>{t(`preset_${props.preset.id}_note` as MessageKey)}</Label>
      </Box>
      <Box width={metrics.row} height={metrics.row} direction="row" justify="center" align="center">
        <Icon icon={plus} size={14} color={c.mutedForeground} />
      </Box>
    </Focusable>
  );
}
