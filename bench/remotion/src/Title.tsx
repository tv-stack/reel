// Scene (a): the same moves as bench/reel/scenes/title.ts.
import { AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

const font = "Helvetica, Arial, sans-serif";

export const Title = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 14 } });
  const out = interpolate(frame, [durationInFrames - 30, durationInFrames - 1], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
  return (
    <AbsoluteFill style={{ background: "#0b0d17", fontFamily: font }}>
      <AbsoluteFill style={{ background: "linear-gradient(#141a33, #3a1030)", opacity: out }} />
      <div
        style={{
          position: "absolute",
          left: 160,
          top: 500,
          height: 8,
          borderRadius: 4,
          background: "#f5c518",
          width: interpolate(frame, [15, 45], [0, 640], { ...clamp, easing: Easing.out(Easing.cubic) }),
          opacity: out,
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 330,
          left: 0,
          fontSize: 128,
          fontWeight: 800,
          color: "#fff",
          whiteSpace: "nowrap",
          lineHeight: 1,
          transform: `translateX(${interpolate(enter, [0, 1], [-1400, 160])}px) scale(${interpolate(frame, [0, durationInFrames], [1, 1.06], clamp)})`,
          opacity: out,
        }}
      >
        THE LAST LIGHTHOUSE
      </div>
      <div
        style={{
          position: "absolute",
          left: 160,
          width: 1600,
          top: interpolate(frame, [30, 60], [580, 540], { ...clamp, easing: Easing.out(Easing.quad) }),
          fontSize: 44,
          color: "#c9cbe0",
          opacity: Math.min(interpolate(frame, [30, 60], [0, 1], clamp), out),
        }}
      >
        A film about the sea, the dark and the people who keep watch
      </div>
      <div
        style={{
          position: "absolute",
          top: 940,
          left: 0,
          fontSize: 36,
          color: "#8088b0",
          whiteSpace: "nowrap",
          transform: `translateX(${interpolate(frame, [0, durationInFrames], [1920, -1400], clamp)}px)`,
          opacity: out,
        }}
      >
        IN THEATERS DECEMBER 2026 • IN THEATERS DECEMBER 2026 • IN THEATERS DECEMBER 2026
      </div>
    </AbsoluteFill>
  );
};
