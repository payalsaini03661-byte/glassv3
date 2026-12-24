/**
 * Liquid Glass Morphing Menu Configuration
 * Every default matches UiUi-main:
 *  - Source/AnimationKit/MorphAnimationSettings/MorphAnimationSettings.h
 *  - Source/AnimationKit/LiquidMorphAnimation/LiquidMorphAnimation.cpp
 *  - Source/Menus/ContextMenu/Internal/ListView.h
 *  - KitGallery/Darwin/KitGallery/Components/Navigation/NavigationDemo.cpp
 */

export const MENU_CONFIG = {
  // Appearance: 'dark' | 'light'
  theme: 'dark',

  // Display scale ('auto' uses devicePixelRatio)
  displayScale: 'auto',

  // Backdrop mode: 'image' (../image.png) | 'cards' (pastel cards)
  backdrop: {
    mode: 'image',
    image: '../image.png',
    fit: 'cover',
  },

  // Glass mode: 'regular' (follows theme) | 'light' | 'dark' | 'clear'
  glassVariant: 'regular',

  // Trigger ••• circular glass button (logical pt)
  trigger: {
    size: 44,
    centerOffsetX: 0,          // 0 = centered horizontally (near centre)
    topMargin: 120,            // Comfortable room above and below for morph animation
  },

  // Exact liquid-glass-main menu metrics (logical pt)
  menu: {
    width: 256,                // --lg-menu-width: 256px
    cornerRadius: 32,          // --lg-menu-radius: 32px
    rowHeight: 44,             // --lg-menu-row: 44px
    subtitleRowHeight: 54,
    inlineRowHeight: 58,
    separatorHeight: 1,
    separatorInset: 20,
    topPadding: 6,             // --lg-menu-padding: 6px
    bottomPadding: 6,          // --lg-menu-padding: 6px
    gapFromButton: 8,
    highlightRadius: 13,       // --lg-menu-row-radius: 13px
    highlightInset: 6,
  },

  // Exact MorphAnimationSettings.h tuning parameters
  morph: {
    speed: 0.7,
    mainEjectSpring:      { dampingRatio: 0.75, response: 0.5 },
    mainAbsorbSpring:     { dampingRatio: 0.8,  response: 0.7 },
    collapsedSourceSpring:{ dampingRatio: 1.0,  response: 0.3 },
    unionGaussianRadius: 20,   // Smooth-min SDF liquid bridge peak!
    unionGrowDuration: 0.3 * 0.7,
    unionShrinkDuration: 0.1 * 0.7,
    unionRiseSpring:      { dampingRatio: 1.0,  response: 0.1 },
    unionReturnSpring:    { dampingRatio: 1.0,  response: 0.6 },
    collapsedSourceRatio: 0.25,
    fullyExpandedDelay: 0.1,   // × speed = 0.07 s (overrounded -> cornerRadius)
    crossfadeBlur: 4,          // pt
    kickRiseSpring:       { dampingRatio: 1.0,  response: 0.2 },
    menuKickBase: -80,
    groupKickBase: 40,
    kickMinimumHeight: 60,
    kickHeightRange: 140,
    kickMinimumFraction: 0.5,
    menuKickReturnDelay: 0.1,  // × speed
    groupKickReturnDelay: 0.15,// × speed
    // Lensing portal pulse (LiquidMorphAnimation.cpp:365-391)
    blurInSpring:         { dampingRatio: 1.0,  response: 0.3 },
    blurOutSpring:        { dampingRatio: 0.8,  response: 0.45 },
    lensingGrowDelay: 0.12,    // × speed
    lensingShrinkDelay: 0.1,   // × speed
    blurOutMinScale: 1.2,
    blurOutMaxScale: 1.65,
    lensingBlurRadius: 4,
  },

  flex: {
    enabled: true,
    variant: 'menu',           // Exact FlexInteraction.cpp FlexVariant::Menu!
    glowEnabled: true,
  },

  typography: {
    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif',
    itemSize: 17,              // liquid-glass-main: 400 17px/22px
    subtitleSize: 12,
    headerSize: 12,
  },

  // Compact 3-line menu
  sections: [
    {
      items: [
        { id: 'copy', label: 'Copy', icon: 'copy' },
        { id: 'share', label: 'Share', icon: 'share' },
        { id: 'delete', label: 'Delete', icon: 'trash', destructive: true },
      ],
    },
  ],
};
