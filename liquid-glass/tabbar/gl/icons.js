/**
 * Renders template icon + title cells onto offscreen 2D canvases matching
 * TabBarDemo.cpp (94 x 54 point cell, white alpha template masks).
 */

// Clean 24x24 SF-style icon paths
const BUILTIN_ICONS = {
  home: {
    // Exact HomeTabIcon from liquid-glass-main/apps/site/src/icons.tsx (viewBox 0 0 16 16)
    viewBox: 16,
    mixed: true,
    strokeWidth: 1.15,
    evenOdd: true,
    strokePaths: [
      'm1.25 7.2 6.3-5.13q.45-.37.9 0l6.3 5.13',
    ],
    fillPaths: [
      'M12.21 2.55h1.03a.26.26 0 0 1 .26.26v2.63a.26.26 0 0 1-.26.26h-1.03a.26.26 0 0 1-.26-.26V2.81a.26.26 0 0 1 .26-.26z',
      'M2.55 7.55 7.8 3.27q.2-.17.4 0l5.25 4.28v5.48q0 1.2-1.2 1.2h-8.5q-1.2 0-1.2-1.2ZM6.35 13.15h3.3V9.57q0-.42-.42-.42H6.77q-.42 0-.42.42Z',
    ],
  },
  search: {
    // Exact ComponentIcon id="search" from liquid-glass-main/apps/site/src/icons.tsx (viewBox 0 0 16 16)
    viewBox: 16,
    stroke: true,
    strokeWidth: 1.25,
    paths: [
      'M2.75 7a4.25 4.25 0 1 0 8.5 0a4.25 4.25 0 1 0 -8.5 0',
      'M10.25 10.25 13.5 13.5',
    ],
  },
  compass: {
    stroke: true,
    strokeWidth: 1.55,
    paths: [
      'M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19z',
      'M15.8 8.2l-2.3 5.3-5.3 2.3 2.3-5.3 5.3-2.3z',
    ],
  },
  profile: {
    // Exact ProfileTabIcon from liquid-glass-main/apps/site/src/icons.tsx (viewBox 0 0 16 16)
    viewBox: 16,
    mixed: true,
    strokeWidth: 1,
    strokePaths: ['M2.15 8a5.85 5.85 0 1 0 11.7 0a5.85 5.85 0 1 0 -11.7 0'],
    fillPaths: [
      'M5.68 6.35a2.32 2.32 0 1 0 4.64 0a2.32 2.32 0 1 0 -4.64 0',
      'M3.55 11.6C4.36 8.67 11.64 8.67 12.45 11.6A5.78 5.78 0 0 1 3.55 11.6Z',
    ],
  },
  star: {
    filled: 'M12 2.8l2.8 5.7 6.3.9-4.5 4.4 1.1 6.3L12 17.1l-5.7 3 1.1-6.3-4.5-4.4 6.3-.9L12 2.8z',
  },
  heart: {
    filled: 'M12 20.5l-1.2-1.1C5.7 14.8 2.5 11.9 2.5 8.3 2.5 5.4 4.8 3.2 7.6 3.2c1.6 0 3.2.8 4.4 2 1.2-1.2 2.8-2 4.4-2 2.8 0 5.1 2.2 5.1 5.1 0 3.6-3.2 6.5-8.3 11.1L12 20.5z',
  },
  bell: {
    filled: 'M12 2.5a1.5 1.5 0 0 0-1.5 1.5v.7C7.6 5.4 5.5 8 5.5 11.1v4.4L3.7 17.3c-.5.5-.1 1.2.5 1.2h15.6c.6 0 1-.7.5-1.2l-1.8-1.8v-4.4c0-3.1-2.1-5.7-5-6.4V4A1.5 1.5 0 0 0 12 2.5zm0 19a2.5 2.5 0 0 0 2.4-2H9.6a2.5 2.5 0 0 0 2.4 2z',
  },
  settings: {
    stroke: true,
    paths: [
      'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
      'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    ],
  },
  folder: {
    filled: 'M3.5 6.5c0-1.1.9-2 2-2h4l2 2h7c1.1 0 2 .9 2 2v9c0 1.1-.9 2-2 2h-13c-1.1 0-2-.9-2-2v-11z',
  },
  chat: {
    filled: 'M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4H6.5A2.5 2.5 0 0 1 4 13.5v-8z',
  },
  camera: {
    filled: 'M9 4L7.4 6H5a2.5 2.5 0 0 0-2.5 2.5v9A2.5 2.5 0 0 0 5 20h14a2.5 2.5 0 0 0 2.5-2.5v-9A2.5 2.5 0 0 0 19 6h-2.4L15 4H9zm3 5a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
  },
  music: {
    filled: 'M10 17.5a2.5 2.5 0 1 1-1.5-2.3V6l9-2v10.5a2.5 2.5 0 1 1-1.5-2.3V7.3l-6 1.3v8.9z',
  },
};

function drawIcon(ctx, item, cx, cy, size) {
  ctx.save();
  ctx.translate(cx - size * 0.5, cy - size * 0.5);

  if (item.iconPath) {
    ctx.scale(size / (item.iconViewBox ?? 24), size / (item.iconViewBox ?? 24));
    const p = new Path2D(item.iconPath);
    if (item.iconStroke) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2.0;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(p);
    } else {
      ctx.fillStyle = '#fff';
      ctx.fill(p);
    }
    ctx.restore();
    return;
  }

  const def = BUILTIN_ICONS[item.icon] || BUILTIN_ICONS.home;
  const vb = def.viewBox ?? 24;
  ctx.scale(size / vb, size / vb);
  if (def.mixed) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = def.strokeWidth ?? 1.55;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const d of def.strokePaths) {
      ctx.stroke(new Path2D(d));
    }
    ctx.fillStyle = '#fff';
    for (const d of def.fillPaths) {
      ctx.fill(new Path2D(d), def.evenOdd ? 'evenodd' : 'nonzero');
    }
  } else if (def.stroke) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = def.strokeWidth ?? 1.55;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const d of def.paths) {
      ctx.stroke(new Path2D(d));
    }
  } else if (def.fillPaths) {
    ctx.fillStyle = '#fff';
    for (const d of def.fillPaths) {
      ctx.fill(new Path2D(d), def.evenOdd ? 'evenodd' : 'nonzero');
    }
  } else {
    ctx.fillStyle = '#fff';
    ctx.fill(new Path2D(def.filled));
  }
  ctx.restore();
}

