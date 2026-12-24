/**
 * Declarative HUD specifications for every component in the showcase.
 * Every component uses the unified `Theme: Image | Dark | Light` segmented control
 * (matching TabBar), plus its own component-specific controls from index.html.
 */

const THEME_CONTROL = {
  type: 'theme',
  label: 'Theme',
  options: [
    { value: 'image', label: 'Image' },
    { value: 'dark',  label: 'Dark'  },
    { value: 'light', label: 'Light' },
  ],
};

export const HUD_SPECS = {
  tabbar: [
    THEME_CONTROL,
    {
      type: 'segmented',
      key: 'glassVariant',
      label: 'Glass',
      options: [
        { value: 'regular', label: 'Normal' },
        { value: 'clear',   label: 'Clear'  },
      ],
    },
    {
      type: 'segmented',
      key: 'dragMode',
      label: 'Drag',
      options: [
        { value: 'select', label: 'Select' },
        { value: 'move',   label: 'Move'   },
      ],
    },
  ],

  slider: [
    THEME_CONTROL,
    { type: 'toggle', label: 'Style',  selector: '#btn-style',  fallback: 'Style: Default' },
    { type: 'toggle', label: 'Lens',   selector: '#btn-lift',   fallback: 'Lens: Rest' },
    { type: 'action', label: 'Action', selector: '#btn-jump',   text: 'Animate Value' },
    { type: 'range',  label: 'Width',  selector: '#inp-width',  min: 160, max: 520, step: 1, value: 320, unit: ' pt' },
  ],

  switch: [
    THEME_CONTROL,
    { type: 'action', label: 'State',  selector: '#btn-toggle', text: 'Toggle' },
    { type: 'range',  label: 'Zoom',   selector: '#inp-scale',  min: 1, max: 3.5, step: 0.25, value: 1, unit: '×' },
  ],

  btn: [
    THEME_CONTROL,
    { type: 'toggle', label: 'Auto',   selector: '#btn-auto',        fallback: 'Auto-Finish: On' },
    { type: 'action', label: 'Action', selector: '#btn-trigger-all', text: 'Trigger All' },
  ],

  menu: [
    THEME_CONTROL,
    {
      type: 'segmented',
      key: 'glass',
      label: 'Glass',
      options: [
        { value: 'regular', label: 'Regular', selector: '[data-glass="regular"]' },
        { value: 'light',   label: 'Light',   selector: '[data-glass="light"]'   },
        { value: 'dark',    label: 'Dark',    selector: '[data-glass="dark"]'    },
      ],
    },
    { type: 'action', label: 'Menu',  selector: '#btn-toggle', text: 'Toggle Morph' },
    { type: 'range',  label: 'Speed', selector: '#inp-speed',  min: 0.4, max: 2.5, step: 0.1, value: 0.7, unit: '×', decimals: 2 },
  ],

  'segmented-control': [
    THEME_CONTROL,
    {
      type: 'segmented',
      key: 'mode',
      label: 'Mode',
      options: [
        { value: 'titles', label: 'Titles', selector: '[data-mode="titles"]' },
        { value: 'images', label: 'Images', selector: '[data-mode="images"]' },
      ],
    },
    { type: 'toggle', label: 'Width', selector: '#btn-content', fallback: 'Width: Equal' },
  ],

  glasses: [
    THEME_CONTROL,
    { type: 'range', label: 'Merge', selector: '#inp-smooth', min: 0, max: 40, step: 1, value: 12, unit: ' pt' },
  ],
};
