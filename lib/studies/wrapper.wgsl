
struct StudyFrame { @builtin(position) pos: vec4f }
struct StudyOptions { speed: f32, offset: f32, opening: f32, camera: f32, light: f32 }
fn vertex(instance: u32, index: u32) -> StudyFrame {
    return StudyFrame(vec4f(quad_corner(index), 0., 1.));
}
fn fragment(v: StudyFrame, t: f32, p: StudyOptions) -> vec4f {
    let seconds = t * p.speed + p.offset;
    let dt = max(sw.dt, 0.000001);
    let timing = vec4f(seconds, floor(seconds / dt + 0.0001), dt, p.opening);
    let px = vec2f(v.pos.x, sw.physical.y - v.pos.y);
    let col = studyRun(px, sw.physical, timing, vec2f(p.camera, p.light));
    return vec4f(srgb_to_linear(clamp(col.rgb, vec3f(0.), vec3f(1.))), col.a);
}
