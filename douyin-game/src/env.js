/* eslint-disable no-undef */
/*
 * 小游戏运行环境适配层。
 * 必须在 three.js 之前执行：先拿到主画布，再补上 three 需要的少量 BOM/DOM 能力。
 */

const info = (() => {
  try {
    return tt.getSystemInfoSync();
  } catch (e) {
    return {
      windowWidth: 375,
      windowHeight: 667,
      pixelRatio: 2,
      safeArea: null,
    };
  }
})();

const width = info.windowWidth || 375;
const height = info.windowHeight || 667;
const pixelRatio = Math.min(info.pixelRatio || 2, 1.75);

/* 第一次调用 tt.createCanvas() 得到的是上屏画布 */
const canvas = tt.createCanvas();

/* 某些基础库对 webgl2 的探测不完整，这里做一次安全降级 */
try {
  const rawGetContext = canvas.getContext.bind(canvas);
  canvas.getContext = function getContext(type, attributes) {
    try {
      return rawGetContext(type, attributes);
    } catch (err) {
      if (type === 'webgl2') return rawGetContext('webgl', attributes);
      throw err;
    }
  };
} catch (e) {
  /* ignore */
}

export const SCREEN = {
  canvas,
  width,
  height,
  pixelRatio,
  isMobile: true,
  safeArea: info.safeArea || { top: 0, left: 0, right: width, bottom: height },
};

/* ---- three.js 需要的最小 window / document 能力 ---- */

if (typeof globalThis.window === 'undefined') globalThis.window = globalThis;
if (typeof globalThis.self === 'undefined') globalThis.self = globalThis;

globalThis.devicePixelRatio = pixelRatio;
globalThis.innerWidth = width;
globalThis.innerHeight = height;
globalThis.canvas = canvas;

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

if (typeof globalThis.document === 'undefined') {
  globalThis.document = {
    createElement(tag) {
      if (tag === 'canvas') return tt.createCanvas();
      return stubElement(tag);
    },
    createElementNS(_ns, tag) {
      if (tag === 'canvas') return tt.createCanvas();
      return stubElement(tag);
    },
    addEventListener() {},
    removeEventListener() {},
    body: {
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
    },
    documentElement: { style: {} },
    fonts: {
      add() {},
      ready: Promise.resolve(),
      load() {
        return Promise.resolve([]);
      },
    },
  };
}

if (typeof globalThis.navigator === 'undefined') {
  globalThis.navigator = { userAgent: 'douyin-mini-game' };
}

if (!canvas.addEventListener) canvas.addEventListener = () => {};
if (!canvas.removeEventListener) canvas.removeEventListener = () => {};
if (!canvas.style) canvas.style = {};

if (typeof globalThis.performance === 'undefined') {
  globalThis.performance = { now: () => Date.now() };
}

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 16);
}
if (typeof globalThis.cancelAnimationFrame === 'undefined') {
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}

/* 小游戏里没有 devicePixelRatio 的全局写权限差异，这里显式导出主题色 */
export const COLORS = {
  bg: 0x04080a,
  gold: '#e8c987',
  jade: '#72d1d4',
};
