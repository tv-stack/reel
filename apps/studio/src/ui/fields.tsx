// The inspector's fields: one control per kind of value, with its name above it. A value that
// cannot be edited here shows as it is, with the reason under it, and a press on it goes to its code.
import { createSignal, Show, untrack, type Element } from "solid-js";
import { Box, Focusable, type Color, type HostNode } from "@tv-ui/base";
import { Input, NumberInput, Popover, Select, Slider, Switch, ThemeProvider, Tooltip, useTheme } from "@tv-ui/component";
import { numberScrub } from "@tv-ui/component/number-input/scrub";
import { propName, t, type MessageKey } from "../i18n/index.ts";
import { lazyComponent } from "../lib/lazy.tsx";
import { parseColor, shortColor, type FieldSpec, type FieldState } from "../model/props.ts";
import { fieldStyle, metrics, MONO, pickerFrame, useLook } from "../theme.ts";
import { Label } from "./parts.tsx";

export interface FieldProps {
  state: FieldState;
  width: number;
  /** A new value: shown at once, written when the edit rests. */
  onChange(value: unknown): void;
  /** The edit is over (the field lost the focus, the picker closed). */
  onDone(): void;
  /** A value picked in one go: shown and written at once. */
  onPick(value: unknown): void;
  /** Goes to the prop in the code. */
  onCode(): void;
  /** Files to pick from, for an asset. */
  files: readonly string[];
}

/** Fields that take the whole width of the panel. */
export const isWide = (spec: FieldSpec) => spec.type === "longtext" || spec.type === "asset" || spec.type === "range";

const show = (value: unknown): string => {
  if (value === undefined || value === null || value === "") return t("auto");
  if (typeof value === "number") return String(Number(value.toFixed(3)));
  if (typeof value === "boolean") return t(value ? "yes" : "no");
  return typeof value === "string" ? shortColor(value) : JSON.stringify(value);
};

export function Field(props: FieldProps): Element {
  const theme = useTheme();
  const c = theme.colors;
  const spec = untrack(() => props.state.spec);
  const name = () => spec.label ?? propName(spec.prop);
  const note = () => (props.state.data ? t("fromData", { file: props.state.binding?.dataFile?.split("/").pop() ?? "" }) : props.state.animated ? t("animatedNote") : null);
  const places = spec.decimals ?? 2;
  const number = () => (typeof props.state.value === "number" ? Number(props.state.value.toFixed(places)) : null);
  // At rest a number shows the decimals it has; while it is edited it takes as many as the prop can.
  const [inside, setInside] = createSignal(false);
  const text = () => (props.state.value === undefined || props.state.value === null ? "" : String(props.state.value));

  // Numbers are set in the fixed-width face, so digits line up as they change.
  const mono = { ...theme, typography: { ...theme.typography, fontFamily: MONO } };
  const control = () => {
    switch (spec.type) {
      case "number":
        return (
          <ThemeProvider theme={mono}>
            <NumberInput
              label={name()}
              size="sm"
              width={props.width}
              steppers={false}
              value={number()}
              placeholder={t("auto")}
              min={spec.min}
              max={spec.max}
              step={spec.step ?? 1}
              decimals={inside() ? spec.decimals : undefined}
              arrowKeys="editing"
              scrub={numberScrub()}
              onValueChange={(v) => v !== null && props.onChange(v)}
              onFocusChange={(on) => {
                setInside(on);
                if (!on) props.onDone();
              }}
            />
          </ThemeProvider>
        );
      case "range":
        return (
          <Box width={props.width} direction="row" align="end" gap={theme.spacing.sm}>
            <Slider
              label={name()}
              size="sm"
              width={props.width - 72 - theme.spacing.sm}
              min={spec.min}
              max={spec.max}
              step={spec.step ?? 1}
              value={number() ?? spec.min ?? 0}
              onValueChange={(v) => typeof v === "number" && props.onChange(v)}
              onFocusChange={(on) => !on && props.onDone()}
            />
            <ThemeProvider theme={mono}>
              <NumberInput
                label={name()}
                size="sm"
                width={72}
                steppers={false}
                value={number()}
                min={spec.min}
                max={spec.max}
                step={spec.step ?? 1}
                arrowKeys="editing"
                onValueChange={(v) => v !== null && props.onChange(v)}
                onFocusChange={(on) => !on && props.onDone()}
              />
            </ThemeProvider>
          </Box>
        );
      case "color":
        return <ColorField {...props} />;
      case "choice":
        return (
          <Select
            label={name()}
            size="sm"
            width={props.width}
            items={(spec.options ?? []).map((o) => ({ value: o, label: o }))}
            value={text() === "" ? null : text()}
            placeholder={t("none")}
            onValueChange={(v) => v !== null && props.onPick(spec.prop === "fontWeight" ? Number(v) : v)}
          />
        );
      case "boolean":
        return <Switch label={name()} pressed={props.state.value === true} onPressedChange={(on) => props.onPick(on)} />;
      case "asset":
        return (
          <Select
            label={name()}
            size="sm"
            width={props.width}
            items={[...new Set([...(text() ? [text()] : []), ...props.files])].map((f) => ({ value: f, label: f }))}
            value={text() || null}
            placeholder={t("none")}
            onValueChange={(v) => v !== null && props.onPick(v)}
          />
        );
      default:
        return (
          <Input
            label={name()}
            size="sm"
            width={props.width}
            multiline={spec.type === "longtext"}
            rows={spec.type === "longtext" ? Math.min(5, Math.max(1, text().split("\n").length)) : undefined}
            value={text()}
            placeholder={t("none")}
            onValueChange={(v) => props.onChange(v)}
            onFocusChange={(on) => !on && props.onDone()}
            onSubmit={() => props.onDone()}
          />
        );
    }
  };

  return (
    <Show when={!props.state.locked} fallback={<Locked {...props} />}>
      <Box width={props.width} direction="column" gap={2}>
        {control()}
        <Show when={note()}>{(text) => <Label width={props.width} maxLines={2} color={c.mutedForeground}>{text()}</Label>}</Show>
      </Box>
    </Show>
  );
}

