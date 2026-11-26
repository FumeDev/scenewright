/**
 * Looking at a model's shape, not its look: `sw shape element.ts` renders the sheet this module
 * builds, in a second or two —
 *
 *   clay         plain grey, every part the same material: proportions and forms, nothing to hide behind
 *   zebra        reflected stripes: a stripe that kinks or breaks marks a crease or a bump in a
 *                surface meant to be smooth (the test car designers use)
 *   see-through  surfaces seen from behind glow magenta: a hole, a gap between parts, a missing
 *                face — anywhere a camera could see inside the model
 *
 * each from the front three-quarter, the side, above and the rear three-quarter. It also runs
 * checkShape() on the parts (holes, faceting, sunk parts) and prints what it finds, and makes a
 * "silhouette" node for comparing with a reference picture (`sw shape … --reference photo.png`).
 */
import { image, text, vector, video, wgsl, type Tex } from "scenewright";
import { bounds3, stage, type Object3D } from "scenewright/stage";
import { checkShape, worldMeshes } from "scenewright/solid";
import { inset, over } from "scenewright/std";

type V3 = [number, number, number];

declare const __sw: { emit(name: string, data: string): void };

function b64(bytes: Uint8Array): string {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const parts: string[] = [];
  let line = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    line += abc[(n >> 18) & 63] + abc[(n >> 12) & 63] + (i + 1 < bytes.length ? abc[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? abc[n & 63] : "=");
    if (line.length > 65536) { parts.push(line); line = ""; }
  }
  parts.push(line);
  return parts.join("");
}

/**
 * What `sw export element.ts --out dir` writes: the model's parts where they stand (resting on
 * y = 0), as `model.bin` (per part: positions, normals, uv as f32, then indices as u32) and
 * `model.json` (per part: name, colour, metallic, roughness, emissive, its surface() WGSL, and
 * where its arrays are in the .bin; plus `center`, what `pt.local` is measured from).
 * For viewers and other tools outside the engine.
 */
export function exportFilm(make: (o: { id?: string }) => Object3D): object {
  return video({ size: [16, 16], fps: 1, duration: 1 }, () => {
    const model = make({ id: "model" });
    const chunks: Uint8Array[] = [];
    let offset = 0;
    const put = (arr: Float32Array | Uint32Array) => { const at = offset; chunks.push(new Uint8Array(arr.buffer)); offset += arr.byteLength; return { offset: at, length: arr.length }; };
    const parts = worldMeshes(model).map(({ name, mesh }, k) => {
      const part = model.parts?.[k];
      const v = mesh.vertices, n = v.length / 8;
      const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        pos[i * 3] = v[i * 8]; pos[i * 3 + 1] = v[i * 8 + 1]; pos[i * 3 + 2] = v[i * 8 + 2];
        nrm[i * 3] = v[i * 8 + 4]; nrm[i * 3 + 1] = v[i * 8 + 5]; nrm[i * 3 + 2] = v[i * 8 + 6];
        uv[i * 2] = v[i * 8 + 3]; uv[i * 2 + 1] = v[i * 8 + 7];
      }
      return {
        name, color: part?.color ?? [0.6, 0.6, 0.6], metallic: part?.metallic ?? 0, roughness: part?.roughness ?? 0.4, emissive: part?.emissive ?? [0, 0, 0],
        shader: part?.shader?.code ?? null,
        position: put(pos), normal: put(nrm), uv: put(uv), index: put(Uint32Array.from(mesh.indices)),
      };
    });
    const all = new Uint8Array(offset);
    let at = 0;
    for (const c of chunks) { all.set(c, at); at += c.length; }
    // pt.local inside the model's shaders is measured from the middle of its box (where it stands).
    const b = bounds3(model);
    __sw.emit("model.json", JSON.stringify({ center: b.center, parts }));
    __sw.emit("model.bin", b64(all));
    return image(wgsl`fn image(uv: vec2f) -> vec4f { return vec4f(0.0, 0.0, 0.0, 1.0); }`, { id: "export" });
  });
}

/** The views of the sheet (and of `--view` for the silhouette): camera azimuth and elevation, degrees. */
export const SHAPE_VIEWS: Record<string, { azimuth: number; elevation: number; label: string }> = {
  front34: { azimuth: 38, elevation: 16, label: "front ¾" },
  front: { azimuth: 0, elevation: 4, label: "front" },
  side: { azimuth: 90, elevation: 2, label: "side" },
  top: { azimuth: 90, elevation: 89.5, label: "top" },
  rear34: { azimuth: 218, elevation: 16, label: "rear ¾" },
  rear: { azimuth: 180, elevation: 4, label: "rear" },
};

const CLAY = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    s.color = vec3f(0.42, 0.41, 0.4);
    s.roughness = 0.5;
    s.metallic = 0.0;
    s.emissive = vec3f(0.0);
    return s;
}`;

// Stripes of the "sky" reflected at each point: horizontal bands seen in the surface's mirror
// image. Shown unlit (emissive) so only the surface's shape bends them.
const ZEBRA = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let r = reflect(-pt.view, normalize(pt.normal));
    let band = fract(atan2(r.y, length(r.xz)) * 5.0);
    let edge = fwidth(band) * 1.2;
    let w = smoothstep(0.5 - edge, 0.5 + edge, band) * (1.0 - smoothstep(1.0 - edge, 1.0, band));
    s.color = vec3f(0.0);
    s.roughness = 1.0;
    s.metallic = 0.0;
    s.emissive = mix(vec3f(0.03), vec3f(0.9), w);
    return s;
}`;

