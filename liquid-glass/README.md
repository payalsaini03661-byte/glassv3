# Liquid Glass WebGL2 (`UiUi` + `IPR` 1:1 Port)

Modular WebGL2 ports of **UiUi** Liquid Glass components driven 1-to-1 by the original C++ source and **IPR** WebGL2 shaders — zero guessing, editable `config.js` per component, and a shared `core/` rendering & physics engine.

> **Rule of this repo:** Never guess physics, colors, timings, or shader math. Every constant, spring, matrix, and GLSL function must come directly from `UiUi-main` or `IPR-main` and be verified with Python + headless Chrome WebGL2.

---

## Live Pages (Open with Live Server)

Each component keeps its own `index.html` inside its folder and shares `../core/` and `../image.png`:

| Component | Entry Page | Config File | 1:1 Parity |
|---|---|---|---|
| **TabBar** | `tabbar/index.html` | `tabbar/config.js` | **95 / 101 (94.1%)** overall, **100%** active features |
| **Slider** | `slider/index.html` | `slider/config.js` | **26 / 26 (100.0%)** (`err = 0` on all math checks) |
| **Switch** | `switch/index.html` | `switch/config.js` | **18 / 18 (100.0%)** (`err = 0` on rubberband math) |
| **Btn (Morphing Loading Button)** | `btn/index.html` | `btn/config.js` | **18 / 18 (100.0%)** (`spinner`, `Save ↔ Saving` swap, `sdfUnion(12 pt)` split) |
| **Menu (Liquid Morph `•••`)** | `menu/index.html` | `menu/config.js` | **22 / 22 (100.0%)** (`MorphAnimationSettings` + `20 pt` `sdfUnion` bridge) |
| **SegmentedControl** | `segmented-control/index.html` | `segmented-control/config.js` | **1:1 UiUi port** (`Titles` / `Images` switch + `LiquidLens Large`) |
| **Glasses (Cards & Buttons)** | `glasses/index.html` | `glasses/config.js` | **9 / 9 (100.0%)** (Regular, Clear, Interactive, Merge) |
| **Siri (iOS 27 Dynamic Island Orb)** | `siri/index.html` | `siri/config.js` | **Clear Glass + 21-knot fitted aurora** (`Island ↔ Orb → Thinking → Response`) |

---

## Folder Structure

