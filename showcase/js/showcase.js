/**
 * Glassiphy Showcase Studio Engine — v2 Director's Cut
 *
 * - Catmull-Rom spline interpolation across 9 camera channels (x, y, z, rx, ry, rz, scale, blur, sheen)
 * - Staggered masked editorial motion graphics (kicker -> title -> hairline rule -> spec)
 * - Unique per-shot transition choreography (clean, flash, whip, dip)
 * - Live WebGL2 control of 7 components (TabBar, Segmented, Buttons, Slider, Switch, Menu, Siri)
 * - 1-click Chrome current-tab 60fps recorder with embedded Web Audio Foley SFX
 */

import {
  SHOWCASE_DURATION,
  SHOWCASE_COMPONENTS,
  SHOWCASE_SCENES,
} from './showcaseTimeline.js';
import { ShowcaseAudio } from './showcaseAudio.js';

const audio = new ShowcaseAudio();

const cinemaFrame = document.getElementById('cinema-frame');
const cameraRig = document.getElementById('camera-rig');
const cameraSheen = document.getElementById('camera-sheen');
const ambientAura = document.getElementById('ambient-aura');
const componentStage = document.getElementById('component-stage');
const editorialLayer = document.getElementById('editorial-layer');
const editorialKicker = document.getElementById('editorial-kicker');
const editorialWord = document.getElementById('editorial-word');
const editorialRule = document.getElementById('editorial-rule');
const editorialSub = document.getElementById('editorial-sub');
const frameBrand = document.getElementById('frame-brand');
const frameCounter = document.getElementById('frame-counter');
const frameCounterCur = document.getElementById('frame-counter-cur');
const titleOverlay = document.getElementById('title-overlay');
const titleMain = document.getElementById('title-main');
const titleRule = document.getElementById('title-rule');
const titleSub = document.getElementById('title-sub');
const transitionVeil = document.getElementById('transition-veil');
const loadStatus = document.getElementById('load-status');
const btnRecord = document.getElementById('btn-record');
const recordLabel = document.getElementById('record-label');
const btnPlay = document.getElementById('btn-play');
const btnRestart = document.getElementById('btn-restart');
const btnSfx = document.getElementById('btn-sfx');
const sfxLabel = document.getElementById('sfx-label');
const iconPlay = document.getElementById('icon-play');
const iconPause = document.getElementById('icon-pause');
const scrubber = document.getElementById('timeline-scrubber');
const playhead = document.getElementById('timeline-playhead');
const timelineSegments = document.getElementById('timeline-segments');
const timeCurrent = document.getElementById('time-current');
const timeTotal = document.getElementById('time-total');
const studioToast = document.getElementById('studio-toast');
const aspectBtns = Array.from(document.querySelectorAll('.aspect-btn'));

const frameMap = new Map();
const readySet = new Set();
const globalById = new Map(SHOWCASE_COMPONENTS.map((c) => [c.id, c.global]));

let isPlaying = false;
let isRecording = false;
let currentTime = 0;
let lastRafTs = 0;
let rafId = 0;
let activeSceneId = null;
const firedActions = new Set();

let mediaRecorder = null;
let captureStream = null;
let recordedChunks = [];
let toastTimer = 0;

// ── Math & Easing ────────────────────────────────────────
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutQuart = (t) => 1 - Math.pow(1 - t, 4);
const easeInCubic = (t) => t * t * t;

// Smooth Catmull-Rom spline for zero-kink After Effects-grade camera motion
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1) +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

const CAM_KEYS = ['x', 'y', 'z', 'rx', 'ry', 'rz', 'scale', 'blur', 'sheen'];

