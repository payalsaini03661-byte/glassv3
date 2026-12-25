/**
 * Controller for iOS 27 Siri
 * (Dynamic Island <-> Clear Glass Orb -> Thinking Pill -> Response Pill -> Orb)
 *
 * Physics:
 *  - Independent analytic ScalarSprings for width, height, corner radius,
 *    aurora visibility, orb-body blend, thinking-pill blend, response blend,
 *    and vertical pull-up impulse.
 *  - Clicking Orb enters the intermediate 'thinking' pill (with the 6-dot
 *    glowing spinner on the left) for `config.thinking.duration` seconds,
 *    then automatically morphs into the wide 'response' pill!
 *  - Subtle organic idle breathing / float movement in orb mode.
 *  - FlexController wobble & touch glow on press / drag.
 */

import { ScalarSpring } from '../core/math/spring.js';
import { FlexController } from '../core/math/flex.js';

const siriLerp = (a, b, t) => a + (b - a) * t;
const siriClamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const STATE_ORDER = ['island', 'orb', 'thinking', 'response'];

export class SiriController {
  constructor(config) {
    this.config = config;
    const init = STATE_ORDER.includes(config.initialState) ? config.initialState : 'orb';
    this.mode = init;

    const g = config.geometry[init];
    this.widthSpring = new ScalarSpring(g.width);
    this.heightSpring = new ScalarSpring(g.height);
    this.radiusSpring = new ScalarSpring(g.radius);
    this.auroraSpring = new ScalarSpring(init === 'orb' ? 1 : 0);
    this.orbBodySpring = new ScalarSpring(init === 'island' ? 0 : 1);
    this.thinkingSpring = new ScalarSpring(init === 'thinking' ? 1 : 0);
    this.responseSpring = new ScalarSpring(init === 'response' ? 1 : 0);
    this.pullSpring = new ScalarSpring(0);

    // Tracks elapsed seconds inside 'thinking' (for auto-advance) & 'response' (for staggered reveal)
    this.thinkingElapsed = 0.0;
    this.responseElapsed = init === 'response' ? 2.0 : 0.0;

    this.flex = new FlexController(config.flex?.variant || 'automatic', 1);
    this.flex.glowEnabled = config.flex?.glowEnabled !== false;

    this.vw = 800;
    this.vh = 600;
    this.time = 0;
    this.lastTime = null;
    this.dirty = true;

    this.activePointerId = null;
    this.pointerDownPos = null;
    this.movedBeyondClick = false;
  }

  layout(vw, vh) {
    this.vw = vw;
    this.vh = vh;
    this.dirty = true;
  }

