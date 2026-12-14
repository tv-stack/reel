import { makeProject } from "@revideo/core";
import scene from "./scenes/title?scene";

export default makeProject({
  scenes: [scene],
  settings: { shared: { size: { x: 1920, y: 1080 } }, rendering: { fps: 30 } },
});
