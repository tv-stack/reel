// The inspector: the selected layer's props by kind, the selected sound's, or the video's own when
// nothing is selected. A change shows in the preview at once and is written when the edit rests.
import { createMemo, createSignal, For, Show, type Element } from "solid-js";
import { Box, HostList, type HostNode } from "@tv-ui/base";
import { Button, useTheme, type IconData } from "@tv-ui/component";
import { scrollBar } from "@tv-ui/component/scroll-bar";
import { propName, t, type MessageKey } from "../i18n/index.ts";
import { cell } from "../lib/cell.ts";
import { fieldState, groupsFor, whyLocked, type FieldSpec, type FieldState, type GroupSpec } from "../model/props.ts";
import type { PropBinding } from "../api/types.ts";
import type { Item } from "../model/scene.ts";
import type { AlignOp } from "../model/stage.ts";
import type { Studio } from "../studio.ts";
import { useLook } from "../theme.ts";
import { Field, rowsOf, type FieldProps } from "./fields.tsx";
import { KeyframePanel } from "./Keyframes.tsx";
import { HEADER, Header, IconButton, Label } from "./parts.tsx";
import { inLayout } from "./Preview.tsx";

const svg = (body: string): IconData => ({ body });
const ALIGN_ICONS: { op: AlignOp; key: MessageKey; icon: IconData }[] = [
  { op: "left", key: "alignLeft", icon: svg('<path d="M4 3v18"/><rect width="12" height="4" x="8" y="6"/><rect width="8" height="4" x="8" y="14"/>') },
  { op: "centerH", key: "alignCenterH", icon: svg('<path d="M12 3v18"/><rect width="14" height="4" x="5" y="6"/><rect width="8" height="4" x="8" y="14"/>') },
  { op: "right", key: "alignRight", icon: svg('<path d="M20 3v18"/><rect width="12" height="4" x="4" y="6"/><rect width="8" height="4" x="8" y="14"/>') },
  { op: "top", key: "alignTop", icon: svg('<path d="M3 4h18"/><rect width="4" height="12" x="6" y="8"/><rect width="4" height="8" x="14" y="8"/>') },
  { op: "middleV", key: "alignMiddleV", icon: svg('<path d="M3 12h18"/><rect width="4" height="14" x="6" y="5"/><rect width="4" height="8" x="14" y="8"/>') },
  { op: "bottom", key: "alignBottom", icon: svg('<path d="M3 20h18"/><rect width="4" height="12" x="6" y="4"/><rect width="4" height="8" x="14" y="8"/>') },
];

const num = (prop: string, more: Partial<FieldSpec> = {}): FieldSpec => ({ prop, type: "number", step: 1, decimals: 2, min: 0, ...more });
const VIDEO: FieldSpec[] = [num("width", { min: 2, decimals: 0 }), num("height", { min: 2, decimals: 0 }), num("fps", { min: 1 }), num("durationInFrames", { min: 1, decimals: 0 }), { prop: "background", type: "color" }];
const SOUND: FieldSpec[] = [
  { prop: "src", type: "asset" },
  num("from", { decimals: 0, initial: 0 }),
  num("duration", { step: 0.1 }),
  num("trimStart", { step: 0.1, initial: 0 }),
  num("volume", { step: 0.05, initial: 1 }),
  num("fadeIn", { step: 0.1, initial: 0 }),
  num("fadeOut", { step: 0.1, initial: 0 }),
];
/** How long a value typed for the video or a sound rests before it is written: the preview cannot show it before. */
const REST = 700;

