/** Shared filtered material page sampling for ray and raster paths. */
export const PAGE_WGSL=`// Virtual material pages. The descriptor table is stored in unfiltered
// half-float texels. Integers over 1024 use two words to retain every bit.
fn sw_directory(i: u32) -> vec4u {
//IMAGES    let width = textureDimensions(SURFACE_IMAGES).x;
//IMAGES    if (true) { return vec4u(textureLoad(SURFACE_IMAGES, vec2i(vec2u(i % width, i / width)), 0)); }
    return vec4u(0);
}
fn sw_page_word(p: vec2u) -> u32 { return p.x + p.y * 1024u; }
fn sw_page_filter(table: u32, size: vec2u, uv: vec2f) -> vec4f {
    let p = uv * vec2f(size);
    let block = min(vec2u(p), size - 1u) / 126u;
    let page = table + block.y * ((size.x + 125u) / 126u) + block.x;
    let address = vec2f(sw_directory(page).xy * 8u + 1u) + p - vec2f(block * 126u);
//IMAGES    if (true) { return textureSampleLevel(SURFACE_IMAGES, linear_sampler, address / vec2f(textureDimensions(SURFACE_IMAGES)), 0.0); }
    return vec4f(1.0);
}
// Resolve an exact UV boundary to an existing adjacent tile. Samples
// shifted for a texture derivative stay in the central hit's tile.
fn sw_udim_lookup(rect: vec4f, cell: vec2i) -> u32 {
    if (cell.x < 0 || cell.x >= 10 || cell.y < 0 || cell.y >= 100) { return 0xffffffffu; }
    let tile = u32(1001 + cell.x + cell.y * 10);
    var first = u32(rect.x);
    var end = first + u32(rect.y);
    for (var i=0; i<10 && first<end; i++) {
        let middle = (first + end) >> 1u;
        if (sw_directory(middle*18u + 1u).w < tile) { first=middle+1u; } else { end=middle; }
    }
    if (first >= u32(rect.x + rect.y) || sw_directory(first*18u + 1u).w != tile) { return 0xffffffffu; }
    return first;
}
fn sw_mip_anchor(rect: vec4f, uv: vec2f, dx: vec2f, dy: vec2f, levels: f32, anchor: vec2f) -> vec4f {
    var first = u32(rect.x);
    let tiled = rect.z != 0.;
    var cell = floor(anchor);
    if (tiled) {
        first = sw_udim_lookup(rect, vec2i(cell));
        if (first == 0xffffffffu && any(anchor == cell)) {
            let low = ceil(anchor) - 1.;
            let high = cell;
            for (var i=1u; i<4u; i++) {
                cell = select(high, low, (vec2u(i) & vec2u(2,1)) != vec2u(0));
                first = sw_udim_lookup(rect, vec2i(cell));
                if (first != 0xffffffffu) { break; }
            }
        }
        if (first == 0xffffffffu) { return vec4f(1.,0.,1.,1.); }
    }
    let record = first * 18u;
    let shape = sw_directory(record);
    let dims = vec2u(sw_page_word(shape.xy), sw_page_word(shape.zw));
    let extent = vec2f(dims);
    let x = dx * extent;
    let y = dy * extent;
    // Principal axes of the UV footprint in texels, from the eigenvalues of J J^T.
    let a = x.x*x.x + y.x*y.x;
    let b = x.x*x.y + y.x*y.y;
    let c = x.y*x.y + y.y*y.y;
    let disc = length(vec2f(a - c, 2.*b));
    let major = sqrt(max(0., 0.5*(a + c + disc)));
    let minor = sqrt(max(0., 0.5*(a + c - disc)));
    // Limit grazing-angle cost to eight trilinear samples. Widen the minor
    // axis too when capped so the taps never leave gaps in the footprint.
    let width = max(1., max(minor, major * 0.125));
    let taps = i32(clamp(ceil(major / width), 1., 8.));
    let limit = min(levels, f32(sw_directory(record+1u).z));
    let lod = min(limit, log2(width));
    let fine = sw_page_word(sw_directory(record + 1u + u32(floor(lod))).xy);
    let coarse = sw_page_word(sw_directory(record + 1u + u32(ceil(lod))).xy);
    let size0 = max(vec2u(1), dims >> vec2u(u32(floor(lod))));
    let size1 = max(vec2u(1), dims >> vec2u(u32(ceil(lod))));
    var span = vec2f(0.);
    if (taps > 1) {
        let angle = 0.5 * atan2(2.*b, a - c);
        span = vec2f(cos(angle), sin(angle)) * major / extent;
    }
    var sum = vec4f(0.);
    for (var i = 0; i < taps; i++) {
        let q = uv + span * ((f32(i) + 0.5) / f32(taps) - 0.5);
        let local = clamp(q - cell, vec2f(0.), vec2f(1.));
        let coord = select(fract(q), vec2f(local.x, 1.-local.y), tiled);
        var sample_rgb = sw_page_filter(fine, size0, coord);
        if (fract(lod) > 0.001) {
            sample_rgb = mix(sample_rgb, sw_page_filter(coarse, size1, coord), fract(lod));
        }
        sum += sample_rgb;
    }
    return sum / f32(taps);
}
fn sw_mip_image(rect: vec4f, uv: vec2f, dx: vec2f, dy: vec2f, levels: f32) -> vec4f {
    return sw_mip_anchor(rect, uv, dx, dy, levels, uv);
}
`;