  setMode(mode, instant = false) {
    const next = STATE_ORDER.includes(mode) ? mode : 'orb';
    const prev = this.mode;
    const changed = next !== prev;
    this.mode = next;

    const tgt = this.config.geometry[next];
    const auroraTarget = next === 'orb' ? 1 : 0;
    const bodyTarget = next === 'island' ? 0 : 1;
    const thinkTarget = next === 'thinking' ? 1 : 0;
    const respTarget = next === 'response' ? 1 : 0;

    if (instant) {
      this.widthSpring.setImmediate(tgt.width);
      this.heightSpring.setImmediate(tgt.height);
      this.radiusSpring.setImmediate(tgt.radius);
      this.auroraSpring.setImmediate(auroraTarget);
      this.orbBodySpring.setImmediate(bodyTarget);
      this.thinkingSpring.setImmediate(thinkTarget);
      this.responseSpring.setImmediate(respTarget);
      this.pullSpring.setImmediate(0);
      this.thinkingElapsed = 0.0;
      this.responseElapsed = next === 'response' ? 2.0 : 0.0;
    } else {
      const baseResp = this.config.morphSpring?.response ?? 0.42;
      const baseDamp = this.config.morphSpring?.damping ?? 0.72;

      if (next === 'thinking') {
        // Orb -> Sleek Thinking Capsule:
        // Compresses vertically smoothly while widening into the capsule;
        // aurora tucks in quickly; 6-dot spinner pops in cleanly on the left.
        this.widthSpring.retarget(tgt.width, baseResp * 0.88, 0.70, 0.006);
        this.heightSpring.retarget(tgt.height, baseResp * 0.78, 0.68, 0.0);
        this.radiusSpring.retarget(tgt.radius, baseResp * 0.80, 0.74, 0.0);
        this.auroraSpring.retarget(auroraTarget, baseResp * 0.46, 0.90, 0.0);
        this.orbBodySpring.retarget(bodyTarget, baseResp * 0.78, 0.82, 0.0);
        this.thinkingSpring.retarget(thinkTarget, baseResp * 0.74, 0.78, 0.0);
        this.responseSpring.retarget(respTarget, baseResp * 0.45, 0.92, 0.0);
        if (changed) {
          this.thinkingElapsed = 0.0;
          this.pullSpring.velocity -= 58; // crisp slight upward lift
          this.pullSpring.retarget(0, 0.34, 0.66, 0.0);
        }
      } else if (next === 'response') {
        // Thinking Pill / Orb -> Wide Response Pill:
        // Stretches wide with silky spring overshoot & blooms downward for the 4-line reply!
        this.widthSpring.retarget(tgt.width, baseResp * 1.06, 0.70, 0.008);
        this.heightSpring.retarget(tgt.height, baseResp * 0.96, 0.72, 0.0);
        this.radiusSpring.retarget(tgt.radius, baseResp * 1.02, 0.78, 0.0);
        this.auroraSpring.retarget(auroraTarget, baseResp * 0.56, 0.90, 0.0);
        this.orbBodySpring.retarget(bodyTarget, baseResp * 0.85, 0.80, 0.0);
        this.thinkingSpring.retarget(thinkTarget, baseResp * 0.42, 0.92, 0.0);
        this.responseSpring.retarget(respTarget, baseResp * 0.98, 0.82, 0.0);
        if (changed) {
          this.responseElapsed = 0.0;
          this.pullSpring.velocity -= 38;
          this.pullSpring.retarget(0, 0.38, 0.68, 0.0);
        }
      } else if (next === 'orb') {
        const fromResp = prev === 'response' || prev === 'thinking';
        this.widthSpring.retarget(tgt.width, baseResp * (fromResp ? 0.92 : 1.08), fromResp ? 0.72 : Math.min(0.86, baseDamp + 0.02), 0.0);
        this.heightSpring.retarget(tgt.height, baseResp * (fromResp ? 0.98 : 0.88), fromResp ? 0.70 : Math.max(0.56, baseDamp - 0.12), fromResp ? 0.0 : 0.015);
        this.radiusSpring.retarget(tgt.radius, baseResp * 1.0, 0.76, 0.0);
        this.auroraSpring.retarget(auroraTarget, baseResp * 1.16, 0.80, 0.0);
        this.orbBodySpring.retarget(bodyTarget, baseResp * 0.90, 0.78, 0.0);
        this.thinkingSpring.retarget(thinkTarget, baseResp * 0.42, 0.92, 0.0);
        this.responseSpring.retarget(respTarget, baseResp * 0.52, 0.92, 0.0);
        if (changed) {
          this.pullSpring.velocity -= fromResp ? 48 : 65;
          this.pullSpring.retarget(0, 0.40, 0.62, 0.0);
        }
      } else {
        // Any -> Compact Dynamic Island Pill
        this.widthSpring.retarget(tgt.width, baseResp * 0.86, 0.78, 0.0);
        this.heightSpring.retarget(tgt.height, baseResp * 0.80, 0.70, 0.0);
        this.radiusSpring.retarget(tgt.radius, baseResp * 0.84, 0.76, 0.0);
        this.auroraSpring.retarget(auroraTarget, baseResp * 0.58, 0.88, 0.0);
        this.orbBodySpring.retarget(bodyTarget, baseResp * 0.74, 0.82, 0.0);
        this.thinkingSpring.retarget(thinkTarget, baseResp * 0.42, 0.92, 0.0);
        this.responseSpring.retarget(respTarget, baseResp * 0.48, 0.92, 0.0);
        if (changed) {
          this.pullSpring.velocity -= 90;
          this.pullSpring.retarget(0, 0.34, 0.68, 0.0);
        }
      }
    }
    this.dirty = true;
  }

  toggleMode() {
    // Natural Siri tap flow:
    //  island -> orb -> thinking (auto-advances to response!) -> orb
    if (this.mode === 'island') this.setMode('orb', false);
    else if (this.mode === 'orb') this.setMode('thinking', false);
    else if (this.mode === 'thinking') this.setMode('response', false);
    else this.setMode('orb', false);
    return this.mode;
  }

