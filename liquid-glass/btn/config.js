/**
 * Morphing Liquid Glass Button Configuration
 * Every constant matches UiUi-main:
 *  - Source/Views/NavigationBar/Internal/ScalePulse.h
 *  - Source/Views/NavigationBar/Internal/TranslationKick.h
 *  - Source/Views/NavigationBar/Internal/PlatterContainerView.cpp (smoothness = 12 pt)
 *  - Source/Views/NavigationBar/NavigationBar.cpp (match geometry/blur springs)
 *  - Source/Views/ActivityIndicatorView/ActivityIndicatorView.cpp
 */

export const BTN_CONFIG = {
  // Appearance: 'light' (best to inspect white-bg glass!) | 'dark'
  theme: 'light',

  // Display scale ('auto' uses devicePixelRatio)
  displayScale: 'auto',

  // Backdrop mode: 'image' (../image.png) | 'light' (pure #FFFFFF -> core whiteGlass!) | 'dark' (#000) | 'cards'
  backdrop: {
    mode: 'image',
    image: '../image.png',
    fit: 'cover',
  },

  // Glass recipe: 'regular' | 'light' | 'dark' | 'clear'
  // (whiteGlass activates automatically whenever backdrop.mode is 'light' or 'white')
  glassVariant: 'regular',

  // Loading behavior for spinner & split-download buttons
  loading: {
    autoFinish: true,
    durationSeconds: 1.8,      // Auto-complete Download/Continue after 1.8 s
    doneHoldSeconds: 1.0,      // Show checkmark briefly before returning to original title
  },

  // Exact 3 demo buttons requested:
  //  1. behavior: 'spinner'  -> Continue -> circle + 8-spoke ActivityIndicatorView
  //  2. behavior: 'swap'     -> Save <-> Saving (exact NavigationBar ScalePulse + blur + width spring)
  //  3. behavior: 'split'    -> Download -> sdfUnion(12pt) split (circle spinner + ✕ cancel) -> ✓ Done
  buttons: [
    {
      id: 'continue',
      behavior: 'spinner',
      label: 'Continue',
      height: 44,
      minWidth: 112,
      paddingX: 22,
    },
    {
      id: 'save',
      behavior: 'swap',
      label: 'Save',
      altLabel: 'Bookmarked',
      height: 44,
      minWidth: 88,
      paddingX: 22,
    },
    {
      id: 'download',
      behavior: 'split',
      label: 'Download',
      doneLabel: 'Done',
      height: 48,
      minWidth: 128,
      paddingX: 22,
      splitGap: 10,              // Gap between spinner circle and ✕ cancel circle
      unionSmoothness: 12,       // Exact PlatterContainerView.cpp:20 smoothness = 12
    },
  ],

  // Exact ActivityIndicatorView.cpp constants
  spinner: {
    style: 'medium',           // 'medium' (20x20) | 'large' (37x37)
    fullLoopDuration: 0.8,     // ActivityIndicatorView.h:28
    spokeBlendAlpha: 0.85,     // ActivityIndicatorView.cpp:36
    stepAlphaTable: [
      1.000, 0.915, 0.830, 0.745, 0.660, 0.575, 0.490, 0.405,
      0.320, 0.320, 0.320, 0.320, 0.320, 0.320, 0.320, 0.320,
    ],
  },

  // Exact NavigationBar.cpp, ScalePulse.h, TranslationKick.h springs
  springs: {
    geometry: { duration: 0.416, bounce: 0.25 },      // NavigationBar.cpp:308-309
    appearance: { duration: 0.416, bounce: 0.25 },    // Single spring for opacity (1-a) & blur (10*a)
    appearanceBlurRadius: 10,                         // NavigationBar.cpp:49 / ContentView.cpp:218
    scalePulseGrowing: { duration: 0.292, bounce: 0.5 },
    scalePulseReturnX: { duration: 0.416, bounce: 0.5, delay: 0.142 },
    scalePulseReturnY: { duration: 0.416, bounce: 0.416, delay: 0.113 },
    blurReturnDelay: 0.142,
    blurSpring: { duration: 0.416, bounce: 0.25 },
    kickOffsetDelay: 0.05,                            // TranslationKick.h:87
    kickReturnDelay: 0.15,                            // TranslationKick.h:88
    kickFactor: 6,                                    // TranslationKick.h:89
    kickOffset: { duration: 0.25, bounce: 0 },        // TranslationKick.h:51
    kickReturn: { duration: 0.5, bounce: 0.166 },     // TranslationKick.h:52
  },

  flex: {
    enabled: true,
    variant: 'automatic',
    glowEnabled: true,
  },

  typography: {
    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif',
    buttonSize: 17,
    buttonWeight: 500,
  },
};
