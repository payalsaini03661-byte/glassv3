/**
 * iOS 27 Siri Orb (Dynamic Island Clear Liquid Glass) Configuration
 *
 * Dimensions grounded in Apple HIG Dynamic Island metrics (393x852 pt Pro class):
 *  - Dynamic Island idle cutout: 125 × 36.67 pt, radius 18.335 pt (full capsule)
 *  - iOS 27 Siri Orb expanded state: 126 × 108 pt, radius 54 pt (~1.17:1 smooth oval pill)
 */

export const SIRI_CONFIG = {
  // Appearance: 'dark' | 'light'
  theme: 'dark',

  // Display scale ('auto' uses devicePixelRatio)
  displayScale: 'auto',

  // Preview magnification (logical pt scale; sourceScale stays at dpr to avoid double-scaling)
  previewScale: 2.0,

  // Shared repo backdrop wallpaper (relative to siri/index.html)
  backdrop: {
    image: '../image.png',
    fit: 'cover',
    mode: 'image', // 'image' | 'dark' | 'light'
  },

  // Initial state: 'orb' | 'thinking' | 'response' | 'island'
  initialState: 'orb',

  // Exact geometry (logical pt)
  geometry: {
    island: {
      width: 125,
      height: 36.67,
      radius: 18.335,
    },
    orb: {
      width: 132,
      height: 102,
      radius: 51,
    },
    thinking: {
      width: 228,
      height: 50,
      radius: 25,
    },
    response: {
      width: 344,
      height: 128,
      radius: 36,
    },
    // Anchor position: vertical center fraction of viewport (0.5 = dead center)
    centerYRatio: 0.48,
  },

  // Intermediate thinking state (sub-second pause between Orb -> Response)
  thinking: {
    duration: 0.85,   // seconds before auto-morphing into the response pill
    dotCount: 6,      // matches the 6 glowing dots in the reference pill
    orbitRadius: 9.8, // logical pt
    offsetX: 28,      // distance from pill left edge to spinner center
    spinSpeed: 1.55,  // revolutions per second
  },

  // Original 4-line welcome response shown when morphing Orb -> Response pill
  response: {
    lines: [
      { text: 'Clear skies and a light breeze ahead' },
      { text: 'this afternoon, reaching ', bold: 'around 24°.' },
      { text: 'A calm, bright evening is expected' },
      { text: 'after sunset.' },
    ],
    fontSize: 15.5,
    lineHeight: 20.5,
    paddingX: 24,
    paddingTop: 26,
    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI", Roboto, sans-serif',
  },

  // Top-half black gradient & center aurora appearance
  effects: {
    // Height of the black top region inside the orb (0.0 = none, 0.50 = top half)
    blackTopCoverage: 0.50,
    // Softness of the fade from solid OLED black down into clear glass
    blackTopSoftness: 0.38,
    // Aurora ribbon intensity (0.0 = off, 1.0 = default iOS 27 luminous band)
    auroraIntensity: 1.0,
    // Aurora animation speed multiplier
    auroraSpeed: 2.2,
    // Show subtle camera/sensor dark optics inside the top black Dynamic Island region
    showSensorOptics: true,
    // Ambient glow cast right beneath the bottom rim of the orb
    bottomGlow: 0.55,
  },

  // Analytic spring for Orb <-> Island morphing
  morphSpring: {
    response: 0.42,
    damping: 0.78,
  },

  // Flex interaction (spring wobble + touch glow)
  flex: {
    enabled: true,
    variant: 'automatic',
    glowEnabled: true,
  },
};