function sampleCameraSpline(keyframes, localT) {
  const def = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1, blur: 0, sheen: 0 };
  if (!keyframes || keyframes.length === 0) return def;
  if (keyframes.length === 1) return { ...def, ...keyframes[0] };
  if (localT <= keyframes[0].t) return { ...def, ...keyframes[0] };
  const lastIdx = keyframes.length - 1;
  if (localT >= keyframes[lastIdx].t) return { ...def, ...keyframes[lastIdx] };

  let i = 0;
  for (; i < lastIdx; i++) {
    if (localT >= keyframes[i].t && localT <= keyframes[i + 1].t) break;
  }

  const k0 = keyframes[Math.max(0, i - 1)];
  const k1 = keyframes[i];
  const k2 = keyframes[i + 1];
  const k3 = keyframes[Math.min(lastIdx, i + 2)];
  const span = Math.max(0.0001, k2.t - k1.t);
  const u = clamp((localT - k1.t) / span, 0, 1);

  const out = {};
  for (const key of CAM_KEYS) {
    const v0 = k0[key] ?? def[key];
    const v1 = k1[key] ?? def[key];
    const v2 = k2[key] ?? def[key];
    const v3 = k3[key] ?? def[key];
    out[key] = catmullRom(v0, v1, v2, v3, u);
  }
  out.blur = Math.max(0, out.blur);
  out.scale = Math.max(0.5, out.scale);
  out.sheen = clamp(out.sheen, 0, 1);
  return out;
}

function showToast(msg, duration = 2800) {
  if (!studioToast) return;
  studioToast.textContent = msg;
  studioToast.hidden = false;
  clearTimeout(toastTimer);
  if (duration > 0) {
    toastTimer = setTimeout(() => { studioToast.hidden = true; }, duration);
  }
}

function setAspect(aspect) {
  document.documentElement.setAttribute('data-aspect', aspect);
  for (const btn of aspectBtns) {
    btn.classList.toggle('is-active', btn.dataset.aspect === aspect);
  }
}

// ── Timeline Segments UI ─────────────────────────────────
function buildTimelineSegments() {
  timelineSegments.innerHTML = '';
  timeTotal.textContent = `${SHOWCASE_DURATION.toFixed(2)}s`;
  scrubber.max = String(SHOWCASE_DURATION);

  for (const scene of SHOWCASE_SCENES) {
    const el = document.createElement('div');
    el.className = 'timeline-seg';
    el.dataset.backdrop = scene.backdrop;
    el.style.flexGrow = String(scene.end - scene.start);
    el.innerHTML = `<span>${scene.label}</span>`;
    timelineSegments.appendChild(el);
  }
}

// ── Component Loading & Theme Sync ───────────────────────
function injectShowcaseStyles(iframe, componentId) {
  try {
    const doc = iframe.contentDocument;
    if (!doc || doc.getElementById('showcase-embed-style')) return;
    const style = doc.createElement('style');
    style.id = 'showcase-embed-style';
    const menuCenterCSS = componentId === 'menu' ? `
      .demo-menu-stage {
        justify-content: center !important;
        align-items: flex-start !important;
        padding: 0 !important;
        padding-top: 8% !important;
      }
      .menu-result { display: none !important; }
    ` : '';
    style.textContent = `
      .hud, .hint { display: none !important; }
      html, body { cursor: default !important; overflow: hidden !important; }
      ${menuCenterCSS}
    `;
    doc.head.appendChild(style);
  } catch {
    // Ignore cross-origin restrictions if any
  }
}

function getDemo(componentId) {
  const key = globalById.get(componentId);
  if (!key) return null;
  try {
    return frameMap.get(componentId)?.contentWindow?.[key] || null;
  } catch {
    return null;
  }
}

function applyBackdropToComponent(componentId, backdropMode) {
  const demo = getDemo(componentId);
  if (!demo) return;
  const theme = backdropMode === 'light' ? 'light' : 'dark';

  if (componentId === 'tabbar' && typeof demo.setBackdropMode === 'function') {
    demo.setTheme(theme);
    demo.setBackdropMode(backdropMode);
    demo.setGlassVariant('regular');
    demo.setMoveMode?.(false);
    return;
  }

  if (demo.config) {
    demo.config.theme = theme;
    if (componentId === 'menu') demo.config.align = 'center';
    if (demo.config.backdrop) demo.config.backdrop.mode = backdropMode;
  }
  if (demo.pipeline) {
    demo.pipeline.backdropDirty = true;
    demo.pipeline.lastBackdropKey = '';
  }
  demo.requestFrame?.();
}

