/**
 * Component registry and topbar SegmentedControl configuration.
 */

export const SITE_COMPONENTS = [
  { id: 'tabbar',            label: 'TabBar',    path: '../liquid-glass/tabbar/index.html' },
  { id: 'slider',            label: 'Slider',    path: '../liquid-glass/slider/index.html' },
  { id: 'switch',            label: 'Switch',    path: '../liquid-glass/switch/index.html' },
  { id: 'btn',               label: 'Button',    path: '../liquid-glass/btn/index.html' },
  { id: 'menu',              label: 'Menu',      path: '../liquid-glass/menu/index.html' },
  { id: 'segmented-control', label: 'Segmented', path: '../liquid-glass/segmented-control/index.html' },
  { id: 'glasses',           label: 'Glasses',   path: '../liquid-glass/glasses/index.html' },
  { id: 'siri',              label: 'Siri',      path: '../liquid-glass/siri/index.html' },
];

export const NAVBAR_CONFIG = {
  theme: 'dark',
  backdropMode: 'image',
  backdropImage: '../liquid-glass/image.png',
  controlWidth: 810,
  controlHeight: 36,
  previewScale: 1.15,
  byContent: true,
};
