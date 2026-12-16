// The code pane: the open file's text with syntax colors, line numbers and problems. It edits with
// tv-ui's text field behavior (caret, selection, clipboard, input methods) and keeps a scroll of its
// own, so a long file draws only the lines in view.
import { createEffect, createMemo, createSignal, For, Show, untrack, type Element } from "solid-js";
import { Box, createTextField, Focusable, Text, useFocusVisible, useMeasureText, type Color, type HostKeyEvent, type HostNode } from "@tv-ui/base";
import { Button, Select, useTheme } from "@tv-ui/component";
import { t } from "../i18n/index.ts";
import { indentAfter, linesOf, reveal as revealIn } from "../model/editor.ts";
import { createHighlighter, type TokenKind } from "../model/tokens.ts";
import type { CodeFile, Studio } from "../studio.ts";
import { codeColors, cursors, LINE as STROKE, metrics, MONO, themeName, useLook } from "../theme.ts";
import { createDrag, HEADER, Label, Note, WheelArea, type WheelMove } from "./parts.tsx";

const SIZE = metrics.codeSize;
const LINE = metrics.codeLine;
const STRIP = metrics.codeStrip;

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
  const dirty = () => !!s.code() && s.code()!.text !== s.code()!.disk;
  // The composition's own file, the files its layers are written in, and its data.
  const files = createMemo(
    () => {
      s.currentId();
      const info = s.current();
      if (!info) return [];
      const others = (s.index()?.all ?? []).map((i) => i.node.source?.file).filter((f): f is string => !!f && !f.startsWith(".."));
      return [...new Set([info.entry, ...others, ...info.data, ...(s.code() ? [s.code()!.path] : [])])];
    },
    { equals: (a, b) => a.join("\n") === b.join("\n") },
  );
  const outside = () => !!s.code()?.outside;
  return (
    <Box width={props.width} height={props.height} color={c.surface}>
      <Box width={props.width} height={HEADER} direction="row" align="center" justify="space-between" padding={[0, 6, 0, 8]}>
        <Select
          size="sm"
          width={Math.max(80, Math.min(260, props.width - 120))}
          items={files().map((f) => ({ value: f, label: f }))}
          value={s.code()?.path ?? null}
          placeholder={t("file")}
          onValueChange={(v) => v !== null && void s.openFile(v)}
        />
        <Box direction="row" align="center" gap={8}>
          <Show when={dirty()}>
            <Label color={c.warning}>{t("unsaved")}</Label>
          </Show>
          <Button size="sm" variant={dirty() ? "primary" : "secondary"} disabled={!dirty()} onPress={() => void s.save()}>
            {t("saveFile")}
          </Button>
        </Box>
      </Box>
      <Box y={HEADER - 1} width={props.width} height={1} color={look.hairline} />
      <Show when={outside()}>
        <Box y={HEADER} width={props.width} height={STRIP} direction="row" align="center" justify="space-between" padding={[0, 6, 0, 12]} color={c.muted}>
          <Label width={Math.max(60, props.width - 190)} color={c.warning}>{t("fileChanged")}</Label>
          <Button size="sm" variant="secondary" onPress={() => s.discard()}>
            {t("useDisk")}
          </Button>
        </Box>
      </Show>
      <Show when={s.code()?.path} keyed fallback={<Note y={HEADER + 12} text={t("loading")} width={props.width} />}>
        {(path) => <Editor {...props} path={path} top={HEADER + (outside() ? STRIP : 0)} />}
      </Show>
    </Box>
  );
}

