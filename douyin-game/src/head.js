import './env.js';

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { buildTextParticles, DEFAULT_TEXT, SEQUENCE, MAX_TEXT_LEN } from './text.js';
import { createHandTracker } from './gesture.js';
import { createTouchControls } from './touch.js';
import { createHud } from './hud.js';
import { SCREEN } from './env.js';

/* 真机调试时把全局错误打到控制台，方便定位黑屏 */
try {
  if (typeof tt.onError === 'function') {
    tt.onError((res) => {
      console.error('[global error]', res && (res.message || res));
    });
  }
  if (typeof tt.onUnhandledRejection === 'function') {
    tt.onUnhandledRejection((res) => {
      console.error('[unhandled rejection]', res && (res.reason || res));
    });
  }
} catch (e) {
  /* ignore */
}

/* ------------------------------------------------------------------ */
/*  Config                                                             */
/* ------------------------------------------------------------------ */

const IS_MOBILE = true;
const DPR = SCREEN.pixelRatio;
const TREE = { height: 32, radius: 11.6 };
const COUNTS = { foliage: 9000, lights: 240, star: 520, snow: 650, sky: 420 };

const BASE_DIST = 74;
const START_DIST = 88;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = Math.random;

/* ------------------------------------------------------------------ */
/*  HUD / 状态                                                         */
/* ------------------------------------------------------------------ */

const hud = createHud({
  width: SCREEN.width,
  height: SCREEN.height,
  pixelRatio: SCREEN.pixelRatio,
  safeArea: SCREEN.safeArea,
});

function setStatus(text, tone = 'idle') {
  hud.setState({ status: text, tone });
}

function toast(text, duration = 3200) {
  hud.toast(text, duration);
}

const PHASE_STATUS = {
  idle: '散作星尘',
  tree: '圣诞树已聚合',
  pull: '拉近 · 祝福语',
  hold: '祝福就位',
  disperse: '星光散开',
};

/* 引擎与手势共享的状态 */
let targetProgress = 0;
let assembled = false;
let yawTarget = 0.35;
let pitchTarget = 0.02;
let distTarget = START_DIST;
let entered = false;
let engine = null;
let setAssembled = () => {};
let pendingText = false;
let swipeImpulse = 0;
let swipePrevX = null;
let prevFistX = null;
let shrinkFrames = 0;

/* phase: 'idle' | 'tree' | 'pull' | 'hold' | 'disperse' */
let phase = 'idle';
let phaseTarget = 'idle';

const canvas = SCREEN.canvas;

/* ------------------------------------------------------------------ */
/*  UI 动作                                                            */
/* ------------------------------------------------------------------ */

setAssembled = function (next, announce = true) {
  assembled = next;
  targetProgress = next ? 1 : 0;
  hud.setState({ assembled: next });
  if (announce && !gesture.active) {
    setStatus(next ? '聚合完成 · 静赏此刻' : '星屑散开 · 轻触聚合', next ? 'ok' : 'idle');
  }
};

function setPhase(next, reason = '') {
  if (next === phaseTarget) return;
  phaseTarget = next;
  hud.setState({ phase: next });
  setStatus(PHASE_STATUS[next] || next, next === 'hold' ? 'ok' : 'live');
  if (reason) console.log(`[phase] ${next} · ${reason}`);
}

function enter(withGesture) {
  if (entered) return;
  entered = true;
  hud.setState({ entered: true, status: '握拳聚合 · 张开散开', tone: 'ok' });

  setPhase('idle', 'welcome');
  targetProgress = 0;
  assembled = false;
  distTarget = START_DIST;
  yawTarget = 0;

  if (!engine) {
    setStatus('当前设备未启用 WebGL', 'warn');
    return;
  }

  if (withGesture) startGestures();
}

/* 祝福语：任何状态都能触发，散开态会先聚合再拉近 */
function showText() {
  if (!entered) return;
  if (phaseTarget === 'pull' || phaseTarget === 'hold') {
    engine?.clearText?.();
    setPhase('tree', '收起祝福语');
    return;
  }
  if (assembled || phaseTarget === 'tree') {
    setPhase('pull', '拉近看祝福语');
    return;
  }
  setAssembled(true, false);
  setPhase('tree', '先聚合成树');
  pendingText = true;
  setStatus('聚合成树 · 即将拉近', 'live');
}

/* ------------------------------------------------------------------ */
/*  手势识别（抖音原生 HandDetector）                                  */
/* ------------------------------------------------------------------ */

const gesture = {
  active: false,
  loading: false,
  present: false,
  lostFrames: 0,
  candidate: '',
  candidateCount: 0,
  stable: '',
  stableMs: 0,
  prevStable: '',
  palm: { x: 0.5, y: 0.5, ready: false, spanSlow: 0, spanFast: 0 },
};

function resetHand() {
  gesture.present = false;
  gesture.candidate = '';
  gesture.candidateCount = 0;
  gesture.prevStable = gesture.stable;
  gesture.stable = '';
  gesture.stableMs = 0;
  gesture.palm.ready = false;
  gesture.palm.spanSlow = 0;
  gesture.palm.spanFast = 0;
  gesture.lostFrames = 0;
  swipePrevX = null;
  prevFistX = null;
  shrinkFrames = 0;
  hud.setState({ handPresent: false });
}

function updatePresence(present) {
  if (present === gesture.present) return;
  gesture.present = present;
  hud.setState({ handPresent: present });
  if (present) setStatus('已识别到手部 · 试试握拳', 'ok');
  else setStatus('把手举到镜头前', 'ok');
}

