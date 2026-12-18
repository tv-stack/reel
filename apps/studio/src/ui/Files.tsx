// The composition's source and data files as a collapsible folder tree: press a file to open or
// switch to its tab in the code pane.
import { createEffect, createMemo, Show, untrack, type Element } from "solid-js";
import { Box, TreeView, type HostNode } from "@tv-ui/base";
import { Icon, noRing, useTheme, type IconData } from "@tv-ui/component";
import { chevronDown, chevronRight } from "@tv-ui/component/icons";
import { scrollBar } from "@tv-ui/component/scroll-bar";
import { t } from "../i18n/index.ts";
import { cell } from "../lib/cell.ts";
import { buildFileTree, isFolderValue, projectFiles, type FileIconKind } from "../model/files.ts";
import type { Studio } from "../studio.ts";
import { metrics, useLook } from "../theme.ts";
import { CLEAR, HEADER, Header, Label, Note, ROW } from "./parts.tsx";

const FOLDER: IconData = { body: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>' };
const FILE_CODE: IconData = { body: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="m10 13-2 2 2 2"/><path d="m14 17 2-2-2-2"/>' };
const FILE_JSON: IconData = { body: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 12a1 1 0 0 0-1 1v1a1 1 0 0 1-1 1 1 1 0 0 1 1 1v1a1 1 0 0 0 1 1"/><path d="M14 18a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1 1 1 0 0 1-1-1v-1a1 1 0 0 0-1-1"/>' };
const FILE_DOC: IconData = { body: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>' };
export const FILE_ICONS: Record<FileIconKind, IconData> = { folder: FOLDER, code: FILE_CODE, json: FILE_JSON, file: FILE_DOC };
const DIRTY_DOT = 6;

export function Files(props: { studio: Studio; width: number; height: number; header?: Element; ref?: (node: HostNode) => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const { studio: s } = props;
  const paths = createMemo(
    () => {
      s.currentId();
      return projectFiles(s.current(), s.index(), s.openTabs(), s.code()?.path ?? null);
    },
    { equals: (a, b) => a.join("\n") === b.join("\n") },
  );
  const tree = createMemo(() => buildFileTree(paths()));
  const expanded = cell<readonly string[]>([]);
  const seen = new Set<string>();
  // Expand newly discovered folders once so all files start one click away without overriding user collapses.
  createEffect(
    () => tree().folders,
    (folders) => {
      const added = folders.filter((f) => !seen.has(f));
      if (!added.length) return;
      for (const f of added) seen.add(f);
      untrack(() => expanded.set([...new Set([...expanded.now(), ...added])]));
    },
  );
  const onSelect = (value: string) => {
    if (isFolderValue(value)) {
      const now = expanded.now();
      expanded.set(now.includes(value) ? now.filter((v) => v !== value) : [...now, value]);
      return;
    }
    void s.openFile(value);
  };

  return (
    <Box width={props.width} height={props.height} color={c.surface}>
      <Header title={t("files")} width={props.width} lead={props.header} />
      <Box y={HEADER} width={props.width} height={props.height - HEADER}>
        <Show when={tree().items.length} fallback={<Note text={s.loading() ? t("loading") : t("noFiles")} width={props.width} />}>
          <TreeView
            ref={(n: HostNode) => props.ref?.(n)}
            items={tree().items}
            width={props.width - metrics.scrollGutter}
            height={props.height - HEADER}
            rowHeight={ROW}
            radius={theme.radius.sm}
            color={c.surface}
            value={s.code()?.path ?? ""}
            onValueChange={onSelect}
            expanded={expanded()}
            onExpandedChange={(next) => expanded.set(next)}
            // The bar at the pane's right edge, in the strip the narrower tree leaves free.
            scrollBar={(slot) => scrollBar()({ ...slot, width: props.width })}
            itemStyle={(state) => ({
              color: state.selected ? look.selection : CLEAR,
              radius: theme.radius.sm,
              scale: 1,
              border: noRing(theme),
              $hover: { color: state.selected ? look.selection : c.muted },
              $focus: { color: c.focus, scale: 1 },
              $disabled: { alpha: 0.4 },
            })}
            renderItem={(item, state) => {
              const ink = () => (state().focused ? c.focusForeground! : state().selected ? c.foreground : c.mutedForeground);
              const iconInk = () => (state().focused ? c.focusForeground! : state().selected ? c.foreground : c.mutedForeground);
              const left = () => 8 + state().depth * 12;
              const dirty = () => !state().hasChildren && s.dirtyFiles().has(item.value);
              const icon = () => FILE_ICONS[(item.icon as FileIconKind) ?? "file"] ?? FILE_DOC;
              return (
                <Box width={props.width} height={ROW}>
                  <Show when={state().hasChildren}>
                    <Box x={left()} y={6}>
                      <Icon icon={state().expanded ? chevronDown : chevronRight} size={12} color={iconInk()} />
                    </Box>
                  </Show>
                  <Box x={left() + 14} y={6}>
                    <Icon icon={icon()} size={12} color={iconInk()} />
                  </Box>
                  <Label x={left() + 32} y={4} width={Math.max(20, props.width - left() - 32 - (dirty() ? 22 : 12))} color={ink()}>
                    {item.label}
                  </Label>
                  <Show when={dirty()}>
                    <Box x={props.width - 14} y={Math.floor((ROW - DIRTY_DOT) / 2)} width={DIRTY_DOT} height={DIRTY_DOT} color={c.warning} />
                  </Show>
                </Box>
              );
            }}
          />
        </Show>
      </Box>
    </Box>
  );
}