```text
glass/
├── image.png                       # Shared backdrop wallpaper (referenced as ../image.png)
├── README.md
│
├── core/                           # Shared WebGL2 + physics + glass engine (~90% of every component)
│   ├── gl/
│   │   ├── glUtils.js              # Program compiler, texStorage2D FBOs, binomial mipmaps, sub-rect uploads
│   │   ├── glow.js                 # 96x96 GlowCoverage LUT + Rec.709 big/little glow color matrices
│   │   └── whiteGlass.js           # Automatic white-bg glass switcher (light/white -> whiteGlass; image/dark -> UiUi raw)
│   ├── glass/
│   │   ├── materialProvider.js     # GlassMaterialProvider (regular, clear, control, slider + controlTint shadow)
│   │   └── renderParams.js         # GlassBackgroundRender + GlassForegroundRender (yccComposite, sorted blur knots)
│   ├── math/
│   │   ├── spring.js               # Analytic damped harmonic oscillator Spring + ScalarSpring
│   │   ├── velocityIntegrator.js   # VelocityIntegrator (position/velocity/acceleration smoothing)
│   │   └── flex.js                 # FlexInteraction + FlexAnimation + glow/tails springs
│   └── shaders/
│       ├── common.glsl.js          # Fullscreen quad vert, ContinuousCorner quartic/circular, erfc/Gaussian shadow
│       ├── sdfElement.glsl.js      # sdfCorner, sdfElementTexel, IPR C² cubic sdfUnion()
│       ├── glass.glsl.js           # GlassBackground (bg refraction/blur/bleed/rim/ring/shadow) + GlassForeground (5-tap dispersion)
│       ├── glassGroup.glsl.js      # Multi-platter (up to 8 capsules) merged SDF union glass + 4-lobe highlight
│       ├── sdfEffect.glsl.js       # 4-lobe SDFDiffuseKeyFillHighlight + DISPLACEMENT_WARP_FRAG_GLSL
│       ├── whiteGlass.glsl.js      # White-ready lighting shader (0.85px hairline, 18px shade, sheen, bevel, ambientRim)
│       └── filters.glsl.js         # BLIT, VIBRANT_CONTENT, RESTING_LENS, INNER_SHADOW, BINOMIAL_DOWNSAMPLE, FLEX_GLOW, SOLID_CAPSULE, BLUR_CAPSULE
│
├── tabbar/
│   ├── index.html                  # TabBar demo page (cross-links to all components)
│   ├── config.js                   # Width, height, items, icons, names, tint, springs, flex, glass overrides
│   ├── tabbar.js                   # TabBar.cpp + LiquidLensView.cpp (Large) controller
│   ├── main.js                     # Bootstrap, events, HUD
│   └── gl/
│       ├── icons.js                # 94x54 template cell renderer (sub-rect strip upload)
│       └── pipeline.js             # Multi-pass WebGL2 compositor (platter cache, glow, lens warp & dispersion)
│
├── slider/
│   ├── index.html
│   ├── config.js                   # Width, track/thumb heights, style (default/thumbless), rubberband, springs
│   ├── slider.js                   # Slider.cpp + SliderGlassVisualElement.cpp + LiquidLensView (Small)
│   ├── pipeline.js                 # Track, accelerated fill bar, resting shadow, lifted slider lens
│   └── main.js
│
├── switch/
│   ├── index.html
│   ├── config.js                   # 63x28 geometry, colors, springs, previewScale zoom
│   ├── switch.js                   # Switch.cpp + SwitchModernVisualElement.cpp + GestureTrackingSession
│   ├── pipeline.js                 # Off well, sliding Track@3x.png gradient, white knob -> Small glass lens
│   ├── Track@3x.png                # Copied verbatim from UiUi-main/Resources/BuiltIn/Switch/Track@3x.png
│   └── main.js
│
├── btn/
│   ├── index.html                  # Morphing Liquid Glass buttons (Continue, Save, Upload)
│   ├── config.js                   # Button specs, loading/done timings, ScalePulse & ActivityIndicatorView constants
│   ├── btn.js                      # ScalePulse + capsule-to-circle morph + 16-step spinner controller
│   ├── pipeline.js                 # Scissored GlassBackground, highlight, glow, blurred crossfade & 8-spoke spinner
│   └── main.js
│
├── menu/
│   ├── index.html                  # ••• Liquid Morph context menu (w=250, r=32)
│   ├── config.js                   # ListView.h metrics, MorphAnimationSettings.h springs/kicks/union, menu sections
│   ├── menu.js                     # Two-blob groupBlob/menuBlob LiquidMorphAnimation state machine
│   ├── pipeline.js                 # Dynamic 20 pt sdfUnion glass group, flowing 4-lobe highlight, 4 pt crossfade blur
│   └── main.js
│
├── segmented-control/
│   ├── index.html                  # SegmentedControl (Titles ↔ Images switch + Equal / By Content)
│   ├── config.js                   # Exact 32 pt track, 2 pt inset, rubberband, springs, Titles & Images bars
│   ├── segmented.js                # SegmentedControl.cpp + SegmentView.cpp controller
│   ├── pipeline.js                 # Track, resting pill, lifted LiquidLens Large (warp + 5-tap dispersion)
│   └── main.js
│
└── glasses/
    ├── index.html                  # 4 Liquid Glass cards + 3 merging pill buttons + merge smoothness slider
    ├── config.js                   # GalleryScene.cpp layout, cards, buttons, smoothness, flex
    ├── glasses.js                  # Layout + per-element automatic FlexInteraction + glow
    ├── pipeline.js                 # Static layer cache (rtStatic), Regular & Clear glass, Regular A+B sdfUnion merge
    └── main.js
```

