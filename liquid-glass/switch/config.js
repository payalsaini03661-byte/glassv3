/**
 * Liquid Glass Switch Configuration
 * Every default value matches UiUi-main (Switch.cpp, SwitchModernVisualElement.cpp,
 * SwitchMVEGestureTrackingSession.cpp, SystemColors.cpp, LiquidLensView.cpp [Small]).
 */

export const SWITCH_CONFIG = {
  // Appearance: 'light' | 'dark'
  theme: 'dark',

  // Display scale ('auto' uses devicePixelRatio)
  displayScale: 'auto',

  // Initial state & interaction
  on: false,
  enabled: true,
  rtl: false,

  // Visual preview scale on desktop (1.0 = exact 63x28 logical pt; e.g. 2.0 to inspect glass details)
  previewScale: 1.0,

  // Backdrop image path (relative to switch/index.html)
  backdrop: {
    image: '../image.png',
    fit: 'cover',
  },

  // Exact geometry (Switch.cpp & SwitchModernVisualElement.cpp, logical pt)
  layout: {
    width: 63.0,
    height: 28.0,
    wellCornerRadius: 14.0,
    wellImageWidth: 630.0,     // Track@3x.png = 1890 x 3 px -> 630 x 1 pt
    wellImageHeight: 31.0,
    wellImageCenterY: 15.5,
    knobMinimumPosition: 20.5,
    knobMaximumPosition: 42.5,
    knobCenterY: 14.0,
    knobRestingWidth: 37.0,
    knobRestingHeight: 24.0,
    knobPressedWidth: 58.0,
    knobPressedHeight: 115.0 / 3.0,
    panToggleThreshold: 25.0,  // SwitchMVEGestureTrackingSession.cpp:104
    rubberbandLimit: 12.0,     // SwitchModernVisualElement.cpp:432
    rubberbandCoefficient: 0.55,
    centerOffsetY: 0.0,
  },

  // Exact colors (SystemColors.cpp: tertiaryLabel & systemGreen)
  colors: {
    offTrackLight: { r: 60 / 255, g: 60 / 255, b: 67 / 255, a: 76 / 255 },
    offTrackDark:  { r: 235 / 255, g: 235 / 255, b: 245 / 255, a: 76 / 255 },
    onTintLight:   { r: 52 / 255, g: 199 / 255, b: 89 / 255, a: 1.0 },
    onTintDark:    { r: 48 / 255, g: 209 / 255, b: 88 / 255, a: 1.0 },
    onTintOverride: null,      // optional { r, g, b, a }
    knobRestingColor: { r: 1.0, g: 1.0, b: 1.0, a: 1.0 },
    disabledAlpha: 0.5,
  },

  // Exact springs (SwitchModernVisualElement.cpp & LiquidLensView.cpp [Small])
  springs: {
    knobPosition: { response: 0.3, dampingRatio: 1.0 },
    wellTowardOn: { response: 0.68, dampingRatio: 1.0 },
    wellTowardOff: { response: 0.4, dampingRatio: 1.0 },
    lensExpansionUp:   { response: 0.27, dampingRatio: 0.625, retargetImpulse: 0.032 },
    lensExpansionDown: { response: 0.5, dampingRatio: 0.7, retargetImpulse: 0.016 },
    lensLiftUp:        { response: 0.27, dampingRatio: 0.625, retargetImpulse: 0.032 },
    lensLiftDown:      { response: 0.4, dampingRatio: 1.0, retargetImpulse: 0.0 },
    lensHangTime: 0.22,
  },

  // Flex interaction (LiquidLensView.cpp:94-100)
  flex: {
    enabled: true,
    variant: 'liquidLens',
  },

  // LiquidLensStyle::Small optics (MaterialView.cpp:408)
  lens: {
    warpsContentBelow: true,   // LiquidLensView default
    smallBackgroundBlurMax: 6.0,
    smallBackgroundWarpStart: 50.0,
    smallBackgroundWarpDelta: 41.0,
    innerShadowRadius: 3.0,
    innerShadowOffsetY: 7.0,
    innerShadowOpacity: 0.06,
  },
};