export function Inspector(props: { studio: Studio; width: number; height: number; header?: Element; ref?: (node: HostNode) => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const { studio: s } = props;
  const [list, setList] = createSignal<HostNode | undefined>(undefined, { ownedWrite: true });
  const pad = 12;
  const inner = () => props.width - 2 * pad - 8;
  const half = () => Math.floor((inner() - 8) / 2);

  const selectedLayers = createMemo(() => {
    const idx = s.index();
    if (!idx) return [];
    const keys = s.selection().length ? s.selection() : s.selected() ? [s.selected()!] : [];
    return keys
      .map((k) => idx.byKey.get(k))
      .filter((it): it is Item => !!it && it.kind !== "sequence" && it.kind !== "cover");
  });
  const multiSelected = createMemo(() => selectedLayers().length > 1);
  const item = createMemo(() => {
    if (multiSelected()) return null;
    const key = s.selected();
    return key ? (s.index()?.byKey.get(key) ?? null) : null;
  });
  const sound = createMemo(() => {
    if (multiSelected()) return null;
    const key = s.selected();
    return key?.startsWith("audio:") ? (s.index()?.scene.audioTracks[Number(key.slice(6))] ?? null) : null;
  });
  const alignDisabled = createMemo(() => {
    const layers = selectedLayers();
    return !layers.length || layers.every((it) => s.isItemLocked(it.key));
  });
  const AlignRow = () => (
    <>
      <Box width={inner()} height={20} direction="row" align="end">
        <Label color={c.foreground}>{t("alignTitle")}</Label>
      </Box>
      <HostList orientation="horizontal" gap={4} width={inner()} scroll="none" align="center">
        <For each={ALIGN_ICONS} keyed={(a) => a.op}>
          {(a) => (
            <IconButton
              size={24}
              icon={a().icon}
              label={t(a().key)}
              disabled={alignDisabled()}
              onPress={() => s.alignSelected(a().op)}
            />
          )}
        </For>
      </HostList>
      <Box width={inner()} height={1} color={useLook().hairline} />
    </>
  );

  // A group's title, rows and divider are each a child of the panel's list, so focus in a field
  // reveals only its row: one tall child would make the list jump to show all of it.
  const Group = (g: { title: string; fields: readonly FieldSpec[]; field: (spec: FieldSpec) => Omit<FieldProps, "width" | "files"> }) => (
    <>
      <Box width={inner()} height={20} direction="row" align="end">
        <Label color={c.foreground}>{g.title}</Label>
      </Box>
      <For each={rowsOf(g.fields)} keyed={(row) => row[0]!.prop}>
        {(row) => (
          <HostList orientation="horizontal" gap={8} width={inner()} scroll="none">
            <For each={row()} keyed={(spec) => spec.prop}>
              {(spec) => {
                const one = createMemo(() => g.field(spec()));
                return (
                  <Field
                    state={one().state}
                    onChange={(v) => one().onChange(v)}
                    onPick={(v) => one().onPick(v)}
                    onDone={() => one().onDone()}
                    onCode={() => one().onCode()}
                    width={row().length === 1 && (spec().type === "longtext" || spec().type === "asset") ? inner() : half()}
                    files={files(spec())}
                  />
                );
              }}
            </For>
          </HostList>
        )}
      </For>
      <Box width={inner()} height={1} color={useLook().hairline} />
    </>
  );
  const files = (spec: FieldSpec) =>
    s
      .assets()
      .filter((a) => a.kind === (sound() ? "audio" : "image") && spec.type === "asset")
      .map((a) => a.src);

  // ---- A layer ----

  const layerField =
    (of: Item) =>
    (spec: FieldSpec): Omit<FieldProps, "width" | "files"> => {
      const found = fieldState(of.node, spec, inLayout(of));
      const state = { ...found, locked: whyLocked(found.locked, !!s.error()) };
      const live = s.live().get(of.key);
      const prop = spec.prop;
      const label = () => t("edit_prop", { prop: propName(prop), name: of.node.label });
      const goTo = () => {
        const source = of.node.source;
        if (source) void s.openFile(source.file, { line: state.binding?.line ?? source.line, column: state.binding?.column ?? source.column });
      };
      const timing = prop === "from" || prop === "durationInFrames";
      const change = (v: unknown) => s.nudge(of.key, { [prop]: v }, label());
      const hiddenOverride = prop === "hidden" ? s.hiddenOverrides().get(of.key) : undefined;
      const shown: FieldState = hiddenOverride !== undefined ? { ...state, value: hiddenOverride, animated: false } : live && prop in live ? { ...state, value: live[prop], animated: false } : state;
      if (timing)
        return {
          state: rest().has(prop) ? { ...state, value: rest().get(prop) } : state,
          onChange: (v) => later(prop, v, (value) => s.setTiming(of.key, { [prop]: value }, label())),
          onPick: () => {},
          onDone: now,
          onCode: goTo,
        };
      return { state: shown, onChange: change, onPick: (v) => s.setProps(of.key, { [prop]: v }, label()), onDone: () => s.commit(), onCode: goTo };
    };

  // ---- Values the preview cannot show before they are written ----

  const rest = cell<ReadonlyMap<string, unknown>>(new Map());
  let timer: ReturnType<typeof setTimeout> | undefined;
  let write: (() => void) | null = null;
  const later = (prop: string, value: unknown, save: (value: unknown) => void, wait = REST) => {
    clearTimeout(timer);
    rest.set(new Map([[prop, value]]));
    write = () => {
      save(value);
      void s.idle().then(() => rest.update((m) => (m.get(prop) === value ? new Map() : m)));
    };
    timer = setTimeout(now, wait);
  };
  function now() {
    clearTimeout(timer);
    const run = write;
    write = null;
    run?.();
  }

  const plain = (spec: FieldSpec, value: unknown, binding: PropBinding | null, save: (v: unknown) => void, goTo: () => void): Omit<FieldProps, "width" | "files"> => ({
    state: { spec, value: rest().has(spec.prop) ? rest().get(spec.prop) : (value ?? spec.initial), binding, locked: binding && binding.kind !== "literal" ? "expression" : null, data: false, animated: false },
    onChange: (v) => later(spec.prop, v, save),
    onPick: (v) => later(spec.prop, v, save, 0),
    onDone: now,
    onCode: goTo,
  });

  const shared = createMemo(() => {
    const source = item()?.node.source;
    if (!source) return 0;
    return s.index()!.all.filter((i) => i.node.source?.file === source.file && i.node.source.line === source.line && i.node.source.column === source.column).length;
  });

  return (
    <Box width={props.width} height={props.height} color={c.surface}>
      <Header title={t("inspector")} width={props.width} lead={props.header} />
      <Box y={HEADER} width={props.width} height={props.height - HEADER} clip>
        <HostList
          ref={(n: HostNode) => {
            setList(() => n);
            props.ref?.(n);
          }}
          orientation="vertical"
          scroll="edge"
          x={pad}
          y={0}
          width={inner()}
          height={props.height - HEADER}
          padding={[4, 0, 24, 0]}
          gap={10}
        >
          <Show when={multiSelected()}>
            <>
              <Label width={inner()} color={c.foreground} size="md">
                {t("selectedCount", { count: selectedLayers().length })}
              </Label>
              <AlignRow />
            </>
          </Show>
          <Show when={item()?.key} keyed>
            {(key) => {
              const of = createMemo(() => s.index()?.byKey.get(key) ?? null);
              return (
                <Show when={of()}>
                  {(i) => (
                    <>
                      <HostList orientation="horizontal" gap={8} align="center" scroll="none">
                        <Label width={inner() - 110} color={c.foreground} size="md">{i().node.label}</Label>
                        <Show when={i().node.source}>
                          {(src) => (
                            <Button size="sm" variant="ghost" width={100} label={t("goToCode")} onPress={() => void s.openFile(src().file, { line: src().line, column: src().column })}>
                              {t("editWhere", { file: src().file.split("/").pop()!, line: src().line })}
                            </Button>
                          )}
                        </Show>
                      </HostList>
                      <Show when={shared() > 1}>
                        <Label width={inner()} maxLines={2} color={c.warning}>{t("sharedNote", { count: shared() })}</Label>
                      </Show>
                      <Show when={s.keyframe()?.key === i().key ? s.keyframe() : null}>
                        {(picked) => <KeyframePanel studio={s} item={i()} picked={picked()} width={inner()} />}
                      </Show>
                      <Show when={i().kind !== "sequence" && i().kind !== "cover"}>
                        <AlignRow />
                      </Show>
                      <For each={groupsFor(i().kind) as GroupSpec[]} keyed={(g) => g.id}>
                        {(g) => <Group title={t(`group_${g().id}` as MessageKey)} fields={g().fields} field={(spec) => layerField(i())(spec)} />}
                      </For>
                    </>
                  )}
                </Show>
              );
            }}
          </Show>
          <Show when={sound() ? s.selected() : null} keyed>
            {(key) => {
              const at = Number(key.slice(6));
              const track = () => s.index()?.scene.audioTracks[at];
              return (
                <Group
                  title={t("group_audio")}
                  fields={SOUND}
                  field={(spec) => {
                    const source = track()?.source;
                    const base = plain(
                      spec,
                      (track() as Record<string, unknown> | undefined)?.[spec.prop],
                      source?.props[spec.prop] ?? null,
                      (v) => s.setAudio(at, { [spec.prop]: v }, t("edit_prop", { prop: propName(spec.prop), name: t("audio") })),
                      () => source && void s.openFile(source.file),
                    );
                    return source ? base : { ...base, state: { ...base.state, locked: whyLocked("noSource", !!s.error()) } };
                  }}
                />
              );
            }}
          </Show>
          <Show when={!s.selected() && s.config()}>
            <>
              <Label width={inner()} maxLines={3} color={c.mutedForeground}>{t("nothingSelected")}</Label>
              <Group
                title={t("group_video")}
                fields={VIDEO}
                field={(spec) =>
                  plain(
                    spec,
                    (s.config() as Record<string, unknown> | null)?.[spec.prop],
                    null,
                    (v) => s.setConfig({ [spec.prop]: v }, t("edit_prop", { prop: propName(spec.prop), name: t("group_video") })),
                    () => void s.openFile(s.current()?.entry ?? ""),
                  )
                }
              />
            </>
          </Show>
        </HostList>
        {scrollBar()({ target: list, orientation: "vertical", x: 0, y: 0, width: props.width, height: props.height - HEADER })}
      </Box>
    </Box>
  );
}
