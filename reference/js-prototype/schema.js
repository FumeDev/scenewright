// The document schema: every node type, every property, its kind, default and one-line doc.
// This table is the single source of truth for validation, defaults, the `schema` CLI reference,
// and (later) an editor's property inspector.
//
// Prop descriptor: { kind, anim?, def?, req?, doc, values? }
//   kind: num | str | bool | color | paint | len | time | vec2 | vec3 | numOrVec2 | numOrVec3 | enum | any
//   anim: true if the prop can appear in `animate`

const p = (kind, doc, o = {}) => ({ kind, doc, ...o });
const a = (kind, doc, o = {}) => ({ kind, doc, anim: true, ...o });

export const ANCHORS = [
  'center', 'top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right',
];

export const SIZE_PRESETS = {
  '1080p': [1920, 1080], landscape: [1920, 1080], '16:9': [1920, 1080], hd: [1920, 1080],
  '720p': [1280, 720],
  '4k': [3840, 2160],
  portrait: [1080, 1920], vertical: [1080, 1920], '9:16': [1080, 1920],
  square: [1080, 1080], '1:1': [1080, 1080],
  '4:5': [1080, 1350],
};

const timing = {
  start: p('time', 'When the node appears. Seconds from its parent\'s start, or an expression: "title.end", "title.start+0.5", "prev.end+0.2". Default 0.'),
  end: p('time', 'When the node disappears. Seconds from parent start, or an expression ("end-1" = 1s before parent ends). Default: parent end.'),
  duration: p('num', 'Alternative to `end`: how long the node stays, in seconds.'),
  enter: p('fx', 'Entrance animation preset: "fade", "fade-up", "pop", "slide-from-left", "blur", "wipe-from-left", "typewriter", "draw"… or {preset, duration, delay, ease, by, stagger, distance}.'),
  exit: p('fx', 'Exit animation preset (same names; plays at the end of the node\'s life): "fade", "fade-up", "slide-to-right", "pop"…'),
  animate: p('animate', 'Keyframe tracks: { prop: [[t, value, ease?], …] } or { prop: {from, to, start, duration, ease, loop} } or { prop: {fn:"sine", amp, period} }. t is seconds from this node\'s start.'),
};

const meta = {
  id: p('str', 'Unique name. Used by place/start references and in every inspect/check report. Always set ids on nodes you care about.'),
  type: p('str', 'Node type.', { req: true }),
  note: p('any', 'Free-form comment. Ignored by the renderer.'),
};

const common2d = {
  ...meta,
  ...timing,
  place: p('place2d', 'Where the node sits. "center" | "top-left" | … | "fill" | {at, margin, offset} | {below|above|leftOf|rightOf: id, gap, align} | {inside: id, at, margin} | {x, y, anchor}. Default "center".'),
  width: a('len', 'Width in px or "50%" of parent. Text: wrap width.'),
  height: a('len', 'Height in px or "50%" of parent.'),
  x: a('num', 'Horizontal OFFSET in px from the placed position (+ = right). Animate this for motion.', { def: 0 }),
  y: a('num', 'Vertical OFFSET in px from the placed position (+ = down). Animate this for motion.', { def: 0 }),
  scale: a('numOrVec2', 'Scale factor (1 = normal) or [sx, sy]. Scales around `origin`.', { def: 1 }),
  rotate: a('num', 'Rotation in degrees, clockwise, around `origin`.', { def: 0 }),
  opacity: a('num', 'Opacity 0–1.', { def: 1 }),
  blur: a('num', 'Gaussian blur radius in px.', { def: 0 }),
  origin: p('enum', 'Pivot for scale/rotate.', { values: ANCHORS, def: 'center' }),
  z: p('num', 'Stacking order override. Default: later siblings draw on top.'),
  shadow: p('shadow', 'Drop shadow: true | "soft" | "hard" | "glow" | {x, y, blur, color}.'),
  blend: p('enum', 'Blend mode.', { values: ['normal', 'multiply', 'screen', 'overlay', 'lighten', 'darken', 'add', 'difference', 'soft-light', 'hard-light', 'color-dodge'] }),
};

