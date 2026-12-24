/**
 * Liquid Glass Slider Configuration
 * Every default value matches UiUi-main (Slider.cpp, SliderGlassVisualElement.cpp,
 * LiquidLensView.cpp [Small], MaterialView.cpp, GlassMaterialProvider.cpp).
 */

export const SLIDER_CONFIG = {
  // Appearance: 'light' | 'dark'
  theme: 'dark',

  // Display scale ('auto' uses devicePixelRatio)
  displayScale: 'auto',

  // Style: 'default' | 'thumbless'
  style: 'default',

  // Value range & initial value
  value: 0.5,
  minimumValue: 0.0,
  maximumValue: 1.0,
  continuous: true,
  enabled: true,
  trackEnabled: true,       // true lets mouse click anywhere on track (SliderDataModel default: false)
  speedMultiplier: 1.0,
  rtl: false,

  // Backdrop image path (relative to slider/index.html)
  backdrop: {
    image: '../image.png',
    fit: 'cover',
  },

  // Geometry (Slider.cpp & SliderGlassVisualElement.cpp, in logical pt)
  layout: {
    width: 320,
    minimumControlHeight: 34.0,
    trackHeight: 6.0,
    thumblessTrackHeight: 7.0,
    restingThumbWidth: 37.0,
    restingThumbHeight: 24.0,
    liftedThumbScale: 1.55,       // 37*1.55 = 57.35, 24*1.55 = 37.2
    minimumThumbHitSize: 48.0,
    thumblessExpansionFactor: 2.4,
    valueImageSpacing: 11.0,
    centerOffsetY: 0.0,           // Offset from viewport center (0 = dead center)
  },

  // Rubberband & edge stretch physics (SliderGlassVisualElement.cpp:20-29)
  stretch: {
    stretchLimitPoints: 12.0,
    rubberbandCoefficient: 0.55,
    acceleratedThumbFillRange: 0.02,
    driftFactor: 0.27,            // stretchWidthFactor = 0.73, driftTranslationFactor = 0.77
    squishFactor: 0.92,
    minSquishPoints: 4.0,
  },

  // Release velocity projection (SliderGlassVisualElement.cpp:36-37)
  release: {
    projectionSeconds: 0.099,
    projectionThresholdPoints: 10.0,
  },

  // Colors (SystemColors.cpp systemBlue + SliderGlassVisualElement.cpp:44-61)
  colors: {
    minimumTrackTint: { r: 0.0, g: 136 / 255, b: 1.0, a: 1.0 },
    maximumTrackDark: { r: 1.0, g: 1.0, b: 1.0, a: 0.1 },
    maximumTrackLight: { r: 0.0, g: 0.0, b: 0.0, a: 0.1 },
    thumbRestingColor: { r: 1.0, g: 1.0, b: 1.0, a: 1.0 },
    thumbTintOverride: null,      // optional { r, g, b, a }
    restingShadow: {
      color: { r: 0.0, g: 0.0, b: 0.0, a: 1.0 },
      opacity: 0.14,
      radius: 5.0,
      offsetX: 0.0,
      offsetY: 1.0,
    },
    disabledAlpha: 0.5,
  },

  // Exact springs (SliderGlassVisualElement.cpp:30-34 & LiquidLensView.cpp:176-190)
  springs: {
    programmatic: { response: 0.4, dampingRatio: 0.8 },
    interactivePan: { response: 0.4, dampingRatio: 1.0 },
    pressScale: { response: 0.8, dampingRatio: 0.9 },
    lensExpansionUp: { response: 0.27, dampingRatio: 0.625, retargetImpulse: 0.032 },
    lensExpansionDown: { response: 0.5, dampingRatio: 0.7, retargetImpulse: 0.016 },
    lensLiftUp: { response: 0.27, dampingRatio: 0.625, retargetImpulse: 0.032 },
    lensLiftDown: { response: 0.4, dampingRatio: 1.0, retargetImpulse: 0.0 },
    lensHangTime: 0.22,
  },

  // Flex interaction (LiquidLensView.cpp:94-100: Movement only, lift=false, glow=false)
  flex: {
    enabled: true,
    variant: 'liquidLens',
  },

  // LiquidLensStyle::Small optics (SliderGlassVisualElement.cpp:128 + MaterialView.cpp:408)
  lens: {
    warpsContentBelow: false,     // exact SliderGlassVisualElement.cpp:129
    smallBackgroundBlurMax: 6.0,  // MaterialView.cpp:409: 6 * (1 - expansion)
    smallBackgroundWarpStart: 50.0,
    smallBackgroundWarpDelta: 41.0, // 50 - 41 * expansion
    contentDisplacementAmount: -17.5,
    innerShadowRadius: 3.0,
    innerShadowOffsetY: 7.0,
    innerShadowOpacity: 0.06,
  },
};