function Editor(props: CodePaneProps & { path: string; top: number }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const { studio: s } = props;
  const { path } = props;
  const visible = useFocusVisible();
  const measureText = useMeasureText();
  // Spaces at the ends measure as nothing: in a fixed-width font any digit stands for one.
  const measure = (text: string) => measureText(text.replace(/\s/g, "0"), { fontFamily: MONO, fontSize: SIZE });
  const [focused, setFocused] = createSignal(false);
  const [scroll, setScroll] = createSignal({ x: 0, y: 0 }, { ownedWrite: true });
  let at = { x: 0, y: 0 };
  const file = createMemo<CodeFile | null>((before) => {
    const open = s.code();
    return open?.path === path ? open : (before ?? null);
  });
  const text = () => file()?.text ?? "";
  const field = createTextField(
    {
      get value() {
        return text();
      },
      onValueChange: (v) => s.typed(v),
      multiline: true,
    },
    // A width of 0 never wraps, and as many rows as lines keeps the field's own scroll at 0.
    { measure, width: () => 0, lineHeight: () => LINE, rows: () => linesOf(text()), maskChar: () => "•" },
    {
      // Where the text starts, scrolled: an input method's candidates open beside the caret.
      origin: () => ({ x: left() - at.x, y: -at.y }),
    },
  );
  const lines = createMemo(() => field.lines().map((l) => l.text));
  const highlight = createHighlighter();
  const tokens = createMemo(() => highlight(lines()));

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
    const line = field.editing() ? Math.floor(field.caret().y / LINE) + 1 : -1;
    const here = all.get(line);
    if (here) return { line, ...here };
    const first = [...all].toSorted((a, b) => Number(a[1].tone !== "error") - Number(b[1].tone !== "error") || a[0] - b[0])[0]!;
    return { line: first[0], ...first[1] };
  });

  // ---- Places ----

  const left = () => Math.ceil(measure("0") * Math.max(3, String(lines().length).length)) + 22;
  const height = () => Math.max(0, props.height - props.top - (strip() ? STRIP : 0));
  const room = () => Math.max(20, props.width - left() - 12);
  const longest = createMemo(() => lines().reduce((a, b) => (b.length > a.length ? b : a), ""));
  const widest = createMemo(() => measure(longest()) + 24);
  const maxY = () => Math.max(0, lines().length * LINE + 24 - height());
  const goTo = (next: { x: number; y: number }) => {
    at = { x: Math.max(0, Math.min(next.x, widest() - room())), y: Math.max(0, Math.min(next.y, maxY())) };
    setScroll(at);
  };
  const top = () => Math.min(scroll().y, maxY());
  const onWheel = ({ dx, dy, zoom }: WheelMove) => {
    if (!zoom) goTo({ x: at.x + dx, y: at.y + dy });
  };

  // The caret stays in view as it moves; scrolling away from it does not bring it back.
  createEffect(
    () => (field.editing() ? field.caret() : null),
    (caret) => {
      if (caret) untrack(() => goTo({ x: revealIn(at.x, caret.x, caret.x + 2, room(), 24), y: revealIn(at.y, caret.y, caret.y + LINE, height(), LINE) }));
    },
  );
  const centerOn = (line: number) => untrack(() => goTo({ x: 0, y: (line - 1) * LINE - height() / 2 + LINE }));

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
      const y = (line - 1) * LINE;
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
    const count = Math.min(lines().length - from, Math.ceil(height() / LINE) + 1);
    return Array.from({ length: Math.max(0, count) }, (_, i) => from + i);
  });
  const rects = createMemo(() => field.selectionRects().filter((r) => r.y + LINE > top() && r.y < top() + height()));

  const onKeyDown = (e: HostKeyEvent): boolean => {
    const command = e.meta || e.ctrl;
    const editing = field.editing();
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
    if (e.key === "PageUp" || e.key === "PageDown") {
      const by = (e.key === "PageUp" ? -1 : 1) * Math.max(LINE, height() - LINE);
      if (editing) {
        const caret = field.caret();
        const focus = field.indexAt(caret.x, Math.max(0, Math.min(caret.y + by, (lines().length - 1) * LINE)));
        field.select({ anchor: e.shift ? field.selection().anchor : focus, focus });
      } else goTo({ x: at.x, y: at.y + by });
      return true;
    }
    if (!editing && !command && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      goTo({ x: at.x, y: at.y + (e.key === "ArrowDown" ? 3 : -3) * LINE });
      return true;
    }
    return field.onKeyDown(e);
  };
  /** A point of the pane in the text's own coordinates. */
  const inText = <E extends { x: number; y: number }>(e: E): E => ({ ...e, x: e.x - left() + at.x, y: e.y + at.y });

  const thumb = () => {
    const h = height();
    const all = lines().length * LINE + 24;
    if (all <= h || h < 40) return null;
    const size = Math.max(28, (h * h) / all);
    return { size, y: (top() / maxY()) * (h - size) };
  };
  const drag = createDrag<number>({
    start: () => at.y,
    move: (from, _dx, dy) => {
      const th = thumb();
      // The thumb moves under the pointer, so each move is from where the thumb is now.
      if (th) goTo({ x: at.x, y: at.y + (dy * maxY()) / Math.max(1, height() - th.size) });
      void from;
    },
  });

  return (
    <Box y={props.top} width={props.width} height={props.height - props.top}>
      <Focusable
        ref={(n: HostNode) => {
          props.ref?.(n);
        }}
        width={props.width}
        height={height()}
        clip
        cursor={cursors.text}
        label={t("fileLabel", { file: path })}
        onPress={() => {
          if (!field.editing()) field.startEditing(field.selection());
        }}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => field.onPointerDown(inText(e))}
        onPointerMove={(e) => field.onPointerMove(inText(e))}
        onPointerUp={(e) => field.onPointerUp(inText(e))}
        onFocusChange={(on) => {
          setFocused(on);
          field.onFocusChange(on);
        }}
        style={{ color: c.surface, $hover: {} }}
      >
        <WheelArea width={props.width} height={height()} onWheel={onWheel} />
        <For each={shown()} keyed={false}>
          {(line) => {
            const y = () => line() * LINE - top();
            const mark = () => marks().get(line() + 1);
            return (
              <Show when={marked() === line() + 1 || mark()}>
                <Box y={y()} width={props.width} height={LINE} color={marked() === line() + 1 ? look.hairline : c.surface} />
              </Show>
            );
          }}
        </For>
        <Box x={left()} width={room() + 12} height={height()} clip>
          <For each={rects()} keyed={false}>
            {(r) => <Box x={r().x - scroll().x} y={r().y - top()} width={r().width} height={LINE} color={look.selection} />}
          </For>
          <For each={shown()} keyed={false}>
            {(line) => <Line line={lines()[line()] ?? ""} tokens={tokens()[line()] ?? []} x={-scroll().x} y={line() * LINE - top()} measure={measure} />}
          </For>
          <Box x={Math.round(field.caret().x - scroll().x)} y={field.caret().y - top() + 1} width={STROKE} height={LINE - 2} color={c.foreground} alpha={field.caretOn() ? 1 : 0} />
        </Box>
        <For each={shown()} keyed={false}>
          {(line) => {
            const mark = () => marks().get(line() + 1);
            const digits = () => String(line() + 1);
            return (
              <Box y={line() * LINE - top()} width={left()} height={LINE}>
                <Show when={mark()}>{(m) => <Box x={4} y={6} width={6} height={6} color={toneColor(m().tone)} />}</Show>
                <Text x={left() - 10 - measure(digits())} y={0} fontFamily={MONO} fontSize={SIZE} lineHeight={LINE} color={marked() === line() + 1 ? c.foreground : c.mutedForeground}>
                  {digits()}
                </Text>
              </Box>
            );
          }}
        </For>
        <Show when={focused() && visible() && !field.editing()}>
          <Box width={props.width} height={height()} border={{ width: 1, color: c.ring }} />
        </Show>
      </Focusable>
      <Show when={thumb()}>
        {(th) => (
          <Focusable disabled={false} x={props.width - 9} y={th().y} width={7} height={th().size} label={t("scrollCode")} cursor={cursors.idle} {...drag} style={{ radius: theme.radius.sm, color: c.secondary, $hover: { color: c.mutedForeground }, $focus: { color: c.mutedForeground } }} />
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
