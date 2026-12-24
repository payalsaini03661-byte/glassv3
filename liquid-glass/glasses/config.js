/**
 * Core Liquid Glass Showcase Configuration (cards & buttons)
 * Exact defaults from UiUi-main/KitGallery/Darwin/KitGallery/Gallery/GalleryScene.cpp:720-785, 1105-1155.
 */

export const GLASSES_CONFIG = {
  // Appearance: 'dark' | 'light' (matches screenshot: dark)
  theme: 'dark',

  // Display scale ('auto' uses devicePixelRatio)
  displayScale: 'auto',

  // Backdrop image path (relative to glasses/index.html)
  backdrop: {
    image: '../image.png',
    fit: 'cover',
  },

  // Exact GalleryScene.cpp layout geometry (logical pt)
  layout: {
    maxContentWidth: 960,
    outerMargin: 24,
    gridGap: 12,
    cardHeight: 88,
    cardRadius: 22,
    stageHeight: 80,
    pillHeight: 52,
    pillMaxWidth: 156,
    pillMinWidth: 80,
    mergeGap: 10,
    clearGap: 16,
    smoothness: 12,        // GlassContainerEffect spacing (adjustable via HUD slider!)
  },

  // Exact GalleryScene.cpp:728-733 cards
  cards: [
    { id: 'reg',     title: 'Regular',             variant: 'regular', interactive: false },
    { id: 'clr',     title: 'Clear',               variant: 'clear',   interactive: false },
    { id: 'int-reg', title: 'Interactive Regular', variant: 'regular', interactive: true  },
    { id: 'int-clr', title: 'Interactive Clear',   variant: 'clear',   interactive: true  },
  ],

  // Exact GalleryScene.cpp:767-771 pill buttons (Regular A & B merge via sdfUnion!)
  buttons: [
    { id: 'btn-reg-a', label: 'Regular A', variant: 'regular', interactive: true, group: 'regular' },
    { id: 'btn-reg-b', label: 'Regular B', variant: 'regular', interactive: true, group: 'regular' },
    { id: 'btn-clr',   label: 'Clear',     variant: 'clear',   interactive: true, group: 'clear'   },
  ],

  // Flex interaction for interactive cards & buttons
  flex: {
    enabled: true,
    variant: 'automatic',
    glowEnabled: true,
  },

  typography: {
    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif',
    titleSize: 14,
    buttonSize: 14,
  },
};