const boxStyle = {
  fill: a('paint', 'Fill: color, or gradient {colors:[…], angle} / {colors:[…], type:"radial"}, or a CSS gradient string.'),
  stroke: a('color', 'Outline color.'),
  strokeWidth: a('num', 'Outline width in px.', { def: 0 }),
  radius: a('num', 'Corner radius in px.', { def: 0 }),
};

const container = {
  children: p('children', 'Child nodes. Their place/start are relative to this container.'),
  padding: p('numOrVec2', 'Inner padding in px (number or [horizontal, vertical]).', { def: 0 }),
  stagger: p('num', 'Delay each child\'s start by index × this many seconds (children without explicit `start`).'),
  ...boxStyle,
};

const videoProps = {
  trim: p('vec2', 'Portion of the source to play: [inSeconds, outSeconds]. Default: whole clip.'),
  speed: p('num', 'Playback rate (2 = double speed, 0.5 = slow motion).', { def: 1 }),
  volume: p('num', 'Audio volume 0–1 (can exceed 1).', { def: 1 }),
  muted: p('bool', 'Drop this clip\'s audio.', { def: false }),
  loop: p('bool', 'Loop the clip to fill the node\'s whole time span.', { def: false }),
};

export const TYPES_2D = {
  text: {
    doc: 'Text. Wraps automatically at the safe area (or at `width`). Size it with `fontSize`.',
    props: {
      ...common2d,
      text: p('str', 'The text. "\\n" for line breaks. Use {value} to print the animated `value` prop.', { req: true }),
      font: p('str', 'Font family. "Inter" (bundled, default), any font listed in doc.fonts, or a system font.', { def: 'Inter' }),
      fontSize: a('num', 'Font size in px.', { def: 48 }),
      weight: p('weight', 'Font weight 100–900 or "bold"/"normal".', { def: 400 }),
      italic: p('bool', 'Italic.', { def: false }),
      color: a('color', 'Text color. Default: white on dark backgrounds, near-black on light ones.'),
      align: p('enum', 'Line alignment. Default follows placement (centered placement → centered lines).', { values: ['left', 'center', 'right'] }),
      lineHeight: p('num', 'Line height as a multiple of fontSize.', { def: 1.2 }),
      letterSpacing: a('num', 'Extra letter spacing in px.', { def: 0 }),
      uppercase: p('bool', 'Render in uppercase.', { def: false }),
      value: a('num', 'A number to print via {value} in `text`. Animate it for counters.'),
      decimals: p('num', 'Decimal places for {value}.', { def: 0 }),
      stroke: a('color', 'Text outline color.'),
      strokeWidth: a('num', 'Text outline width in px.', { def: 0 }),
      background: a('paint', 'Background behind the text (makes a pill/badge/button).'),
      padding: p('numOrVec2', 'Padding around the text when `background` is set: number or [horizontal, vertical].', { def: 0 }),
      radius: a('num', 'Corner radius of the background.', { def: 0 }),
    },
  },
  rect: {
    doc: 'Rectangle. Needs width and height (or place:"fill").',
    props: { ...common2d, ...boxStyle },
  },
  ellipse: {
    doc: 'Ellipse / circle. Give width and height (width only → circle).',
    props: { ...common2d, fill: boxStyle.fill, stroke: boxStyle.stroke, strokeWidth: boxStyle.strokeWidth },
  },
  line: {
    doc: 'Straight line or arrow between two points or two nodes.',
    props: {
      ...meta, ...timing,
      from: p('point', 'Start: [x, y] in parent px, or a node id ("card"), or "id.anchor" ("card.right").', { req: true }),
      to: p('point', 'End: [x, y], node id, or "id.anchor".', { req: true }),
      stroke: a('color', 'Line color. Default: the text color.'),
      strokeWidth: a('num', 'Line width in px.', { def: 4 }),
      draw: a('num', 'Fraction of the line drawn, 0–1. Animate for a draw-on effect (or use enter:"draw").', { def: 1 }),
      arrow: p('enum', 'Arrowheads.', { values: ['none', 'end', 'start', 'both'], def: 'none' }),
      dash: p('vec2', 'Dash pattern [dash, gap] in px.'),
      gap: p('num', 'Shorten each end by this many px (breathing room when connecting nodes).', { def: 0 }),
      opacity: common2d.opacity, z: common2d.z, blur: common2d.blur, shadow: common2d.shadow, blend: common2d.blend,
    },
  },
  path: {
    doc: 'Arbitrary SVG path, scaled to fit width × height.',
    props: {
      ...common2d,
      d: p('str', 'SVG path data, in `viewBox` coordinates.', { req: true }),
      viewBox: p('vec2', 'Coordinate space of `d` as [width, height]. Default: the node\'s width × height.'),
      fill: a('color', 'Fill color. Default none.'),
      stroke: a('color', 'Stroke color.'),
      strokeWidth: a('num', 'Stroke width in px.', { def: 4 }),
      draw: a('num', 'Fraction of the stroke drawn, 0–1.', { def: 1 }),
    },
  },
  image: {
    doc: 'Image (png, jpg, webp, svg, gif first frame). Give width or height; the other follows the aspect ratio.',
    props: {
      ...common2d,
      src: p('src', 'Asset key from doc.assets, or a file path / URL.', { req: true }),
      fit: p('enum', 'How the image fills its box when both width and height are set.', { values: ['cover', 'contain', 'fill'], def: 'cover' }),
      radius: boxStyle.radius, stroke: boxStyle.stroke, strokeWidth: boxStyle.strokeWidth,
    },
  },
  video: {
    doc: 'Video clip (mp4/mov/webm), frame-accurate. Lasts for its trimmed length unless start/end/duration say otherwise. Its audio is mixed in automatically.',
    props: {
      ...common2d,
      src: p('src', 'Asset key from doc.assets, or a file path.', { req: true }),
      ...videoProps,
      fit: p('enum', 'How the video fills its box.', { values: ['cover', 'contain', 'fill'], def: 'cover' }),
      radius: boxStyle.radius, stroke: boxStyle.stroke, strokeWidth: boxStyle.strokeWidth,
    },
  },
  group: {
    doc: 'Container with free-positioned children (each child uses `place` relative to this group\'s box). Default size: the parent\'s box. Give it fill/radius to make a card.',
    props: { ...common2d, ...container, clip: p('bool', 'Clip children to this group\'s box.', { def: false }) },
  },
  stack: {
    doc: 'Auto-layout container: lays children out in a row or column with a gap, and hugs their size. Children ignore `place`. Use this instead of computing coordinates.',
    props: {
      ...common2d, ...container,
      direction: p('enum', 'Main axis.', { values: ['row', 'column'], def: 'column' }),
      gap: a('num', 'Space between children in px.', { def: 0 }),
      align: p('enum', 'Cross-axis alignment of children.', { values: ['start', 'center', 'end', 'stretch'], def: 'center' }),
      clip: p('bool', 'Clip children to this stack\'s box.', { def: false }),
    },
  },
  html: {
    doc: 'Escape hatch: raw HTML/CSS (static; CSS animations are scrubbed deterministically). Prefer real nodes — html content is opaque to inspect/check.',
    props: { ...common2d, html: p('str', 'HTML markup. Inline <style> allowed.', { req: true }) },
  },
  scene3d: {
    doc: '3D viewport. Children are 3D nodes (box, sphere, model, panel…). Transparent background by default, so 2D nodes can sit behind and in front of it. Default size: fills the parent.',
    props: {
      ...common2d,
      children: p('children3d', '3D nodes.', { req: true }),
      camera: p('camera', 'Camera: {target, azimuth, elevation, distance | fill, fov, animate}. Default: auto-frames all objects from a 3/4 view.'),
      lighting: p('enum', 'Lighting preset.', { values: ['studio', 'soft', 'dramatic', 'sunset', 'night', 'flat', 'none'], def: 'studio' }),
      ground: p('ground', 'Ground at y=0: "shadow" (invisible, catches shadows; default) | "none" | "grid" | a color | {color, roughness, metalness}.', { def: 'shadow' }),
      background: p('paint', 'Viewport background. Default transparent.'),
      shadows: p('bool', 'Render shadows.', { def: true }),
      exposure: p('num', 'Exposure multiplier.', { def: 1 }),
    },
  },
  audio: {
    doc: 'Audio clip (mp3/wav/m4a…). Starts at `start`; plays its trimmed length unless end/duration cut it.',
    props: {
      ...meta,
      start: timing.start, end: timing.end, duration: timing.duration,
      src: p('src', 'Asset key or file path.', { req: true }),
      trim: videoProps.trim,
      volume: p('num', 'Volume 0–1 (can exceed 1).', { def: 1 }),
      fadeIn: p('num', 'Fade-in seconds.', { def: 0 }),
      fadeOut: p('num', 'Fade-out seconds.', { def: 0 }),
      loop: p('bool', 'Loop to fill the node\'s time span.', { def: false }),
    },
  },
};

