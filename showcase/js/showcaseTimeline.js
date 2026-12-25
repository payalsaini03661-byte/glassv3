/**
 * Glassiphy Showcase Timeline (20.0s — Director's Cut v2)
 *
 * Alternating backdrops & pacing (Image -> Light -> Dark -> Image -> Image(macro) -> Light -> Dark -> Dark):
 *   01 TabBar    : 2D studio rail dolly following lens Home -> Search -> Profile -> Search -> Home
 *   02 Segmented : Bright light cut, architectural top-down tilt flattening into crisp macro
 *   03 Buttons   : Dramatic dark whip-zoom punch-in, real morph + spinner + split union
 *   04 Slider    : Signature low 3D side-angle pull-back & follow tracking the lens
 *   05 Switch    : Flat locked ultra-macro with spring recoil, real lifted glass lens refraction
 *   06 Menu      : Bright Swiss editorial vertical track + gentle lean as ••• morphs open
 *   07 Siri      : Weightless obsidian hero float (ZERO overlapping text)
 *   08 Outro     : Spotless standalone black end card with blur-to-sharp reveal & hairline rule
 *
 * Camera keyframe keys:
 *   t     : seconds relative to scene start
 *   x, y  : horizontal/vertical pan (%)
 *   z     : perspective depth push (px, positive = closer to lens)
 *   rx,ry : 3D tilt pitch/yaw (deg)
 *   rz    : roll (deg)
 *   scale : camera zoom
 *   blur  : subtle motion/focus blur (px)
 *   sheen : directional specular light sweep intensity (0..1)
 */

export const SHOWCASE_DURATION = 20.0;

export const SHOWCASE_COMPONENTS = [
  { id: 'tabbar',            path: '/liquid-glass/tabbar/index.html',            global: '__tabbarDemo' },
  { id: 'segmented-control', path: '/liquid-glass/segmented-control/index.html', global: '__segmentedDemo' },
  { id: 'btn',               path: '/liquid-glass/btn/index.html',               global: '__btnDemo' },
  { id: 'slider',            path: '/liquid-glass/slider/index.html',            global: '__sliderDemo' },
  { id: 'switch',            path: '/liquid-glass/switch/index.html',            global: '__switchDemo' },
  { id: 'menu',              path: '/liquid-glass/menu/index.html',              global: '__menuDemo' },
  { id: 'siri',              path: '/liquid-glass/siri/index.html',              global: '__siriDemo' },
];