function preloadAllComponents() {
  let loaded = 0;
  const total = SHOWCASE_COMPONENTS.length;
  const updateStatus = () => {
    if (loaded >= total) {
      loadStatus.textContent = `Ready · ${total}/${total}`;
      loadStatus.classList.add('is-ready');
      btnRecord.disabled = false;
      renderAtTime(currentTime, true);
    } else {
      loadStatus.textContent = `Loading ${loaded}/${total}…`;
    }
  };
  updateStatus();

  for (const comp of SHOWCASE_COMPONENTS) {
    const iframe = document.createElement('iframe');
    iframe.className = 'showcase-iframe';
    iframe.title = `Showcase ${comp.id}`;
    iframe.dataset.componentId = comp.id;
    iframe.loading = 'eager';
    iframe.addEventListener('load', () => {
      injectShowcaseStyles(iframe, comp.id);
      readySet.add(comp.id);
      loaded += 1;
      const scene = SHOWCASE_SCENES.find((s) => s.component === comp.id);
      if (scene) applyBackdropToComponent(comp.id, scene.backdrop);
      updateStatus();
    }, { once: true });
    iframe.src = comp.path;
    componentStage.appendChild(iframe);
    frameMap.set(comp.id, iframe);
  }
}

function setActiveIframe(componentId) {
  for (const [id, iframe] of frameMap.entries()) {
    iframe.classList.toggle('is-active', id === componentId);
  }
}

// ── Live Component Actions + Synced Foley ────────────────
function executeAction(scene, action) {
  const compId = scene.component;
  const demo = compId ? getDemo(compId) : null;
  const now = performance.now() * 0.001;

  // Standalone audio cues
  if (action.type === 'sfx.spinnerTick') {
    if (isPlaying) audio.playSpinnerPulse();
    return;
  }
  if (action.type === 'sfx.btnDone') {
    if (isPlaying) audio.playButtonDone();
    return;
  }

  if (!demo) return;

  try {
    switch (action.type) {
      case 'tabbar.reset':
        demo.controller?.setLifted?.(false, now);
        demo.controller?.setSelectedIndex?.(0, false);
        demo.requestFrame?.();
        break;
      case 'tabbar.lift':
        demo.controller.unliftDelayDeadline = null;
        demo.controller?.actuallySetLifted?.(Boolean(action.lifted));
        demo.requestFrame?.();
        if (isPlaying) audio.playLift(Boolean(action.lifted));
        break;
      case 'tabbar.roll': {
        const ctrl = demo.controller;
        if (ctrl) {
          ctrl.selectedIndex = action.index;
          ctrl.targetX = ctrl.itemCenter(action.index);
          ctrl.unliftDelayDeadline = null;
          ctrl.pendingRelease = false;
          ctrl.actuallySetLifted?.(true);
          ctrl.dirty = true;
        }
        demo.requestFrame?.();
        if (isPlaying) audio.playTabTick(action.pitch ?? action.index);
        break;
      }
      case 'seg.mode': {
        const ctrl = demo.controller;
        if (ctrl) {
          ctrl.loadMode?.(action.mode, false);
          if (action.index != null) {
            ctrl.selectedIndex = action.index;
            ctrl.tapLiftRemaining = action.silent ? 0 : 0.22;
            ctrl.syncIndicator?.(!action.silent, Boolean(action.silent));
          }
          ctrl.dirty = true;
        }
        demo.requestFrame?.();
        if (isPlaying && !action.silent) audio.playSegmentSnap(action.index ?? 0);
        break;
      }
      case 'seg.select': {
        const ctrl = demo.controller;
        if (ctrl && action.index >= 0 && action.index < ctrl.segments.length) {
          ctrl.selectedIndex = action.index;
          ctrl.tapLiftRemaining = 0.24;
          ctrl.syncIndicator?.(true, false);
          ctrl.dirty = true;
        }
        demo.requestFrame?.();
        if (isPlaying) audio.playSegmentSnap(action.index);
        break;
      }
      case 'btn.triggerAll':
        demo.controller?.triggerAll?.();
        demo.requestFrame?.();
        if (isPlaying) audio.playButtonPress();
        break;
      case 'slider.set':
        if (action.lift !== undefined) {
          demo.controller.liftTimestamp = null;
          demo.controller?.actuallySetLifted?.(Boolean(action.lift));
        }
        demo.controller?.setValue?.(action.value, true);
        demo.requestFrame?.();
        if (isPlaying && !action.silent && action.lift) {
          audio.playSliderSweep(action.sweepDir || 'up', action.sweepDir === 'down' ? 0.78 : 0.92);
        }
        break;
      case 'slider.lift':
        demo.controller.liftTimestamp = null;
        demo.controller?.actuallySetLifted?.(Boolean(action.lift));
        demo.requestFrame?.();
        if (isPlaying) audio.playLift(Boolean(action.lift));
        break;
      case 'switch.reset': {
        const ctrl = demo.controller;
        if (ctrl) {
          ctrl.pointerDown = false;
          ctrl.pressed = false;
          ctrl.wellStatic = true;
          ctrl.unliftDelayDeadline = null;
          ctrl.actuallySetLifted?.(false);
          ctrl.setOn?.(Boolean(action.on), false, false);
        }
        demo.requestFrame?.();
        break;
      }
      case 'switch.pressHold': {
        const ctrl = demo.controller;
        if (ctrl) {
          ctrl.wellStatic = false;
          ctrl.pointerDown = true;
          ctrl.pressed = true;
          ctrl.unliftDelayDeadline = null;
          ctrl.liftTimestamp = now;
          ctrl.knobTarget = ctrl.knobPositionOn(Boolean(action.on), true);
          ctrl.actuallySetLifted?.(true);
          ctrl.dirty = true;
        }
        demo.requestFrame?.();
        if (isPlaying) audio.playLift(true);
        break;
      }
      case 'switch.toggleWhileLifted': {
        const ctrl = demo.controller;
        if (ctrl) {
          ctrl.wellStatic = false;
          ctrl.pointerDown = true;
          ctrl.pressed = true;
          ctrl.unliftDelayDeadline = null;
          ctrl.setOn?.(Boolean(action.on), true, true);
          ctrl.knobTarget = ctrl.knobPositionOn(Boolean(action.on), true);
          ctrl.actuallySetLifted?.(true);
          ctrl.dirty = true;
        }
        demo.requestFrame?.();
        if (isPlaying) audio.playSwitchClick(Boolean(action.on));
        break;
      }
      case 'switch.release': {
        const ctrl = demo.controller;
        if (ctrl) {
          ctrl.pointerDown = false;
          ctrl.pressed = false;
          ctrl.unliftDelayDeadline = null;
          ctrl.knobTarget = ctrl.knobPositionOn(ctrl.on, false);
          ctrl.actuallySetLifted?.(false);
          ctrl.dirty = true;
        }
        demo.requestFrame?.();
        if (isPlaying) audio.playLift(false);
        break;
      }
      case 'menu.open':
        demo.openMenu?.(null);
        demo.requestFrame?.();
        if (isPlaying) audio.playMenuMorph(true);
        break;
      case 'menu.close':
        demo.closeMenu?.();
        demo.requestFrame?.();
        if (isPlaying && !action.silent) audio.playMenuMorph(false);
        break;
      case 'siri.mode':
        demo.controller?.setMode?.(action.mode, false);
        demo.requestFrame?.();
        break;
      default:
        break;
    }
  } catch {
    // Keep playback smooth
  }
}