// Facing away from the camera means it is the back of a surface: we are looking into the model.
const SEE_THROUGH = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let facing = dot(normalize(pt.normal), pt.view);
    s.color = vec3f(0.0);
    s.roughness = 1.0;
    s.metallic = 0.0;
    s.emissive = select(vec3f(0.08 + 0.22 * max(facing, 0.0)), vec3f(1.0, 0.0, 0.85), facing < -0.15);
    return s;
}`;

const SILHOUETTE = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    s.color = vec3f(0.0);
    s.emissive = vec3f(1.0);
    return s;
}`;

/** A copy of an object with every part drawn by one surface() shader. */
function restyle(obj: Object3D, shader: ReturnType<typeof wgsl>, id: string): Object3D {
  return {
    ...obj,
    options: { ...obj.options, id, shader, lint: false },
    parts: obj.parts?.map((p) => ({ ...p, shader, color: [0.5, 0.5, 0.5] as V3, roughness: 0.5, metallic: 0, emissive: [0, 0, 0] as V3, transmission: 0 })),
  };
}

/**
 * The shape sheet of an element (or any function making a 3D object): a whole film of one frame,
 * 1920 × 1080. Options: `views` (four names from SHAPE_VIEWS), `silhouette` (the view of the
 * "silhouette" node), `facet` (degrees, for the faceting check).
 */
export function shapeSheet(make: (o: { id?: string }) => Object3D, options: { views?: string[]; silhouette?: string; facet?: number; check?: boolean } = {}): object {
  const views = options.views ?? ["front34", "side", "top", "rear34"];
  return video({ size: [1920, 1080], fps: 1, duration: 1 }, () => {
    const model = make({ id: "model" });
    if (options.check ?? true) checkShape(model, { facet: options.facet });
    const b = bounds3(model);
    const target: V3 = b.center;
    const fov = 28;
    // Each view frames the model's box as seen from that side (a long car fills a side view).
    const camera = (view: string, aspect = 16 / 9, fill = 0.9) => {
      const v = SHAPE_VIEWS[view];
      if (!v) throw new Error(`shape views: unknown view "${view}"; views: ${Object.keys(SHAPE_VIEWS).join(", ")}`);
      const az = (v.azimuth * Math.PI) / 180, el = (v.elevation * Math.PI) / 180;
      const back: V3 = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
      const right: V3 = [Math.cos(az), 0, -Math.sin(az)];
      const up: V3 = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];
      const dot = (a: V3, c: V3) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
      let w = 0, h = 0, d = 0;
      for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) {
        const c: V3 = [b.size[0] * sx, b.size[1] * sy, b.size[2] * sz];
        w = Math.max(w, Math.abs(dot(c, right))); h = Math.max(h, Math.abs(dot(c, up))); d = Math.max(d, dot(c, back));
      }
      const t = Math.tan(((fov / 2) * Math.PI) / 180);
      const distance = d + Math.max(h / t, w / (t * aspect)) / fill;
      return { target, distance, azimuth: v.azimuth, elevation: v.elevation, fov };
    };
    const modes: [string, ReturnType<typeof wgsl>][] = [["clay", CLAY], ["zebra", ZEBRA], ["see-through", SEE_THROUGH]];
    const tileW = 1920 / views.length, tileH = (1080 - 40) / modes.length;
    let picture: Tex = image(wgsl`fn image(uv: vec2f) -> vec4f { return vec4f(0.11, 0.11, 0.12, 1.0); }`, { id: "sheet-bg" });
    const labels: ReturnType<typeof text>[] = [];
    modes.forEach(([mode, shader], row) => {
      views.forEach((view, col) => {
        const id = `${mode}-${view}`;
        const shot = stage([restyle(model, shader, `${id}-model`)], {
          id, render: "realtime", lighting: "studio", ground: mode === "clay", shadows: mode === "clay",
          camera: camera(view), resolution: 1 / views.length,
        });
        picture = over(picture, inset(shot, { at: [col * tileW, 40 + row * tileH], width: tileW, id: `${id}-tile` }));
      });
      labels.push(text(mode, { at: [12, 40 + row * tileH + 8], size: 20, color: "#e8e6e3", weight: 600 }));
    });
    views.forEach((view, col) => labels.push(text(SHAPE_VIEWS[view].label, { at: [col * tileW + tileW / 2, 10], anchor: "top", size: 18, color: "#a8a5a2" })));
    picture = over(picture, vector(labels, { id: "sheet-labels" }));
    // The silhouette for comparing with a reference: white on transparent, in its own node.
    const sil = options.silhouette ?? "side";
    // (A long lens from far away: nearly the flat outline a side elevation or a photo taken from afar shows.)
    const silhouette = stage([restyle(model, SILHOUETTE, "silhouette-model")], { id: "silhouette", render: "realtime", ground: false, shadows: false, camera: { ...camera(sil), fov: 6, distance: camera(sil).distance * (28 / 6) } });
    // (Kept in the graph, invisible, so `sw shape --reference` can read it.)
    return over(picture, silhouette, { opacity: 0, id: "sheet" });
  });
}
