//! Vector layers: Parley shapes and lays out text, Vello rasterizes on the GPU.

use std::borrow::Cow;

use parley::{
    Alignment, AlignmentOptions, FontContext, FontFamily, FontWeight, Layout, LayoutContext, LineHeight,
    PositionedLayoutItem, StyleProperty,
};
use serde::Serialize;
use vello::kurbo::{Affine, BezPath, Cap, Ellipse, Join, ParamCurve, ParamCurveArclen, Point, Rect, RoundedRect, Shape, Stroke};
use vello::peniko::{Color, Fill};
use vello::Scene;

use crate::diag::Site;
use crate::graph::{Align, Anchor, StrokeStyle, VectorItem, Xform};

pub struct Fonts {
    pub fcx: FontContext,
    pub lcx: LayoutContext<()>,
}

impl Fonts {
    pub fn new() -> Self {
        Self { fcx: FontContext::new(), lcx: LayoutContext::new() }
    }

    /// Every font family name available (system fonts plus loaded files), sorted.
    pub fn families(&mut self) -> Vec<String> {
        let mut names: Vec<String> = self.fcx.collection.family_names().map(str::to_string).collect();
        names.sort_by_key(|n| n.to_lowercase());
        names.dedup();
        names
    }

    pub fn has_family(&mut self, name: &str) -> bool {
        self.fcx.collection.family_by_name(name).is_some()
    }

    /// Register a .ttf/.otf file. Returns the family names it provides.
    pub fn load_file(&mut self, bytes: Vec<u8>) -> Vec<String> {
        let added = self.fcx.collection.register_fonts(vello::peniko::Blob::new(std::sync::Arc::new(bytes)), None);
        let mut names = Vec::new();
        for (id, _) in added {
            if let Some(n) = self.fcx.collection.family_name(id) {
                names.push(n.to_string());
            }
        }
        names
    }
}

impl Fonts {
    /// Register a font file and make its first family what generic names ("sans-serif", the
    /// default for text without a `font`) fall back to. For hosts with no system fonts — a browser.
    pub fn load_fallback(&mut self, bytes: Vec<u8>) -> Vec<String> {
        let added = self.fcx.collection.register_fonts(vello::peniko::Blob::new(std::sync::Arc::new(bytes)), None);
        let ids: Vec<_> = added.iter().map(|(id, _)| *id).collect();
        for generic in [parley::GenericFamily::SansSerif, parley::GenericFamily::Serif, parley::GenericFamily::Monospace, parley::GenericFamily::SystemUi, parley::GenericFamily::UiSansSerif] {
            self.fcx.collection.append_generic_families(generic, ids.iter().copied());
        }
        ids.iter().filter_map(|id| self.fcx.collection.family_name(*id).map(str::to_string)).collect()
    }
}

impl Default for Fonts {
    fn default() -> Self {
        Self::new()
    }
}

pub struct TextStyle<'a> {
    pub size: f64,
    pub weight: f64,
    pub font: Option<&'a str>,
    pub max_width: Option<f64>,
    pub line_height: f64,
    pub letter_spacing: f64,
    pub align: Alignment,
}

/// One word of a laid-out text block, in the block's own pixel space.
#[derive(Debug, Clone, Serialize)]
pub struct WordBox {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub line: usize,
}

/// A laid-out block of text. Layout happens once; drawing just emits glyph runs.
pub struct TextLayout {
    layout: Layout<()>,
}

impl TextLayout {
    pub fn new(fonts: &mut Fonts, text: &str, style: &TextStyle) -> Self {
        let mut b = fonts.lcx.ranged_builder(&mut fonts.fcx, text, 1.0, true);
        b.push_default(StyleProperty::FontSize(style.size as f32));
        b.push_default(StyleProperty::FontWeight(FontWeight::new(style.weight as f32)));
        b.push_default(StyleProperty::LineHeight(LineHeight::FontSizeRelative(style.line_height as f32)));
        if style.letter_spacing != 0.0 {
            b.push_default(StyleProperty::LetterSpacing(style.letter_spacing as f32));
        }
        if let Some(f) = style.font {
            b.push_default(StyleProperty::FontFamily(FontFamily::Source(Cow::Owned(format!("{f}, sans-serif")))));
        }
        let mut layout: Layout<()> = b.build(text);
        layout.break_all_lines(style.max_width.map(|w| w as f32));
        layout.align(style.align, AlignmentOptions::default());
        Self { layout }
    }

    /// Measured (width, height) in pixels.
    pub fn size(&self) -> (f64, f64) {
        (self.layout.width() as f64, self.layout.height() as f64)
    }

