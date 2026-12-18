// The code pane: the open file's text with syntax colors, line numbers and problems. It edits with
// tv-ui's text field behavior (caret, selection, clipboard, input methods) and keeps a scroll of its
// own, so a long file draws only the lines in view.
import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack, type Element } from "solid-js";
import { Box, createTextField, Focusable, HostList, Text, useFocus, useFocusVisible, useMeasureText, type Color, type HostKeyEvent, type HostNode, type HostPointerEvent } from "@tv-ui/base";
import { Button, Icon, useTheme, type IconData } from "@tv-ui/component";
import { x as closeIcon } from "@tv-ui/component/icons";
import { scrollBar } from "@tv-ui/component/scroll-bar";
import { caretX, lineOf, selectionRange, wordAt } from "@tv-ui/core";
import { t } from "../i18n/index.ts";
import { isNumber, stored } from "../lib/cell.ts";
import { indentAfter, indexAtVisualRow, reveal as revealIn, sliceTokens, wrapCodeLines } from "../model/editor.ts";
import { fileIconKind, projectFiles } from "../model/files.ts";
import { canFormatFile, formatCode } from "../model/format.ts";
import { createHighlighter, type Token, type TokenKind } from "../model/tokens.ts";
import type { CodeFile, Studio } from "../studio.ts";
import { codeColors, cursors, LINE as STROKE, metrics, MONO, themeName, TOUCH, useLook } from "../theme.ts";
import { FILE_ICONS } from "./Files.tsx";
import { CLEAR, createDrag, HEADER, IconButton, Label, Note, ROW, Split, WheelArea, type WheelMove } from "./parts.tsx";

const SIZE = metrics.codeSize;
const LINE = metrics.codeLine;
const STRIP = metrics.codeStrip;
const BAR = metrics.splitter;
const TAB_PAD_LEFT = 12;
const TAB_PAD_RIGHT = 6;
const TAB_MAX = 220;
const CLOSE_SIZE = 18;
const CLOSE_GAP = 4;
const DIRTY_DOT = 6;
const DIRTY_GAP = 6;
// The header's icon buttons: an icon button is never smaller than `metrics.icon` under a finger.
const PICKER_SIZE = TOUCH ? metrics.icon : 24;
const ACTIONS_GAP = 4;
const FORMAT_ICON: IconData = { body: '<path d="M4 6h16"/><path d="M8 10h12"/><path d="M8 14h12"/><path d="M4 18h16"/>' };
const PANEL_RIGHT: IconData = { body: '<rect width="18" height="18" x="3" y="3"/><path d="M15 3v18"/>' };

export interface CodePaneProps {
  studio: Studio;
  width: number;
  height: number;
  ref?: (node: HostNode) => void;
}