  getEffectiveScale() {
    const base = Math.max(0.5, Number(this.config.previewScale) || 1);
    const maxSafeW = Math.max(200, this.vw - 36);
    const curW = Math.max(120, this.widthSpring.value);
    return Math.min(base, maxSafeW / curW);
  }

  getBaseGeometry() {
    const scale = this.getEffectiveScale();
    const g = this.config.geometry;

    const auroraVis = siriClamp(this.auroraSpring.value, 0, 1);
    const bodyMorph = siriClamp(this.orbBodySpring.value, 0, 1);
    const thinkMix = siriClamp(this.thinkingSpring.value, 0, 1);
    const respMix = siriClamp(this.responseSpring.value, 0, 1);

    // Subtle alive idle breathing (strongest in Orb mode)
    const speed = this.config.effects?.auroraSpeed ?? 1.0;
    const t = this.time * (0.65 + 0.35 * speed);
    const alive = auroraVis * (1.0 - Math.min(1, thinkMix + respMix) * 0.85);

    const breathX = 1.0 + (Math.sin(t * 1.05) * 0.014 + Math.sin(t * 1.9 + 0.8) * 0.005) * alive;
    const breathY = 1.0 + (Math.cos(t * 1.05) * 0.017 + Math.sin(t * 1.6 + 2.1) * 0.006) * alive;
    const idleFloatY = (Math.sin(t * 0.88) * 1.6 + Math.sin(t * 0.44 + 1.2) * 0.7) * alive;
    const idleDriftX = Math.sin(t * 0.52 + 0.6) * 0.65 * alive;

    const w = Math.max(24, this.widthSpring.value) * breathX * scale;
    const h = Math.max(20, this.heightSpring.value) * breathY * scale;
    const r = Math.min(
      Math.max(4, this.radiusSpring.value) * Math.min(breathX, breathY) * scale,
      Math.min(w, h) * 0.5
    );

    const cx = this.vw * 0.5 + idleDriftX * scale;
    const anchorTopY = this.vh * (g.centerYRatio ?? 0.48) - g.orb.height * scale * 0.5;
    const pullOffset = siriClamp(this.pullSpring.value, -14, 14) * scale;
    const cy = anchorTopY + h * 0.5 + pullOffset + idleFloatY * scale;

    return {
      x: cx - w * 0.5,
      y: cy - h * 0.5,
      cx,
      cy,
      width: w,
      height: h,
      radius: r,
      scale,
      morph: bodyMorph,
      auroraVis,
      thinkingMix: thinkMix,
      responseMix: respMix,
    };
  }

  hitTest(px, py) {
    const geo = this.getBaseGeometry();
    const pad = 16;
    const dx = Math.abs(px - geo.cx);
    const dy = Math.abs(py - geo.cy);
    return dx <= geo.width * 0.5 + pad && dy <= geo.height * 0.5 + pad;
  }

  handlePointerDown(px, py, pointerId, nowSec) {
    if (!this.hitTest(px, py)) return false;
    this.activePointerId = pointerId;
    this.pointerDownPos = { x: px, y: py };
    this.movedBeyondClick = false;
    if (this.config.flex?.enabled !== false) {
      const geo = this.getBaseGeometry();
      this.flex.glowEnabled = this.config.flex?.glowEnabled !== false;
      this.flex.activate();
      this.flex.translation = { x: 0, y: 0 };
      this.flex.internalTranslation = { x: 0, y: 0 };
      this.flex.showGlow({
        x: siriClamp(px - geo.x, 0, geo.width),
        y: siriClamp(py - geo.y, 0, geo.height),
      });
    }
    if (this.lastTime == null || nowSec - this.lastTime > 0.1) {
      this.lastTime = nowSec;
    }
    this.dirty = true;
    return true;
  }

