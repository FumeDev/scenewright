// Surface shaders for the announcer (Gus, an old toad) and his booth. Each returns a complete
// kernel. Patterns are in the object's own space (pt.local), in meters; `facing` (degrees) turns
// bump gradients from that space into the world, where normals live.
import { rgb, type ColorInput, type Kernel } from "scenewright/std";

const kernel = (code: string): Kernel => ({ code });
export const v3 = (c: ColorInput) => {
  const [r, g, b] = rgb(c);
  return `vec3f(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
};
const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : `${x}`);

export const LIB = (facing: number) => /* wgsl */ `
fn m_hash(p: vec3f) -> f32 {
    let q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
    let r = q + dot(q, q.yxz + 33.33);
    return fract((r.x + r.y) * r.z);
}
fn m_noise(p: vec3f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(m_hash(i), m_hash(i + vec3f(1.0, 0.0, 0.0)), u.x),
                   mix(m_hash(i + vec3f(0.0, 1.0, 0.0)), m_hash(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y),
               mix(mix(m_hash(i + vec3f(0.0, 0.0, 1.0)), m_hash(i + vec3f(1.0, 0.0, 1.0)), u.x),
                   mix(m_hash(i + vec3f(0.0, 1.0, 1.0)), m_hash(i + vec3f(1.0, 1.0, 1.0)), u.x), u.y), u.z);
}
fn m_fbm(p: vec3f, octaves: i32) -> f32 {
    var sum = 0.0;
    var amp = 0.5;
    var q = p;
    for (var k = 0; k < octaves; k++) {
        sum += amp * m_noise(q);
        q = q * 2.03 + vec3f(1.7, 9.2, 3.1);
        amp *= 0.5;
    }
    return sum;
}
/// A gradient in the object's space, turned into the world (the object faces ${facing} degrees).
fn m_world(g: vec3f) -> vec3f {
    let a = radians(${f(facing)});
    return vec3f(g.x * cos(a) + g.z * sin(a), g.y, -g.x * sin(a) + g.z * cos(a));
}
fn m_bump(n: vec3f, g: vec3f, strength: f32) -> vec3f {
    let gw = m_world(g);
    let along = gw - n * dot(gw, n);
    return normalize(n - along * strength);
}
/// Light that soaks into skin and comes back out tinted: brighter, warmer and more saturated
/// toward the silhouette, where the surface is thin to the eye.
fn m_soft(c: vec3f, n: vec3f, view: vec3f, warm: vec3f, amount: f32) -> vec3f {
    let g = pow(1.0 - clamp(abs(dot(n, view)), 0.0, 1.0), 2.5);
    return mix(c, c * warm, g * amount);
}
`;

/** Height of the toad's skin: warts of two sizes on fine wrinkles. */
const SKIN = /* wgsl */ `
fn skin_h(p: vec3f) -> f32 {
    let w1 = smoothstep(0.60, 0.86, m_noise(p * 52.0));
    let w2 = smoothstep(0.64, 0.92, m_noise(p * 115.0 + vec3f(7.1, 2.3, 5.5)));
    let wr = m_noise(p * vec3f(90.0, 420.0, 90.0));
    return w1 * 0.0024 + w2 * 0.0009 + wr * 0.00018;
}
fn skin(pt: SurfacePoint, base: Surface, p: vec3f, belly: f32) -> Surface {
    var s = base;
    let e = 0.0007;
    let h = skin_h(p);
    let g = vec3f(skin_h(p + vec3f(e, 0.0, 0.0)) - h, skin_h(p + vec3f(0.0, e, 0.0)) - h, skin_h(p + vec3f(0.0, 0.0, e)) - h) / e;
    s.normal = m_bump(pt.normal, g, 0.9);
    let mott = m_fbm(p * 16.0, 4);
    let blotch = smoothstep(0.48, 0.66, m_fbm(p * 7.0 + vec3f(3.0, 1.0, 8.0), 3));
    var back = mix(vec3f(0.135, 0.130, 0.040), vec3f(0.085, 0.090, 0.030), mott);
    back = mix(back, vec3f(0.060, 0.062, 0.024), blotch * 0.55);
    let under = mix(vec3f(0.42, 0.36, 0.20), vec3f(0.33, 0.28, 0.15), mott);
    var c = mix(back, under, belly);
    // Wart tips: paler and a little yellow; the creases between them darker.
    let wart = smoothstep(0.0006, 0.0024, h);
    c = mix(c, c * vec3f(1.4, 1.3, 1.05) + vec3f(0.01, 0.008, 0.0), wart * 0.4);
    c *= 0.82 + 0.18 * smoothstep(0.0, 0.0006, h);
    s.color = m_soft(c, s.normal, pt.view, vec3f(1.35, 1.12, 0.55), 0.75);
    // Moist, with drier patches.
    s.roughness = mix(0.30, 0.52, m_noise(p * 24.0 + vec3f(4.0)));
    s.metallic = 0.0;
    return s;
}
`;

/** The head: patterns follow the skin (from the uv of the rest shape), so they do not swim when the jaw moves. */
export function headSkin(facing: number, shape: { c: number[]; r: number[]; mouth: number }): Kernel {
  const [cx, cy, cz] = shape.c, [rx, ry, rz] = shape.r;
  return kernel(`${LIB(facing)}${SKIN}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    let ph = pt.uv.x * 3.14159265;
    let th = radians(${f(shape.mouth)}) + pt.uv.y * 6.2831853;
    let d = vec3f(-cos(ph), -sin(th) * sin(ph), cos(th) * sin(ph));
    let p = vec3f(${f(cx)}, ${f(cy)}, ${f(cz)}) + d * vec3f(${f(rx)}, ${f(ry)}, ${f(rz)});
    // Pale throat and lower jaw, olive above.
    let belly = smoothstep(0.05, -0.45, d.y) * smoothstep(-0.6, 0.2, d.z + 0.3);
    var s = skin(pt, base, p, belly);
    // The lips: a darker rim along the slit, wet and pink on its inside edge.
    let toLip = min(pt.uv.y, 1.0 - pt.uv.y) * 6.2831853 * ${f(ry)};      // meters (about) from the slit
    let corner = smoothstep(0.0, 0.12, sin(ph));
    let rim = (1.0 - smoothstep(0.004, 0.014, toLip)) * corner;
    let inner = 1.0 - smoothstep(0.0, 0.0035, toLip);
    s.color = mix(s.color, vec3f(0.060, 0.040, 0.022), rim * 0.85);
    s.color = mix(s.color, vec3f(0.30, 0.085, 0.075), inner);
    s.roughness = mix(s.roughness, 0.22, max(rim, inner));
    return s;
}`);
}

/** Skin on the other pieces (lids, brows, hands): pattern in the piece's own space. */
export function bodySkin(facing: number, options: { belly?: number; tone?: number } = {}): Kernel {
  return kernel(`${LIB(facing)}${SKIN}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = skin(pt, base, pt.local, ${f(options.belly ?? 0)});
    s.color *= ${f(options.tone ?? 1)};
    return s;
}`);
}

/** Fleshy brow ridges: darker, finely creased skin. */
export function browSkin(facing: number): Kernel {
  return kernel(`${LIB(facing)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let e = 0.0005;
    let h0 = m_noise(p * vec3f(160.0, 700.0, 160.0));
    let g = vec3f(m_noise((p + vec3f(e, 0.0, 0.0)) * vec3f(160.0, 700.0, 160.0)) - h0, m_noise((p + vec3f(0.0, e, 0.0)) * vec3f(160.0, 700.0, 160.0)) - h0, 0.0) / e;
    s.normal = m_bump(pt.normal, g * 0.0004, 1.0);
    let c = mix(vec3f(0.060, 0.055, 0.022), vec3f(0.095, 0.085, 0.032), m_fbm(p * 60.0, 3));
    s.color = m_soft(c, s.normal, pt.view, vec3f(1.4, 1.1, 0.5), 0.7);
    s.roughness = 0.45;
    return s;
}`);
}

/** A toad's eye: gold iris with black veining, a horizontal pupil, wet. Front is +Z. */
export function eyeShader(): Kernel {
  return kernel(`${LIB(0)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let q = normalize(pt.local);
    let r = length(q.xy);                       // 0 at the middle of the iris
    let a = atan2(q.y, q.x);
    let front = step(0.0, q.z);
    // Iris: copper at the rim to gold toward the pupil, radial fibers, dark net of veins.
    let fib = m_noise(vec3f(cos(a) * 26.0, sin(a) * 26.0, r * 9.0));
    let net = smoothstep(0.56, 0.64, m_fbm(q * 14.0 + vec3f(2.0, 0.0, 0.0), 4));
    var c = mix(vec3f(0.80, 0.50, 0.10), vec3f(0.38, 0.16, 0.035), smoothstep(0.25, 0.85, r));
    c *= 0.75 + 0.5 * fib;
    c = mix(c, vec3f(0.03, 0.015, 0.005), net * 0.55);
    // A ring of brighter flecks around the pupil.
    c += vec3f(0.35, 0.22, 0.05) * smoothstep(0.62, 0.9, m_noise(q * 70.0)) * (1.0 - smoothstep(0.2, 0.45, r));
    // Dark limbus at the edge of the iris.
    c = mix(c, vec3f(0.03, 0.02, 0.01), smoothstep(0.72, 0.92, r));
    // Pupil: a horizontal oval with soft edges.
    let pup = (q.x / 0.30) * (q.x / 0.30) + (q.y / 0.105) * (q.y / 0.105) - 0.25 * abs(q.x / 0.30);
    c = mix(vec3f(0.003, 0.003, 0.004), c, smoothstep(0.85, 1.05, pup));
    s.color = mix(vec3f(0.03, 0.025, 0.015), c, front);
    s.roughness = 0.025;
    s.metallic = 0.0;
    return s;
}`);
}

/** The inside of the mouth: dark, wet, red toward the throat. */
export function mouthShader(): Kernel {
  return kernel(`${LIB(0)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let deep = smoothstep(0.18, -0.02, pt.local.z);
    s.color = mix(vec3f(0.07, 0.014, 0.012), vec3f(0.012, 0.002, 0.002), deep) * (0.85 + 0.3 * m_noise(pt.local * 140.0));
    s.roughness = 0.28;
    return s;
}`);
}

/** Tweed: a charcoal-blue herringbone with flecks; `sheen` makes it read as cloth at grazing angles. */
export function tweed(facing: number, color: ColorInput = "#2c3446"): Kernel {
  return kernel(`${LIB(facing)}