export function CodePane(props: CodePaneProps): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const { studio: s } = props;
  const measureText = useMeasureText();
  const measureTab = (text: string) => measureText(text, { fontFamily: theme.typography.fontFamily, fontSize: theme.typography.sm.fontSize });
  const dirty = () => !!s.code() && s.code()!.text !== s.code()!.disk;
  const activePath = () => s.code()?.path ?? null;
  const files = () => s.openTabs();
  const allFiles = createMemo(
    () => {
      s.currentId();
      return projectFiles(s.current(), s.index(), s.openTabs(), s.code()?.path ?? null);
    },
    { equals: (a, b) => a.join("\n") === b.join("\n") },
  );
  const [fileListOpen, setFileListOpen] = createSignal(false);
  const fileListSize = stored("reel-studio.size.codeFiles", 150, isNumber);
  const clampSize = (v: number, min: number, max: number) => Math.round(Math.min(Math.max(v, min), Math.max(min, max)));
  const bodyHeight = () => Math.max(0, props.height - HEADER);
  const minEditor = () => Math.min(140, Math.max(60, Math.floor((props.width - BAR) * 0.4)));
  const minList = () => Math.min(110, Math.max(60, Math.floor((props.width - BAR) * 0.3)));
  const listWidth = () => clampSize(fileListSize(), minList(), props.width - BAR - minEditor());
  const editorWidth = () => Math.max(0, props.width - BAR - listWidth());
  const actionsWidth = createMemo(() => PICKER_SIZE + ACTIONS_GAP + Math.max(60, Math.ceil(measureTab(t("saveFile"))) + 32) + PICKER_SIZE + ACTIONS_GAP);
  const stripWidth = () => Math.max(0, props.width - actionsWidth());
  const canFormat = () => canFormatFile(activePath());
  let applyFormatted: ((next: string) => void) | null = null;
  const registerFormat = (fn: ((next: string) => void) | null, prev?: (next: string) => void) => {
    if (fn) applyFormatted = fn;
    else if (!prev || applyFormatted === prev) applyFormatted = null;
  };
  const onFormat = () => {
    const open = s.code.now();
    if (!open || !canFormatFile(open.path)) return;
    const res = formatCode(open.text, open.path);
    if (!res.ok) {
      s.say("formatFailed", "error", res.error);
      return;
    }
    if (res.text === open.text) return;
    if (applyFormatted) applyFormatted(res.text);
    else s.typed(res.text);
  };
  const tabLayouts = createMemo(() => {
    const maxTab = Math.max(88, Math.min(TAB_MAX, stripWidth() || TAB_MAX));
    const dirtySet = s.dirtyFiles();
    let offset = 0;
    return files().map((path) => {
      const isDirty = dirtySet.has(path);
      const dotSpace = isDirty ? DIRTY_DOT + DIRTY_GAP : 0;
      const closeSpace = CLOSE_GAP + CLOSE_SIZE + TAB_PAD_RIGHT;
      const textW = Math.ceil(measureTab(path));
      const maxTextW = Math.max(24, maxTab - TAB_PAD_LEFT - dotSpace - closeSpace - STROKE);
      const shownTextW = Math.min(textW, maxTextW);
      const width = TAB_PAD_LEFT + shownTextW + dotSpace + closeSpace + STROKE;
      const item = { path, x: offset, width, cut: textW > maxTextW ? maxTextW : undefined, dirty: isDirty };
      offset += width;
      return item;
    });
  });
  const totalTabsWidth = () => {
    const last = tabLayouts().at(-1);
    return last ? last.x + last.width : 0;
  };
  const maxTabScroll = () => Math.max(0, totalTabsWidth() - stripWidth());
  const [rawTabScroll, setRawTabScroll] = createSignal(0, { ownedWrite: true });
  const tabScroll = () => Math.min(rawTabScroll(), maxTabScroll());
  const scrollTabsTo = (next: number) => setRawTabScroll(Math.max(0, Math.min(next, maxTabScroll())));
  const revealTab = (path: string) => {
    const item = untrack(tabLayouts).find((entry) => entry.path === path);
    if (!item) return;
    const view = untrack(stripWidth);
    if (view <= 0) return;
    scrollTabsTo(revealIn(untrack(tabScroll), item.x, item.x + item.width, view, 16));
  };
  createEffect(
    () => activePath(),
    (path) => {
      if (path) untrack(() => revealTab(path));
    },
  );
  const onTabWheel = ({ dx, dy, zoom }: WheelMove) => {
    if (zoom || maxTabScroll() <= 0) return;
    const delta = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    if (delta) scrollTabsTo(tabScroll() + delta);
  };
  const activeIndex = () => Math.max(0, files().indexOf(activePath() ?? ""));
  const outside = () => !!s.code()?.outside;
  const renderEditorPane = (paneWidth: () => number) => (
    <Box width={paneWidth()} height={bodyHeight()} color={c.surface}>
      <Show when={outside()}>
        <Box y={0} width={paneWidth()} height={STRIP} direction="row" align="center" justify="space-between" padding={[0, 6, 0, 12]} color={c.muted}>
          <Label width={Math.max(60, paneWidth() - 190)} color={c.warning}>{t("fileChanged")}</Label>
          <Button size="sm" variant="secondary" onPress={() => s.discard()}>
            {t("useDisk")}
          </Button>
        </Box>
      </Show>
      <Show
        when={s.code()?.path}
        keyed
        fallback={<Note y={12} text={!s.loading() && !files().length ? t("noOpenFile") : t("loading")} width={paneWidth()} />}
      >
        {(path) => (
          <Editor
            studio={s}
            width={paneWidth()}
            height={bodyHeight()}
            ref={(n: HostNode) => props.ref?.(n)}
            path={path}
            top={outside() ? STRIP : 0}
            onRegisterFormat={registerFormat}
          />
        )}
      </Show>
    </Box>
  );
  return (
    <Box width={props.width} height={props.height} color={c.surface}>
      <Box width={props.width} height={HEADER} color={look.canvas}>
        <Box y={HEADER - STROKE} width={props.width} height={STROKE} color={look.hairline} />
        <Box width={stripWidth()} height={HEADER} clip>
          <WheelArea width={stripWidth()} height={HEADER} onWheel={onTabWheel} />
          <HostList x={-tabScroll()} y={0} width={totalTabsWidth()} height={HEADER} orientation="horizontal" scroll="none" selected={activeIndex()}>
            <For each={tabLayouts()} keyed={(tab) => tab.path}>
              {(tab) => (
                <FileTab
                  path={tab().path}
                  width={tab().width}
                  cut={tab().cut}
                  active={activePath() === tab().path}
                  dirty={tab().dirty}
                  onSelect={() => void s.openFile(tab().path)}
                  onClose={() => s.closeFile(tab().path)}
                  onFocus={() => revealTab(tab().path)}
                />
              )}
            </For>
          </HostList>
        </Box>
        <Box x={stripWidth()} y={0} width={actionsWidth()} height={HEADER - STROKE} color={look.canvas}>
          <Show when={maxTabScroll() > 0}>
            <Box x={0} y={0} width={STROKE} height={HEADER - STROKE} color={look.hairline} />
          </Show>
          <Box width={actionsWidth()} height={HEADER - STROKE} direction="row" align="center" justify="end" gap={ACTIONS_GAP} padding={[0, 6, 0, 8]}>
            <IconButton
              size={PICKER_SIZE}
              icon={FORMAT_ICON}
              label={t("formatCode")}
              disabled={!canFormat()}
              onPress={onFormat}
            />
            <Button size="sm" variant={dirty() ? "primary" : "secondary"} disabled={!dirty()} onPress={() => void s.save()}>
              {t("saveFile")}
            </Button>
            <IconButton
              size={PICKER_SIZE}
              icon={PANEL_RIGHT}
              active={fileListOpen()}
              label={t(fileListOpen() ? "hideFileList" : "showFileList")}
              disabled={!allFiles().length && !fileListOpen()}
              onPress={() => setFileListOpen((open) => !open)}
            />
          </Box>
        </Box>
      </Box>
      <Show
        when={fileListOpen()}
        fallback={
          <Box y={HEADER} width={props.width} height={bodyHeight()}>
            {renderEditorPane(() => props.width)}
          </Box>
        }
      >
        <Split
          y={HEADER}
          width={props.width}
          height={bodyHeight()}
          handleSize={BAR}
          label={t("resizeFileList")}
          size={editorWidth()}
          minSize={minEditor()}
          minSecondSize={minList()}
          onSizeChange={(v) => fileListSize.set(props.width - v - BAR)}
          first={renderEditorPane(editorWidth)}
          second={
            <CodeFileList
              files={allFiles()}
              activePath={activePath()}
              dirtyFiles={s.dirtyFiles()}
              width={listWidth()}
              height={bodyHeight()}
              onSelect={(path) => void s.openFile(path)}
            />
          }
        />
      </Show>
    </Box>
  );
}

