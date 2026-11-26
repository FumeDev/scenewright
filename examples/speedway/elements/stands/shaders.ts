// Surface shaders for the grandstand: concrete, standing-seam roof metal, invented sponsor
// banners and flags, and the tinted glass of the suites. Every shader is a complete kernel.
import { wgsl } from "scenewright/std";

/** Concrete: tinted, stained, with painted aisle noses. uv.x says what the face is (0 tread, 1 aisle tread, 2 riser, 4 wall face, 5 rear), uv.y the distance across a tread / along a wall. */
export const concrete = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let w = pt.world;
    let n1 = noise2(w.xz * 0.23 + vec2f(w.y * 0.7, 0.0));
    let n2 = noise2(w.xz * 1.9 + vec2f(w.y * 3.1, 7.0));
    let n3 = noise2(vec2f(w.x + w.z, w.y * 2.2) * 0.8);
    var c = vec3f(0.30, 0.29, 0.27) * (0.80 + 0.28 * n1 + 0.16 * (n2 - 0.5));
    let tread = pt.normal.y > 0.5;
    let kind = pt.uv.x;
    if (tread) { c = c * 1.12; }
    // rain streaks down vertical faces
    if (!tread) { c = c * (0.86 + 0.24 * n3); }
    if (kind > 0.5 && kind < 1.5) {
        // aisle tread: lighter, with a pale-yellow nose line at the front edge
        c = c * 1.15;
        c = mix(c, vec3f(0.62, 0.50, 0.12), smoothstep(0.07, 0.04, pt.uv.y));
    }
    if (kind > 1.5 && kind < 2.5) { c = c * 0.9; }
    if (kind > 3.5) {
        // wall faces: board-formed joints every 3 m along, 1.4 m up
        let jv = abs(fract(pt.uv.y / 3.0 + 0.5) - 0.5) * 3.0;
        let jh = abs(fract(w.y / 1.4) - 0.5) * 1.4;
        c = c * (1.0 - 0.28 * smoothstep(0.04, 0.0, jv) - 0.2 * smoothstep(0.03, 0.0, jh));
        c = c * (0.94 + 0.12 * n1);
    }
    // dirt where rows meet the riser
    if (tread) { c = c * (0.9 + 0.1 * smoothstep(0.0, 0.25, pt.uv.y)); }
    s.color = c;
    s.roughness = 0.9;
    s.metallic = 0.0;
    return s;
}`;

/** Roof deck: pale painted standing-seam sheet. uv = (s, a). */
export const roofMetal = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let seam = smoothstep(0.035, 0.0, abs(fract(pt.uv.x / 0.75 + 0.5) - 0.5) * 0.75);
    let n = noise2(pt.world.xz * 0.5);
    var c = vec3f(0.55, 0.57, 0.59) * (0.9 + 0.12 * n);
    c = c * (1.0 - 0.3 * seam);
    s.color = c;
    s.roughness = 0.42;
    s.metallic = 0.5;
    return s;
}`;

/** Dark tinted glass that reflects the sky, with a warm lit interior near the ceiling. uv = (s, y). */
export const suiteGlass = wgsl`
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let fres = pow(1.0 - clamp(dot(normalize(pt.normal), normalize(pt.view)), 0.0, 1.0), 3.0);
    let bandY = fract(pt.world.y / 3.0);
    // interior: ceiling light and furniture silhouettes
    let cell = floor(pt.uv.x / 1.2);
    let seatH = hash21(vec2f(cell, 3.0));
    var interior = vec3f(0.012, 0.016, 0.022);
    interior = interior + vec3f(0.5, 0.36, 0.2) * smoothstep(0.55, 0.95, bandY) * 0.18;
    interior = interior * (0.7 + 0.6 * seatH);
    s.color = mix(interior, vec3f(0.07, 0.13, 0.2), 0.35 + 0.5 * fres);
    s.roughness = 0.04;
    s.metallic = 0.0;
    s.emissive = vec3f(0.5, 0.36, 0.2) * smoothstep(0.62, 0.97, bandY) * 0.3 * (0.6 + 0.8 * seatH);
    return s;
}`;

