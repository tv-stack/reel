// The Inputs panel: a composition's input props (`props` and `schema` in its defineComposition) as
// fields: text, number or slider, color, switch, choice, image. A change shows in the preview at once
// (the player is set up again with it); Save writes the values as the defaults in the code.
import { createMemo, createSignal, For, Show, type Element } from "solid-js";
import { Box, HostList, type HostNode } from "@tv-ui/base";
import { Button, useTheme } from "@tv-ui/component";
import { refreshCw } from "@tv-ui/core/icons";
import { scrollBar } from "@tv-ui/component/scroll-bar";
import { t } from "../i18n/index.ts";
import { changedInputs, fitInput, inputRows, type InputRow } from "../model/inputs.ts";
import { rowsOf, Field } from "./fields.tsx";
import { HEADER, Header, IconButton, Label, Note } from "./parts.tsx";
import type { Studio } from "../studio.ts";
import { useLook } from "../theme.ts";

export function Inputs(props: { studio: Studio; width: number; height: number; header?: Element; ref?: (node: HostNode) => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const { studio: s } = props;
  const [list, setList] = createSignal<HostNode | undefined>(undefined, { ownedWrite: true });
  const pad = 12;
  const inner = () => props.width - 2 * pad - 8;
  const half = () => Math.floor((inner() - 8) / 2);

  const rows = createMemo(() => inputRows(s.config(), s.inputs()));
  const byName = createMemo(() => new Map(rows().map((r) => [r.name, r])));
  const changed = createMemo(() => Object.keys(changedInputs(rows())).length);
  const images = () => s.assets().filter((a) => a.kind === "image").map((a) => a.src);

  const field = (row: InputRow) => ({
    state: { spec: row.spec, value: row.value, binding: null, locked: null, data: false, animated: false },
    onChange: (v: unknown) => {
      const fit = fitInput(row, v);
      if (fit !== undefined) s.setInput(row.name, fit);
    },
    onPick: (v: unknown) => {
      const fit = fitInput(row, v);
      if (fit !== undefined) s.setInput(row.name, fit);
    },
    onDone: () => {},
    onCode: () => void s.openFile(s.current()?.entry ?? ""),
  });

  return (
    <Box width={props.width} height={props.height} color={c.surface}>
      <Header title={t("inputsTitle")} width={props.width} lead={props.header}>
        <IconButton icon={refreshCw} label={t("inputsReset")} disabled={!Object.keys(s.inputs()).length} onPress={() => s.resetInputs()} />
      </Header>
      <Show when={rows().length} fallback={<Note y={HEADER + 12} width={props.width} text={t("noInputs")} />}>
        <Box y={HEADER} width={props.width} height={props.height - HEADER} clip>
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
            gap={10}
          >
            <Label width={inner()} maxLines={3} color={c.mutedForeground}>{s.local ? t("inputsNote") : t("inputsDemo")}</Label>
            <For each={rowsOf(rows().map((r) => r.spec))} keyed={(row) => row.map((spec) => spec.prop).join(" ")}>
              {(line) => (
                <HostList orientation="horizontal" gap={8} width={inner()} scroll="none">
                  <For each={line()} keyed={(spec) => spec.prop}>
                    {(spec) => {
                      const one = createMemo(() => field(byName().get(spec().prop)!));
                      return (
                        <Field
                          state={one().state}
                          onChange={(v) => one().onChange(v)}
                          onPick={(v) => one().onPick(v)}
                          onDone={() => one().onDone()}
                          onCode={() => one().onCode()}
                          width={line().length === 1 && (spec().type === "longtext" || spec().type === "asset" || spec().type === "range") ? inner() : half()}
                          files={spec().type === "asset" ? images() : []}
                        />
                      );
                    }}
                  </For>
                </HostList>
              )}
            </For>
            <Box width={inner()} height={1} color={look.hairline} />
            <HostList orientation="horizontal" gap={8} width={inner()} scroll="none" align="center">
              <Button size="sm" variant="primary" disabled={!changed()} onPress={() => s.saveInputs()}>
                {t("inputsSave")}
              </Button>
              <Show when={changed()}>{(n) => <Label color={c.mutedForeground}>{t("inputsChanged", { count: n() })}</Label>}</Show>
            </HostList>
          </HostList>
          {scrollBar()({ target: list, orientation: "vertical", x: 0, y: 0, width: props.width, height: props.height - HEADER })}
        </Box>
      </Show>
    </Box>
  );
}