const MATERIALS = ['plastic', 'matte', 'metal', 'chrome', 'glass', 'rubber', 'glow', 'flat'];

const common3d = {
  ...meta,
  ...timing,
  place: p('place3d', 'Where the object rests. {on:"ground", at:[x,z]} | {on: id} | {rightOf|leftOf|inFrontOf|behind|above|below: id, gap} | {position:[x,y,z]}. Default: on the ground at the origin.'),
  position: p('vec3', 'Shorthand for place:{position}: world position of the object\'s CENTER, meters. +X right, +Y up, +Z toward the default camera.'),
  rotation: p('vec3', 'Static rotation [x, y, z] in DEGREES.', { def: [0, 0, 0] }),
  scale: a('numOrVec3', 'Scale factor or [sx, sy, sz].', { def: 1 }),
  x: a('num', 'OFFSET from the placed position along X (right), meters.', { def: 0 }),
  y: a('num', 'OFFSET along Y (up), meters.', { def: 0 }),
  z: a('num', 'OFFSET along Z (toward the default camera), meters.', { def: 0 }),
  rotateX: a('num', 'Extra rotation about X in degrees (added to `rotation`).', { def: 0 }),
  rotateY: a('num', 'Extra rotation about Y (vertical axis) in degrees. Animate 0→360 for a turntable spin.', { def: 0 }),
  rotateZ: a('num', 'Extra rotation about Z in degrees.', { def: 0 }),
  opacity: a('num', 'Opacity 0–1.', { def: 1 }),
};

