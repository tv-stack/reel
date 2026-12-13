// "10-second intro for a film: poster, title, rating, fade out." 300 frames at 30 fps.
import { Img, Node, Rect, Txt, blur, brightness, makeScene2D } from "@revideo/2d";
import { all, createRef, delay, easeOutCubic, linear } from "@revideo/core";

const font = "Helvetica Neue, Helvetica, Arial, sans-serif";

export default makeScene2D("intro", function* (view) {
  view.fill("#07080c");

  const root = createRef<Node>();
  const backdrop = createRef<Img>();
  const poster = createRef<Img>();
  const title = createRef<Txt>();
  const tagline = createRef<Txt>();
  const bar = createRef<Rect>();
  const badge = createRef<Rect>();
  const stars = createRef<Txt>();
  const score = createRef<Txt>();

  view.add(
    <Node ref={root}>
      {/* Blurred, darkened poster as a backdrop */}
      <Img ref={backdrop} src="/posters/07.jpg" width={1920} height={2880} opacity={0} filters={[blur(40), brightness(0.45)]} />
      <Rect width={1920} height={1080} fill="#000000" opacity={0.35} />
      <Img
        ref={poster}
        src="/posters/07.jpg"
        x={-560}
        y={40}
        width={480}
        height={720}
        radius={12}
        opacity={0}
        shadowColor="#000000cc"
        shadowBlur={60}
        shadowOffsetY={20}
      />
      <Txt ref={title} x={-230} y={-150} offset={[-1, 0]} text="THE HOLLOW TIDE" fontFamily={font} fontSize={100} fontWeight={800} fill="#ffffff" letterSpacing={4} opacity={0} />
      <Rect ref={bar} x={-230} y={-60} offset={[-1, 0]} width={0} height={6} radius={3} fill="#e8b53a" />
      <Txt ref={tagline} x={-230} y={10} offset={[-1, 0]} text="Some secrets surface only once." fontFamily={font} fontSize={48} fontStyle="italic" fill="#c8ccd8" opacity={0} />
      <Rect ref={badge} x={-230} y={130} offset={[-1, 0]} width={150} height={70} radius={8} lineWidth={4} stroke="#ffffff" opacity={0}>
        <Txt text="PG-13" fontFamily={font} fontSize={40} fontWeight={700} fill="#ffffff" />
      </Rect>
      <Txt ref={stars} x={-40} y={130} offset={[-1, 0]} text="★★★★☆" fontFamily={font} fontSize={64} fill="#e8b53a" opacity={0} />
      <Txt ref={score} x={-230} y={230} offset={[-1, 0]} text="8.4 / 10  ·  Thriller  ·  1h 58m" fontFamily={font} fontSize={40} fill="#9aa0b4" opacity={0} />
    </Node>,
  );

  // Revideo renders the scene's frames 0..duration inclusive plus one more, so a scene of
  // 298 frames gives 300 frames in the MP4. END is the time of the last scene frame.
  const END = 298 / 30;
  yield* all(
    backdrop().scale(1.15, END, linear),
    backdrop().opacity(1, 1.2),
    poster().opacity(1, 1.2),
    poster().position.x(-600, 0).to(-560, 1.2, easeOutCubic),
    // 0.8 s: title + gold bar
    delay(0.8, all(title().opacity(1, 1), title().position.x(-190, 0).to(-230, 1, easeOutCubic), bar().width(620, 1, easeOutCubic))),
    // 1.8 s: tagline
    delay(1.8, tagline().opacity(1, 0.8)),
    // 2.6 s: rating badge + stars
    delay(2.6, all(badge().opacity(1, 0.6), stars().opacity(1, 0.6), badge().scale(1.2, 0).to(1, 0.6, easeOutCubic))),
    delay(3.2, score().opacity(1, 0.8)),
    // 9.0 s - end: fade everything to black
    delay(9, root().opacity(0, END - 9)),
  );
});
