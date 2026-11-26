// A picture held in a neural network: 22,275 weights that map a position to a color, evaluated
// on the GPU for every pixel of every frame. The network was fitted to one frame of
// examples/courtyard.ts with tools/neural/fit_image.py (numpy only, about 30 seconds).
// Because it is a function, not a grid of pixels, it can be asked about any position:
// here the picture is bent and zoomed by changing what each pixel asks.
import { card, image, key, loadNetwork, over, place, text, vector, video, wgsl } from "scenewright/std";

export default video({ size: [1920, 1080], fps: 30, duration: 6 }, () => {
  const net = loadNetwork("./neural/courtyard.json");
  const picture = image(wgsl`${net.wgsl}
struct Params { bend: f32, zoom: f32 }
fn image(uv: vec2f, t: f32, p: Params) -> vec4f {
    // Ask the network about a point that swirls around the middle and moves in.
    let d = uv - vec2f(0.5);
    let turn = p.bend * exp(-dot(d, d) * 9.0);
    let q = vec2f(0.5) + rot2(turn) * d / p.zoom;
    let c = ${net.name}(clamp(q, vec2f(0.0), vec2f(1.0)));
    return vec4f(srgb_to_linear(clamp(c, vec3f(0.0), vec3f(1.0))), 1.0);
}`, {
    id: "learned", bind: { ...net.bind },
    params: { bend: key([0, 0], [1.2, 0], [3.4, 2.6, "inOutCubic"], [5.6, 0, "inOutCubic"]), zoom: key([0, 1], [3.4, 1.35, "inOutSine"], [6, 1, "inOutSine"]) },
  });
  const label = card(text(`a network of ${net.size.toLocaleString("en-US")} weights, asked once per pixel`, { size: 34, color: "#f4f6f8" }), { id: "label", color: "#11161cdd" });
  return over(picture, vector([place(label, "bottom-left")], { id: "caption" }));
});
