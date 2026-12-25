/**
 * MenuDemo configuration matching liquid-glass-main/apps/site/src/demos/MenuDemo.tsx
 * and apps/site/src/demos/registry.ts.
 */

export const MENU_CONFIG = {
  // Appearance: 'dark' | 'light'
  theme: 'dark',

  // Backdrop mode: 'image' (../image.png) | 'dark' | 'light' | 'cards'
  backdrop: {
    mode: 'image',
    image: '../image.png',
    fit: 'cover',
  },

  // Demo controls matching liquid-glass-main MenuDemo
  opens: 'click',       // 'click' | 'context'
  align: 'end',         // 'end' | 'center' | 'start'
  submenu: 'stack',     // 'stack' | 'side'
  icons: 'on',          // 'on' | 'off'
  material: 'regular',  // 'regular' | 'clear'
  glassVariant: 'regular',

  // Playback speed multiplier applied to spring dt (1.0 = exact native iOS/UiUi speed)
  // and border-refraction intensity (1.4 = tuned UiUi lensing factor)
  morph: {
    speed: 1.0,
    refract: 1.4,
  },

  // Redesigned menu metrics (still powered by exact liquid-glass-main WebGL2 shader & morph)
  menu: {
    width: 268,
    cornerRadius: 32,
    padding: 8,
    rowRadius: 14,
    offset: 0,
    alignOffset: 0,
    viewportMargin: 8,
    maxHeight: 540,
    submenuOffset: -8,
    submenuAlignOffset: -8,
    triggerSize: 44,
    stagePadding: 22,
  },
};

export const MENU_SYMBOLS = {
  Link: '<path d="M9.5 14.5 14.5 9.5"/><path d="M12.2 6.8 14.4 4.6a3.5 3.5 0 0 1 5 5l-2.2 2.2"/><path d="M11.8 17.2 9.6 19.4a3.5 3.5 0 0 1-5-5l2.2-2.2"/>',
  Share: '<path d="M7 17 17 7M9.5 7H17v7.5"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  Code: '<path d="m8 8-4.5 4L8 16M16 8l4.5 4L16 16M13.5 5.5l-3 13"/>',
  Pin: '<path d="M12 17v4.5M8 4h8l-1 5.2 2.8 3.3H6.2L9 9.2 8 4Z"/>',
  Density: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  Sync: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L20 9"/><path d="M20 4v5h-5"/>',
  Duplicate: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="3"/><path d="M15.5 8.5V6A2.5 2.5 0 0 0 13 3.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5"/>',
  Export: '<path d="M12 15.5V4m0 0L8 8m4-4 4 4"/><rect x="4" y="15.5" width="16" height="4.5" rx="2"/>',
  History: '<circle cx="12" cy="12" r="8.2"/><path d="M12 7.5V12l3 2"/>',
  Delete: '<path d="M4.5 7h15M9.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v2"/><path d="M7.5 7l.8 11.2A2 2 0 0 0 10.3 20h3.4a2 2 0 0 0 2-1.8L16.5 7"/>',
};