---

## Original Source Locations

### 1. UiUi (C++ UI framework & physics)
Root: `C:\Users\prade\Downloads\UiUi-main\UiUi-main`

| Area | Path inside `UiUi-main` |
|---|---|
| TabBar | `Source/Views/TabBar/TabBar.cpp`, `Internal/{ContentView,ItemView}.cpp` |
| Slider | `Source/Views/Slider/Slider.cpp`, `Internal/{SliderDataModel.h,SliderGlassVisualElement.cpp}` |
| Switch | `Source/Views/Switch/Switch.cpp`, `Internal/{SwitchModernVisualElement,SwitchMVEGestureTrackingSession}.cpp` |
| Switch Gradient Asset | `Resources/BuiltIn/Switch/Track@3x.png` (`1890×3 px` = `630×1 pt`) |
| Morphing Button (`ScalePulse`) | `Source/Views/NavigationBar/Internal/ScalePulse.h`, `ButtonTransition.h`, `ItemButton.cpp` |
| Button Spinner (`ActivityIndicatorView`) | `Source/Views/ActivityIndicatorView/ActivityIndicatorView.cpp`, `include/UiUi/Views/ActivityIndicatorView/ActivityIndicatorView.h` |
| Liquid Morph Menu | `Source/AnimationKit/MorphAnimationSettings/MorphAnimationSettings.h`, `Source/AnimationKit/LiquidMorphAnimation/LiquidMorphAnimation.cpp`, `Source/Menus/ContextMenu/Internal/{ListView.h,ContextMenuView.cpp}` |
| SegmentedControl | `Source/Views/SegmentedControl/SegmentedControl.cpp`, `Internal/{SegmentView,SegmentLabel,ContentView}.*`, `KitGallery/Darwin/KitGallery/Components/SegmentedControl/SegmentedControlDemo.cpp` |
| NavigationDemo Menu Items | `KitGallery/Darwin/KitGallery/Components/Navigation/NavigationDemo.cpp` |
| Glasses Showcase (`LIQUID GLASS`) | `KitGallery/Darwin/KitGallery/Gallery/GalleryScene.cpp` (lines 693–785, 1105–1165) |
| LiquidLens | `Source/Views/LiquidLens/LiquidLensView.cpp`, `Internal/{MaterialView,MaterialUtilities}.cpp` |
| Glass Recipes & Layers | `Source/Glass/GlassMaterialProvider/GlassMaterialProvider.{h,cpp}`, `Source/Glass/GlassLayers/GlassLayers.cpp`, `Source/Glass/GlassGroupView/GlassGroupView.cpp` |
| Springs & Flex | `include/UiUi/Animation/Spring.h`, `Source/Animation/Spring.cpp`, `Source/Animation/VelocityIntegrator/`, `Source/Interactions/FlexInteraction/FlexInteraction.cpp` |
| System / Control Colors | `Source/Colors/Internal/{SystemColors,ControlColors}.cpp` |

### 2. IPR (WebGL2 shader & rendering engine)
`UiUi-main` does **not** bundle IPR — its `CMakeLists.txt` references `https://github.com/ktiays/IPR.git`.
We downloaded the IPR archive (via `curl.exe`) to verify the exact WebGL2 shaders & C++ renderers:
- `Source/Platform/WebGL/Shaders/{Common,SDFElement,Glass,SDFEffect,Filters,VariableBlur,CompositeSDFEffect}.glsl`
- `Source/Platform/WebGL/Filters/{Glass,VariableBlur}.cpp`
- `Source/Platform/WebGL/Texture.cpp`
- `Source/Core/Rendering/{GlassBackgroundRender,GlassForegroundRender,GlassDraw,SDFDraw,SDFField,SDFState,ContinuousCorner}.*`
- `Source/Core/Scene/{GlassBackgroundInputs.h,GlassForegroundInputs.h,GlassBackgroundFilter.cpp,ColorMatrix.*}`

