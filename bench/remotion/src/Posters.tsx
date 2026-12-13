// Scene (b): 50 posters sliding, as bench/reel/scenes/posters.ts.
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

const ROWS = 5;
const PER_ROW = 10;
const W = 136;
const H = 204;
const PITCH_X = 232;
const PITCH_Y = 216;
const span = PER_ROW * PITCH_X;

export const Posters = () => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: "#101010" }}>
      {Array.from({ length: ROWS }, (_, r) => {
        const dir = r % 2 === 0 ? 1 : -1;
        const from = dir > 0 ? -span + 1920 : 0;
        const to = dir > 0 ? 0 : -span + 1920;
        const x = interpolate(frame, [0, durationInFrames - 1], [from, to]);
        return (
          <div key={r} style={{ position: "absolute", top: 6 + r * PITCH_Y, left: 0, transform: `translateX(${x}px)` }}>
            {Array.from({ length: PER_ROW }, (_, i) => (
              <Img
                key={i}
                src={staticFile(`posters/${String(r * PER_ROW + i + 1).padStart(2, "0")}.jpg`)}
                style={{
                  position: "absolute",
                  left: i * PITCH_X + (PITCH_X - W) / 2,
                  width: W,
                  height: H,
                  borderRadius: 12,
                  background: "#2a2a2a",
                }}
              />
            ))}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};
