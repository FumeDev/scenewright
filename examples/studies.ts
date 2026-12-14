// sw studies brass --json lists previews. Replace the ID to audition another study.
import { study, video } from "scenewright/std";

export default video({ size: [960, 540], fps: 24, duration: 3 }, () =>
  study("example-patinated-brass", { id: "plate" })
);
