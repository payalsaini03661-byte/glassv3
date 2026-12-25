/**
 * Declarative HUD specifications for every component in the showcase.
 * Theme switching (Image | Dark | Light) now lives in the bottom-right vertical pill.
 */

export const HUD_SPECS = {
  tabbar: [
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
    { type: 'toggle', label: 'Style',  selector: '#btn-style',  fallback: 'Style: Default' },
    { type: 'toggle', label: 'Lens',   selector: '#btn-lift',   fallback: 'Lens: Rest' },
    { type: 'action', label: 'Action', selector: '#btn-jump',   text: 'Animate Value' },
    { type: 'range',  label: 'Width',  selector: '#inp-width',  min: 160, max: 520, step: 1, value: 320, unit: ' pt' },
  ],

  switch: [
    { type: 'action', label: 'State',  selector: '#btn-toggle', text: 'Toggle' },
    { type: 'range',  label: 'Zoom',   selector: '#inp-scale',  min: 1, max: 3.5, step: 0.25, value: 1, unit: '×' },
  ],

  btn: [
    { type: 'toggle', label: 'Auto',   selector: '#btn-auto',        fallback: 'Auto-Finish: On' },
    { type: 'action', label: 'Action', selector: '#btn-trigger-all', text: 'Trigger All' },
  ],

  menu: [
    {
      type: 'segmented',
      key: 'opens',
      label: 'Opens',
      options: [
        { value: 'click',   label: 'Click',       selector: '[data-opens="click"]'   },
        { value: 'context', label: 'Right-click', selector: '[data-opens="context"]' },
      ],
    },
    {
      type: 'segmented',
      key: 'align',
      label: 'Align',
      options: [
        { value: 'end',    label: 'End',    selector: '[data-align="end"]'    },
        { value: 'center', label: 'Center', selector: '[data-align="center"]' },
        { value: 'start',  label: 'Start',  selector: '[data-align="start"]'  },
      ],
    },
    {
      type: 'segmented',
      key: 'submenu',
      label: 'Submenu',
      options: [
        { value: 'stack', label: 'Stack', selector: '[data-submenu="stack"]' },
        { value: 'side',  label: 'Side',  selector: '[data-submenu="side"]'  },
      ],
    },
    {
      type: 'segmented',
      key: 'icons',
      label: 'Icons',
      options: [
        { value: 'on',  label: 'On',  selector: '[data-icons="on"]'  },
        { value: 'off', label: 'Off', selector: '[data-icons="off"]' },
      ],
    },
    {
      type: 'segmented',
      key: 'material',
      label: 'Material',
      options: [
        { value: 'regular', label: 'Regular', selector: '[data-material="regular"]' },
        { value: 'clear',   label: 'Clear',   selector: '[data-material="clear"]'   },
      ],
    },
    { type: 'action', label: 'Menu',  selector: '#btn-toggle', text: 'Toggle Menu' },
    { type: 'range',  label: 'Speed', selector: '#inp-speed',  min: 0.4, max: 2.5, step: 0.1, value: 1.0, unit: '×', decimals: 2 },
  ],

  'segmented-control': [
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
    { type: 'range', label: 'Merge', selector: '#inp-smooth', min: 0, max: 40, step: 1, value: 12, unit: ' pt' },
  ],

  siri: [
    {
      type: 'segmented',
      key: 'mode',
      label: 'Mode',
      options: [
        { value: 'island',   label: 'Island', selector: '[data-siri-mode="island"]'   },
        { value: 'orb',      label: 'Orb',    selector: '[data-siri-mode="orb"]'      },
        { value: 'thinking', label: 'Think',  selector: '[data-siri-mode="thinking"]' },
        { value: 'response', label: 'Reply',  selector: '[data-siri-mode="response"]' },
      ],
    },
    { type: 'action', label: 'Flow',   selector: '#btn-flow',   text: 'Play Flow' },
    { type: 'range',  label: 'Aurora', selector: '#inp-aurora', min: 0, max: 1.6, step: 0.05, value: 1.0, decimals: 2 },
    { type: 'range',  label: 'Black',  selector: '#inp-black',  min: 0.2, max: 0.75, step: 0.01, value: 0.50, decimals: 2 },
    { type: 'range',  label: 'Speed',  selector: '#inp-speed',  min: 0.5, max: 3.5, step: 0.1, value: 2.2, unit: '×', decimals: 2 },
    { type: 'range',  label: 'Delay',  selector: '#inp-delay',  min: 0.4, max: 2.5, step: 0.05, value: 1.20, unit: ' s', decimals: 2 },
    { type: 'range',  label: 'Zoom',   selector: '#inp-scale',  min: 1, max: 3, step: 0.25, value: 2.0, unit: '×', decimals: 2 },
  ],
};
