// Four independent study nodes at half resolution, composited in linear light.
import { image, study, video, wgsl } from "scenewright/std";

export default video({ size: [1280, 720], fps: 24, duration: 3 }, () => {
  const tile = (name: string) => study(name, { scale: 0.5, id: name });
  return image(wgsl`
var forest: texture_2d<f32>;
var brass: texture_2d<f32>;
var wings: texture_2d<f32>;
var flame: texture_2d<f32>;
fn image(uv: vec2f) -> vec4f {
    let q = fract(uv * 2.);
    if (uv.y < 0.5) {
        if (uv.x < 0.5) { return sample(forest, q); }
        return sample(brass, q);
    }
    if (uv.x < 0.5) { return sample(wings, q); }
    return sample(flame, q);
}`, { bind: {
    forest: tile("example-cloudline-forest"), brass: tile("example-patinated-brass"),
    wings: tile("example-morpho"), flame: tile("thermal-04"),
  } });
});