    /// Byte ranges of each line of `text` after wrapping, with the line's top and height.
    pub fn lines(&self) -> Vec<(std::ops::Range<usize>, f64, f64)> {
        self.layout
            .lines()
            .map(|l| {
                let m = l.metrics();
                (l.text_range(), m.block_min_coord as f64, m.line_height as f64)
            })
            .collect()
    }

    pub fn draw(&self, scene: &mut Scene, transform: Affine, color: Color) {
        for line in self.layout.lines() {
            for item in line.items() {
                let PositionedLayoutItem::GlyphRun(run) = item else { continue };
                let r = run.run();
                let coords: Vec<i16> = r.normalized_coords().iter().map(|c| c.to_bits()).collect();
                scene
                    .draw_glyphs(r.font())
                    .font_size(r.font_size())
                    .normalized_coords(&coords)
                    .transform(transform)
                    .brush(color)
                    .draw(Fill::NonZero, run.positioned_glyphs().map(|g| vello::Glyph { id: g.id, x: g.x, y: g.y }));
            }
        }
    }
}

/// Wrap `text` and return a box per word, so scripts can animate words individually.
pub fn layout_words(fonts: &mut Fonts, text: &str, style: &TextStyle) -> (Vec<WordBox>, (f64, f64)) {
    let whole = TextLayout::new(fonts, text, style);
    let block = whole.size();
    let unwrapped = TextStyle { max_width: None, align: Alignment::Left, ..*style };
    let space = TextLayout::new(fonts, "a a", &unwrapped).size().0 - TextLayout::new(fonts, "aa", &unwrapped).size().0;
    let mut out = Vec::new();
    for (line_no, (range, top, height)) in whole.lines().into_iter().enumerate() {
        let line = &text[range.start.min(text.len())..range.end.min(text.len())];
        let words: Vec<&str> = line.split_whitespace().collect();
        let widths: Vec<f64> = words.iter().map(|w| TextLayout::new(fonts, w, &unwrapped).size().0).collect();
        let total: f64 = widths.iter().sum::<f64>() + space * words.len().saturating_sub(1) as f64;
        let mut x = match style.align {
            Alignment::Center => (block.0 - total) / 2.0,
            Alignment::Right | Alignment::End => block.0 - total,
            _ => 0.0,
        };
        for (w, width) in words.iter().zip(&widths) {
            out.push(WordBox { text: w.to_string(), x, y: top, width: *width, height, line: line_no });
            x += width + space;
        }
    }
    (out, block)
}

fn align_for(anchor: Anchor, explicit: Option<Align>) -> Alignment {
    match explicit {
        Some(Align::Left) => Alignment::Left,
        Some(Align::Center) => Alignment::Center,
        Some(Align::Right) => Alignment::Right,
        None => match anchor.fractions().0 {
            x if x < 0.25 => Alignment::Left,
            x if x > 0.75 => Alignment::Right,
            _ => Alignment::Center,
        },
    }
}

enum Kind {
    Text(TextLayout),
    Shape { path: BezPath, length: f64 },
    Group(Vec<Prepared>),
}

/// A vector item with its layout work done.
pub struct Prepared {
    kind: Kind,
    /// Top-left of the item's own bounding box, in its own space.
    origin: (f64, f64),
    size: (f64, f64),
}

/// What an item looks like at one moment, for inspection and checks.
#[derive(Debug, Clone, Serialize)]
pub struct ItemState {
    /// Position in the tree, e.g. "titles/2" or "titles/0/1".
    pub path: String,
    pub id: Option<String>,
    pub kind: &'static str,
    pub label: String,
    /// Axis-aligned bounds in video pixels: [x0, y0, x1, y1].
    pub bounds: [f64; 4],
    /// 0–1, including every enclosing group.
    pub opacity: f64,
    /// Text only: the text and its font size in video pixels after scaling.
    pub text: Option<String>,
    pub font_px: Option<f64>,
    /// sRGB color of the fill/text.
    pub color: [f64; 4],
    /// False if the item (or a group around it) opted out of layout checks.
    pub lint: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reading_group: Option<String>,
    pub site: Option<Site>,
}

/// The first `target` pixels of a path, measured along all its subpaths in order.
fn trim_path(path: &BezPath, target: f64) -> BezPath {
    let mut done = 0.0;
    let mut kept = Vec::new();
    for seg in path.segments() {
        let len = seg.arclen(0.05);
        if done + len <= target {
            kept.push(seg);
            done += len;
        } else {
            let t = seg.inv_arclen(target - done, 0.05);
            if t > 0.0 {
                kept.push(seg.subsegment(0.0..t));
            }
            break;
        }
    }
    BezPath::from_path_segments(kept.into_iter())
}