interface CodeFileListProps {
  files: readonly string[];
  activePath: string | null;
  dirtyFiles: ReadonlySet<string>;
  width: number;
  height: number;
  onSelect: (path: string) => void;
}

function CodeFileList(props: CodeFileListProps): Element {
  // The rows leave the scroll bar its strip at the right, so it never covers one.
  const rowWidth = () => props.width - metrics.scrollGutter;
  const theme = useTheme();
  const c = theme.colors;
  const [listNode, setListNode] = createSignal<HostNode | undefined>(undefined, { ownedWrite: true });
  const activeIndex = () => Math.max(0, props.files.indexOf(props.activePath ?? ""));
  return (
    <Box width={props.width} height={props.height} color={c.surface} clip>
      <Show when={props.files.length} fallback={<Note text={t("noFiles")} width={props.width} />}>
        <HostList
          ref={(n: HostNode) => setListNode(() => n)}
          orientation="vertical"
          scroll="edge"
          width={rowWidth()}
          height={props.height}
          selected={activeIndex()}
        >
          <For each={props.files} keyed={(path) => path}>
            {(path) => (
              <CodeFileRow
                path={path()}
                width={rowWidth()}
                active={props.activePath === path()}
                dirty={props.dirtyFiles.has(path())}
                onSelect={() => props.onSelect(path())}
              />
            )}
          </For>
        </HostList>
        {scrollBar()({ target: listNode, orientation: "vertical", x: 0, y: 0, width: props.width, height: props.height })}
      </Show>
    </Box>
  );
}

