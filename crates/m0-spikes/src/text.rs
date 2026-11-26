//! Text: Parley shapes and lays out, Vello draws the glyph runs.

use parley::{
    Alignment, AlignmentOptions, FontContext, FontWeight, Layout, LayoutContext, LineHeight,
    PositionedLayoutItem, StyleProperty,
};
use vello::kurbo::Affine;
use vello::peniko::{Color, Fill};
use vello::Scene;

pub struct Fonts {
    pub fcx: FontContext,
    pub lcx: LayoutContext<()>,
}

impl Fonts {
    pub fn new() -> Self {
        Self { fcx: FontContext::new(), lcx: LayoutContext::new() }
    }
}

impl Default for Fonts {
    fn default() -> Self {
        Self::new()
    }
}

/// A laid-out block of text. Layout happens once; drawing is just emitting glyph runs.
pub struct Text {
    layout: Layout<()>,
}

impl Text {
    pub fn new(fonts: &mut Fonts, text: &str, size: f32, weight: f32) -> Self {
        let mut b = fonts.lcx.ranged_builder(&mut fonts.fcx, text, 1.0, true);
        b.push_default(StyleProperty::FontSize(size));
        b.push_default(StyleProperty::FontWeight(FontWeight::new(weight)));
        b.push_default(StyleProperty::LineHeight(LineHeight::FontSizeRelative(1.1)));
        let mut layout: Layout<()> = b.build(text);
        layout.break_all_lines(None);
        layout.align(Alignment::Start, AlignmentOptions::default());
        Self { layout }
    }

    /// Measured (width, height) in pixels.
    pub fn size(&self) -> (f64, f64) {
        (self.layout.width() as f64, self.layout.height() as f64)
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
                    .draw(
                        Fill::NonZero,
                        run.positioned_glyphs().map(|g| vello::Glyph { id: g.id, x: g.x, y: g.y }),
                    );
            }
        }
    }
}
