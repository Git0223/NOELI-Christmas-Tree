/* eslint-disable no-undef */
/*
 * 小游戏运行环境适配层。
 * 必须在 three.js 之前执行：先拿到主画布，再补上 three 需要的少量 BOM/DOM 能力。
 *
 * 真机兼容要点：
 * 1. 不用 globalThis（老 iOS 上不存在），用安全方式取全局对象；
 * 2. 先给主画布设置尺寸，再创建 WebGL 上下文；
 * 3. 主动使用 WebGL1，避开部分机型 WebGL2 / 浮点纹理不完整的问题；
 * 4. 不依赖 document.createElement —— 所有离屏画布直接用 tt.createCanvas()。
 */

function getGlobal() {
  if (typeof globalThis !== 'undefined') return globalThis;
  if (typeof self !== 'undefined') return self;
  if (typeof window !== 'undefined') return window;
  if (typeof global !== 'undefined') return global;
  try {
    return Function('return this')();
  } catch (e) {
    return {};
  }
}

const G = getGlobal();

const info = (() => {
  try {
    return tt.getSystemInfoSync();
  } catch (e) {
    return {
      windowWidth: 375,
      windowHeight: 667,
      pixelRatio: 2,
      safeArea: null,
      platform: '',
    };
  }
})();

const rawWidth = info.windowWidth || info.screenWidth || 375;
const rawHeight = info.windowHeight || info.screenHeight || 667;
const width = rawWidth > 50 ? rawWidth : 375;
const height = rawHeight > 50 ? rawHeight : 667;
const pixelRatio = Math.min(info.pixelRatio || 2, 1.75);
const platform = String(info.platform || '').toLowerCase();
const isRealDevice = platform === 'android' || platform === 'ios';

/* 第一次调用 tt.createCanvas() 得到的是上屏画布 */
const canvas = tt.createCanvas();

/* 先确定画布像素尺寸，再让 three 创建 WebGL 上下文 */
try {
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
} catch (e) {
  /* ignore */
}

/*
 * 强制 WebGL1：
 * 部分真机的 WebGL2 上下文对 half-float / 纹理格式支持不完整，
 * 会表现为整屏黑。项目里的 shader 都是标准 GLSL1，WebGL1 完全够用。
 */
try {
  const rawGetContext = canvas.getContext.bind(canvas);
  canvas.getContext = function getContext(type, attributes) {
    if (type === 'webgl2') return null;
    return rawGetContext(type, attributes);
  };
} catch (e) {
  /* ignore */
}

export const SCREEN = {
  canvas,
  width,
  height,
  pixelRatio,
  platform,
  isRealDevice,
  isMobile: true,
  safeArea: info.safeArea || { top: 0, left: 0, right: width, bottom: height },
};

/* ---- three.js 需要的最小 window / document 能力 ---- */

if (typeof G.window === 'undefined') G.window = G;
if (typeof G.self === 'undefined') G.self = G;

G.devicePixelRatio = pixelRatio;
G.innerWidth = width;
G.innerHeight = height;
G.canvas = canvas;

function stubElement(tag) {
  return {
    tagName: String(tag || 'div').toUpperCase(),
    style: {},
    children: [],
    addEventListener() {},
    removeEventListener() {},
    appendChild() {},
    removeChild() {},
    setAttribute() {},
    getContext() {
      return null;
    },
  };
}

/* 真机上可能已经存在一个残缺的 document，这里补齐缺失方法而不是整体替换 */
const doc = G.document || {};

if (typeof doc.createElement !== 'function') {
  doc.createElement = (tag) => (tag === 'canvas' ? tt.createCanvas() : stubElement(tag));
}
if (typeof doc.createElementNS !== 'function') {
  doc.createElementNS = (_ns, tag) => (tag === 'canvas' ? tt.createCanvas() : stubElement(tag));
}
if (typeof doc.addEventListener !== 'function') doc.addEventListener = () => {};
if (typeof doc.removeEventListener !== 'function') doc.removeEventListener = () => {};
if (!doc.body) {
  doc.body = {
    appendChild() {},
    removeChild() {},
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() {
        return false;
      },
    },
  };
}
if (!doc.documentElement) doc.documentElement = { style: {} };
if (!doc.fonts) {
  doc.fonts = {
    add() {},
    ready: Promise.resolve(),
    load() {
      return Promise.resolve([]);
    },
  };
}

G.document = doc;

if (typeof G.navigator === 'undefined') {
  G.navigator = { userAgent: 'douyin-mini-game' };
}

if (!canvas.addEventListener) canvas.addEventListener = () => {};
if (!canvas.removeEventListener) canvas.removeEventListener = () => {};
if (!canvas.style) canvas.style = {};

if (typeof G.performance === 'undefined') {
  G.performance = { now: () => Date.now() };
}

if (typeof G.requestAnimationFrame === 'undefined') {
  G.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
}
if (typeof G.cancelAnimationFrame === 'undefined') {
  G.cancelAnimationFrame = (id) => clearTimeout(id);
}

console.log(
  `[noeli] screen=${width}x${height}@${pixelRatio} platform=${platform || 'unknown'} realDevice=${isRealDevice}`
);

/* 小游戏里没有 devicePixelRatio 的全局写权限差异，这里显式导出主题色 */
export const COLORS = {
  bg: 0x04080a,
  gold: '#e8c987',
  jade: '#72d1d4',
};