function processHandFrame(frame) {
  if (!frame) {
    gesture.lostFrames++;
    if (gesture.lostFrames > 8) {
      if (gesture.present) updatePresence(false);
      resetHand();
    }
    return;
  }

  gesture.lostFrames = 0;
  updatePresence(true);

  // 稳定识别：连续 3 帧相同才切换
  const name = frame.state || 'None';
  if (name === gesture.candidate) gesture.candidateCount++;
  else {
    gesture.candidate = name;
    gesture.candidateCount = 1;
  }

  if (gesture.candidateCount >= 3 && gesture.stable !== name) {
    gesture.prevStable = gesture.stable;
    gesture.stable = name;
    gesture.stableMs = 0;
  } else if (gesture.stable === name) {
    gesture.stableMs += 66;
  }

  const span = frame.span;

  if (!gesture.palm.ready) {
    gesture.palm.x = frame.centerX;
    gesture.palm.y = frame.centerY;
    gesture.palm.ready = true;
    gesture.palm.spanSlow = span;
    gesture.palm.spanFast = span;
  } else {
    gesture.palm.x += (frame.centerX - gesture.palm.x) * 0.2;
    gesture.palm.y += (frame.centerY - gesture.palm.y) * 0.2;
  }

  // 并指左右滑 → 旋转
  if (gesture.stable === 'Two_Finger') {
    const fx = gesture.palm.x;
    if (swipePrevX !== null) {
      const dx = fx - swipePrevX;
      if (Math.abs(dx) > 0.0015) {
        yawTarget += dx * 9.0;
        swipeImpulse = Math.min(1.2, swipeImpulse + Math.abs(dx) * 16);
      }
    }
    swipePrevX = fx;
  } else {
    swipePrevX = null;
  }

  // 握拳时跟踪手掌尺寸，用于“突然缩小 → 拉近”
  if (gesture.stable === 'Closed_Fist') {
    gesture.palm.spanSlow += (span - gesture.palm.spanSlow) * 0.03;
    gesture.palm.spanFast += (span - gesture.palm.spanFast) * 0.4;
  }

  stepPhaseMachine();
}

function stepPhaseMachine() {
  const stable = gesture.stable;
  const held = gesture.stableMs;
  const spanSlow = gesture.palm.spanSlow;
  const spanFast = gesture.palm.spanFast;

  // 张开手掌（持续约 260ms）→ 从任何“有树”的状态散开
  if (stable === 'Open_Palm' && held > 260) {
    if (phaseTarget === 'tree' || phaseTarget === 'pull' || phaseTarget === 'hold') {
      setPhase('disperse', '张开手掌');
      return;
    }
  }

  if (stable !== 'Closed_Fist') {
    prevFistX = null;
    shrinkFrames = 0;
    return;
  }

  // 握拳带转
  if (phaseTarget === 'tree') {
    if (prevFistX !== null) {
      const dx = gesture.palm.x - prevFistX;
      if (Math.abs(dx) > 0.0015) yawTarget += dx * 7.5 + dx * Math.abs(dx) * 60;
    }
    prevFistX = gesture.palm.x;

    const ratio = spanFast / spanSlow;
    const shrink = spanSlow - spanFast;
    const shrinking = spanSlow > 0.045 && ratio < 0.9 && shrink > 0.022;
    shrinkFrames = shrinking ? shrinkFrames + 1 : 0;
    if (shrinkFrames >= 3) {
      shrinkFrames = 0;
      setPhase('pull', `握拳缩小 ${ratio.toFixed(2)}`);
    }
    return;
  }

  if (phaseTarget === 'idle' && held > 200) {
    setAssembled(true, false);
    setPhase('tree', '握拳聚合');
  }
}

const handTracker = createHandTracker({
  onFrame: processHandFrame,
  onStatus: setStatus,
  onError(err) {
    console.warn('[hand] stopped', err);
    gesture.active = false;
    hud.setState({ gestureOn: false, handPresent: false });
    setStatus('手势识别已暂停 · 触屏可用', 'warn');
  },
});

async function startGestures() {
  if (gesture.active || gesture.loading) return;
  gesture.loading = true;
  try {
    await handTracker.start();
    gesture.active = true;
    hud.setState({ gestureOn: true });
  } catch (err) {
    console.warn('Gesture setup failed', err);
    gesture.active = false;
    hud.setState({ gestureOn: false, handPresent: false });
    setStatus('手势不可用 · 触屏模式', 'warn');
    toast('未获得摄像头权限，触屏操作同样可用');
  } finally {
    gesture.loading = false;
  }
}

function stopGestures() {
  handTracker.stop();
  gesture.active = false;
  hud.setState({ gestureOn: false, handPresent: false });
  resetHand();
  setStatus('手势已关闭 · 可触屏观赏', 'idle');
}

/* ------------------------------------------------------------------ */
/*  触屏操作                                                           */
/* ------------------------------------------------------------------ */

createTouchControls({
  onDrag(dx, dy) {
    if (!entered) return;
    yawTarget -= dx * 0.0052;
    pitchTarget = clamp(pitchTarget + dy * 0.0026, -0.3, 0.4);
  },
  onPinch(scale) {
    if (!entered) return;
    distTarget = clamp(distTarget / scale, 34, 105);
  },
  onTap() {
    if (!entered) enter(true);
    else showText();
  },
  onLongPress() {
    if (!entered) return;
    const next = !assembled;
    setAssembled(next);
    setPhase(next ? 'tree' : 'disperse', next ? '长按聚合' : '长按散开');
  },
});