/** A value the code decides: read-only, with the reason and the code behind it. */
function Locked(props: FieldProps): Element {
  const theme = useTheme();
  const c = theme.colors;
  const name = () => props.state.spec.label ?? propName(props.state.spec.prop);
  const why = () => t(`locked_${props.state.locked}` as MessageKey);
  const raw = () => props.state.binding?.raw.replace(/\s+/g, " ") ?? why();
  return (
    <Box width={props.width} direction="column" gap={theme.spacing.xs}>
      <Label color={c.mutedForeground}>{name()}</Label>
      <Tooltip content={raw().length > 160 ? `${raw().slice(0, 160)}…` : raw()} hover side="left" maxWidth={420}>
        <Focusable
          width={props.width}
          height={ROWS}
          direction="row"
          align="center"
          padding={[0, theme.spacing.sm]}
          label={`${name()}, ${show(props.state.value)}. ${why()}`}
          onPress={() => props.onCode()}
          style={fieldStyle(theme)}
        >
          <Label width={props.width - 2 * theme.spacing.sm} mono color={c.mutedForeground}>{show(props.state.value)}</Label>
        </Focusable>
      </Tooltip>
      <Label width={props.width} maxLines={2} color={c.mutedForeground}>{why()}</Label>
    </Box>
  );
}
const ROWS = metrics.row;
const LazyColorPicker = lazyComponent(async () => ({ default: (await import("@tv-ui/component/color-picker")).ColorPicker }));

function ColorField(props: FieldProps): Element {
  const theme = useTheme();
  const look = useLook();
  // A mouse press opens the picker before it focuses the swatch, so the swatch is named as the anchor.
  const [swatch, setSwatch] = createSignal<{ node: HostNode } | null>(null, { ownedWrite: true });
  const name = () => props.state.spec.label ?? propName(props.state.spec.prop);
  const color = () => (parseColor(props.state.value) ?? "#000000ff") as Color;
  // What is typed stays as it is until it is a color; the value follows it from there.
  const [typed, setTyped] = createSignal<string | null>(null);
  const written = () => (props.state.value === undefined ? "" : shortColor(String(parseColor(props.state.value) ?? props.state.value)));
  return (
    <Box direction="row" align="end" gap={theme.spacing.xs} width={props.width}>
      {/* The field first, so its label lines up with the other fields' labels; the swatch beside it opens the picker. */}
      <Input
        label={name()}
        size="sm"
        width={props.width - metrics.row - theme.spacing.xs}
        value={typed() ?? written()}
        placeholder={t("none")}
        onValueChange={(v) => {
          setTyped(v);
          if (parseColor(v)) props.onChange(v.trim());
        }}
        onFocusChange={(on) => {
          if (on) return;
          setTyped(null);
          props.onDone();
        }}
      />
      <Popover
        width={metrics.picker}
        padding={0}
        side="left"
        align="start"
        offset={8}
        margin={8}
        title={undefined}
        anchor={swatch()?.node}
        onOpenChange={(open) => !open && props.onDone()}
        trigger={(control) => (
          <Focusable
            ref={(n: HostNode) => void setSwatch({ node: n })}
            width={metrics.row}
            height={metrics.row}
            label={`${t("pickColor")}: ${name()}`}
            onPress={() => control.open()}
            style={fieldStyle(theme)}
          >
            <Box x={3} y={3} width={metrics.row - 6} height={metrics.row - 6} color={color()} />
          </Focusable>
        )}
      >
        <LazyColorPicker
          size="sm"
          showInput={false}
          {...pickerFrame(theme, look)}
          value={color()}
          swatches={["#ffffffff", "#000000ff", "#fb923cff", "#60a5faff", "#4ade80ff", "#f87171ff"]}
          onValueChange={(v) => props.onChange(shortColor(String(v)))}
        />
      </Popover>
    </Box>
  );
}

/** Fields in two columns; the wide ones take a row of their own. */
export function rowsOf(specs: readonly FieldSpec[]): FieldSpec[][] {
  const rows: FieldSpec[][] = [];
  for (const spec of specs) {
    const last = rows.at(-1);
    if (!isWide(spec) && last?.length === 1 && !isWide(last[0]!)) last.push(spec);
    else rows.push([spec]);
  }
  return rows;
}