function getSceneAt(t) {
  const c = clamp(t, 0, SHOWCASE_DURATION - 0.0001);
  return SHOWCASE_SCENES.find((s) => c >= s.start && c < s.end) || SHOWCASE_SCENES[SHOWCASE_SCENES.length - 1];
}

// ── Core Render Frame ────────────────────────────────────
function renderAtTime(t, forceSceneSync = false) {
  const scene = getSceneAt(t);
  const localT = clamp(t - scene.start, 0, scene.end - scene.start);
  const sceneDur = scene.end - scene.start;

  // Scene switch + audio cue
  if (scene.id !== activeSceneId || forceSceneSync) {
    const prevSceneId = activeSceneId;
    activeSceneId = scene.id;
    cinemaFrame.dataset.backdrop = scene.backdrop;

    const hideChrome = Boolean(scene.hideChrome);
    if (frameBrand) frameBrand.style.opacity = hideChrome ? '0' : '1';
    if (frameCounter) frameCounter.style.opacity = hideChrome ? '0' : '1';
    if (frameCounterCur && scene.index) frameCounterCur.textContent = scene.index;
    if (ambientAura) ambientAura.style.opacity = String(scene.aura ?? 0);

    setActiveIframe(scene.component);
    if (scene.component && readySet.has(scene.component)) {
      applyBackdropToComponent(scene.component, scene.backdrop);
    }

    if (isPlaying && prevSceneId !== scene.id) {
      if (scene.id === 'outro') audio.playOutroChord();
      else if (scene.id === 'siri') audio.playAuroraSwell();
      else audio.playTransition(scene.transition || 'clean');
    }
  }

  // Trigger scripted actions
  if (isPlaying || forceSceneSync) {
    scene.actions.forEach((action, idx) => {
      const key = `${scene.id}:${idx}`;
      if (localT >= action.t && !firedActions.has(key)) {
        firedActions.add(key);
        executeAction(scene, action);
      }
    });
  }

  // Smooth Catmull-Rom 3D camera transform
  const cam = sampleCameraSpline(scene.keyframes, localT);
  cameraRig.style.transform =
    `translate3d(${cam.x.toFixed(2)}%, ${cam.y.toFixed(2)}%, ${cam.z.toFixed(1)}px) ` +
    `rotateX(${cam.rx.toFixed(2)}deg) rotateY(${cam.ry.toFixed(2)}deg) rotateZ(${cam.rz.toFixed(2)}deg) ` +
    `scale(${cam.scale.toFixed(4)})`;
  cameraRig.style.filter = cam.blur > 0.08 ? `blur(${cam.blur.toFixed(2)}px)` : '';

  // Directional specular sheen physically coupled to camera angle
  if (cameraSheen) {
    const angleShift = (cam.ry * 0.9) - 10 + (localT / Math.max(0.01, sceneDur)) * 24;
    const tiltBoost = clamp(Math.hypot(cam.rx, cam.ry) / 22, 0, 1);
    const sheenAlpha = clamp(cam.sheen * (0.65 + 0.35 * tiltBoost), 0, 0.85);
    cameraSheen.style.opacity = sheenAlpha.toFixed(3);
    cameraSheen.style.transform = `translate3d(${angleShift.toFixed(2)}%, ${(cam.rx * 0.25).toFixed(2)}%, 0)`;
  }

  // Distinct per-shot transition veil
  const inDur = scene.transition === 'whip' ? 0.08 : scene.transition === 'flash' ? 0.14 : 0.2;
  const outDur = scene.id === 'siri' ? 0.26 : 0.16;
  const edgeIn = clamp(localT / inDur, 0, 1);
  const edgeOut = scene.id === 'outro' ? 1 : clamp((sceneDur - localT) / outDur, 0, 1);
  let veilAlpha = 0;
  if (edgeIn < 1) {
    veilAlpha = Math.max(veilAlpha, (1 - easeOutCubic(edgeIn)) * (scene.transition === 'flash' ? 0.42 : 0.3));
  }
  if (edgeOut < 1) {
    veilAlpha = Math.max(veilAlpha, easeInCubic(1 - edgeOut) * (scene.id === 'siri' ? 0.85 : 0.24));
  }
  transitionVeil.style.background = scene.transition === 'flash' && edgeIn < 1 ? '#ffffff' : '#000000';
  transitionVeil.style.opacity = veilAlpha.toFixed(3);

  // Staggered masked editorial motion graphics
  if (scene.editorial && editorialLayer) {
    editorialLayer.dataset.layout = scene.editorial.layout || 'bottom-left';
    editorialKicker.textContent = scene.editorial.kicker || '';
    editorialWord.textContent = scene.editorial.word || '';
    editorialSub.textContent = scene.editorial.sub || '';

    const out = 1 - easeInCubic(clamp((localT - (sceneDur - 0.28)) / 0.26, 0, 1));
    editorialLayer.style.opacity = out.toFixed(3);

    const kIn = easeOutCubic(clamp((localT - 0.06) / 0.32, 0, 1));
    const wIn = easeOutQuart(clamp((localT - 0.12) / 0.42, 0, 1));
    const rIn = easeOutQuart(clamp((localT - 0.20) / 0.44, 0, 1));
    const sIn = easeOutCubic(clamp((localT - 0.28) / 0.36, 0, 1));

    editorialKicker.style.transform = `translate3d(0, ${((1 - kIn) * 110).toFixed(1)}%, 0)`;
    editorialKicker.style.opacity = kIn.toFixed(3);

    editorialWord.style.transform = `translate3d(0, ${((1 - wIn) * 105).toFixed(1)}%, 0)`;
    editorialWord.style.letterSpacing = `${lerp(0.06, -0.03, wIn).toFixed(4)}em`;
    editorialWord.style.opacity = wIn.toFixed(3);

    editorialRule.style.transform = `scaleX(${rIn.toFixed(4)})`;
    editorialRule.style.opacity = rIn.toFixed(3);

    editorialSub.style.transform = `translate3d(0, ${((1 - sIn) * 110).toFixed(1)}%, 0)`;
    editorialSub.style.opacity = sIn.toFixed(3);
  } else if (editorialLayer) {
    editorialLayer.style.opacity = '0';
  }

  // Spotless standalone Outro end card
  if (scene.title) {
    titleMain.textContent = scene.title.main;
    titleSub.textContent = scene.title.sub;

    const fade = easeOutCubic(clamp(localT / 0.36, 0, 1));
    const tWord = easeOutQuart(clamp((localT - 0.06) / 0.62, 0, 1));
    const tRule = easeOutQuart(clamp((localT - 0.22) / 0.56, 0, 1));
    const tSub = easeOutCubic(clamp((localT - 0.36) / 0.48, 0, 1));

    titleOverlay.style.opacity = fade.toFixed(3);
    titleMain.style.opacity = tWord.toFixed(3);
    titleMain.style.transform = `scale(${lerp(0.92, 1.0, tWord).toFixed(4)})`;
    titleMain.style.letterSpacing = `${lerp(0.07, -0.025, tWord).toFixed(4)}em`;
    titleMain.style.filter = tWord < 0.995 ? `blur(${((1 - tWord) * 7).toFixed(2)}px)` : '';

    titleRule.style.transform = `scaleX(${tRule.toFixed(4)})`;
    titleRule.style.opacity = tRule.toFixed(3);

    titleSub.style.transform = `translate3d(0, ${((1 - tSub) * 10).toFixed(2)}px, 0)`;
    titleSub.style.opacity = tSub.toFixed(3);
  } else {
    titleOverlay.style.opacity = '0';
  }

  // Update scrubber & timestamp
  const pct = clamp(t / SHOWCASE_DURATION, 0, 1) * 100;
  playhead.style.left = `${pct.toFixed(3)}%`;
  scrubber.value = t.toFixed(2);
  timeCurrent.textContent = `${t.toFixed(2)}s`;
}