const material = {
  color: a('color', 'Surface color.', { def: '#cccccc' }),
  material: p('enum', 'Material preset.', { values: MATERIALS, def: 'plastic' }),
  metalness: a('num', 'Override: 0–1.'),
  roughness: a('num', 'Override: 0–1.'),
  emissive: a('color', 'Glow color.'),
  emissiveIntensity: a('num', 'Glow strength.', { def: 1 }),
  castShadow: p('bool', 'Cast shadows.', { def: true }),
};

const mesh = { ...common3d, ...material };

export const TYPES_3D = {
  box: {
    doc: 'Box. `size` is [width(X), height(Y), depth(Z)] in meters.',
    props: { ...mesh, size: p('numOrVec3', 'Edge length or [w, h, d] in meters.', { def: 1 }), radius: p('num', 'Edge rounding in meters.', { def: 0 }) },
  },
  sphere: { doc: 'Sphere.', props: { ...mesh, radius: p('num', 'Radius in meters.', { def: 0.5 }) } },
  cylinder: {
    doc: 'Upright cylinder.',
    props: { ...mesh, radius: p('num', 'Radius in meters.', { def: 0.5 }), height: p('num', 'Height in meters.', { def: 1 }) },
  },
  cone: {
    doc: 'Upright cone.',
    props: { ...mesh, radius: p('num', 'Base radius in meters.', { def: 0.5 }), height: p('num', 'Height in meters.', { def: 1 }) },
  },
  capsule: {
    doc: 'Upright capsule (pill).',
    props: { ...mesh, radius: p('num', 'Radius in meters.', { def: 0.3 }), height: p('num', 'Total height in meters.', { def: 1.2 }) },
  },
  torus: {
    doc: 'Ring, standing upright facing the camera.',
    props: { ...mesh, radius: p('num', 'Ring radius in meters.', { def: 0.5 }), tube: p('num', 'Tube thickness radius in meters.', { def: 0.15 }) },
  },
  plane: {
    doc: 'Flat rectangle. Stands upright facing +Z by default; facing:"up" lays it flat like a floor/table top.',
    props: {
      ...mesh,
      size: p('numOrVec2', 'Side or [width, height] in meters.', { def: 1 }),
      facing: p('enum', 'Which way the surface faces.', { values: ['front', 'up'], def: 'front' }),
    },
  },
  text3d: {
    doc: 'Extruded 3D text, standing upright facing +Z.',
    props: {
      ...mesh,
      text: p('str', 'The text (single line).', { req: true }),
      size: p('num', 'Letter height in meters.', { def: 0.5 }),
      depth: p('num', 'Extrusion depth in meters.', { def: 0.12 }),
    },
  },
  panel: {
    doc: 'A flat screen in 3D showing an image or video (or a solid color). Stands upright facing +Z. Unlit by default so media keeps its true colors.',
    props: {
      ...common3d,
      src: p('src', 'Image or video asset key / path.'),
      color: a('color', 'Solid color when there is no src.', { def: '#ffffff' }),
      width: p('num', 'Width in meters. Give width or height; the other follows the media aspect ratio.'),
      height: p('num', 'Height in meters.'),
      radius: p('num', 'Corner radius in meters.', { def: 0 }),
      lit: p('bool', 'React to scene lighting.', { def: false }),
      castShadow: material.castShadow,
      ...videoProps,
    },
  },
  label: {
    doc: 'Flat text in 3D space (a caption/tag near an object). Faces the camera by default.',
    props: {
      ...common3d,
      text: p('str', 'The text.', { req: true }),
      size: p('num', 'Text height in meters.', { def: 0.25 }),
      color: p('color', 'Text color.', { def: '#ffffff' }),
      background: p('color', 'Background color (pill). Default none.'),
      font: p('str', 'Font family.', { def: 'Inter' }),
      weight: p('weight', 'Font weight.', { def: 600 }),
      billboard: p('bool', 'Always face the camera.', { def: true }),
    },
  },
  model: {
    doc: 'glTF/GLB model. Auto-normalized: scaled so its height equals `height`, pivot moved to its bounding-box center.',
    props: {
      ...common3d,
      src: p('src', 'Asset key or path to a .glb/.gltf file.', { req: true }),
      height: p('num', 'Target height in meters (model is uniformly scaled to match).', { def: 1 }),
      clip: p('str', 'Name (or index) of an embedded animation clip to play.'),
      clipSpeed: p('num', 'Animation clip speed.', { def: 1 }),
      castShadow: material.castShadow,
    },
  },
  group: {
    doc: 'Groups 3D nodes so they move/rotate together. Children are placed relative to the group.',
    props: { ...common3d, children: p('children3d', '3D child nodes.', { req: true }) },
  },
  light: {
    doc: 'Extra light (lighting presets already include lights).',
    props: {
      ...meta, ...timing,
      kind: p('enum', 'Light type.', { values: ['point', 'directional', 'spot', 'ambient'], def: 'point' }),
      color: a('color', 'Light color.', { def: '#ffffff' }),
      intensity: a('num', 'Brightness (1 = normal key light).', { def: 1 }),
      position: p('vec3', 'World position in meters.', { def: [2, 4, 3] }),
      target: p('target3d', 'What a directional/spot light points at: node id or [x,y,z].'),
      x: common3d.x, y: common3d.y, z: common3d.z,
    },
  },
};

