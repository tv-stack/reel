// Ask AI: the user's request becomes the standard prompt for writing reel code (with the open scene's
// code and input props), which opens in an AI chat site (in its address when the site takes one,
// else copied to paste there) or is copied. The answer comes back through the new project dialog's
// code import, which takes a whole file or a reply with its code block.
import { createSignal, For, Show, type Element } from "solid-js";
import { Box, HostList, type HostNode } from "@tv-ui/base";
import { Button, Input, useTheme } from "@tv-ui/component";
import { scrollBar } from "@tv-ui/component/scroll-bar";
import { t } from "../i18n/index.ts";
import type { Studio } from "../studio.ts";
import { useLook } from "../theme.ts";
import { HEADER, Header, Label } from "./parts.tsx";

export function AskAI(props: { studio: Studio; width: number; height: number; header?: Element; onPaste: () => void; ref?: (node: HostNode) => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const { studio: s } = props;
  const [list, setList] = createSignal<HostNode | undefined>(undefined, { ownedWrite: true });
  const [request, setRequest] = createSignal("");
  const pad = 12;
  const inner = () => props.width - 2 * pad - 8;
  const columns = () => (inner() >= 300 ? 3 : 2);
  const cell = () => Math.floor((inner() - 8 * (columns() - 1)) / columns());
  const rows = () => {
    const out: (typeof s.aiSites)[number][][] = [];
    s.aiSites.forEach((site, i) => (i % columns() ? out.at(-1)!.push(site) : out.push([site])));
    return out;
  };

  return (
    <Box width={props.width} height={props.height} color={c.surface}>
      <Header title={t("aiTitle")} width={props.width} lead={props.header} />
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
          <Label width={inner()} maxLines={4} color={c.mutedForeground}>{t("aiNote")}</Label>
          <Input size="sm" label={t("aiRequest")} placeholder={t("aiPlaceholder")} multiline rows={4} width={inner()} value={request()} onValueChange={setRequest} />
          <Box width={inner()} height={20} direction="row" align="end">
            <Label color={c.foreground}>{t("aiOpenIn")}</Label>
          </Box>
          <For each={rows()} keyed={false}>
            {(row) => (
              <HostList orientation="horizontal" gap={8} width={inner()} scroll="none">
                <For each={row()} keyed={(site) => site.name}>
                  {(site) => (
                    <Button size="sm" variant="secondary" width={cell()} label={t("aiOpenSite", { name: site().name })} onPress={() => void s.askSite(site(), request())}>
                      {site().name}
                    </Button>
                  )}
                </For>
              </HostList>
            )}
          </For>
          <Label width={inner()} maxLines={3} color={c.mutedForeground}>{t("aiSitesNote")}</Label>
          <Box width={inner()} height={1} color={look.hairline} />
          <HostList orientation="horizontal" gap={8} width={inner()} scroll="none">
            <Button size="sm" variant="primary" label={t("aiCopy")} onPress={() => void s.copyPrompt(request())}>
              {t("aiCopy")}
            </Button>
            <Show when={s.local}>
              <Button size="sm" variant="secondary" label={t("aiPaste")} onPress={() => props.onPaste()}>
                {t("aiPaste")}
              </Button>
            </Show>
          </HostList>
          <Show when={s.local}>
            <Label width={inner()} maxLines={3} color={c.mutedForeground}>{t("aiPasteNote")}</Label>
          </Show>
        </HostList>
        {scrollBar()({ target: list, orientation: "vertical", x: 0, y: 0, width: props.width, height: props.height - HEADER })}
      </Box>
    </Box>
  );
}