// ── Playback Loop ────────────────────────────────────────
function updatePlayButton() {
  iconPlay.hidden = isPlaying;
  iconPause.hidden = !isPlaying;
}

function tick(ts) {
  if (!isPlaying) return;
  if (!lastRafTs) lastRafTs = ts;
  const dt = Math.min(0.05, (ts - lastRafTs) / 1000);
  lastRafTs = ts;

  currentTime += dt;
  if (currentTime >= SHOWCASE_DURATION) {
    currentTime = SHOWCASE_DURATION;
    renderAtTime(currentTime);
    stopPlayback();
    if (isRecording) setTimeout(finishRecording, 280);
    return;
  }

  renderAtTime(currentTime);
  rafId = requestAnimationFrame(tick);
}

function startPlayback() {
  audio.ensureContext();
  if (currentTime >= SHOWCASE_DURATION - 0.05) resetTimeline();
  isPlaying = true;
  lastRafTs = 0;
  updatePlayButton();
  rafId = requestAnimationFrame(tick);
}

function stopPlayback() {
  isPlaying = false;
  lastRafTs = 0;
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
  updatePlayButton();
}

function resetTimeline() {
  currentTime = 0;
  firedActions.clear();
  activeSceneId = null;
  renderAtTime(0, true);
}

// ── Current-Tab 60fps Video + Synced SFX Recorder ────────
function pickSupportedMimeType(hasAudio = false) {
  // Prefer VP8 first for silky real-time 60fps capture without starving the CPU alongside WebGL2,
  // and avoid Chrome Windows H.264 (avc1) non-16px height green-bar padding bug.
  const candidates = hasAudio
    ? [
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8',
        'video/webm;codecs=vp9',
        'video/webm',
        'video/mp4',
      ]
    : [
        'video/webm;codecs=vp8',
        'video/webm;codecs=vp9',
        'video/webm',
        'video/mp4',
      ];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

async function startShowcaseRecording() {
  if (isRecording) return;
  if (!navigator.mediaDevices?.getDisplayMedia) {
    showToast('Tab recording requires Chrome/Edge over http://localhost or https://');
    return;
  }

  stopPlayback();
  showToast('Choose "This Tab" in Chrome to start auto-recording…', 0);

  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        width: { ideal: 1920, max: 1920 },
        height: { ideal: 1080, max: 1080 },
        frameRate: { ideal: 60, max: 60 },
        displaySurface: 'browser',
      },
      audio: false,
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      surfaceSwitching: 'exclude',
      monitorTypeSurfaces: 'exclude',
    });
  } catch {
    showToast('Recording cancelled.');
    return;
  }

  captureStream = stream;
  recordedChunks = [];

  const videoTrack = stream.getVideoTracks()[0];
  if (videoTrack) {
    if ('contentHint' in videoTrack) videoTrack.contentHint = 'motion';
    videoTrack.addEventListener('ended', () => { if (isRecording) finishRecording(); });
  }

  // Enter clean full-bleed layout FIRST so capture dimensions settle before frame 1
  isRecording = true;
  studioToast.hidden = true;
  document.body.classList.add('is-recording');
  recordLabel.textContent = 'Recording…';

  resetTimeline();
  await new Promise((r) => setTimeout(r, 260));

  const tracks = [...stream.getVideoTracks()];
  const sfxTrack = audio.getRecordAudioTrack();
  const hasAudio = Boolean(sfxTrack && !audio.muted);
  if (hasAudio) tracks.push(sfxTrack);
  const combinedStream = new MediaStream(tracks);

  const mimeType = pickSupportedMimeType(hasAudio);
  const options = mimeType
    ? { mimeType, videoBitsPerSecond: 10_000_000 }
    : { videoBitsPerSecond: 10_000_000 };

  try {
    mediaRecorder = new MediaRecorder(combinedStream, options);
  } catch {
    mediaRecorder = new MediaRecorder(combinedStream);
  }

  mediaRecorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) recordedChunks.push(e.data);
  };

  // Larger 1000ms timeslice reduces main-thread chunk/GC hiccups during 60fps capture
  mediaRecorder.start(1000);
  startPlayback();
}