export const CAMERA_PROPS = {
  target: a('target3d', 'What the camera looks at: a node id, a list of ids (frames them all), or [x,y,z]. Default: everything.'),
  azimuth: a('num', 'Horizontal orbit angle in degrees. 0 = straight on from the front (+Z); 90 = from the right side (+X); 180 = from behind; -90 = from the left.', { def: 25 }),
  elevation: a('num', 'Vertical orbit angle in degrees. 0 = eye level; 90 = straight down from above.', { def: 15 }),
  distance: a('num', 'Meters from the target. Omit to auto-compute from `fill`.'),
  fill: a('num', 'Auto-distance: fraction of the frame the target should span (0.1–1.5). Used when `distance` is omitted.', { def: 0.7 }),
  fov: a('num', 'Vertical field of view in degrees (smaller = more telephoto).', { def: 35 }),
  roll: a('num', 'Camera roll in degrees.', { def: 0 }),
  pan: a('vec2', 'Shift the framing by [right, up] meters without changing the orbit (e.g. to leave room for a title).', { def: [0, 0] }),
  position: a('vec3', 'Explicit camera position [x,y,z]. If set, azimuth/elevation/distance are ignored and the camera looks at `target`.'),
  animate: timing.animate,
  note: meta.note,
};

export const SCENE_PROPS = {
  id: meta.id,
  note: meta.note,
  duration: p('num', 'Scene length in seconds. Optional only if the scene contains a video/audio clip to infer it from.'),
  background: p('paint', 'Scene background (color or gradient). Default: doc.background.'),
  transition: p('transition', 'How this scene replaces the PREVIOUS one: "cut" (default) | "fade" | "slide-left|right|up|down" | "wipe-left|right|up|down" | "zoom" | {type, duration, ease}. The two scenes overlap for the transition duration.'),
  children: p('children', 'The scene\'s nodes.', { req: true }),
};