fn tw_h(p: vec3f) -> f32 {
    let col = floor((p.x + p.z * 0.4) / 0.009);
    let dir = select(-1.0, 1.0, (i32(col) & 1) == 0);
    let st = fract((p.y + dir * (p.x + p.z * 0.4)) / 0.0032);
    return abs(st - 0.5);
}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let h = tw_h(p);
    let e = 0.0004;
    let g = vec3f(tw_h(p + vec3f(e, 0.0, 0.0)) - h, tw_h(p + vec3f(0.0, e, 0.0)) - h, tw_h(p + vec3f(0.0, 0.0, e)) - h) / e;
    s.normal = m_bump(pt.normal, g * 0.00025, 1.0);
    let fleck = smoothstep(0.82, 0.95, m_noise(p * vec3f(900.0, 260.0, 900.0)));
    var c = ${v3(color)} * (0.78 + 0.45 * h + 0.25 * (m_noise(p * 300.0) - 0.5));
    c = mix(c, vec3f(0.14, 0.12, 0.10), fleck * 0.25);
    c = mix(c, c * 0.7, smoothstep(0.45, 0.75, m_fbm(p * 30.0, 2)) * 0.4);
    let g2 = pow(1.0 - clamp(abs(dot(s.normal, pt.view)), 0.0, 1.0), 3.0);
    s.color = c + vec3f(0.06, 0.065, 0.075) * g2;
    s.roughness = 0.9;
    s.metallic = 0.0;
    return s;
}`);
}

/** Cotton shirt: off-white, a faint weave. */
export function cotton(facing: number, color: ColorInput = "#d8d1c1"): Kernel {
  return kernel(`${LIB(facing)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let w = sin(p.x * 3800.0) * sin(p.y * 3800.0);
    s.color = ${v3(color)} * (0.94 + 0.04 * w + 0.06 * m_noise(p * 80.0));
    s.roughness = 0.8;
    return s;
}`);
}

/** Silk with small dots (the bow tie). */
export function dottedSilk(facing: number, color: ColorInput, dot: ColorInput): Kernel {
  return kernel(`${LIB(facing)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local / 0.0075;
    let cell = fract(p) - vec3f(0.5);
    let d = length(cell.xy);
    s.color = mix(${v3(dot)}, ${v3(color)}, smoothstep(0.17, 0.24, d));
    s.roughness = 0.32;
    return s;
}`);
}

/** Leatherette (ear cups): black, fine grain, satin. */
export function leatherette(facing: number): Kernel {
  return kernel(`${LIB(facing)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let h0 = m_noise(p * 900.0);
    let e = 0.0002;
    let g = vec3f(m_noise((p + vec3f(e, 0.0, 0.0)) * 900.0) - h0, m_noise((p + vec3f(0.0, e, 0.0)) * 900.0) - h0, m_noise((p + vec3f(0.0, 0.0, e)) * 900.0) - h0) / e;
    s.normal = m_bump(pt.normal, g * 0.00006, 1.0);
    s.color = vec3f(0.018, 0.018, 0.02) * (0.9 + 0.2 * h0);
    s.roughness = 0.42;
    return s;
}`);
}

/** Foam windscreen: very rough, open-cell. */
export function foam(facing: number): Kernel {
  return kernel(`${LIB(facing)}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let p = pt.local;
    let h0 = m_noise(p * 1500.0);
    let e = 0.00015;
    let g = vec3f(m_noise((p + vec3f(e, 0.0, 0.0)) * 1500.0) - h0, m_noise((p + vec3f(0.0, e, 0.0)) * 1500.0) - h0, m_noise((p + vec3f(0.0, 0.0, e)) * 1500.0) - h0) / e;
    s.normal = m_bump(pt.normal, g * 0.00008, 1.0);
    s.color = vec3f(0.035, 0.035, 0.038) * (0.6 + 0.8 * h0);
    s.roughness = 0.95;
    return s;
}`);
}