function CodeFileRow(props: { path: string; width: number; active: boolean; dirty: boolean; onSelect: () => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const [hovered, setHovered] = createSignal(false);
  const ink = () => (props.active || hovered() ? c.foreground : c.mutedForeground);
  const iconInk = () => (props.active ? c.foreground : c.mutedForeground);
  const label = () => (props.dirty ? `${props.path} (${t("unsaved")})` : props.path);
  const icon = () => FILE_ICONS[fileIconKind(props.path)] ?? FILE_ICONS.file;
  const textWidth = () => Math.max(20, props.width - 8 - 12 - 6 - (props.dirty ? DIRTY_DOT + 14 : 8));
  return (
    <Focusable
      width={props.width}
      height={ROW}
      direction="row"
      align="center"
      padding={[0, 8, 0, 8]}
      gap={6}
      cursor={cursors.action}
      label={label()}
      onPress={() => props.onSelect()}
      onHover={(e) => setHovered(!!e)}
      style={{
        radius: theme.radius.sm,
        color: props.active ? look.selection : CLEAR,
        border: { width: 0, color: c.ring },
        $hover: { color: props.active ? look.selection : c.muted },
        $focus: { color: props.active ? look.selection : CLEAR, border: { width: STROKE, color: c.ring } },
      }}
    >
      <Icon icon={icon()} size={12} color={iconInk()} />
      <Label width={textWidth()} color={ink()}>{props.path}</Label>
      <Show when={props.dirty}>
        <Box width={DIRTY_DOT} height={DIRTY_DOT} color={c.warning} />
      </Show>
    </Focusable>
  );
}

interface FileTabProps {
  path: string;
  width: number;
  cut?: number;
  active: boolean;
  dirty: boolean;
  onSelect: () => void;
  onClose: () => void;
  onFocus: () => void;
}

function FileTab(props: FileTabProps): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const [hoveredTab, setHoveredTab] = createSignal(false);
  const [hoveredClose, setHoveredClose] = createSignal(false);
  const height = () => (props.active ? HEADER : HEADER - STROKE);
  const hovered = () => hoveredTab() || hoveredClose();
  const fill = () => (props.active ? c.surface : hovered() ? c.muted : CLEAR);
  const ink = () => (props.active || hovered() ? c.foreground : c.mutedForeground);
  const closeInk = () => (hoveredClose() ? c.foreground : c.mutedForeground);
  const label = () => (props.dirty ? `${props.path} (${t("unsaved")})` : props.path);
  const selectWidth = () => Math.max(24, props.width - CLOSE_SIZE - TAB_PAD_RIGHT - STROKE);
  return (
    <Box width={props.width} height={height()} color={fill()}>
      <Show when={props.active}>
        <Box x={0} y={0} width={props.width - STROKE} height={STROKE} color={look.accent} />
      </Show>
      <HostList x={0} y={0} width={props.width - STROKE} height={height()} orientation="horizontal" scroll="none" align="center">
        <Focusable
          width={selectWidth()}
          height={height()}
          direction="row"
          align="center"
          padding={[0, CLOSE_GAP, 0, TAB_PAD_LEFT]}
          gap={DIRTY_GAP}
          cursor={cursors.action}
          label={label()}
          onPress={() => props.onSelect()}
          onHover={(e) => setHoveredTab(!!e)}
          onFocusChange={(on) => {
            if (on) props.onFocus();
          }}
          style={{
            radius: theme.radius.sm,
            color: CLEAR,
            border: { width: 0, color: c.ring },
            $hover: {},
            $focus: { border: { width: STROKE, color: c.ring } },
          }}
        >
          <Label width={props.cut} color={ink()}>{props.path}</Label>
          <Show when={props.dirty}>
            <Box width={DIRTY_DOT} height={DIRTY_DOT} color={c.warning} />
          </Show>
        </Focusable>
        <Focusable
          width={CLOSE_SIZE}
          height={CLOSE_SIZE}
          direction="row"
          justify="center"
          align="center"
          cursor={cursors.action}
          label={t("closeTab", { file: props.path })}
          onPress={() => props.onClose()}
          onHover={(e) => setHoveredClose(!!e)}
          onFocusChange={(on) => {
            if (on) props.onFocus();
          }}
          style={{
            radius: theme.radius.sm,
            color: CLEAR,
            border: { width: 0, color: c.ring },
            $hover: { color: c.secondary },
            $focus: { border: { width: STROKE, color: c.ring } },
          }}
        >
          <Icon icon={closeIcon} size={10} color={closeInk()} />
        </Focusable>
      </HostList>
      <Box x={props.width - STROKE} y={0} width={STROKE} height={height()} color={look.hairline} />
    </Box>
  );
}