---

## How to Extract a New Component (Checklist)

1. **Locate all C++ files & demo** in `UiUi-main`:
   - `Source/Views/<Component>/` and `include/UiUi/Views/<Component>/`
   - `KitGallery/Darwin/KitGallery/Components/` (or search `GalleryScene.cpp` for demo text/constants)
   - `Resources/BuiltIn/<Component>/` for any PNG/image assets (copy verbatim into `<component>/`)
2. **Check its `#include` dependencies** — almost everything maps directly to `core/`:
   - `Spring` / `VelocityIntegrator` / `FlexInteraction` → `../core/math/`
   - `GlassMaterialProvider` / `GlassLayers` → `../core/glass/`
   - `GlassBackground` / `GlassForeground` / `SDFEffect` / `sdfUnion` / `SOLID_CAPSULE` / `BLUR_CAPSULE` → `../core/shaders/`
   - `createRenderTarget` / `buildBinomialMipmap` / `GlowCoverage` → `../core/gl/`
3. **Create a new folder `<name>/`** containing:
   - `config.js` — every editable size, color, spring, layout, and override (commented with C++ source lines)
   - `<name>.js` — pure controller/physics state (1:1 port of the C++ class)
   - `pipeline.js` — WebGL2 compositor reusing `core/` (with static caching + tight `gl.scissor`)
   - `main.js` — bootstrap, pointer/wheel/keyboard events, HUD wiring, `flushFrame()` on `pointerdown`
   - `index.html` — lives **inside `<name>/`**, loads `./main.js`, uses `../image.png` for backdrop, links to sibling components (`../tabbar/index.html`, etc.)
4. **Update cross-links** in the HUD of existing `*/index.html` files.
5. **Verify with Python + headless Chrome WebGL2** (no HTTP server required):
   - Check all relative ES module `import` paths resolve (`missing = 0`).
   - Run a parity checklist against the C++ source constants and formulas.
   - Numerically verify every new math formula (`err <= 1e-9` or machine epsilon).
   - Render frames in headless Chrome (SwiftShader), confirm `gl.getError() === 0`, and visually inspect the PNG screenshot!

### Remaining Components Available in `UiUi-main/Source/Views/`
Best next Liquid Glass / interactive picks:
- `PageControl` (capsule page dots + spring scrubbing)
- `Stepper`
- `ProgressView`, `PickerView`, `VisualEffectView`

---

## Everything We Learned (Gotchas & Fixes)

These are the real bugs we hit and solved directly from C++/GLSL — keep this list handy so you never repeat them:

### WebGL2 / FBO Gotchas
1. **Use immutable `gl.texStorage2D()` for mipmapped FBOs** (`IPR Texture.cpp:78`):
   - Mutable `gl.texImage2D()` caused **`GL_INVALID_FRAMEBUFFER_OPERATION (1286)`** on mip levels 1–7 whenever `TEXTURE_BASE_LEVEL` / `TEXTURE_MAX_LEVEL` changed during binomial downsampling (producing solid black bars/lenses).
   - Fix is already in `core/gl/glUtils.js` (`allocateTextureStorage` + `gl.checkFramebufferStatus`).
2. **Non-mipmapped FBOs for single-level targets**:
   - Targets read via `texture()` without generating mipmaps (`rtWarped`, `rtLensComposite`, `rtScratch`, `rtStatic`) **must** be created with `mipmapped = false`, otherwise WebGL2 returns `(0, 0, 0, 1)` (solid black lens).
3. **Always restore the bound FBO after `buildBinomialMipmap()`**:
   - `buildBinomialMipmap()` changes the bound framebuffer to each mip level. Forgetting `gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo)` afterwards caused **`GL_INVALID_OPERATION (1282)`** (texture feedback loop).
