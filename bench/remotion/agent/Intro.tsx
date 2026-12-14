import { AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const font = "Helvetica Neue, Helvetica, Arial, sans-serif";

export const Intro = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  // Poster slides in and settles (0-40), slowly pushes in afterwards.
  const posterIn = spring({ frame, fps, config: { damping: 18 } });
  const posterScale = interpolate(frame, [0, durationInFrames], [1, 1.05], clamp);

  // Title rises in (30-60), tagline (55-80), rating badge pops (85+).
  const titleT = interpolate(frame, [30, 60], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const taglineT = interpolate(frame, [55, 80], [0, 1], clamp);
  const ratingIn = spring({ frame: frame - 85, fps, config: { damping: 12 } });
  const starsT = interpolate(frame, [100, 140], [0, 5], clamp);

  // Everything fades to black over the last second.
  const fade = interpolate(frame, [durationInFrames - 30, durationInFrames - 1], [1, 0], clamp);

  return (
    <AbsoluteFill style={{ background: "#000", fontFamily: font }}>
      <AbsoluteFill style={{ opacity: fade }}>
        {/* Blurred poster as backdrop */}
        <AbsoluteFill style={{ overflow: "hidden" }}>
          <Img
            src={staticFile("posters/07.jpg")}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              filter: "blur(40px) brightness(0.35)",
              transform: `scale(${1.2 * posterScale})`,
            }}
          />
        </AbsoluteFill>
        <AbsoluteFill style={{ background: "linear-gradient(90deg, rgba(0,0,0,0.2), rgba(0,0,0,0.75))" }} />

        {/* Poster */}
        <div
          style={{
            position: "absolute",
            left: 200,
            top: 165,
            width: 500,
            height: 750,
            borderRadius: 12,
            overflow: "hidden",
            boxShadow: "0 30px 80px rgba(0,0,0,0.7)",
            opacity: posterIn,
            transform: `translateX(${interpolate(posterIn, [0, 1], [-200, 0])}px) scale(${posterScale})`,
          }}
        >
          <Img src={staticFile("posters/07.jpg")} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </div>

        {/* Text column */}
        <div style={{ position: "absolute", left: 820, top: 300, width: 960, color: "#fff" }}>
          <div
            style={{
              fontSize: 30,
              letterSpacing: 10,
              color: "#e0b450",
              opacity: titleT,
              marginBottom: 20,
            }}
          >
            A NORTHWIND PICTURES FILM
          </div>
          <div
            style={{
              fontSize: 120,
              fontWeight: 800,
              lineHeight: 1,
              letterSpacing: -2,
              opacity: titleT,
              transform: `translateY(${interpolate(titleT, [0, 1], [60, 0])}px)`,
            }}
          >
            Ashes of Meridian
          </div>
          <div
            style={{
              marginTop: 30,
              fontSize: 40,
              color: "#cfd3e6",
              opacity: taglineT,
              transform: `translateY(${interpolate(taglineT, [0, 1], [20, 0])}px)`,
            }}
          >
            Every empire burns. Some burn twice.
          </div>

          {/* Rating */}
          <div
            style={{
              marginTop: 60,
              display: "flex",
              alignItems: "center",
              gap: 30,
              opacity: Math.min(1, Math.max(0, ratingIn)),
              transform: `scale(${interpolate(ratingIn, [0, 1], [0.6, 1])})`,
              transformOrigin: "left center",
            }}
          >
            <div
              style={{
                border: "4px solid #fff",
                padding: "8px 22px",
                fontSize: 52,
                fontWeight: 800,
                letterSpacing: 2,
              }}
            >
              PG-13
            </div>
            <div style={{ display: "flex", gap: 8, fontSize: 56 }}>
              {[0, 1, 2, 3, 4].map((i) => {
                const fill = Math.min(1, Math.max(0, starsT - i)) * (i === 4 ? 0.5 : 1);
                return (
                  <span key={i} style={{ position: "relative", color: "#444" }}>
                    ★
                    <span
                      style={{
                        position: "absolute",
                        left: 0,
                        top: 0,
                        width: `${fill * 100}%`,
                        overflow: "hidden",
                        color: "#f5c518",
                      }}
                    >
                      ★
                    </span>
                  </span>
                );
              })}
            </div>
            <div style={{ fontSize: 48, fontWeight: 700, color: "#f5c518" }}>4.5 / 5</div>
          </div>
          <div style={{ marginTop: 20, fontSize: 26, color: "#9aa0bb", opacity: interpolate(frame, [130, 150], [0, 1], clamp) }}>
            Rated PG-13 for intense sequences of action and peril
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
