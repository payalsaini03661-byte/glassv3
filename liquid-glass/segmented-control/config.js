/**
 * SegmentedControl Configuration (1:1 UiUi SegmentedControl.cpp + SegmentView.cpp + ControlColors.cpp)
 * Folder: segmented-control/
 */

export const SEGMENTED_CONFIG = {
  // Appearance: 'dark' | 'light'
  theme: 'dark',

  // Active mode: 'titles' | 'images' (switched by the HUD button)
  mode: 'titles',

  // Glass mode for lifted lens: 'control' (exact LiquidLens Large) | 'regular' | 'light' | 'dark'
  lensGlass: 'control',

  // Display scale ('auto' uses devicePixelRatio)
  displayScale: 'auto',

  // Backdrop: 'image' (../image.png) | 'solid' (clean dark/light surface like KitGallery)
  backdrop: {
    mode: 'image',
    image: '../image.png',
    fit: 'cover',
  },

  // Control geometry (exact SegmentedControl.cpp:556, 179, 747)
  control: {
    width: 440,                  // SegmentedControlDemo.cpp:104 max width = 440 pt
    height: 32,                  // SegmentedControl.cpp:556 sizeThatFits height = 32 pt
    previewScale: 1.5,           // Crisp desktop preview zoom (1.0 = exact 1:1 pt size)
    indicatorInset: 2,           // selectionIndicatorInset = 2 pt on each edge
    liftedOutsetX: 12,           // SegmentedControl.cpp:747 (+24 total width)
    liftedOutsetY: 8,            // SegmentedControl.cpp:747 (+16 total height)
    byContent: false,            // apportionsSegmentWidthsByContent
    mostlyInsideMargin: 70,      // SegmentedControl.cpp:54
  },

  // Exact UiUi colors (SystemColors.cpp:385 + ControlColors.cpp:10)
  colors: {
    trackDark:  'rgba(118, 118, 128, 0.24)',
    trackLight: 'rgba(118, 118, 128, 0.12)',
    indicatorDark:  'rgba(235, 235, 245, 0.30)',
    indicatorLight: 'rgba(255, 255, 255, 1.0)',
    labelDark:  'rgba(255, 255, 255, 0.96)',
    labelLight: 'rgba(0, 0, 0, 0.92)',
    dimAlphaDark: 0.4,           // SegmentView.cpp:188
    dimAlphaLight: 0.2,
  },

  // Exact SegmentedControl.cpp:44-50 springs & rubberband
  springs: {
    centerResponse: 0.4,
    draggedCenterResponse: 0.2,
    centerDampingRatio: 0.85,
    draggedWidthResponse: 0.25,
    draggedWidthDamping: 1.0,
    liftDuration: 0.18,
    liftBounce: 0.2,
    dropDuration: 0.28,
    dropBounce: 0.15,
    rubberbandLimit: 12,         // SegmentedControl.cpp:733-740
    rubberbandCoeff: 0.55,
    dimDuration: 0.47,           // SegmentView.cpp:59
  },

  // Exact ContentView.h:15 typography (13 pt, medium 500 when selected)
  typography: {
    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif',
    fontSize: 13,
    weightRegular: 400,
    weightSelected: 500,
    iconSize: 16,
  },

  // Both bars (switchable via HUD button!)
  bars: {
    titles: {
      selectedIndex: 0,
      segments: [
        { id: 'first',  title: 'First' },
        { id: 'second', title: 'Second' },
        { id: 'third',  title: 'Third' },
      ],
    },
    images: {
      selectedIndex: 1,
      segments: [
        { id: 'home',    icon: 'home',    label: 'Home' },
        { id: 'search',  icon: 'search',  label: 'Search' },
        { id: 'profile', icon: 'profile', label: 'Profile' },
      ],
    },
  },
};