fn path_length(path: &BezPath) -> f64 {
    path.segments().map(|s| s.arclen(0.05)).sum()
}

impl Prepared {
    /// Lay out an item. Returns an error message for unparsable path data.
    pub fn new(fonts: &mut Fonts, item: &VectorItem) -> Result<Self, String> {
        let shape = |path: BezPath, origin: (f64, f64), size: (f64, f64)| {
            let length = path_length(&path);
            Prepared { kind: Kind::Shape { path, length }, origin, size }
        };
        Ok(match item {
            VectorItem::Text { text, size, weight, font, max_width, line_height, letter_spacing, align, xform, .. } => {
                let layout = TextLayout::new(
                    fonts,
                    text,
                    &TextStyle {
                        size: *size,
                        weight: *weight,
                        font: font.as_deref(),
                        max_width: *max_width,
                        line_height: *line_height,
                        letter_spacing: *letter_spacing,
                        align: align_for(xform.anchor, *align),
                    },
                );
                let size = layout.size();
                Prepared { kind: Kind::Text(layout), origin: (0.0, 0.0), size }
            }
            VectorItem::Rect { size, radius, .. } => {
                shape(RoundedRect::new(0.0, 0.0, size[0], size[1], *radius).to_path(0.05), (0.0, 0.0), (size[0], size[1]))
            }
            VectorItem::Ellipse { size, .. } => shape(
                Ellipse::new((size[0] / 2.0, size[1] / 2.0), (size[0] / 2.0, size[1] / 2.0), 0.0).to_path(0.05),
                (0.0, 0.0),
                (size[0], size[1]),
            ),
            VectorItem::Path { d, .. } => {
                let path = BezPath::from_svg(d).map_err(|e| format!("cannot parse path data: {e}"))?;
                let b = path.bounding_box();
                shape(path, (b.x0, b.y0), (b.width(), b.height()))
            }
            VectorItem::Group { items, .. } => {
                let children: Vec<Prepared> = items.iter().map(|it| Prepared::new(fonts, it)).collect::<Result<_, _>>()?;
                let mut b: Option<Rect> = None;
                for (c, it) in children.iter().zip(items) {
                    let r = c.rest_box(it.xform());
                    b = Some(b.map(|x| x.union(r)).unwrap_or(r));
                }
                let b = b.unwrap_or(Rect::ZERO);
                Prepared { kind: Kind::Group(children), origin: (b.x0, b.y0), size: (b.width(), b.height()) }
            }
        })
    }

    pub fn size(&self) -> (f64, f64) {
        self.size
    }

    /// Bounding box of an SVG path's data, for layout in scripts.
    pub fn path_bounds(d: &str) -> Result<[f64; 4], String> {
        let b = BezPath::from_svg(d).map_err(|e| format!("cannot parse path data: {e}"))?.bounding_box();
        Ok([b.x0, b.y0, b.x1, b.y1])
    }

    /// Where the item sits before any animation, in its parent's space.
    fn rest_box(&self, x: &Xform) -> Rect {
        let (fx, fy) = x.anchor.fractions();
        let x0 = x.at[0] - self.size.0 * fx;
        let y0 = x.at[1] - self.size.1 * fy;
        Rect::new(x0, y0, x0 + self.size.0, y0 + self.size.1)
    }

    /// The item's transform at time `t`, in its parent's space.
    pub fn transform(&self, x: &Xform, t: f64) -> Affine {
        let (fx, fy) = x.anchor.fractions();
        let off = x.offset.eval(t);
        Affine::translate((x.at[0] + off[0], x.at[1] + off.get(1).copied().unwrap_or(0.0)))
            * Affine::rotate(x.rotate.scalar(t).to_radians())
            * {
                // One number scales uniformly; [sx, sy] scales each axis (bars growing from a baseline).
                let s = x.scale.eval(t);
                Affine::scale_non_uniform(s[0], s.get(1).copied().unwrap_or(s[0]))
            }
            * Affine::translate((-(self.origin.0 + self.size.0 * fx), -(self.origin.1 + self.size.1 * fy)))
    }

    fn world_bounds(&self, xf: Affine) -> [f64; 4] {
        let (x, y, w, h) = (self.origin.0, self.origin.1, self.size.0, self.size.1);
        let pts = [(x, y), (x + w, y), (x, y + h), (x + w, y + h)].map(|p| xf * Point::new(p.0, p.1));
        let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
        for p in pts {
            x0 = x0.min(p.x);
            y0 = y0.min(p.y);
            x1 = x1.max(p.x);
            y1 = y1.max(p.y);
        }
        [x0, y0, x1, y1]
    }