function Editor(props: CodePaneProps & { path: string; top: number; onRegisterFormat?: (fn: ((next: string) => void) | null, prev?: (next: string) => void) => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const { studio: s } = props;
  const { path } = props;
  const focusNode = useFocus();
  const visible = useFocusVisible();
  const measureText = useMeasureText();
  let editorNode: HostNode | undefined;
  // Spaces at the ends measure as nothing: in a fixed-width font any digit stands for one.
  const measure = (text: string) => measureText(text.replace(/\s/g, "0"), { fontFamily: MONO, fontSize: SIZE });
  const [focused, setFocused] = createSignal(false);
  const [scroll, setScroll] = createSignal({ x: 0, y: 0 }, { ownedWrite: true });
  let at = { x: 0, y: 0 };
  const file = createMemo<CodeFile | null>((before) => {
    const open = s.code();
    return open?.path === path ? open : (before ?? null);
  });
  const sb = theme.scrollBar;
  const sbWidth = sb?.thickness ?? 6;
  const [laidOutWidth, setLaidOutWidth] = createSignal<number | null>(null, { ownedWrite: true });
  const paneWidth = () => {
    const laid = laidOutWidth();
    return laid !== null && laid > 0 ? Math.min(props.width, laid) : props.width;
  };
  const text = () => file()?.text ?? "";
  const logicalLines = createMemo(() => text().split("\n"));
  const left = () => Math.ceil(measure("0") * Math.max(3, String(logicalLines().length).length)) + 22;
  const clipWidth = () => Math.max(40, paneWidth() - left() - sbWidth - 4);
  const room = () => Math.max(40, clipWidth() - 12);
  const visual = createMemo(() => wrapCodeLines(text(), measure, room()));
  const field = createTextField(
    {
      get value() {
        return text();
      },
      onValueChange: (v) => s.typed(v),
      multiline: true,
    },
    // CodePane handles its own wrapping and scroll so hanging indents and caret/selection stay pixel-aligned.
    { measure, width: () => 0, lineHeight: () => LINE, rows: () => Math.max(1, text().length + 1), maskChar: () => "•" },
    {
      // Where the text starts, scrolled: an input method's candidates open beside the caret.
      origin: () => {
        const own = caretRect();
        const raw = field.caret();
        return { x: left() + own.x - raw.x - at.x, y: own.y - raw.y - at.y };
      },
    },
  );
  const caretRect = createMemo(() => {
    const rows = visual().rows;
    const focus = field.selection().focus;
    const rowIdx = lineOf(rows, focus);
    const row = rows[rowIdx]!;
    return { x: row.indentPx + caretX(row, focus, measure), y: rowIdx * LINE, width: 0, height: LINE };
  });
  const highlight = createHighlighter();
  const tokens = createMemo(() => highlight(logicalLines()));

  // ---- Problems in this file ----

  const same = (other: string) => other === path || other.endsWith(`/${path}`);
  const marks = createMemo(() => {
    const map = new Map<number, { tone: "error" | "warning" | "info"; message: string }>();
    for (const p of s.report()?.problems ?? []) if (p.file && same(p.file) && p.line && !map.has(p.line)) map.set(p.line, { tone: p.severity, message: p.message });
    const e = s.error();
    if (e?.line && e.file && same(e.file)) map.set(e.line, { tone: "error", message: e.message });
    return map;
  });
  const toneColor = (tone: "error" | "warning" | "info"): Color => (tone === "error" ? c.destructive : tone === "warning" ? c.warning! : c.info!);
  const strip = createMemo(() => {
    const all = marks();
    if (!all.size) return null;
    const rowIdx = field.editing() ? Math.floor(caretRect().y / LINE) : -1;
    const line = rowIdx >= 0 ? (visual().rows[rowIdx]?.line ?? -1) : -1;
    const here = all.get(line);
    if (here) return { line, ...here };
    const first = [...all].toSorted((a, b) => Number(a[1].tone !== "error") - Number(b[1].tone !== "error") || a[0] - b[0])[0]!;
    return { line: first[0], ...first[1] };
  });

  // ---- Places ----

  const height = () => Math.max(0, props.height - props.top - (strip() ? STRIP : 0));
  const maxY = () => Math.max(0, visual().rows.length * LINE + 24 - height());
  const goTo = (next: { x: number; y: number }) => {
    at = { x: 0, y: Math.max(0, Math.min(next.y, maxY())) };
    setScroll(at);
  };
  const top = () => Math.min(scroll().y, maxY());
  const onWheel = ({ dy, zoom }: WheelMove) => {
    if (!zoom) goTo({ x: 0, y: at.y + dy });
  };

  // The caret stays in view as it moves; scrolling away from it does not bring it back.
  createEffect(
    () => (field.editing() ? caretRect() : null),
    (caret) => {
      if (caret) untrack(() => goTo({ x: 0, y: revealIn(at.y, caret.y, caret.y + LINE, height(), LINE) }));
    },
  );
  // Code to layer: the caret on a line of a layer (its call, its element, a line of its pose) selects
  // that layer on the stage, in the layers and on the timeline. Only the selection changes: the focus
  // and the caret stay here, so typing and moving go on.
  const caretLine = createMemo(() => (field.editing() ? (visual().rows[Math.floor(caretRect().y / LINE)]?.line ?? null) : null));
  createEffect(
    () => caretLine(),
    (line) => {
      if (line !== null) untrack(() => s.selectFromCode(path, line));
    },
  );
  const rowOfLine = (line: number) => visual().firstRowOfLine[line - 1] ?? Math.max(0, line - 1);
  const centerOn = (line: number) => untrack(() => goTo({ x: 0, y: rowOfLine(line) * LINE - height() / 2 + LINE }));

  // The line of the selected layer, and one asked for.
  const chosen = createMemo(() => {
    const key = s.selected();
    const source = key ? s.index()?.byKey.get(key)?.node.source : undefined;
    return source && same(source.file) ? source.line : null;
  });
  createEffect(
    () => chosen(),
    (line) => {
      if (!line || untrack(() => field.editing())) return;
      const y = untrack(() => rowOfLine(line)) * LINE;
      if (y < at.y || y + LINE > at.y + untrack(height)) centerOn(line);
    },
  );
  const [asked, setAsked] = createSignal<number | null>(null, { ownedWrite: true });
  createEffect(
    () => s.reveal(),
    (to) => {
      if (!to) return;
      setAsked(to.line);
      centerOn(to.line);
    },
  );
  const marked = () => (chosen() !== null && asked() === null ? chosen() : (asked() ?? chosen()));
  createEffect(
    () => s.selected(),
    () => void setAsked(null),
    { defer: true },
  );

  const first = () => Math.floor(top() / LINE);
  const shown = createMemo(() => {
    const from = first();
    const count = Math.min(visual().rows.length - from, Math.ceil(height() / LINE) + 1);
    return Array.from({ length: Math.max(0, count) }, (_, i) => from + i);
  });
  const rects = createMemo(() => {
    const [start, end] = selectionRange(field.selection());
    if (start === end) return [];
    const rows = visual().rows;
    const minY = top();
    const maxYView = minY + height();
    const out: { x: number; y: number; width: number; height: number }[] = [];
    rows.forEach((row, idx) => {
      const y = idx * LINE;
      if (y + LINE <= minY || y >= maxYView) return;
      const a = Math.max(start, row.start);
      const pastEnd = end > row.end && idx < rows.length - 1;
      const b = Math.min(end, row.end);
      if (a > b || (a === b && !pastEnd)) return;
      const x = row.indentPx + caretX(row, a, measure);
      const w = row.indentPx + caretX(row, b, measure) - x + (pastEnd ? measure(" ") : 0);
      out.push({ x, y, width: w, height: LINE });
    });
    return out;
  });

  const indexAt = (x: number, y: number): number => {
    const rows = visual().rows;
    const idx = Math.max(0, Math.min(rows.length - 1, Math.floor(y / LINE)));
    return indexAtVisualRow(rows, idx, x, measure);
  };
  let goalX: number | null = null;
  const moveVisualLine = (step: -1 | 1, extend: boolean): boolean => {
    const rows = visual().rows;
    const cur = field.selection();
    const idx = lineOf(rows, cur.focus);
    const targetIdx = idx + step;
    if (targetIdx < 0 || targetIdx >= rows.length) return false;
    goalX ??= rows[idx]!.indentPx + caretX(rows[idx]!, cur.focus, measure);
    const focus = indexAtVisualRow(rows, targetIdx, goalX, measure);
    field.select(extend ? { anchor: cur.anchor, focus } : { anchor: focus, focus });
    return true;
  };
  const applyFormat = (next: string) => {
    const wasEditing = field.editing();
    const prevPos = wasEditing ? field.selection().focus : 0;
    const prevScroll = at.y;
    field.setValue(next);
    const pos = Math.min(prevPos, next.length);
    if (editorNode) focusNode(editorNode);
    field.startEditing({ anchor: pos, focus: pos });
    if (!wasEditing) queueMicrotask(() => goTo({ x: 0, y: prevScroll }));
  };
  props.onRegisterFormat?.(applyFormat);
  onCleanup(() => props.onRegisterFormat?.(null, applyFormat));
  let press: { from: [number, number]; clicks: number } | null = null;
  const selectionFor = (index: number, clicks: number) => {
    const val = text();
    if (clicks >= 3) return { anchor: 0, focus: val.length };
    if (clicks === 2) {
      const [a, b] = wordAt(val, index);
      return { anchor: a, focus: b };
    }
    return { anchor: index, focus: index };
  };
  const onPointerDown = (e: HostPointerEvent): boolean => {
    const p = inText(e);
    const index = indexAt(p.x, p.y);
    goalX = null;
    const cur = field.selection();
    const next = e.shift && field.editing() && e.clicks < 2 ? { anchor: cur.anchor, focus: index } : selectionFor(index, e.clicks);
    const [a, b] = selectionRange(next);
    press = { from: e.shift && e.clicks < 2 ? [cur.anchor, cur.anchor] : [a, b], clicks: e.clicks };
    if (field.editing()) field.select(next);
    else field.startEditing(next);
    return true;
  };
  const onPointerMove = (e: HostPointerEvent): boolean => {
    if (!press) return false;
    if (press.clicks >= 3) return true;
    const p = inText(e);
    const idx = indexAt(p.x, p.y);
    const [start, end] = press.from;
    const val = text();
    const byWord = press.clicks === 2;
    const next =
      idx < start
        ? { anchor: end, focus: byWord ? wordAt(val, idx)[0] : idx }
        : idx > end
          ? { anchor: start, focus: byWord ? wordAt(val, idx - 1)[1] : idx }
          : { anchor: start, focus: end };
    field.select(next);
    return true;
  };
  const onPointerUp = (): void => {
    press = null;
  };

  const onKeyDown = (e: HostKeyEvent): boolean => {
    const command = e.meta || e.ctrl;
    const editing = field.editing();
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") goalX = null;
    if (command && e.key.toLowerCase() === "z") {
      // With nothing unsaved, undo goes on through the studio's own steps, edits on the panels included.
      const open = file();
      const redo = !!e.shift;
      if (open && open.text === open.disk && (!redo || s.history.now().future.length)) {
        if (redo) s.redo();
        else s.undo();
        return true;
      }
    }
    if (editing && e.key === "Tab" && !command && !e.alt) {
      field.insert("  ");
      return true;
    }
    if (editing && e.key === "Enter" && !command) {
      const { anchor, focus } = field.selection();
      field.insert(`\n${indentAfter(text(), Math.min(anchor, focus))}`);
      return true;
    }
    if (editing && !command && !e.alt && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      return moveVisualLine(e.key === "ArrowUp" ? -1 : 1, !!e.shift);
    }
    if (e.key === "PageUp" || e.key === "PageDown") {
      const by = (e.key === "PageUp" ? -1 : 1) * Math.max(LINE, height() - LINE);
      if (editing) {
        const caret = caretRect();
        const focus = indexAt(caret.x, Math.max(0, Math.min(caret.y + by, (visual().rows.length - 1) * LINE)));
        field.select({ anchor: e.shift ? field.selection().anchor : focus, focus });
      } else goTo({ x: 0, y: at.y + by });
      return true;
    }
    if (!editing && !command && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      goTo({ x: 0, y: at.y + (e.key === "ArrowDown" ? 3 : -3) * LINE });
      return true;
    }
    return field.onKeyDown(e);
  };
  /** A point of the pane in the text's own coordinates. */
  const inText = <E extends { x: number; y: number }>(e: E): E => ({ ...e, x: e.x - left() + at.x, y: e.y + at.y });

  const thumb = () => {
    const h = height();
    const all = visual().rows.length * LINE + 24;
    if (all <= h || h < 40) return null;
    const size = Math.max(sb?.minThumb ?? 32, (h * h) / all);
    return { size, y: (top() / maxY()) * (h - size) };
  };
  const drag = createDrag<number>({
    start: () => at.y,
    move: (from, _dx, dy) => {
      const th = thumb();
      // The thumb moves under the pointer, so each move is from where the thumb is now.
      if (th) goTo({ x: 0, y: at.y + (dy * maxY()) / Math.max(1, height() - th.size) });
      void from;
    },
  });

  return (
    <Box y={props.top} width={props.width} height={props.height - props.top} onLayout={(l) => setLaidOutWidth(l.width)}>
      <Focusable
        ref={(n: HostNode) => {
          editorNode = n;
          props.ref?.(n);
        }}
        width={paneWidth()}
        height={height()}
        clip
        cursor={cursors.text}
        label={t("fileLabel", { file: path })}
        onPress={() => {
          if (!field.editing()) field.startEditing(field.selection());
        }}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onFocusChange={(on) => {
          setFocused(on);
          if (!on) {
            goalX = null;
            press = null;
          }
          field.onFocusChange(on);
        }}
        style={{ color: c.surface, $hover: {} }}
      >
        <WheelArea width={paneWidth()} height={height()} onWheel={onWheel} />
        <For each={shown()} keyed={false}>
          {(rowIdx) => {
            const y = () => rowIdx() * LINE - top();
            const row = () => visual().rows[rowIdx()];
            const mark = () => {
              const r = row();
              return r ? marks().get(r.line) : undefined;
            };
            return (
              <Show when={(row() && marked() === row()!.line) || mark()}>
                <Box y={y()} width={paneWidth()} height={LINE} color={row() && marked() === row()!.line ? look.hairline : c.surface} />
              </Show>
            );
          }}
        </For>
        <Box x={left()} width={clipWidth()} height={height()} clip>
          <For each={rects()} keyed={false}>
            {(r) => <Box x={r().x - scroll().x} y={r().y - top()} width={r().width} height={LINE} color={look.selection} />}
          </For>
          <For each={shown()} keyed={false}>
            {(rowIdx) => {
              const row = () => visual().rows[rowIdx()];
              const rowTokens = (): readonly Token[] => {
                const r = row();
                if (!r) return [];
                const lineTokens = tokens()[r.line - 1] ?? [];
                return r.first && r.colStart === 0 && r.colEnd === (logicalLines()[r.line - 1]?.length ?? 0)
                  ? lineTokens
                  : sliceTokens(lineTokens, r.colStart, r.colEnd);
              };
              return <Line line={row()?.text ?? ""} tokens={rowTokens()} x={(row()?.indentPx ?? 0) - scroll().x} y={rowIdx() * LINE - top()} measure={measure} />;
            }}
          </For>
          <Box x={Math.round(caretRect().x - scroll().x)} y={caretRect().y - top() + 1} width={STROKE} height={LINE - 2} color={c.foreground} alpha={field.caretOn() ? 1 : 0} />
        </Box>
        <For each={shown()} keyed={false}>
          {(rowIdx) => {
            const row = () => visual().rows[rowIdx()];
            const mark = () => {
              const r = row();
              return r?.first ? marks().get(r.line) : undefined;
            };
            const digits = () => {
              const r = row();
              return r?.first ? String(r.line) : "";
            };
            return (
              <Box y={rowIdx() * LINE - top()} width={left()} height={LINE}>
                <Show when={mark()}>{(m) => <Box x={4} y={6} width={6} height={6} color={toneColor(m().tone)} />}</Show>
                <Show when={digits()}>
                  {(d) => (
                    <Text x={left() - 10 - measure(d())} y={0} fontFamily={MONO} fontSize={SIZE} lineHeight={LINE} color={marked() === row()?.line ? c.foreground : c.mutedForeground}>
                      {d()}
                    </Text>
                  )}
                </Show>
              </Box>
            );
          }}
        </For>
        <Show when={focused() && visible() && !field.editing()}>
          <Box width={paneWidth()} height={height()} border={{ width: 1, color: c.ring }} />
        </Show>
      </Focusable>
      <Show when={thumb()}>
        {(th) => (
          <Focusable
            disabled={false}
            x={paneWidth() - sbWidth - 2}
            y={th().y}
            width={sbWidth}
            height={th().size}
            label={t("scrollCode")}
            cursor={cursors.idle}
            {...drag}
            style={{
              radius: theme.radius.full,
              color: sb?.thumb ?? c.secondary,
              $hover: { color: sb?.thumbActive ?? c.mutedForeground },
              $focus: { color: sb?.thumbActive ?? c.mutedForeground },
            }}
          />
        )}
      </Show>
      <Show when={strip()}>
        {(p) => (
          <Focusable
            y={height()}
            width={props.width}
            height={STRIP}
            direction="row"
            align="center"
            gap={8}
            padding={[0, 12]}
            label={p().message}
            onPress={() => s.reveal.set({ line: p().line, column: 1 })}
            style={{ color: c.surface, $hover: { color: c.muted }, $focus: { color: c.muted } }}
          >
            <Box width={6} height={6} color={toneColor(p().tone)} />
            <Label width={Math.max(20, props.width - 40)}>{`${p().line}: ${p().message}`}</Label>
          </Focusable>
        )}
      </Show>
    </Box>
  );
}

/** One line's colored runs. Spaces at its start are not drawn: only its words take a texture. */
function Line(props: { line: string; tokens: readonly { kind: TokenKind; start: number; end: number }[]; x: number; y: number; measure: (text: string) => number }): Element {
  const theme = useTheme();
  const colors = codeColors[untrack(() => themeName())];
  const runs = createMemo(() => {
    const line = props.line;
    return props.tokens
      .map((k) => {
        const raw = line.slice(k.start, k.end);
        const start = k.start + (raw.length - raw.trimStart().length);
        return { kind: k.kind, text: raw.trim(), start };
      })
      .filter((r) => r.text)
      .map((r) => ({ ...r, x: props.measure(line.slice(0, r.start)) }));
  });
  return (
    <Box x={props.x} y={props.y}>
      <For each={runs()} keyed={false}>
        {(run) => (
          <Text x={run().x} y={0} fontFamily={MONO} fontSize={SIZE} lineHeight={LINE} color={run().kind === "plain" ? theme.colors.foreground : colors[run().kind as Exclude<TokenKind, "plain">]}>
            {run().text}
          </Text>
        )}
      </For>
    </Box>
  );
}