export const DOC_PROPS = {
  note: meta.note,
  size: p('size', 'Frame size: [width, height] or a preset: "1080p", "720p", "4k", "portrait" (1080×1920), "square", "4:5".', { def: '1080p' }),
  fps: p('num', 'Frames per second.', { def: 30 }),
  background: p('paint', 'Default background for all scenes.', { def: '#0b0d12' }),
  safeMargin: p('num', 'Safe-area inset in px used by edge placements ("top-left", etc.). Default 5% of the shorter side.'),
  fonts: p('fonts', 'Extra fonts: ["Playfair Display", …] (Google Fonts, fetched once) and/or {"Brand": "./brand.woff2"}.'),
  assets: p('assets', 'Named media files: { key: "path/to/file" }. Paths are relative to the scene file.'),
  scenes: p('scenes', 'Scenes, played one after another.', { req: true }),
  overlay: p('children', 'Nodes drawn above every scene for the whole video (logo bug, progress bar, captions). Times are relative to the video start.'),
  audio: p('audios', 'Soundtrack: audio nodes whose times are relative to the video start. e.g. [{src:"music", volume:0.4, fadeOut:1}]'),
};

export const FX_PROPS = {
  preset: p('str', 'Preset name.', { req: true }),
  duration: p('num', 'Seconds. Default 0.6 (enter) / 0.4 (exit).'),
  delay: p('num', 'Seconds to wait before starting (enter) or to finish early (exit).', { def: 0 }),
  ease: p('ease', 'Easing name. Default depends on the preset.'),
  by: p('enum', 'Text only: animate each unit separately.', { values: ['word', 'char', 'line'] }),
  stagger: p('num', 'Seconds between units when `by` is set.'),
  distance: p('num', 'Travel distance for fade-/slide- presets (px in 2D, meters in 3D).'),
};

// Enter/exit presets. Canonical form: {kind, dir} where dir is the side the node comes FROM (enter)
// or goes TO (exit).
export const FX_KINDS = ['fade', 'move', 'slide', 'pop', 'zoom-in', 'zoom-out', 'blur', 'wipe', 'typewriter', 'draw', 'none'];

const SIDES = ['left', 'right', 'top', 'bottom'];

