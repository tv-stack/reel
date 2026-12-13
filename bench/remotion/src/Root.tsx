import { Composition } from "remotion";
import { Blur } from "./Blur";
import { Posters } from "./Posters";
import { Title } from "./Title";

const common = { width: 1920, height: 1080, fps: 30, durationInFrames: 300 } as const;

export const Root = () => (
  <>
    <Composition id="title" component={Title} {...common} />
    <Composition id="posters" component={Posters} {...common} />
    <Composition id="blur" component={Blur} {...common} />
  </>
);
