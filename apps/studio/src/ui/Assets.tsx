// The files in the composition's public/ folder: upload them, add a picture as a layer or a sound to
// the audio, or copy a path for the code. Files dropped on the window land here too (see main.tsx).
import { createSignal, For, Show, type Element } from "solid-js";
import { Box, HostList, type HostNode } from "@tv-ui/base";
import { Icon, useTheme, type IconData } from "@tv-ui/component";
import { clapperboard, film, image, list, music, plus, tag, upload } from "@tv-ui/component/icons";
import { scrollBar } from "@tv-ui/component/scroll-bar";
import type { Asset } from "../api/types.ts";
import { t } from "../i18n/index.ts";
import type { Studio } from "../studio.ts";
import { metrics } from "../theme.ts";
import { HEADER, Header, IconButton, Label, Note } from "./parts.tsx";
import { nextName } from "./Layers.tsx";

const ICONS: Record<Asset["kind"], IconData> = { image, video: film, audio: music, font: tag, data: list, other: clapperboard };
/** Two sheets: tv-ui's icons have none for a copy. */
const COPY: IconData = { body: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>' };
const ROW = metrics.assetRow;

const sizeOf = (bytes: number) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`);

/** Opens the system's file dialog. */
export function pickFiles(done: (files: File[]) => void): void {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.addEventListener("change", () => done([...(input.files ?? [])]));
  input.click();
}
export const uploadFiles = (s: Studio, files: readonly File[]) => void (files.length && s.upload(files.map((f) => ({ name: f.name, data: f }))));

export function Assets(props: { studio: Studio; width: number; height: number; header: Element; ref?: (node: HostNode) => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const { studio: s } = props;
  const [node, setNode] = createSignal<HostNode | undefined>(undefined, { ownedWrite: true });
  const add = (a: Asset) => {
    const name = nextName(s, a.name.replace(/\.[^.]*$/, "").replace(/[^\w-]+/g, "-") || "image");
    if (a.kind === "audio") return s.addAudio(a.src, t("edit_add", { name: a.name }));
    // At its own size, or as large as half the picture.
    const video = s.config.now() ?? { width: 1920, height: 1080 };
    const w = a.width ?? video.width / 2;
    const h = a.height ?? video.height / 2;
    const k = Math.min(1, video.width / 2 / w, video.height / 2 / h);
    s.addNode("view", { x: Math.round((video.width - w * k) / 2), y: Math.round((video.height - h * k) / 2), w: Math.round(w * k), h: Math.round(h * k), src: a.src }, name, t("edit_add", { name }));
  };
  const copy = async (src: string) => {
    await navigator.clipboard.writeText(src);
    s.say("copied", "success", src);
  };
  return (
    <Box width={props.width} height={props.height} color={c.surface}>
      <Header title="" width={props.width} lead={props.header}>
        <IconButton icon={upload} label={t("upload")} onPress={() => pickFiles((files) => uploadFiles(s, files))} />
      </Header>
      <Show when={s.assets().length} fallback={<Note y={HEADER + 12} text={t("noAssets")} width={props.width} />}>
        <Box y={HEADER} width={props.width} height={props.height - HEADER} clip>
          <HostList
            ref={(n: HostNode) => {
              setNode(() => n);
              props.ref?.(n);
            }}
            orientation="vertical"
            scroll="edge"
            width={props.width}
            height={props.height - HEADER}
          >
            <For each={s.assets()} keyed={(a) => a.src}>
              {(a) => (
                <HostList orientation="horizontal" scroll="none" width={props.width} height={ROW} align="center">
                  <Box width={props.width - 66} height={ROW}>
                    <Box x={12} y={12}>
                      <Icon icon={ICONS[a().kind] ?? list} size={14} color={c.mutedForeground} />
                    </Box>
                    <Label x={34} y={3} width={Math.max(30, props.width - 104)}>{a().name}</Label>
                    <Label x={34} y={19} width={Math.max(30, props.width - 104)} mono color={c.mutedForeground}>
                      {[a().width ? `${a().width} × ${a().height}` : null, sizeOf(a().size)].filter(Boolean).join(" · ")}
                    </Label>
                  </Box>
                  <Show when={a().kind === "image" || a().kind === "audio"} fallback={<Box width={26} height={26} />}>
                    <IconButton icon={plus} label={`${t(a().kind === "audio" ? "addSound" : "addImage")}: ${a().name}`} onPress={() => add(a())} />
                  </Show>
                  <IconButton icon={COPY} label={`${t("copyPath")}: ${a().src}`} onPress={() => void copy(a().src)} />
                </HostList>
              )}
            </For>
          </HostList>
          {scrollBar()({ target: node, orientation: "vertical", x: 0, y: 0, width: props.width, height: props.height - HEADER })}
        </Box>
      </Show>
    </Box>
  );
}
