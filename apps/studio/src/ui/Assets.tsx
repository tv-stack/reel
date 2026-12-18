// The files in the composition's public/ folder: upload them, add a picture as a layer or a sound to
// the audio, or copy a path for the code. Files dropped on the window land here too (see main.tsx).
import { createSignal, For, Show, type Element } from "solid-js";
import { Box, Focusable, HostList, type HostNode } from "@tv-ui/base";
import { Icon, Image, useTheme, type IconData } from "@tv-ui/component";
import { clapperboard, film, image, list, music, plus, tag, upload } from "@tv-ui/component/icons";
import { scrollBar } from "@tv-ui/component/scroll-bar";
import type { Asset } from "../api/types.ts";
import { t } from "../i18n/index.ts";
import { createThumbnail } from "../lib/thumbnails.ts";
import type { Studio } from "../studio.ts";
import { cursors, LINE, metrics, useLook } from "../theme.ts";
import { CLEAR, HEADER, Header, IconButton, Label, Note } from "./parts.tsx";
import { nextName } from "./Layers.tsx";

const ICONS: Record<Asset["kind"], IconData> = { image, video: film, audio: music, font: tag, data: list, other: clapperboard };
/** Two sheets: tv-ui's icons have none for a copy. */
const COPY: IconData = { body: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>' };
const ROW = metrics.assetRow;
/** The square thumbnail at the start of a row. */
const THUMB = metrics.assetThumb;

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

export function Assets(props: { studio: Studio; width: number; height: number; header?: Element; ref?: (node: HostNode) => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const { studio: s } = props;
  // The rows leave the scroll bar its strip at the right, so it never covers one.
  const rowWidth = () => props.width - metrics.scrollGutter;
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
            width={rowWidth()}
            height={props.height - HEADER}
          >
            <For each={s.assets()} keyed={(a) => a.src}>
              {(a) => <AssetRow asset={a()} url={s.assetUrl(a().src)} width={rowWidth()} onAdd={() => add(a())} onCopy={() => void copy(a().src)} />}
            </For>
          </HostList>
          {scrollBar()({ target: node, orientation: "vertical", x: 0, y: 0, width: props.width, height: props.height - HEADER })}
        </Box>
      </Show>
    </Box>
  );
}

/**
 * A row's picture: the image itself, or a frame of a video, filling a square with a 1px frame; an
 * icon of its kind for sounds, fonts, data, or a picture that cannot load.
 */
export function AssetThumb(props: { kind: Asset["kind"]; url: string | null; name: string; size: number }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const thumb = createThumbnail(() => ({ kind: props.kind, url: props.url }));
  const icon = () => (
    <Box width={props.size} height={props.size} direction="row" justify="center" align="center">
      <Icon icon={ICONS[props.kind] ?? list} size={14} color={c.mutedForeground} />
    </Box>
  );
  return (
    <Box width={props.size} height={props.size} color={c.muted} border={{ width: LINE, color: look.frame }} clip>
      <Show when={thumb()} fallback={icon()}>
        {(src) => (
          <Image
            x={LINE}
            y={LINE}
            width={props.size - 2 * LINE}
            height={props.size - 2 * LINE}
            src={src()}
            fit="cover"
            radius={theme.radius.sm}
            color={c.muted}
            alt={t("thumbnailOf", { name: props.name })}
            fallback={icon()}
          />
        )}
      </Show>
    </Box>
  );
}

function AssetRow(props: { asset: Asset; url: string | null; width: number; onAdd: () => void; onCopy: () => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const [hoveredMain, setHoveredMain] = createSignal(false);
  const [hoveredAdd, setHoveredAdd] = createSignal(false);
  const [hoveredCopy, setHoveredCopy] = createSignal(false);
  const hovered = () => hoveredMain() || hoveredAdd() || hoveredCopy();
  const canAdd = () => props.asset.kind === "image" || props.asset.kind === "audio";
  return (
    <Box width={props.width} height={ROW} color={hovered() ? c.muted : CLEAR}>
      <HostList orientation="horizontal" scroll="none" width={props.width} height={ROW} align="center">
        <Focusable
          width={Math.max(0, props.width - 66)}
          height={ROW}
          cursor={cursors.idle}
          label={props.asset.name}
          onPress={() => {}}
          onHover={(e) => setHoveredMain(!!e)}
          style={{ color: CLEAR, $hover: {} }}
        >
          <Box width={Math.max(0, props.width - 66)} height={ROW}>
            <Box x={6} y={(ROW - THUMB) / 2}>
              <AssetThumb kind={props.asset.kind} url={props.url} name={props.asset.name} size={THUMB} />
            </Box>
            <Label x={THUMB + 12} y={3} width={Math.max(30, props.width - 82 - THUMB)}>{props.asset.name}</Label>
            <Label x={THUMB + 12} y={19} width={Math.max(30, props.width - 82 - THUMB)} mono color={c.mutedForeground}>
              {[props.asset.width ? `${props.asset.width} × ${props.asset.height}` : null, sizeOf(props.asset.size)].filter(Boolean).join(" · ")}
            </Label>
          </Box>
        </Focusable>
        <Show when={canAdd()} fallback={<Box width={26} height={26} />}>
          <IconButton
            icon={plus}
            hoverColor={c.secondary}
            onHover={setHoveredAdd}
            label={`${t(props.asset.kind === "audio" ? "addSound" : "addImage")}: ${props.asset.name}`}
            onPress={() => props.onAdd()}
          />
        </Show>
        <IconButton
          icon={COPY}
          hoverColor={c.secondary}
          onHover={setHoveredCopy}
          label={`${t("copyPath")}: ${props.asset.src}`}
          onPress={() => props.onCopy()}
        />
      </HostList>
    </Box>
  );
}