export class TabContentRenderer {
  constructor() {
    this.normalCanvas = document.createElement('canvas');
    this.selectedCanvas = document.createElement('canvas');
    this.normalCtx = this.normalCanvas.getContext('2d');
    this.selectedCtx = this.selectedCanvas.getContext('2d');
    this.lastNormalRegion = null;
    this.lastSelectedRegion = null;
  }

  computeRegion(width, height, dpr, itemCenters, config, liftScale, platterScale) {
    const pw = Math.max(1, Math.round(width * dpr));
    const ph = Math.max(1, Math.round(height * dpr));
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const halfW = (config.layout.itemTemplateWidth * 0.5 + 10) * Math.max(1, platterScale.x) * liftScale;
    const halfH = (config.layout.itemTemplateHeight * 0.5 + 10) * Math.max(1, platterScale.y) * liftScale;
    for (let i = 0; i < itemCenters.length; i++) {
      const c = itemCenters[i];
      if (!c) continue;
      minX = Math.min(minX, c.x - halfW);
      maxX = Math.max(maxX, c.x + halfW);
      minY = Math.min(minY, c.y - halfH);
      maxY = Math.max(maxY, c.y + halfH);
    }
    if (!Number.isFinite(minX)) {
      return { x: 0, y: 0, w: 1, h: 1, fullH: ph };
    }
    const x0 = Math.max(0, Math.floor(minX * dpr));
    const y0 = Math.max(0, Math.floor(minY * dpr));
    const x1 = Math.min(pw, Math.ceil(maxX * dpr));
    const y1 = Math.min(ph, Math.ceil(maxY * dpr));
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0), fullH: ph };
  }

  unionRegions(a, b, fullW, fullH) {
    if (!a) return b;
    const x0 = Math.max(0, Math.min(a.x, b.x));
    const y0 = Math.max(0, Math.min(a.y, b.y));
    const x1 = Math.min(fullW, Math.max(a.x + a.w, b.x + b.w));
    const y1 = Math.min(fullH, Math.max(a.y + a.h, b.y + b.h));
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0), fullH };
  }

  renderLayerRegion(canvas, ctx, isSelected, width, height, dpr, items, itemCenters, config, liftScale, platterScale, prevRegion) {
    const pw = Math.max(1, Math.round(width * dpr));
    const ph = Math.max(1, Math.round(height * dpr));
    const curr = this.computeRegion(width, height, dpr, itemCenters, config, isSelected ? liftScale : 1.0, platterScale);
    const uploadRect = this.unionRegions(prevRegion, curr, pw, ph);
    if (canvas.width !== uploadRect.w || canvas.height !== uploadRect.h) {
      canvas.width = uploadRect.w;
      canvas.height = uploadRect.h;
    }

    const ic = config.itemContent;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, uploadRect.w, uploadRect.h);
    ctx.translate(-uploadRect.x, -uploadRect.y);
    ctx.scale(dpr, dpr);

    const weight = isSelected ? ic.selectedWeight : ic.normalWeight;
    ctx.font = `${weight} ${ic.fontSize}px ${ic.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const center = itemCenters[i];
      if (!center) continue;

      ctx.save();
      ctx.globalAlpha = item.enabled ? 1.0 : ic.disabledOpacity;
      ctx.translate(center.x, center.y);
      ctx.scale(platterScale.x, platterScale.y);
      if (isSelected && liftScale !== 1.0) {
        ctx.scale(liftScale, liftScale);
      }
      const cellOffsetY = -config.layout.itemTemplateHeight * 0.5;
      drawIcon(ctx, item, 0, cellOffsetY + ic.iconCenterY, ic.iconSize);
      ctx.fillText(item.label, 0, cellOffsetY + ic.labelY + (ic.labelBoxHeight ?? 12) * 0.5);
      ctx.restore();
    }
    ctx.restore();

    return { canvas, x: uploadRect.x, y: uploadRect.y, w: uploadRect.w, h: uploadRect.h, fullH: ph, curr };
  }

  renderNormal(width, height, dpr, items, itemCenters, config, platterScale = { x: 1, y: 1 }) {
    const res = this.renderLayerRegion(
      this.normalCanvas, this.normalCtx, false, width, height, dpr,
      items, itemCenters, config, 1.0, platterScale, this.lastNormalRegion
    );
    this.lastNormalRegion = res.curr;
    return res;
  }

  renderSelected(width, height, dpr, items, itemCenters, config, liftScale = 1.0, platterScale = { x: 1, y: 1 }) {
    const res = this.renderLayerRegion(
      this.selectedCanvas, this.selectedCtx, true, width, height, dpr,
      items, itemCenters, config, liftScale, platterScale, this.lastSelectedRegion
    );
    this.lastSelectedRegion = res.curr;
    return res;
  }

  resetRegions() {
    this.lastNormalRegion = null;
    this.lastSelectedRegion = null;
  }
}
