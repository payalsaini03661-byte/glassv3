/**
 * 1:1 port of UiUi Source/Views/TabBar/TabBar.cpp
 * and Source/Views/LiquidLens/LiquidLensView.cpp
 */

import { Spring, ScalarSpring } from '../core/math/spring.js';
import { FlexController } from '../core/math/flex.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class TabBarController {
  constructor(config, onSelectionChange = null) {
    this.config = config;
    this.onSelectionChange = onSelectionChange;
    this.items = config.items.slice();
    this.itemsRevision = 1;

    this.selectedIndex = clamp(
      config.initialSelectedIndex ?? 0,
      0,
      Math.max(0, this.items.length - 1)
    );
    this.highlightedIndex = null;

    // Layout state
    this.viewportWidth = 800;
    this.viewportHeight = 600;
    this.offset = { x: 0, y: 0 };
    this.platter = { x: 0, y: 0, width: 320, height: config.layout.height };
    this.configured = false;

    // TabBar.cpp motion state
    this.position = 0;
    this.positionVelocity = 0;
    this.targetX = 0;
    this.selectionInitialX = 0;
    this.selectionAnchor = 0.5;
    this.shouldReselect = false;
    this.tracking = false;
    this.gestureMoved = false;
    this.pointerDown = false;
    this.pointerId = null;
    this.releaseLensWhenNearTarget = false;
    this.initialTouch = { x: 0, y: 0 };

    // LiquidLensView.cpp springs & state
    this.expansion = new ScalarSpring(0);
    this.lift = new ScalarSpring(0);
    this.lifted = false;
    this.liftTimestamp = null;
    this.unliftDelayDeadline = null;

    // FlexInteraction.cpp controllers
    this.platterFlex = new FlexController(config.flex.platterVariant, 1); // Contact/Lift
    this.lensFlex = new FlexController(config.flex.lensVariant, 2);       // Movement
    this.platterFlex.liftEnabled = config.flex.platterLiftEnabled;
    this.platterFlex.flexEnabled = config.flex.platterFlexEnabled;
    this.platterFlex.glowEnabled = config.flex.platterGlowEnabled !== false;
    this.lensFlex.liftEnabled = false;
    this.lensFlex.flexEnabled = config.flex.lensMovementFlexEnabled;
    this.lensFlex.sensitivity = config.flex.lensSensitivity ?? 1.0;

    this.lastTimestamp = null;
    this.dirty = true;
  }

  setConfig(config) {
    this.config = config;
    this.items = config.items.slice();
    this.itemsRevision++;
    this.selectedIndex = clamp(this.selectedIndex, 0, Math.max(0, this.items.length - 1));
    this.platterFlex.variant = config.flex.platterVariant;
    this.platterFlex.liftEnabled = config.flex.platterLiftEnabled;
    this.platterFlex.flexEnabled = config.flex.platterFlexEnabled;
    this.platterFlex.glowEnabled = config.flex.platterGlowEnabled !== false;
    this.lensFlex.variant = config.flex.lensVariant;
    this.lensFlex.flexEnabled = config.flex.lensMovementFlexEnabled;
    this.lensFlex.sensitivity = config.flex.lensSensitivity ?? 1.0;
    this.configured = false;
    this.layout(this.viewportWidth, this.viewportHeight);
    this.dirty = true;
  }

  setSelectedIndex(index, animated = true) {
    if (index < 0 || index >= this.items.length || !this.items[index].enabled) return;
    this.selectedIndex = index;
    this.targetX = this.itemCenter(index);
    if (!animated) {
      this.resetMotion();
    } else {
      this.requestLensRelease(performance.now() * 0.001);
    }
    this.dirty = true;
    if (this.onSelectionChange) {
      this.onSelectionChange(this.selectedIndex, this.items[this.selectedIndex]);
    }
  }

  layout(viewportWidth, viewportHeight) {
    this.viewportWidth = viewportWidth;
    this.viewportHeight = viewportHeight;
    const cfg = this.config.layout;
    const count = Math.max(1, this.items.length);

    let width;
    const available = Math.max(0, viewportWidth - cfg.outerMargin * 2);
    if (this.config.idiom === 'phone') {
      width = count > 3 ? available : Math.min(available, 16 + 86 * count);
    } else {
      width = Math.min(available, 16 + 86 * count);
    }
    if (cfg.maxWidth != null) {
      width = Math.min(width, cfg.maxWidth);
    }
    width = Math.max(Math.min(cfg.minWidth, available), width);

    const height = cfg.height;
    const baseX = (viewportWidth - width) * 0.5;
    const baseY = cfg.verticalAlign === 'center'
      ? (viewportHeight - height) * 0.5
      : viewportHeight - height - cfg.bottomOffset;
    const margin = 8;
    const minX = margin;
    const maxX = Math.max(minX, viewportWidth - width - margin);
    const minY = margin;
    const maxY = Math.max(minY, viewportHeight - height - margin);
    const x = clamp(baseX + this.offset.x, minX, maxX);
    const y = clamp(baseY + this.offset.y, minY, maxY);
    this.offset.x = x - baseX;
    this.offset.y = y - baseY;
    const changed = !this.configured ||
      this.platter.x !== x ||
      this.platter.y !== y ||
      this.platter.width !== width ||
      this.platter.height !== height;

    this.platter = { x, y, width, height };
    if (changed) {
      this.configured = true;
      this.targetX = this.itemCenter(this.selectedIndex);
      this.resetMotion();
    }
    this.dirty = true;
  }

  setPositionOffset(dx, dy) {
    const p = this.platter;
    const cfg = this.config.layout;
    const baseX = (this.viewportWidth - p.width) * 0.5;
    const baseY = cfg.verticalAlign === 'center'
      ? (this.viewportHeight - p.height) * 0.5
      : this.viewportHeight - p.height - cfg.bottomOffset;
    const margin = 8;
    const nextX = clamp(p.x + dx, margin, Math.max(margin, this.viewportWidth - p.width - margin));
    const nextY = clamp(p.y + dy, margin, Math.max(margin, this.viewportHeight - p.height - margin));
    const appliedDx = nextX - p.x;
    const appliedDy = nextY - p.y;
    if (appliedDx === 0 && appliedDy === 0) return;
    this.platter.x = nextX;
    this.platter.y = nextY;
    this.offset.x = nextX - baseX;
    this.offset.y = nextY - baseY;
    this.position += appliedDx;
    this.targetX += appliedDx;
    this.selectionInitialX += appliedDx;
    this.initialTouch.x += appliedDx;
    this.initialTouch.y += appliedDy;
    this.dirty = true;
  }

  resetPosition() {
    this.offset = { x: 0, y: 0 };
    this.configured = false;
    this.layout(this.viewportWidth, this.viewportHeight);
  }

  // Exact TabBar.cpp:153 inverse of itemPlatterView_'s Flex transform (around platter center)
  windowToLayoutPoint(x, y) {
    const pf = this.platterFlex.output();
    const pcx = this.platter.x + this.platter.width * 0.5;
    const pcy = this.platter.y + this.platter.height * 0.5;
    const sx = Math.abs(pf.scale.x) > 1e-4 ? pf.scale.x : 1;
    const sy = Math.abs(pf.scale.y) > 1e-4 ? pf.scale.y : 1;
    return {
      x: pcx + (x - pf.translation.x * sx - pcx) / sx,
      y: pcy + (y - pf.translation.y * sy - pcy) / sy,
    };
  }

  // Applies itemPlatterView_'s Flex transform to a child point in layout coordinates
  layoutToWindowPoint(x, y, pf = this.platterFlex.output()) {
    const pcx = this.platter.x + this.platter.width * 0.5;
    const pcy = this.platter.y + this.platter.height * 0.5;
    return {
      x: pcx + (x - pcx) * pf.scale.x + pf.translation.x * pf.scale.x,
      y: pcy + (y - pcy) * pf.scale.y + pf.translation.y * pf.scale.y,
    };
  }

  // TabBar.cpp: itemWidth()
  itemWidth() {
    if (this.items.length === 0) return 0;
    const width = this.platter.width;
    const count = this.items.length;
    if (this.config.idiom === 'phone' && count > 3) {
      const inset = count > 4 ? 15 : 24;
      const contentOutset = inset - 4;
      const available = Math.max(0, width - 2 * inset);
      const contentWidth = Math.max(
        Math.min(54, Math.max(0, available - 2 * (count - 1)) / count),
        available / count - contentOutset
      );
      return Math.min(width, contentWidth + 2 * contentOutset);
    }
    return Math.max(0, (width - 16) / count) + 8;
  }

  // TabBar.cpp: itemCenter(index)
  itemCenter(index) {
    const count = this.items.length;
    if (count === 0) return this.platter.x;
    const pos = this.config.layout.rtl ? (count - 1 - index) : index;
    if (count > 1 && this.config.idiom === 'phone') {
      const w = this.itemWidth();
      const spacing = (this.platter.width - 8 - w) / (count - 1);
      return this.platter.x + 4 + w * 0.5 + spacing * pos;
    }
    return this.platter.x + 8 + (this.itemWidth() - 8) * (pos + 0.5);
  }

  // TabBar.cpp: pointInside(point)
  pointInside(x, y) {
    const p = this.platter;
    const pad = this.config.layout.hitPadding;
    return this.items.length > 0 &&
      x >= p.x - pad && y >= p.y - pad &&
      x <= p.x + p.width + pad && y <= p.y + p.height + pad;
  }

  // TabBar.cpp: itemAtPosition(x)
  itemAtPosition(x) {
    const halfW = this.itemWidth() * 0.5;
    const contains = (i) => x >= this.itemCenter(i) - halfW && x < this.itemCenter(i) + halfW;
    if (this.selectedIndex != null && contains(this.selectedIndex)) {
      return this.selectedIndex;
    }
    for (let i = 0; i < this.items.length; i++) {
      if (contains(i)) return i;
    }
    return null;
  }

  resetMotion() {
    this.releaseLensWhenNearTarget = false;
    this.position = this.targetX;
    this.positionVelocity = 0;
    this.lifted = false;
    this.unliftDelayDeadline = null;
    this.expansion.setImmediate(0);
    this.lift.setImmediate(0);
    this.platterFlex.deactivate();
    this.lensFlex.deactivate();
    this.dirty = true;
  }

  setLifted(lifted, now) {
    if (lifted === this.lifted) return;
    this.unliftDelayDeadline = null;
    if (lifted) {
      this.liftTimestamp = now;
      this.actuallySetLifted(true);
    } else if (this.liftTimestamp != null) {
      const remainder = this.config.springs.lensHangTime - (now - this.liftTimestamp);
      if (remainder > 0) {
        this.unliftDelayDeadline = now + remainder;
        this.dirty = true;
        return;
      }
      this.actuallySetLifted(false);
    } else {
      this.actuallySetLifted(false);
    }
  }

  actuallySetLifted(lifted) {
    this.lifted = lifted;
    const sp = this.config.springs;
    const expCfg = lifted ? sp.lensExpansionUp : sp.lensExpansionDown;
    const liftCfg = lifted ? sp.lensLiftUp : sp.lensLiftDown;
    this.expansion.retarget(lifted ? 1 : 0, expCfg.response, expCfg.dampingRatio, expCfg.retargetImpulse);
    this.lift.retarget(lifted ? 1 : 0, liftCfg.response, liftCfg.dampingRatio, liftCfg.retargetImpulse);
    if (lifted) {
      this.lensFlex.activate();
    }
    this.dirty = true;
  }

  requestLensRelease(now) {
    this.releaseLensWhenNearTarget = this.lifted;
    if (this.releaseLensWhenNearTarget && Math.abs(this.position - this.targetX) < this.config.springs.lensReleaseDistance) {
      this.releaseLensWhenNearTarget = false;
      this.setLifted(false, now);
    }
  }

  // Pointer event handlers (ContinuousSelectionGestureRecognizer + FlexInteraction)
  handlePointerDown(x, y, pointerId, now) {
    const layoutPt = this.windowToLayoutPoint(x, y);
    if (!this.pointInside(layoutPt.x, layoutPt.y)) return false;
    const idx = this.itemAtPosition(layoutPt.x);
    if (idx == null || !this.items[idx].enabled) return false;

    this.pointerDown = true;
    this.pointerId = pointerId;
    this.highlightedIndex = idx;
    this.selectionInitialX = layoutPt.x;
    const iw = this.itemWidth();
    this.selectionAnchor = iw > 0 ? (layoutPt.x - this.itemCenter(idx)) / iw + 0.5 : 0.5;
    this.shouldReselect = true;
    this.tracking = true;
    this.gestureMoved = false;
    this.releaseLensWhenNearTarget = false;

    // Exact FlexInteraction.cpp:580 — contact stored in host layout coordinates
    this.initialTouch = { x: layoutPt.x, y: layoutPt.y };
    if (this.config.flex.enabled) {
      const p = this.platter;
      const clipped = {
        x: clamp(layoutPt.x - p.x, 0, Math.max(0, p.width)),
        y: clamp(layoutPt.y - p.y, 0, Math.max(0, p.height)),
      };
      this.platterFlex.activate();
      this.platterFlex.translation = { x: 0, y: 0 };
      this.platterFlex.internalTranslation = { x: 0, y: 0 };
      this.platterFlex.showGlow(clipped);
    }

    this.setLifted(true, now);
    this.updateDragTarget(layoutPt.x);
    if (this.lastTimestamp == null) {
      this.lastTimestamp = now;
    }
    this.dirty = true;
    return true;
  }

  handlePointerMove(x, y, pointerId, now) {
    if (!this.tracking || pointerId !== this.pointerId) return;
    this.gestureMoved = true;
    // TabBar.cpp:153: selection reads platter location undoing its Flex transform
    const layoutPt = this.windowToLayoutPoint(x, y);
    const idx = this.itemAtPosition(layoutPt.x);
    if (idx != null) {
      this.highlightedIndex = idx;
    }
    if (Math.abs(layoutPt.x - this.selectionInitialX) >= this.config.springs.reselectCancelDistance) {
      this.shouldReselect = false;
    }
    this.updateDragTarget(layoutPt.x);

    if (this.config.flex.enabled) {
      // FlexInteraction.cpp:563-595 — translation & clamped internalTranslation in host layout coords
      const p = this.platter;
      const cx = clamp(layoutPt.x, p.x, p.x + p.width);
      const cy = clamp(layoutPt.y, p.y, p.y + p.height);
      const icx = clamp(this.initialTouch.x, p.x, p.x + p.width);
      const icy = clamp(this.initialTouch.y, p.y, p.y + p.height);
      this.platterFlex.translation = { x: layoutPt.x - this.initialTouch.x, y: layoutPt.y - this.initialTouch.y };
      this.platterFlex.internalTranslation = { x: cx - icx, y: cy - icy };
      const dist = Math.hypot(layoutPt.x - this.initialTouch.x, layoutPt.y - this.initialTouch.y);
      this.platterFlex.setGlowContact({ x: cx - p.x, y: cy - p.y }, dist > 50);
    }
    this.dirty = true;
  }

  handlePointerUp(x, y, pointerId, now, cancelled = false) {
    if (!this.tracking || pointerId !== this.pointerId) return;
    this.pointerDown = false;
    this.pointerId = null;
    this.gestureMoved = false;
    this.platterFlex.endContact(cancelled);

    const idx = this.highlightedIndex;
    this.tracking = false;
    this.highlightedIndex = null;
    this.selectionAnchor = 0.5;
    const reselect = this.shouldReselect;
    this.shouldReselect = false;

    if (cancelled || idx == null || !this.items[idx].enabled || (idx === this.selectedIndex && !reselect)) {
      this.targetX = this.itemCenter(this.selectedIndex);
      this.requestLensRelease(now);
      this.dirty = true;
      return;
    }

    this.selectedIndex = idx;
    this.targetX = this.itemCenter(idx);
    this.requestLensRelease(now);
    this.dirty = true;
    if (this.onSelectionChange) {
      this.onSelectionChange(this.selectedIndex, this.items[this.selectedIndex]);
    }
  }

  updateDragTarget(x) {
    const w = this.itemWidth();
    const minX = this.platter.x + w * 0.5;
    const maxX = Math.max(minX, this.platter.x + this.platter.width - w * 0.5);
    this.targetX = clamp(x + (0.5 - this.selectionAnchor) * w, minX, maxX);
  }

  step(timestamp) {
    if (this.lastTimestamp == null) {
      this.lastTimestamp = timestamp;
    }
    // Exact LiquidLensView.cpp:477 / TabBar.cpp:508 — analytic Spring is unconditionally
    // stable for any dt >= 0, so clamping dt to 0.05 only slows down wall-clock timing.
    const dt = Math.max(0, timestamp - this.lastTimestamp);
    this.lastTimestamp = timestamp;

    // 1. Horizontal position spring (TabBar.cpp:515-518 — response 0.2 only on GestureState::Changed)
    const spCfg = this.gestureMoved ? this.config.springs.positionDragging : this.config.springs.positionSettling;
    const posState = { position: this.position, velocity: this.positionVelocity };
    Spring.fromResponse(spCfg.response, spCfg.dampingRatio).update(posState, this.targetX, dt);
    this.position = posState.position;
    this.positionVelocity = posState.velocity;

    if (this.releaseLensWhenNearTarget) {
      this.requestLensRelease(timestamp);
    }

    const posSettled = !this.tracking &&
      Math.abs(this.position - this.targetX) < 0.001 &&
      Math.abs(this.positionVelocity) < 0.001;
    if (posSettled) {
      this.position = this.targetX;
      this.positionVelocity = 0;
    }

    // 2. LiquidLens unlift hang-time deadline + springs (LiquidLensView.cpp)
    let beforeRelease = dt;
    const release = this.unliftDelayDeadline != null && timestamp >= this.unliftDelayDeadline;
    if (release) {
      beforeRelease = clamp(this.unliftDelayDeadline - (timestamp - dt), 0, dt);
    }
    let expPending = this.expansion.advance(beforeRelease);
    let liftPending = this.lift.advance(beforeRelease);
    if (release) {
      this.unliftDelayDeadline = null;
      this.actuallySetLifted(false);
      expPending = this.expansion.advance(dt - beforeRelease);
      liftPending = this.lift.advance(dt - beforeRelease);
    }
    if (!this.lifted && !expPending && !liftPending) {
      this.lensFlex.deactivate();
    }

    // 3. Flex interactions
    const restingSize = { width: this.itemWidth(), height: Math.max(0, this.platter.height - this.config.layout.itemVerticalInset * 2) };
    const liftedSize = { width: restingSize.width + this.config.layout.lensOutsetX, height: restingSize.height + this.config.layout.lensOutsetY };
    // LiquidLensView.cpp:139-143, 417 — FlexInteraction uses target modelSize (lifted vs resting), not interpolated size
    const lensModelSize = this.lifted ? liftedSize : restingSize;
    const prevPf = this.platterFlex.output();
    const prevLf = this.lensFlex.output();
    const localLensX = this.position + prevLf.translation.x * prevLf.scale.x;
    const localLensY = this.platter.y + this.platter.height * 0.5 + prevLf.translation.y * prevLf.scale.y;
    // FlexInteraction.cpp:757 — drawn center in window coordinates includes parent platterFlex!
    const lensCenter = this.layoutToWindowPoint(localLensX, localLensY, prevPf);

    const pf = this.config.flex.enabled
      ? this.platterFlex.advance({ width: this.platter.width, height: this.platter.height }, dt, timestamp, null)
      : { output: { scale: { x: 1, y: 1 }, translation: { x: 0, y: 0 } }, settled: true };

    const lf = this.config.flex.enabled
      ? this.lensFlex.advance(lensModelSize, dt, timestamp, lensCenter)
      : { output: { scale: { x: 1, y: 1 }, translation: { x: 0, y: 0 } }, settled: true };

    const active = !posSettled || this.lifted || expPending || liftPending ||
      this.unliftDelayDeadline != null || !pf.settled || !lf.settled || this.dirty;
    if (!active) {
      // TabBar.cpp:521-523 & LiquidLensView.cpp:467 — reset clock on settle so next press starts with dt = 0
      this.lastTimestamp = null;
    }
    this.dirty = false;
    return active;
  }

  getRenderState() {
    const cfg = this.config.layout;
    const restingW = this.itemWidth();
    const restingH = Math.max(0, this.platter.height - cfg.itemVerticalInset * 2);
    const liftedW = restingW + cfg.lensOutsetX;
    const liftedH = restingH + cfg.lensOutsetY;
    const exp = this.expansion.value;
    const lensW = restingW + (liftedW - restingW) * exp;
    const lensH = restingH + (liftedH - restingH) * exp;

    const pf = this.platterFlex.output();
    const lf = this.lensFlex.output();

    // TabBar.cpp:58-61 — both contentView_ and selectionLensView_ are subviews of itemPlatterView_,
    // so both inherit itemPlatterView_'s flexInteraction_ transform!
    const localLensW = lensW * lf.scale.x;
    const localLensH = lensH * lf.scale.y;
    const localLensCenterX = this.position + lf.translation.x * lf.scale.x;
    const localLensCenterY = this.platter.y + this.platter.height * 0.5 + lf.translation.y * lf.scale.y;
    const worldLensCenter = this.layoutToWindowPoint(localLensCenterX, localLensCenterY, pf);
    const projW = localLensW * pf.scale.x;
    const projH = localLensH * pf.scale.y;

    const itemCenters = this.items.map((_, i) =>
      this.layoutToWindowPoint(this.itemCenter(i), this.platter.y + this.platter.height * 0.5, pf)
    );

    return {
      items: this.items,
      itemsRevision: this.itemsRevision,
      itemCenters,
      platter: this.platter,
      platterFlex: pf,
      platterGlow: this.config.flex.enabled
        ? this.platterFlex.glowOutput({ width: this.platter.width, height: this.platter.height })
        : null,
      lensFlex: lf,
      lensRect: {
        x: worldLensCenter.x - projW * 0.5,
        y: worldLensCenter.y - projH * 0.5,
        width: projW,
        height: projH,
      },
      lift: this.lift.value,
      expansion: exp,
      selectedIndex: this.selectedIndex,
    };
  }
}
