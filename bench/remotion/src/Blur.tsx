// Scene (c): images with blur, as bench/reel/scenes/blur.ts (CSS blur, 24 px).
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame } from "remotion";

const PHOTOS = 6;
const EACH = 50;

export const Blur = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      {Array.from({ length: PHOTOS }, (_, i) => {
        const local = frame - i * EACH;
        const alpha =
          i === 0
            ? interpolate(local, [EACH, EACH + 10], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
            : interpolate(local, [-10, 0, EACH, EACH + 10], [0, 1, 1, i === PHOTOS - 1 ? 1 : 0], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              });
        if (alpha <= 0) return null;
        const scale = interpolate(local, [-10, EACH + 10], [1, 1.12], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        const y = interpolate(local, [-10, 15], [300, 180], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.cubic),
        });
        const src = staticFile(`photos/${i + 1}.jpg`);
        return (
          <AbsoluteFill key={i} style={{ opacity: alpha }}>
            <Img
              src={src}
              style={{ width: 1920, height: 1080, filter: "blur(24px)", transform: `scale(${scale})`, transformOrigin: "center" }}
            />
            <Img
              src={src}
              style={{
                position: "absolute",
                left: 320,
                top: y,
                width: 1280,
                height: 720,
                borderRadius: 16,
                boxShadow: "0 12px 40px #000000aa",
              }}
            />
          </AbsoluteFill>
        );
      })}
    </AbsoluteFill>
  );
};