/**
 * Parse a preset name into {kind, side} or {error}.
 * `phase` is "enter" or "exit". Direction words on their own are rejected for left/right because
 * the two big conventions in the wild (animate.css vs AOS) disagree — we ask for from-/to- instead.
 */
export function parseFxPreset(name, phase) {
  if (typeof name !== 'string') return { error: 'preset must be a string' };
  let s = name.trim().toLowerCase().replace(/([a-z])([A-Z])/g, '$1-$2').replace(/[_\s]+/g, '-');
  s = name.trim().replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase().replace(/[_\s]+/g, '-');
  // strip in/out noise words: fade-in, fade-out, fade-in-up, pop-in
  let parts = s.split('-').filter(Boolean);
  const zoomLike = parts[0] === 'zoom';
  if (!zoomLike) parts = parts.filter((w) => w !== 'in' && w !== 'out');
  s = parts.join('-');
  const simple = {
    fade: 'fade', appear: 'fade', dissolve: 'fade',
    pop: 'pop', scale: 'pop', bounce: 'pop', grow: 'pop', shrink: 'pop',
    blur: 'blur', typewriter: 'typewriter', type: 'typewriter', draw: 'draw', none: 'none', cut: 'none',
    'zoom-in': 'zoom-in', 'zoom-out': 'zoom-out', zoom: phase === 'enter' ? 'zoom-in' : 'zoom-out',
    rise: null, drop: null,
  };
  if (s in simple && simple[s]) return { kind: simple[s] };
  // vertical shorthands: direction of motion is unambiguous
  const motion = (kind, dirWord) => {
    // dirWord = direction of MOTION
    const fromSide = { up: 'bottom', down: 'top', left: 'right', right: 'left' }[dirWord];
    const toSide = { up: 'top', down: 'bottom', left: 'left', right: 'right' }[dirWord];
    return { kind, side: phase === 'enter' ? fromSide : toSide };
  };
  if (s === 'rise') return motion('move', 'up');
  if (s === 'drop') return motion('move', 'down');
  let m = s.match(/^(fade|slide|wipe|move)-(from|to)-(left|right|top|bottom)$/);
  if (m) {
    const kind = m[1] === 'fade' ? 'move' : m[1];
    if (m[2] === 'from' && phase === 'exit')
      return { error: `"${name}" is an entrance; for exit use "${m[1]}-to-<side>"` };
    if (m[2] === 'to' && phase === 'enter')
      return { error: `"${name}" is an exit; for enter use "${m[1]}-from-<side>"` };
    return { kind, side: m[3] };
  }
  m = s.match(/^(fade|slide|wipe|move)-(up|down)$/);
  if (m) return motion(m[1] === 'fade' ? 'move' : m[1], m[2]);
  m = s.match(/^(fade|slide|wipe|move)-(left|right)$/);
  if (m) {
    const ex = phase === 'enter' ? `"${m[1]}-from-left" or "${m[1]}-from-right"` : `"${m[1]}-to-left" or "${m[1]}-to-right"`;
    return { error: `"${name}" is ambiguous (moving ${m[2]}, or coming from the ${m[2]}?). Use ${ex}` };
  }
  return {
    error: `unknown preset "${name}". Use one of: fade, fade-up, fade-down, fade-from-left|right|top|bottom, slide-from-left|right|top|bottom (enter) / slide-to-… (exit), pop, zoom-in, zoom-out, blur, wipe-from-left|right|top|bottom / wipe-to-…, typewriter (text), draw (line/path)`,
  };
}

export const FX_SIDES = SIDES;

export const TRANSITIONS = [
  'cut', 'fade', 'slide-left', 'slide-right', 'slide-up', 'slide-down',
  'wipe-left', 'wipe-right', 'wipe-up', 'wipe-down', 'zoom',
];

export const PLACE2D_RELATIONS = ['below', 'above', 'leftOf', 'rightOf'];
export const PLACE3D_RELATIONS = ['rightOf', 'leftOf', 'inFrontOf', 'behind', 'above', 'below'];

export function typeTable(dim) {
  return dim === '3d' ? TYPES_3D : TYPES_2D;
}
