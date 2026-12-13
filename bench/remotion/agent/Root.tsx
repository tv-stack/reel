import { Composition } from "remotion";
import { Intro } from "./Intro";

export const Root = () => (
  <Composition id="intro" component={Intro} width={1920} height={1080} fps={30} durationInFrames={300} />
);