/** Invented sponsor art, shared by banners and flags: eight brands as colour fields, emblems and pseudo-lettering. uv = (id + u, v), u across, v up; \`asp\` is width / height. */
export const brandArt = (asp: number) => wgsl`
fn srgb3(c: vec3f) -> vec3f { return pow(c, vec3f(2.2)); }
fn bg_of(id: i32) -> vec3f {
    if (id == 0) { return srgb3(vec3f(0.78, 0.10, 0.09)); }
    if (id == 1) { return srgb3(vec3f(0.10, 0.25, 0.62)); }
    if (id == 2) { return srgb3(vec3f(0.07, 0.07, 0.08)); }
    if (id == 3) { return srgb3(vec3f(0.93, 0.93, 0.90)); }
    if (id == 4) { return srgb3(vec3f(0.08, 0.44, 0.27)); }
    if (id == 5) { return srgb3(vec3f(0.40, 0.14, 0.58)); }
    if (id == 6) { return srgb3(vec3f(0.96, 0.78, 0.10)); }
    return srgb3(vec3f(0.10, 0.60, 0.72));
}
fn fg_of(id: i32) -> vec3f {
    if (id == 0) { return srgb3(vec3f(0.97, 0.95, 0.90)); }
    if (id == 1) { return srgb3(vec3f(0.98, 0.84, 0.18)); }
    if (id == 2) { return srgb3(vec3f(0.96, 0.62, 0.12)); }
    if (id == 3) { return srgb3(vec3f(0.06, 0.40, 0.45)); }
    if (id == 4) { return srgb3(vec3f(0.96, 0.96, 0.92)); }
    if (id == 5) { return srgb3(vec3f(0.97, 0.97, 0.97)); }
    if (id == 6) { return srgb3(vec3f(0.09, 0.09, 0.10)); }
    return srgb3(vec3f(0.07, 0.14, 0.32));
}
fn ac_of(id: i32) -> vec3f {
    if (id == 0) { return srgb3(vec3f(0.98, 0.80, 0.20)); }
    if (id == 1) { return srgb3(vec3f(0.96, 0.96, 0.96)); }
    if (id == 2) { return srgb3(vec3f(0.92, 0.92, 0.90)); }
    if (id == 3) { return srgb3(vec3f(0.85, 0.25, 0.20)); }
    if (id == 4) { return srgb3(vec3f(0.98, 0.78, 0.12)); }
    if (id == 5) { return srgb3(vec3f(0.98, 0.58, 0.72)); }
    if (id == 6) { return srgb3(vec3f(0.80, 0.14, 0.12)); }
    return srgb3(vec3f(0.97, 0.97, 0.97));
}
fn glyph(cell: vec2f, seed: f32) -> f32 {
    // a 3 x 5 pseudo-letter: random strokes, always a spine on a random side
    let gx = floor(cell.x * 3.0);
    let gy = floor(cell.y * 5.0);
    var on = step(0.46, hash21(vec2f(gx + seed * 3.0, gy + seed * 7.0)));
    if (gy == 0.0 || gy == 4.0) { on = max(on, step(0.5, hash21(vec2f(seed, gx + 11.0)))); }
    let inx = smoothstep(0.0, 0.12, fract(cell.x * 3.0)) * smoothstep(1.0, 0.88, fract(cell.x * 3.0));
    let iny = smoothstep(0.0, 0.12, fract(cell.y * 5.0)) * smoothstep(1.0, 0.88, fract(cell.y * 5.0));
    return on * inx * iny;
}
fn surface(pt: SurfacePoint, base: Surface) -> Surface {
    var s = base;
    let id = i32(floor(pt.uv.x));
    let u = fract(pt.uv.x);
    let v = pt.uv.y;
    let b = id % 8;
    let asp = ${asp.toFixed(3)};
    let q = vec2f(u * asp, v);
    var col = bg_of(b);
    let fg = fg_of(b);
    let ac = ac_of(b);
    // brand-specific field
    if (b == 0) { col = mix(col, ac, step(v, 0.13)); col = mix(col, fg, step(0.87, v) * 0.0); }
    if (b == 1) { let d = q.x * 0.5 - q.y * 1.0 + 0.2; col = mix(col, ac, step(abs(fract(d) - 0.5), 0.1)); }
    if (b == 2) { col = mix(col, ac, step(q.y, 0.1) + step(0.9, q.y)); }
    if (b == 3) { col = mix(col, fg, step(0.38, v) * step(v, 0.46)); col = mix(col, ac, step(v, 0.1)); }
    if (b == 4) { col = mix(col, ac, step(0.5, abs(fract(q.x * 1.4 + q.y * 1.4) - 0.5) * 2.0) * step(0.85, v)); col = mix(col, ac, step(v, 0.08)); }
    if (b == 5) { col = mix(col, vec3f(0.18, 0.04, 0.33), smoothstep(0.0, 1.0, q.x / max(asp, 1.0))); }
    if (b == 6) { let ck = step(0.5, fract(q.x * 3.0)) + step(0.5, fract(q.y * 5.0)); col = mix(col, fg, step(abs(ck - 1.0), 0.1) * step(v, 0.2)); }
    if (b == 7) { col = mix(col, fg, step(v, 0.14)); }
    // emblem: a ring, a bar or a triangle depending on the brand
    let ec = vec2f(select(asp * 0.5, 0.62, asp > 2.4), 0.5);
    let er = select(0.28, 0.33, asp > 2.4);
    let p = q - ec;
    let dd = length(p);
    var em = 0.0;
    if (b == 0 || b == 5 || b == 3) { em = smoothstep(er, er - 0.02, dd) * smoothstep(er * 0.58, er * 0.62, dd); }
    if (b == 1 || b == 4) { em = step(abs(p.x) * 0.9 + abs(p.y), er) * step(abs(p.x), er * 0.8) * step(0.0, p.y + er * 0.9) * (1.0 - step(er * 0.42, abs(p.x) * 1.2 + p.y * 0.0) * step(p.y, -er * 0.1)); }
    if (b == 2 || b == 6) { em = step(abs(p.x), er * 1.1) * step(abs(p.y), er) * step(p.y, er * 1.1 - abs(p.x) * 1.4); }
    if (b == 7) { em = smoothstep(er, er - 0.02, dd) * step(p.x, p.y * 0.4); }
    col = mix(col, select(fg, ac, b % 2 == 0), clamp(em, 0.0, 1.0));
    if (b == 0 || b == 5 || b == 3) { col = mix(col, ac, smoothstep(er * 0.3, er * 0.26, dd)); }
    // lettering on wide boards
    if (asp > 2.4) {
        let x0 = 1.35;
        let cw = 0.31;
        let cx = (q.x - x0) / cw;
        let ci = floor(cx);
        let nch = 4.0 + floor(hash21(vec2f(f32(b), 9.0)) * 4.0);
        if (cx > 0.0 && ci < nch && v > 0.3 && v < 0.72) {
            let cell = vec2f(fract(cx) / 0.78, (v - 0.3) / 0.42);
            if (cell.x < 1.0) { col = mix(col, select(fg, ac, b == 3 || b == 6), glyph(cell, ci + f32(b) * 13.0)); }
        }
    }
    s.color = col * (0.94 + 0.06 * noise2(pt.world.xz * 8.0));
    s.roughness = 0.65;
    s.metallic = 0.0;
    return s;
}`;