function finishRecording() {
  if (!isRecording) return;
  isRecording = false;
  stopPlayback();

  const recorder = mediaRecorder;
  const stream = captureStream;
  mediaRecorder = null;
  captureStream = null;

  const finalizeDownload = () => {
    document.body.classList.remove('is-recording');
    recordLabel.textContent = 'Record 20s';

    if (recordedChunks.length === 0) {
      showToast('No video frames captured.');
      return;
    }

    const usedMime = recorder?.mimeType || 'video/webm';
    const ext = usedMime.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(recordedChunks, { type: usedMime });
    const url = URL.createObjectURL(blob);
    const aspect = document.documentElement.getAttribute('data-aspect') || '16x9';
    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `glassiphy-showcase-${aspect.replace(':', 'x')}-${ts}.${ext}`;

    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast(`Saved ${filename}`);
  };

  if (recorder && recorder.state !== 'inactive') {
    recorder.addEventListener('stop', finalizeDownload, { once: true });
    recorder.stop();
  } else {
    finalizeDownload();
  }

  if (stream) {
    for (const t of stream.getTracks()) t.stop();
  }
}

// ── Events ───────────────────────────────────────────────
btnPlay.addEventListener('click', () => (isPlaying ? stopPlayback() : startPlayback()));
btnRestart.addEventListener('click', () => { stopPlayback(); resetTimeline(); });

scrubber.addEventListener('input', () => {
  stopPlayback();
  currentTime = clamp(Number(scrubber.value), 0, SHOWCASE_DURATION);
  firedActions.clear();
  renderAtTime(currentTime, true);
});

for (const btn of aspectBtns) {
  btn.addEventListener('click', () => setAspect(btn.dataset.aspect));
}

if (btnSfx) {
  btnSfx.addEventListener('click', () => {
    audio.setMuted(!audio.muted);
    btnSfx.classList.toggle('is-on', !audio.muted);
    if (sfxLabel) sfxLabel.textContent = audio.muted ? 'SFX Off' : 'SFX On';
    if (!audio.muted) audio.playTabTick(2);
  });
}

btnRecord.addEventListener('click', startShowcaseRecording);

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && isRecording) { finishRecording(); return; }
  if (e.target instanceof HTMLInputElement) return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (isPlaying) stopPlayback(); else startPlayback();
  } else if (e.key === 'r' || e.key === 'R') {
    stopPlayback();
    resetTimeline();
  }
});

// Boot
buildTimelineSegments();
renderAtTime(0, true);
preloadAllComponents();
