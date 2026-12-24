/**
 * TabBar & Liquid Glass Configuration
 * Every default value matches UiUi-main (TabBar.cpp, LiquidLensView.cpp,
 * MaterialView.cpp, GlassMaterialProvider.cpp, FlexInteraction.cpp).
 *
 * Edit anything in this file to customize the tab bar size, length, items,
 * icons, names, colors, springs, lens optics, and glass material.
 */

export const TABBAR_CONFIG = {
  // Appearance: 'light' | 'dark' (TabBarDemo screenshot uses 'dark')
  theme: 'dark',

  // Layout idiom: 'phone' | 'pad'
  // - 'phone': floating bar with outerMargin (21 pt each side), >3 items stretches to available width
  // - 'pad': compact width = 16 + 86 * items.length, capped to available width
  idiom: 'phone',

  // Display scale ('auto' uses devicePixelRatio so rim strokes stay razor-sharp on 1x/2x/3x screens;
  // or pass a fixed number like 3 for Retina)
  displayScale: 'auto',

  // Tab bar dimensions (logical points) — matched to liquid-glass-main TabBar
  layout: {
    height: 62,             // 54 pt segment + 4 pt top & bottom padding
    maxWidth: 400,          // null for full available width on phone, or number in pt
    minWidth: 160,
    outerMargin: 21,        // TabBar.cpp: 42 total (21 pt each side)
    verticalAlign: 'center',// 'center' | 'bottom'
    bottomOffset: 36,       // Distance from bottom when verticalAlign === 'bottom'
    horizontalPadding: 8,   // Platter padding around items
    itemVerticalInset: 4,   // TabBar.cpp: {x, 4, width, height - 8}
    itemTemplateWidth: 86,  // liquid-glass-main: --lg-tab-width: 86px
    itemTemplateHeight: 54,
    lensOutsetX: 16,        // TabBar.cpp: itemWidth() + 16 when lifted
    lensOutsetY: 16,        // TabBar.cpp: height + 16 when lifted
    hitPadding: 8,          // TabBar.cpp pointInside: +-8 pt
    rtl: false,             // Right-to-left layout direction
  },

  // Selected tab tint color (RGB 0..1, alpha 0..1) — liquid-glass-main #0091ff
  tintColor: { r: 0.0, g: 145 / 255, b: 1.0, a: 1.0 },

  // Backdrop image path (relative to tabbar/index.html)
  backdrop: {
    image: '../image.png',
    fit: 'cover',           // 'cover' | 'contain'
  },

  // Tab bar items — edit id, label, icon, enabled freely.
  // Built-in icon names: 'home', 'search', 'profile', 'star', 'settings', 'heart', 'bell', 'compass', 'folder', 'chat', 'camera', 'music'
  // Or pass a custom SVG path string via `iconPath: "M..."` (24x24 viewBox).
  items: [
    { id: 'home',    label: 'Home',    icon: 'home',    enabled: true },
    { id: 'search',  label: 'Search',  icon: 'search',  enabled: true },
    { id: 'profile', label: 'Profile', icon: 'profile', enabled: true },
  ],
  initialSelectedIndex: 0,

  // Exact liquid-glass-main apps/site TabBar typography & icon metrics inside each 86x54 cell
  itemContent: {
    iconSize: 28.56,        // --lg-tab-icon-size: 28px (+2% tweak)
    iconCenterY: 21,        // Centered 28px icon + 12px label stack (40px) inside 54px cell -> top 7px
    fontSize: 9.5,          // apps/site demo: font-size: 9.5px
    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif',
    normalWeight: 600,      // liquid-glass-main: font-weight: 600
    selectedWeight: 600,    // liquid-glass-main: font-weight: 600
    labelY: 35,             // --lg-tab-gap: 0px (7 + 28 = 35px)
    labelBoxHeight: 12,     // line-height: 12px
    disabledOpacity: 0.35,  // ItemView.cpp: 0.35
    liftContentScale: 0.16, // ItemView.cpp: scale = 1 + 0.16 * clamp(lift, 0, 1)
  },

  // Spring physics (exact values from TabBar.cpp & LiquidLensView.cpp)
  springs: {
    // Horizontal tracking spring while actively dragging across tabs
    positionDragging: { response: 0.17, dampingRatio: 0.85 },
    // Horizontal settling spring after tap or release
    positionSettling: { response: 0.4, dampingRatio: 0.85 },
    // LiquidLens expansion (width/height growth when lifted/lowered)
    lensExpansionUp:   { response: 0.25, dampingRatio: 1.0, retargetImpulse: 0.0 },
    lensExpansionDown: { response: 0.25, dampingRatio: 1.0, retargetImpulse: 0.0 },
    // LiquidLens material lift (optical glass transition)
    lensLiftUp:   { response: 0.25, dampingRatio: 1.0, retargetImpulse: 0.0 },
    lensLiftDown: { response: 0.4,  dampingRatio: 1.0, retargetImpulse: 0.0 },
    // Minimum hang time before an animated unlift begins (LiquidLensView.cpp)
    lensHangTime: 0.22,
    // Distance threshold to release lens when approaching target (TabBar.cpp)
    lensReleaseDistance: 8,
    // Drag threshold to disable re-select on current tab (TabBar.cpp)
    reselectCancelDistance: 4,
  },

  // Flex interaction (squash/stretch, lift, and glow from FlexInteraction.cpp)
  flex: {
    enabled: true,
    platterVariant: 'automatic',   // 'automatic' | 'small' | 'large' | 'ultraSmall'
    lensVariant: 'liquidLens',     // 'liquidLens' | 'loupe' | 'smallLoupe'
    platterLiftEnabled: true,
    platterFlexEnabled: true,
    platterGlowEnabled: true,      // FlexInteraction::showGlow() on platter (off on lens)
    lensMovementFlexEnabled: true,
    lensSensitivity: 1.25,         // 1.0 = exact UiUi (2500 normalization); >1 = slightly more reactive
  },

  // Liquid Lens optical overrides (null = use exact GlassMaterialProvider values)
  lens: {
    warpsContentBelow: true,
    // MaterialView.cpp: backgroundDisplacement amount = 9 * expansion (large lens)
    backgroundWarpAmount: 9.0,
    // MaterialView.cpp: contentDisplacement amount = -17.5 * lift
    contentDisplacementAmount: -17.5,
    // MaterialView.cpp: resting backdrop blur radius = 2
    restingBlurRadius: 2.0,
    // MaterialView.cpp: inner shadow when lifted
    innerShadowRadius: 3.0,
    innerShadowOffsetY: 7.0,
    innerShadowOpacity: 0.06,
    // Optional overrides (set a number to override GlassMaterialProvider)
    refractionAmountScale: 1.0,
    aberrationScale: 1.0,
    highlightScale: 1.0,
  },

  // Glass platter overrides (1.0 = exact GlassMaterialProvider::resolveRegular)
  glass: {
    variant: 'regular',     // 'regular' | 'clear'
    blurScale: 1.0,
    refractionScale: 1.0,
    bleedScale: 1.0,
    lightingScale: 1.0,
    ringShadowScale: 1.0,
    dropShadowScale: 1.0,
    faceFillOpacityOverride: null, // null = recipe default (0.2 light, 0.0 dark)
  },

  // Optional debug / UI controls
  showControls: true,
};