export const SHOWCASE_SCENES = [
  {
    id: 'tabbar',
    label: 'TabBar',
    index: '01',
    start: 0.0,
    end: 3.55,
    backdrop: 'image',
    component: 'tabbar',
    transition: 'clean',
    editorial: {
      kicker: '01 — LIQUID LENS',
      word: 'TabBar',
      sub: 'Continuous Refraction · Spring 0.40s',
      layout: 'bottom-left',
    },
    // 2D studio rail dolly following the rolling lens across all 3 tabs and back home
    keyframes: [
      { t: 0.0,  x: 0.0,  y: 0.0, z: 0,  rx: 0,  ry: 0,  rz: 0,    scale: 1.28, blur: 0, sheen: 0.00 },
      { t: 0.65, x: 5.5,  y: 0.0, z: 30, rx: 0,  ry: -4, rz: 0,    scale: 1.44, blur: 0, sheen: 0.24 },
      { t: 1.45, x: -6.0, y: 0.0, z: 45, rx: 0,  ry: 5,  rz: 0,    scale: 1.50, blur: 0, sheen: 0.36 },
      { t: 2.35, x: 4.5,  y: 0.0, z: 25, rx: 0,  ry: -3, rz: 0,    scale: 1.45, blur: 0, sheen: 0.20 },
      { t: 3.55, x: 0.0,  y: 0.0, z: 0,  rx: 0,  ry: 0,  rz: 0,    scale: 1.32, blur: 0, sheen: 0.00 },
    ],
    actions: [
      { t: 0.02, type: 'tabbar.reset' },
      { t: 0.48, type: 'tabbar.lift', lifted: true },
      { t: 0.65, type: 'tabbar.roll', index: 1, pitch: 0 },
      { t: 1.22, type: 'tabbar.roll', index: 2, pitch: 1 },
      { t: 1.85, type: 'tabbar.roll', index: 1, pitch: 2 },
      { t: 2.45, type: 'tabbar.roll', index: 0, pitch: 3 },
      { t: 3.00, type: 'tabbar.lift', lifted: false },
    ],
  },
  {
    id: 'segmented',
    label: 'Segmented',
    index: '02',
    start: 3.55,
    end: 5.65,
    backdrop: 'light',
    component: 'segmented-control',
    transition: 'flash',
    editorial: {
      kicker: '02 — ADAPTIVE PILL',
      word: 'Segmented',
      sub: 'LiquidLens Large · Rubberband Snap',
      layout: 'bottom-right',
    },
    // Architectural top-down tilt that flattens smoothly into a crisp macro front view
    keyframes: [
      { t: 0.0,  x: -2.0, y: 1.5, z: 18, rx: 18, ry: -13, rz: -2.5, scale: 1.36, blur: 1.5, sheen: 0.55 },
      { t: 0.85, x: 0.0,  y: 0.0, z: 38, rx: 6,  ry: 2,   rz: -0.4, scale: 1.48, blur: 0,   sheen: 0.30 },
      { t: 2.10, x: 0.0,  y: 0.0, z: 22, rx: 0,  ry: 0,   rz: 0,    scale: 1.42, blur: 0,   sheen: 0.08 },
    ],
    actions: [
      { t: 0.03, type: 'seg.mode', mode: 'titles', index: 0, silent: true },
      { t: 0.42, type: 'seg.select', index: 2 },
      { t: 1.02, type: 'seg.select', index: 1 },
      { t: 1.48, type: 'seg.mode', mode: 'images', index: 0 },
      { t: 1.72, type: 'seg.select', index: 2 },
    ],
  },
  {
    id: 'btn',
    label: 'Buttons',
    index: '03',
    start: 5.65,
    end: 8.15,
    backdrop: 'dark',
    component: 'btn',
    transition: 'whip',
    aura: 0.35,
    editorial: {
      kicker: '03 — STATE MORPH',
      word: 'Buttons',
      sub: '12pt sdfUnion Split · 8-Spoke Spinner',
      layout: 'bottom-left',
    },
    // Dramatic dark whip-zoom macro slam -> breathing hold -> subtle exit
    keyframes: [
      { t: 0.0,  x: 0, y: 0, z: -15, rx: 0, ry: 0, rz: 0, scale: 1.14, blur: 4.0, sheen: 0.00 },
      { t: 0.32, x: 0, y: 0, z: 40,  rx: 0, ry: 0, rz: 0, scale: 1.44, blur: 0.0, sheen: 0.28 },
      { t: 1.75, x: 0, y: 0, z: 58,  rx: 0, ry: 0, rz: 0, scale: 1.52, blur: 0.0, sheen: 0.14 },
      { t: 2.50, x: 0, y: 0, z: 22,  rx: 0, ry: 0, rz: 0, scale: 1.40, blur: 0.0, sheen: 0.00 },
    ],
    actions: [
      { t: 0.36, type: 'btn.triggerAll' },
      { t: 1.15, type: 'sfx.spinnerTick' },
      { t: 2.12, type: 'sfx.btnDone' },
    ],
  },
  {
    id: 'slider',
    label: 'Slider',
    index: '04',
    start: 8.15,
    end: 11.45,
    backdrop: 'image',
    component: 'slider',
    transition: 'clean',
    editorial: {
      kicker: '04 — SIGNATURE SHOT',
      word: 'Slider',
      sub: 'Low 3D Follow · Optical Magnifying Thumb',
      layout: 'bottom-left',
    },
    // Signature shot: tight low right side-angle -> pulls BACK while following lens across -> opposite side
    keyframes: [
      { t: 0.0,  x: 11.0, y: 2.2, z: 95, rx: 19, ry: -24, rz: -2.0, scale: 1.88, blur: 0.0, sheen: 0.72 },
      { t: 0.75, x: 3.5,  y: 0.8, z: 55, rx: 13, ry: -9,  rz: -0.7, scale: 1.58, blur: 0.0, sheen: 0.44 },
      { t: 1.65, x: -7.5, y: 0.2, z: 40, rx: 10, ry: 16,  rz: 1.0,  scale: 1.48, blur: 0.0, sheen: 0.68 },
      { t: 2.55, x: 2.5,  y: 0.5, z: 62, rx: 7,  ry: 4,   rz: 0.2,  scale: 1.62, blur: 0.0, sheen: 0.30 },
      { t: 3.30, x: 0.0,  y: 0.0, z: 30, rx: 3,  ry: 0,   rz: 0.0,  scale: 1.46, blur: 0.0, sheen: 0.10 },
    ],
    actions: [
      { t: 0.03, type: 'slider.set', value: 0.12, lift: false, silent: true },
      { t: 0.38, type: 'slider.lift', lift: true },
      { t: 0.58, type: 'slider.set', value: 0.90, lift: true, sweepDir: 'up' },
      { t: 1.78, type: 'slider.set', value: 0.36, lift: true, sweepDir: 'down' },
      { t: 2.75, type: 'slider.lift', lift: false },
    ],
  },
  {
    id: 'switch',
    label: 'Switch',
    index: '05',
    start: 11.45,
    end: 13.75,
    backdrop: 'image',
    component: 'switch',
    transition: 'whip',
    editorial: {
      kicker: '05 — TACTILE OPTICS',
      word: 'Switch',
      sub: 'Lifted Glass Lens · Spring Toggle',
      layout: 'bottom-center',
    },
    // Locked flat ultra-macro with physical zoom recoil pulse synced to each toggle snap
    keyframes: [
      { t: 0.0,  x: 0, y: -1.5, z: 20, rx: 0, ry: 0, rz: 0, scale: 1.62, blur: 0.0, sheen: 0.00 },
      { t: 0.36, x: 0, y: -1.5, z: 48, rx: 0, ry: 0, rz: 0, scale: 1.78, blur: 0.0, sheen: 0.24 },
      { t: 0.62, x: 0, y: -1.5, z: 62, rx: 0, ry: 0, rz: 0, scale: 1.88, blur: 0.0, sheen: 0.08 },
      { t: 1.18, x: 0, y: -1.5, z: 44, rx: 0, ry: 0, rz: 0, scale: 1.72, blur: 0.0, sheen: 0.20 },
      { t: 1.72, x: 0, y: -1.5, z: 60, rx: 0, ry: 0, rz: 0, scale: 1.86, blur: 0.0, sheen: 0.06 },
      { t: 2.30, x: 0, y: -1.5, z: 26, rx: 0, ry: 0, rz: 0, scale: 1.66, blur: 0.0, sheen: 0.00 },
    ],
    actions: [
      { t: 0.03, type: 'switch.reset', on: false },
      { t: 0.32, type: 'switch.pressHold', on: false },
      { t: 0.58, type: 'switch.toggleWhileLifted', on: true },
      { t: 1.18, type: 'switch.toggleWhileLifted', on: false },
      { t: 1.72, type: 'switch.toggleWhileLifted', on: true },
      { t: 2.04, type: 'switch.release' },
    ],
  },
  {
    id: 'menu',
    label: 'Menu',
    index: '06',
    start: 13.75,
    end: 16.55,
    backdrop: 'light',
    component: 'menu',
    transition: 'flash',
    editorial: {
      kicker: '06 — LIQUID UNION',
      word: 'Menu',
      sub: '20pt sdfUnion · Flowing Highlight',
      layout: 'left-mid',
    },
    // Swiss editorial bright studio: centered menu + graceful lean & vertical unfold track
    keyframes: [
      { t: 0.0,  x: 0.0, y: 2.0,  z: 10, rx: 6, ry: 6,  rz: 0.0,  scale: 1.08, blur: 0.0, sheen: 0.22 },
      { t: 0.78, x: 0.0, y: 0.0,  z: 24, rx: 3, ry: -3, rz: -0.3, scale: 1.13, blur: 0.0, sheen: 0.30 },
      { t: 2.05, x: 0.0, y: -1.2, z: 30, rx: 2, ry: -5, rz: -0.4, scale: 1.15, blur: 0.0, sheen: 0.16 },
      { t: 2.80, x: 0.0, y: 0.2,  z: 12, rx: 0, ry: 0,  rz: 0.0,  scale: 1.08, blur: 0.0, sheen: 0.00 },
    ],
    actions: [
      { t: 0.03, type: 'menu.close', silent: true },
      { t: 0.36, type: 'menu.open' },
      { t: 2.22, type: 'menu.close' },
    ],
  },
  {
    id: 'siri',
    label: 'Siri',
    index: '07',
    start: 16.55,
    end: 18.45,
    backdrop: 'dark',
    component: 'siri',
    transition: 'dip',
    aura: 0.85,
    // Pure obsidian hero shot — ZERO text overlapping the aurora glass orb
    editorial: null,
    title: null,
    keyframes: [
      { t: 0.0,  x: 0, y: 0, z: -20, rx: 0, ry: 0, rz: -2.0, scale: 1.06, blur: 1.5, sheen: 0.00 },
      { t: 0.95, x: 0, y: 0, z: 45,  rx: 0, ry: 0, rz: 0.0,  scale: 1.28, blur: 0.0, sheen: 0.16 },
      { t: 1.90, x: 0, y: 0, z: 30,  rx: 0, ry: 0, rz: 1.5,  scale: 1.20, blur: 0.0, sheen: 0.00 },
    ],
    actions: [
      { t: 0.03, type: 'siri.mode', mode: 'orb' },
      { t: 0.88, type: 'siri.mode', mode: 'thinking' },
    ],
  },
  {
    id: 'outro',
    label: 'Outro',
    index: '',
    start: 18.45,
    end: 20.0,
    backdrop: 'dark',
    component: null,
    transition: 'dip',
    hideChrome: true,
    editorial: null,
    title: { main: 'Glassiphy', sub: 'Liquid Glass · WebGL2' },
    keyframes: [
      { t: 0.0, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1.0, blur: 0, sheen: 0 },
      { t: 1.55, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1.0, blur: 0, sheen: 0 },
    ],
    actions: [],
  },
];