4. **Keep uniform types in lockstep with GLSL**:
   - `uGlowExtent` in `FLEX_GLOW_FRAG_GLSL` must be `vec2` (not `float`) so non-uniform platter stretch scales the radial mask properly and `gl.uniform2f` doesn't throw `1282`.
5. **Do not double-scale `sourceScale` when zooming**:
   - When previewing a control zoomed (e.g., `switch`'s `previewScale`), `l.width` / `l.height` are already in scaled CSS points, so `buildGlassBackgroundUniforms` must still receive `dpr` (not `dpr * scale`).

### Exact Glass & Shader Math
6. **`GlassBackground` vs `GlassForeground` chromatic aberration**:
   - `GlassBackgroundFilter` in IPR does **not** run dispersion (`aberrationAmount = 0`).
   - Chromatic dispersion (5-tap spectral weights) runs **only** in `GlassForegroundFilter`, sampling the composited scene (`platter + neighboring icons + selected icon`).
   - `resolveLens()` starts from `ResolvedGlass{}` defaults (`foregroundEdgeOpacityEnd = 0`, `aberrationHeight = 0`), **not** `ResolvedGlass::identity()` (`1`, `6.6`). Using `identity()` zeroed out the rainbow rim completely.
7. **Do NOT square `lift` on lens glass layers** (`MaterialView.cpp:422-436`):
   - `faceOpacity`, `refraction`, `ringShadow`, and `edgeFade` are already interpolated by `lift` inside `interpolateGlass(identity, lifted, lift)`.
   - Pass **`uOpacity = 1.0`** (`active = lift > 0 ? 1 : 0`) to `progGlassBg` and `progGlassFg` — only `highlight` and `backgroundWarp` use `snapped(lift)`.
   - Because `s.glass_` sits **above** `s.resting_` in C++, copy `rtLensComposite` (after drawing `resting_`) to `rtLensBg` and rebuild mipmaps before running `progGlassBg` so frame 1 has zero pop.
8. **Exact `MaterialView.cpp` warp heights**:
   - `backgroundWarp_` map height = **`36.0`** (`amount = 9 * expansion` for Large, `50 - 41 * expansion` for Small)
   - `contentWarp_` map height = **`11.2`** (`amount = -17.5 * lift`, ovalization `0.5`)
   - `materialWarp_` map height = **`0.16 * m`** (`amount = -0.2 * m * lift`, ovalization `0.0`)
   - `backgroundBlur_` = `6 * (1 - expansion)` (Small lens only; `0` on TabBar)
9. **4-lobe specular highlight** (`SDFDraw.cpp:245-315`, `GlassLayers.cpp:154`):
   - `curvature = 0.75`, `diffuseHeightScale = 8.0`, `diffuseAmountScale = 0.15`, `diffuseSpreadScale = 0.65`, `lobeBias(a) = 1/a - 2`.
   - Vibrancy matrix: `makeLuminanceChromaMatrix(0.912, 1.1765, 0.147)`.
10. **Exact Rec.709 weights & `SystemColors.cpp`**:
    - Luminance weights everywhere (`ColorMatrix`, `Glass`, `Glow`): `(0.2126, 0.7152, 0.0722)`.
    - `systemBlue` = `(0, 136/255, 1, 1)`
    - `systemGreen` = dark `(48/255, 209/255, 88/255, 1)` / light `(52/255, 199/255, 89/255, 1)`
    - `tertiaryLabel` alpha = `76/255`
11. **`FlexInteraction` & `GlowView` rules**:
    - `tracking = this.active` (not gated by `sources & 1`).
    - `minimumSampleInterval = 0.4 / 120`.
    - Child views (`contentView_`, `selectionLensView_`, `GlowContainer`) inherit the parent platter's `platterFlex` transform (`layoutToWindowPoint` / `windowToLayoutPoint`).
    - `GlowCoverage` is a `96×96` blurred-disk LUT (`extent = 3`, `tableSize = 256`, `samples = 48`). `bigGlow`: `sat = 1.2, bias = 0.05`. `littleGlow`: `white = dark ? 0.75 : 0.4`, `gain = 1/(1-min(white, 255/256))`, `sat = 1.5 * gain`. Clamp floor `-0.75`, limit `1.0`.

### Performance & Input Latency (Fast Finger / Mouse Reaction)
12. **Never clamp `dt` to `0.05` for analytic springs**:
    - `Spring` is closed-form and unconditionally stable for any `dt >= 0`. Clamping `dt` to `0.05` throws away real time on slow frames and makes a `0.25 s` spring feel like slow motion. Match `UiUi`: `dt = Math.max(0, timestamp - lastTimestamp)`.
13. **Use one clock everywhere**:
    - Always pass `performance.now() * 0.001` in both pointer handlers and `renderFrame()` (don't mix `performance.now()` with `rAF`'s `tsMs` argument, which can produce `dt = 0` on frame 1).
14. **Cache static layers & scissor tightly**:
    - Running 20–45 full-viewport fragment passes + uploading full-window 2D canvases (32–64 MB/frame at 1080p DPR 2) kills frame rate.
    - Cache `rtPlatter` / `rtStatic` when unchanged, copy only dirty rects (`copyFboRect`), `gl.scissor` every pass and `buildBinomialMipmap(..., dirtyRect)`, and upload only tight icon/overlay strips via `texSubImage2D`.
15. **Flush frame 1 on `pointerdown`**:
    - Call `flushFrame()` inside `pointerdown` (`glasses/main.js`, `btn/main.js`, `menu/main.js`) so visual press feedback starts immediately instead of waiting up to `16.7 ms` for the next `rAF`.
16. **Union previous overlay strip when shrinking**:
    - When uploading a variable-height 2D overlay strip via `texSubImage2D` (e.g. `menu/pipeline.js` closing from 535 pt back to 44 pt), clear the union of `[prevTop, prevBot]` and `[curTop, curBot]` so old menu text never lingers outside the shrunk region.

### Windows Environment Notes
- Use **`py`** (not `python` / `python3`, which hit the Windows Store alias).
- `git` may not be installed — download repos as `.zip` archives with `curl.exe`.
- **No background HTTP server** — user previews everything on their own Live Server.
- Automated headless WebGL2 verification (without starting any server) uses Chrome on `file:///` inline-bundled HTML:
  ```powershell
  "C:\Program Files\Google\Chrome\Application\chrome.exe" `
    --headless=new --no-sandbox --disable-gpu-sandbox `
    --enable-unsafe-swiftshader --use-gl=angle --use-angle=swiftshader `
    --dump-dom "file:///path/to/verify.html"
  ```
- **Inline bundler gotcha:** When concatenating ES modules for `file:///` verification, avoid declaring identical top-level `const` names across two files (export shared constants like `MAX_GLASS_GROUP_PLATTERS` from `core/`).

---

## Known Intentional Differences (TabBar `94.1%` vs `100%`)
The remaining `6 / 101` items in the TabBar checklist are non-active or platform-only:
- `sdfPerCornerShape` (unused for uniform capsules)
- `GlassGroupView` smoothness union on TabBar (TabBar has 1 platter; `sdfUnion` **is** active in `menu/` and `glasses/`)
- `MaterialView` `backgroundBlur` on TabBar (`Small` lens only; **active** in `slider/` and `switch/`)
- `toneHold` / `RGBA16Float` (HDR/EDR only; browser canvas uses SDR `RGBA8`)
- `OpacityPairFilter` / `LiquidLensLiftPortal` (flattened into direct compositing with identical output when unclipped)
- Apple's private SF Symbols font (replaced with matched 24×24 vector paths)