  handlePointerMove(px, py, pointerId, _nowSec) {
    if (this.activePointerId !== pointerId) return;
    const geo = this.getBaseGeometry();
    const dist = this.pointerDownPos
      ? Math.hypot(px - this.pointerDownPos.x, py - this.pointerDownPos.y)
      : 0;
    if (dist > 8) this.movedBeyondClick = true;

    if (this.config.flex?.enabled !== false && this.pointerDownPos) {
      const cx = siriClamp(px, geo.x, geo.x + geo.width);
      const cy = siriClamp(py, geo.y, geo.y + geo.height);
      const ix = siriClamp(this.pointerDownPos.x, geo.x, geo.x + geo.width);
      const iy = siriClamp(this.pointerDownPos.y, geo.y, geo.y + geo.height);
      this.flex.translation = { x: px - this.pointerDownPos.x, y: py - this.pointerDownPos.y };
      this.flex.internalTranslation = { x: cx - ix, y: cy - iy };
      this.flex.setGlowContact({ x: cx - geo.x, y: cy - geo.y }, dist > 50);
    }
    this.dirty = true;
  }

  handlePointerUp(pointerId, _nowSec) {
    if (this.activePointerId !== pointerId) return false;
    this.activePointerId = null;
    if (this.config.flex?.enabled !== false) {
      this.flex.deactivate();
    }
    const wasClick = !this.movedBeyondClick;
    this.pointerDownPos = null;
    this.movedBeyondClick = false;
    this.dirty = true;
    return wasClick;
  }

  step(nowSec) {
    if (this.lastTime === null) {
      this.lastTime = nowSec;
    }
    // Analytic springs are unconditionally stable — never clamp dt!
    const dt = Math.max(0, nowSec - this.lastTime);
    this.lastTime = nowSec;
    this.time += dt;

    if (this.mode === 'thinking') {
      this.thinkingElapsed += dt;
      const thinkDur = Math.max(0.25, this.config.thinking?.duration ?? 0.85);
      if (this.thinkingElapsed >= thinkDur) {
        this.setMode('response', false);
      }
    } else if (this.mode === 'response') {
      this.responseElapsed += dt;
    }

    const wA = this.widthSpring.advance(dt);
    const hA = this.heightSpring.advance(dt);
    const rA = this.radiusSpring.advance(dt);
    const aA = this.auroraSpring.advance(dt);
    const bA = this.orbBodySpring.advance(dt);
    const tA = this.thinkingSpring.advance(dt);
    const pA = this.responseSpring.advance(dt);
    const uA = this.pullSpring.advance(dt);

    const geo = this.getBaseGeometry();
    let flexActive = false;
    if (this.config.flex?.enabled !== false) {
      const res = this.flex.advance({ width: geo.width, height: geo.height }, dt, nowSec, null);
      if (!res.settled) flexActive = true;
    }

    const spinnerActive = geo.thinkingMix > 0.005 || this.mode === 'thinking';
    const textAnimating = this.mode === 'response' && this.responseElapsed < 1.25;
    const isAlive = geo.auroraVis > 0.005 || this.mode === 'orb';

    this.dirty = false;
    return wA || hA || rA || aA || bA || tA || pA || uA || flexActive || spinnerActive || textAnimating || isAlive || this.activePointerId !== null;
  }

  getRenderState() {
    const geo = this.getBaseGeometry();
    const f = this.config.flex?.enabled !== false
      ? this.flex.output()
      : { scale: { x: 1, y: 1 }, translation: { x: 0, y: 0 } };
    const sx = f.scale.x;
    const sy = f.scale.y;
    const tx = f.translation.x;
    const ty = f.translation.y;

    const drawW = geo.width * sx;
    const drawH = geo.height * sy;
    const drawRadius = Math.min(geo.radius * Math.min(sx, sy), Math.min(drawW, drawH) * 0.5);

    return {
      id: 'siri-orb',
      mode: this.mode,
      time: this.time,
      morph: geo.morph,
      auroraVis: geo.auroraVis,
      thinkingMix: geo.thinkingMix,
      thinkingElapsed: this.thinkingElapsed,
      responseMix: geo.responseMix,
      responseElapsed: this.responseElapsed,
      scale: geo.scale,
      x: geo.x,
      y: geo.y,
      cx: geo.cx + tx * sx,
      cy: geo.cy + ty * sy,
      width: geo.width,
      height: geo.height,
      drawW,
      drawH,
      drawRadius,
      flex: f,
      glow: this.config.flex?.enabled !== false && this.config.flex?.glowEnabled !== false
        ? this.flex.glowOutput({ width: geo.width, height: geo.height })
        : null,
    };
  }
}