    /// Draw at time `t`. `parent` maps the parent's space to target pixels.
    pub fn draw(&self, scene: &mut Scene, item: &VectorItem, t: f64, parent: Affine, parent_opacity: f64) {
        let x = item.xform();
        let opacity = parent_opacity * x.opacity.scalar(t).clamp(0.0, 1.0);
        if opacity <= 0.0 {
            return;
        }
        let xf = parent * self.transform(x, t);
        let rgba = |c: &[f64]| Color::new([c[0] as f32, c[1] as f32, c[2] as f32, (c.get(3).copied().unwrap_or(1.0) * opacity) as f32]);
        match (&self.kind, item) {
            (Kind::Text(layout), _) => layout.draw(scene, xf, rgba(&x.color.eval(t))),
            (Kind::Group(children), VectorItem::Group { items, .. }) => {
                for (c, it) in children.iter().zip(items) {
                    c.draw(scene, it, t, xf, opacity);
                }
            }
            (Kind::Shape { path, length }, _) => {
                let (fill, stroke, draw): (bool, Option<&StrokeStyle>, f64) = match item {
                    VectorItem::Rect { fill, stroke, draw, .. }
                    | VectorItem::Ellipse { fill, stroke, draw, .. }
                    | VectorItem::Path { fill, stroke, draw, .. } => (*fill, stroke.as_ref(), draw.scalar(t).clamp(0.0, 1.0)),
                    _ => (true, None, 1.0),
                };
                if fill {
                    scene.fill(Fill::NonZero, xf, rgba(&x.color.eval(t)), None, path);
                }
                if let Some(st) = stroke {
                    let width = st.width.scalar(t);
                    if width > 0.0 && draw > 0.0 {
                        let style = Stroke::new(width).with_caps(Cap::Round).with_join(Join::Round);
                        if draw < 1.0 {
                            scene.stroke(&style, xf, rgba(&st.color.eval(t)), None, &trim_path(path, length * draw));
                        } else {
                            scene.stroke(&style, xf, rgba(&st.color.eval(t)), None, path);
                        }
                    }
                }
            }
            _ => {}
        }
    }

    /// Draw only the text item at `path` (child indices below this item), in opaque white: a
    /// mask of exactly where its glyphs are.
    pub fn draw_text_mask(&self, item: &VectorItem, t: f64, parent: Affine, path: &[usize], scene: &mut Scene) {
        let xf = parent * self.transform(item.xform(), t);
        match (path.split_first(), &self.kind, item) {
            (None, Kind::Text(layout), _) => layout.draw(scene, xf, Color::from_rgb8(255, 255, 255)),
            (Some((k, rest)), Kind::Group(children), VectorItem::Group { items, .. }) => {
                if let (Some(c), Some(it)) = (children.get(*k), items.get(*k)) {
                    c.draw_text_mask(it, t, xf, rest, scene);
                }
            }
            _ => {}
        }
    }

    /// Flatten this item and its descendants into inspectable states at time `t`.
    pub fn states(&self, item: &VectorItem, t: f64, parent: Affine, parent_opacity: f64, path: &str, out: &mut Vec<ItemState>) {
        self.states_inner(item, t, parent, parent_opacity, true, path, out);
    }

    #[allow(clippy::too_many_arguments)]
    fn states_inner(&self, item: &VectorItem, t: f64, parent: Affine, parent_opacity: f64, parent_lint: bool, path: &str, out: &mut Vec<ItemState>) {
        let x = item.xform();
        let lint = parent_lint && x.lint;
        let opacity = parent_opacity * x.opacity.scalar(t).clamp(0.0, 1.0);
        let xf = parent * self.transform(x, t);
        let c = x.color.eval(t);
        let (text, font_px) = match item {
            VectorItem::Text { text, size, .. } => {
                // Effective scale = length of a unit vector under the transform.
                let k = xf.as_coeffs();
                let s = (k[0] * k[0] + k[1] * k[1]).sqrt();
                (Some(text.clone()), Some(size * s))
            }
            _ => (None, None),
        };
        out.push(ItemState {
            path: path.to_string(),
            id: item.id().map(str::to_string),
            kind: item.kind(),
            label: item.label(),
            bounds: self.world_bounds(xf),
            opacity,
            text,
            font_px,
            color: [c[0], c[1], c[2], c.get(3).copied().unwrap_or(1.0)],
            lint,
            reading_group: x.reading_group.clone(),
            site: item.stack().first().cloned(),
        });
        if let (Kind::Group(children), VectorItem::Group { items, .. }) = (&self.kind, item) {
            for (k, (c, it)) in children.iter().zip(items).enumerate() {
                c.states_inner(it, t, xf, opacity, lint, &format!("{path}/{k}"), out);
            }
        }
    }
}
