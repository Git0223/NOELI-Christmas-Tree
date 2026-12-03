/* text.js —— 烟雾状鎏金粒子祝福语
 *
 * 视觉逻辑：
 *  1. 显现：一整块文字被一条从左到右的“雾锋”扫过，雾锋处粒子被推散、放大、半透明（烟），
 *     越过后逐渐收紧到字形表面 —— 连贯、不突兀，也没有“啪啪”贴字的机械感。
 *  2. 峰值：全部显现后短暂提亮（uGlow），像被点着一样。
 *  3. 消散：逐字化雾上升（uDissolve 按字符顺序推进），不是整体淡出。
 */
import * as THREE from 'three';

/* ===== 字体加载器：用 FontFace API 直接加载 woff2 =====
   彻底绕过 CSS @font-face 解析问题，确保 canvas 栅格化一定能拿到字体。
   同时注册英文名和中文名，谁先匹配谁用。 */
const FONT_URLS = {
  en: './fonts/honglei-en.woff2',   // 鸿雷板书简体
  zh: './fonts/honglei-zh.woff2',   // 沐瑶随心手写体
};
const FONT_FAMILIES = {
  en: ['HongLei'],
  zh: ['MuyaoPleased', '沐瑶随心手写体'],
};

let fontsLoaded = false;

async function loadFonts() {
  if (fontsLoaded || typeof FontFace === 'undefined') return;
  fontsLoaded = true;
  try {
    for (const [key, url] of Object.entries(FONT_URLS)) {
      let data;
      try {
        const resp = await fetch(url, { cache: 'no-cache' });
        data = await resp.arrayBuffer();
      } catch (e) {
        console.warn(`[字体] fetch ${url} 失败:`, e.message);
        continue;
      }
      for (const family of FONT_FAMILIES[key]) {
        try {
          const ff = new FontFace(family, data, { display: 'block' });
          await ff.load();
          document.fonts.add(ff);
          console.log(`[字体] ✅ ${family} (${key}) 已注册`);
        } catch (e) {
          console.warn(`[字体] ❌ ${family} 注册失败:`, e.message);
        }
      }
    }
  } catch (e) {
    console.warn('[字体] 加载异常:', e);
  }
  // 等所有已注册字体 ready
  try { await document.fonts.ready; } catch {}
}
// 立即开始加载
loadFonts();
// 同时也在 page 生命周期再确保一次
if (document.fonts && document.fonts.load) {
  // 用 load() 再次触发 CSS @font-face 链路（双保险）
  Promise.allSettled([
    document.fonts.load('100px "HongLei"'),
    document.fonts.load('100px "MuyaoPleased"'),
    document.fonts.load('100px "沐瑶随心手写体"'),
  ]).then(() => loadFonts()); // 再跑一次 FontFace API
}

export { loadFonts };

export const MAX_TEXT_LEN = 24;
export const MAX_PARTICLES_PER_CHAR = 1500;

function isEnglishChar(ch) {
  const c = ch.charCodeAt(0);
  return (c >= 0x0020 && c <= 0x007e) || (c >= 0x00a0 && c <= 0x024f);
}

/* 鎏金：顶部白金高光 → 亮金 → 金 → 暗金 */
const GOLD = [
  [1.0, 0.985, 0.9],
  [1.0, 0.92, 0.66],
  [0.96, 0.76, 0.36],
  [0.74, 0.5, 0.16],
];

function goldAt(t) {
  const x = Math.min(0.999, Math.max(0, t)) * (GOLD.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = GOLD[i];
  const b = GOLD[Math.min(GOLD.length - 1, i + 1)];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/* 离屏栅格化单个字符 */
function rasterizeChar(char, fontPx, scale, step = 1, maxPts = MAX_PARTICLES_PER_CHAR) {
  const pad = Math.ceil(fontPx * 0.26);
  const w = Math.ceil(fontPx * 1.5) + pad * 2;
  const h = Math.ceil(fontPx * 1.8) + pad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const stacks = isEnglishChar(char)
    ? [
        `400 ${fontPx}px "HongLei","Cormorant Garamond",Georgia,serif`,
        `italic 400 ${fontPx}px "Cormorant Garamond","CormorantGaramond",Georgia,serif`,
        `italic 400 ${fontPx}px Georgia,serif`,
      ]
    : [
        `400 ${fontPx}px "沐瑶随心手写体","MuyaoPleased","Noto Serif SC","Source Han Serif SC","Songti SC",serif`,
        `400 ${fontPx}px "MuyaoPleased","沐瑶随心手写体","Noto Serif SC","Source Han Serif SC","Songti SC",serif`,
        `400 ${fontPx}px "Noto Serif SC","Source Han Serif SC","Songti SC","STSong","SimSun",serif`,
        `400 ${fontPx}px "PingFang SC","Hiragino Sans GB",serif`,
      ];

  let best = null;
  let bestFont = null;
  const FIRST_OK = 200; // 第一个 stack 粒子超过这个数就认定字体成功渲染，不再往后比

  for (const font of stacks) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(char, w / 2, h / 2);

    const data = ctx.getImageData(0, 0, w, h).data;
    const pts = [];
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        if (data[(y * w + x) * 4] > 110) {
          pts.push({ x: (x - w / 2) * scale, y: -(y - h / 2) * scale, normY: y / h });
        }
      }
    }

    // 第一个 stack 粒子够用就定它！不跟后面的比（后面的宋体粒子更多会反超）
    if (!best) {
      best = pts;
      bestFont = font;
      if (pts.length >= FIRST_OK) break; // 首个字体成功，立刻停止
    } else if (pts.length > best.length * 1.5) {
      // 只有后面的比当前好 50% 以上才替换（极端回退场景）
      best = pts;
      bestFont = font;
    }
  }

  // 调试日志：中文每个字都打印用了哪个字体 + 粒子数
  if (!isEnglishChar(char)) {
    console.log(`[栅格化] "${char}" → ${best?.length ?? 0} particles | font=${bestFont?.replace(/\s+/g,' ').slice(0,80)}`);
    console.log(`  document.fonts 已注册 families: [${[...document.fonts].map(f=>f.family).join(', ')}]`);
  }

  if (!best || best.length < 30) {
    best = [];
    const r = fontPx * 0.4 * scale;
    for (let i = 0; i < 200; i++) {
      const a = (i / 200) * Math.PI * 2;
      best.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, normY: 0.5 + Math.sin(a) * 0.5 });
    }
  }
  if (best.length > maxPts) {
    const keep = [];
    const strideN = best.length / maxPts;
    for (let i = 0; i < maxPts; i++) keep.push(best[Math.floor(i * strideN)]);
    return keep;
  }
  return best;
}

/**
 * @returns {{group, items, raw: string[]}}
 * items[i] = { material, xn, line, index }
 */
export function buildTextParticles(text, opts = {}) {
  const {
    enFontPx = 88,
    zhFontPx = 100,
    scale = 0.022,
    letterGap = 0.05,
    lineGap = 2.6,
    centerX = 0,
    centerY = 1.0,
    centerZ = 17,
  } = opts;

  const lines = String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const group = new THREE.Group();
  const measure = document.createElement('canvas').getContext('2d');
  const cells = [];
  const rawChars = [];

  const layouts = lines.map((line) => {
    const chars = [...line];
    const row = [];
    let x = 0;
    for (const ch of chars) {
      if (ch.trim() === '') {
        x += 0.5;
        continue;
      }
      const en = isEnglishChar(ch);
      const px = en ? enFontPx : zhFontPx;
      measure.font = en
        ? `400 ${px}px "HongLei","Cormorant Garamond",Georgia,serif`
        : `400 ${px}px "沐瑶随心手写体","MuyaoPleased","Noto Serif SC","Songti SC",serif`;
      const w = Math.max(measure.measureText(ch).width, px * 0.3) * scale;
      row.push({ ch, en, px, width: w, x });
      x += w + letterGap * px * scale;
    }
    return { row, width: x };
  });

  let yCursor = centerY + ((layouts.length - 1) * lineGap) / 2;
  layouts.forEach((layout, lineIdx) => {
    const startX = centerX - layout.width / 2;
    for (const cell of layout.row) {
      // 首字承担开场汇聚，粒子数加倍，让中心足够密、足够亮
      const pts = rasterizeChar(
        cell.ch,
        cell.px,
        scale,
        1,
        cells.length === 0 ? Math.round(MAX_PARTICLES_PER_CHAR * 2.6) : MAX_PARTICLES_PER_CHAR
      );
      if (pts.length < 20) continue;
      cells.push({
        pts,
        en: cell.en,
        cx: startX + cell.x + cell.width / 2,
        cy: yCursor,
        line: lineIdx,
        ch: cell.ch,
      });
      rawChars.push(cell.ch);
    }
    yCursor -= lineGap;
  });

  if (!cells.length) return { group, items: [], raw: rawChars };

  /* 全局 x 归一化 —— 雾锋从左到右扫过整块文字 */
  let minX = Infinity;
  let maxX = -Infinity;
  for (const c of cells) {
    for (const p of c.pts) {
      const x = c.cx + p.x;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
  }
  const spanX = Math.max(0.001, maxX - minX);

  // 每行字数（用于按行分配火焰推进区间：英文行快一点，中文行稍慢）
  const lineCounts = [];
  for (const c of cells) lineCounts[c.line] = (lineCounts[c.line] || 0) + 1;
  const lineSeen = [];

  const items = [];
  for (let ci = 0; ci < cells.length; ci++) {
    const cell = cells[ci];
    const isFirst = ci === 0;
    const idxInLine = lineSeen[cell.line] || 0;
    lineSeen[cell.line] = idxInLine + 1;
    const lineTotal = lineCounts[cell.line] || 1;
    const tInLine = lineTotal > 1 ? idxInLine / (lineTotal - 1) : 0;
    // 第一行 0→0.58（更快烧完），之后的行 0.70→0.92
    const startVal = cell.line === 0 ? tInLine * 0.58 : 0.7 + tInLine * 0.22;
    const n = cell.pts.length;
    const target = new Float32Array(n * 3);
    const flame = new Float32Array(n * 3);
    const color = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const seed = new Float32Array(n);
    const xn = new Float32Array(n);
    const orig = new Float32Array(n * 3); // 汇聚/尾散的外圈方向

    for (let i = 0; i < n; i++) {
      const p = cell.pts[i];
      const x = cell.cx + p.x;
      target[i * 3] = x;
      target[i * 3 + 1] = cell.cy + p.y;
      target[i * 3 + 2] = centerZ + (Math.random() - 0.5) * 0.3;
      xn[i] = (x - minX) / spanX;

      // 火焰起始偏移：只贴在字跟前的一小团火（火星更近）
      flame[i * 3] = (Math.random() - 0.5) * 1.0;
      flame[i * 3 + 1] = Math.pow(Math.random(), 1.5) * 3.0;
      flame[i * 3 + 2] = (Math.random() - 0.5) * 1.2;

      const g = goldAt(p.normY + (Math.random() - 0.5) * 0.12);
      // 英文笔画细、粒子密，压低亮度免得叠成白色；中文保持饱满金色
      const bright = (0.88 + Math.random() * 0.3) * (cell.en ? 0.66 : 0.86);
      color[i * 3] = g[0] * bright;
      color[i * 3 + 1] = g[1] * bright;
      color[i * 3 + 2] = g[2] * bright;

      size[i] = 0.4 + Math.random() * 0.32;
      seed[i] = Math.random();

      // 外圈方向：随机球面 + 略微向上偏置，汇聚/尾散都用它
      let ox = Math.random() * 2 - 1;
      let oy = Math.random() * 2 - 1;
      let oz = Math.random() * 2 - 1;
      const ol = Math.hypot(ox, oy, oz) || 1;
      orig[i * 3] = ox / ol;
      orig[i * 3 + 1] = Math.min(1, oy / ol + 0.35);
      orig[i * 3 + 2] = oz / ol;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(target, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aXNorm', new THREE.BufferAttribute(xn, 1));
    geo.setAttribute('aFlame', new THREE.BufferAttribute(flame, 3));
    geo.setAttribute('aOrigDir', new THREE.BufferAttribute(orig, 3));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uReveal: { value: 0 },   // 0→1：雾锋从左到右扫过整块字
        uDissolve: { value: 0 }, // 0→1：这个字化雾上升
        uGlow: { value: 0 },     // 峰值提亮
        uLine: { value: cell.line },     // 行号（保留）
        uStart: { value: startVal }, // 按阅读顺序逐字推进，英文行更快
        uGather: { value: 0 },   // 0→1：开场汇聚（只有第一个字）
        uPreOn: { value: isFirst ? 1 : 0 },
        uDpr: { value: 1.5 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uReveal;
        uniform float uDissolve;
        uniform float uGlow;
        uniform float uLine;
        uniform float uStart;
        uniform float uGather;
        uniform float uPreOn;
        uniform float uDpr;
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aSeed;
        attribute float aXNorm;
        attribute vec3 aFlame;
        attribute vec3 aOrigDir;
        varying vec3 vColor;
        varying float vAlpha;

        // 便宜的三层正弦扰动，够“雾”，不烧 GPU
        float turbulence(vec3 p, float t) {
          return sin(p.x * 0.9 + t * 0.7) * cos(p.y * 0.8 - t * 0.5) +
                 sin(p.z * 1.1 + t * 0.9 + p.x * 0.4) * 0.6 +
                 cos(p.y * 1.7 - t * 0.6 + p.z * 0.5) * 0.4;
        }

        void main() {
          // 一半粒子是飞溅的火星，一半是缓慢飘散的余烬
          float isSpark = step(aSeed, 0.5);
          float isAsh = 1.0 - isSpark;

          // 按阅读顺序逐字推进；余烬比火星收得慢，自然形成拖尾
          float start = uStart + (aSeed - 0.5) * 0.02;
          float front = uReveal * 1.5;
          float settle = mix(0.3, 0.16, isSpark);
          float rv = clamp((front - start - aSeed * 0.06) / settle, 0.0, 1.0);
          // 线性收拢：匀速、无加速台阶，避免粒子“跳一下”到位

          // 火焰提前点燃，字凝聚完成才熄灭；粒子点火时刻再错开一点，避免整字齐闪
          float ignite = smoothstep(start - 0.05 + aSeed * 0.05, start + 0.01 + aSeed * 0.05, front);

          float dv = clamp(uDissolve, 0.0, 1.0);
          float away = 1.0 - rv;
          float flame = ignite * away;
          float e2 = away * away;

          vec3 pos = position;

          // 首字之前：只有第一个字的粒子从四周大范围飞入，落点正好是它火焰的起始位置，
          // 随后由火焰直接接管 → 两段动画无缝衔接
          float prel = (1.0 - clamp(uGather, 0.0, 1.0)) * uPreOn;
          float prelE = prel * prel;
          float far = 10.0 + aSeed * 14.0;
          pos += aOrigDir * prelE * far;
          pos += aOrigDir * sin(uTime * 0.5 + aSeed * 21.0) * prel * 1.8;
          pos.x += sin(uTime * 0.23 + aSeed * 37.0) * prel * 2.2;

          // 汇聚亮度：越靠近落点越亮，核心白热；火焰升起时慢慢退场
          float distN = clamp(far * prelE / 30.0, 0.0, 1.0);
          float coreness = 1.0 - distN;
          float prelA = smoothstep(0.1, 0.9, uGather) * 0.95 * uPreOn * (1.0 - smoothstep(0.0, 0.24, front));
          prelA *= mix(0.18, 1.0, coreness);

          // 火星贴得更近，余烬稍微散开
          vec3 off = aFlame * mix(1.0, 0.65, isSpark);
          float swirl = uTime * (0.7 + aSeed * 1.4) + aSeed * 25.0;
          float ca = cos(swirl * away);
          float sa = sin(swirl * away);
          off.xz = mat2(ca, -sa, sa, ca) * off.xz;
          pos += off * away;

          // 火星轻微浮动；余烬缓慢上浮（幅度收敛，避免跳动感）
          float tip = clamp(off.y / 3.0, 0.0, 1.0);
          float flick = sin(uTime * mix(1.1, 2.6, isSpark) + aSeed * 51.0);
          pos.x += (flick * mix(0.22, 0.5, isSpark) + sin(aSeed * 57.0 + uTime * 0.4) * 0.3) * flame * (0.2 + tip * 1.2);
          pos.y += (0.25 + 0.4 * sin(uTime * mix(0.5, 1.1, isSpark) + aSeed * 9.0)) * flame * (0.4 + tip * 1.4);
          pos.z += cos(uTime * mix(0.6, 1.5, isSpark) + aSeed * 21.0) * flame * (0.18 + tip * 1.0);

          // 神秘扭曲：火焰内部翻卷（放缓，保持流动感而不是抖动）
          float turb = turbulence(pos * 0.24, uTime * 0.32 + aSeed * 6.0);
          pos.x += turb * flame * (0.18 + tip * 0.8);
          pos.y += sin(pos.x * 1.1 + uTime * 0.6) * flame * 0.6;
          pos.z += turb * flame * (0.12 + tip * 0.7);

          // 消散：逐字化雾上升、各自飘走
          float df = dv * dv;
          pos.y += df * (3.6 + aSeed * 9.0);
          pos.x += (turb * 1.2 + sin(aSeed * 61.0)) * df * 4.2;
          pos.z += cos(aSeed * 47.0) * df * 2.6;

          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          gl_Position = projectionMatrix * mvPosition;

          // 成形后的余温拖尾：余烬留一层暖光慢慢熄灭
          float since = front - (start + settle);
          float ember = clamp(1.0 - since / 0.35, 0.0, 1.0) * step(0.0, since);
          ember *= isAsh;

          float puff = 1.0 + e2 * 1.3 + flame * mix(1.8, 1.0, isSpark) + ember * 0.5 + df * 1.2 + uGlow * 0.2 + prelA * 0.6;
          gl_PointSize = aSize * uDpr * puff * (125.0 / -mvPosition.z);

          // 火星闪烁放缓变弱，余烬稳定发光（显现过程不再高频忽闪）
          float twSpark = 0.8 + 0.2 * sin(uTime * (2.0 + aSeed * 1.8) + aSeed * 40.0);
          float twAsh = 0.94 + 0.06 * sin(uTime * (0.7 + aSeed * 0.9) + aSeed * 30.0);
          float tw = mix(twAsh, twSpark, isSpark);

          // 火心亮、火尖暖；火星更亮更碎，余烬更柔更暗
          float heat = pow(flame, mix(1.6, 0.85, isSpark)) * mix(0.5, 1.1, isSpark);
          vec3 fireCol = mix(vec3(1.25, 1.0, 0.62), vec3(1.0, 0.42, 0.1), smoothstep(0.02, 0.55, tip));
          vColor = aColor * tw * (0.72 + 0.16 * uGlow);
          vColor += fireCol * heat * 0.75;
          vColor += vec3(1.0, 0.52, 0.18) * ember * 0.28;
          // 汇聚核心白热化，密度与亮度足以压住即将点燃的火焰
          vColor += vec3(1.25, 1.02, 0.72) * prelA * coreness * 0.9;
          vColor.b *= 0.72; // 压低蓝通道，让鎏金更纯
          vColor.r *= 1.06;

          // 火星薄而亮，余烬实而柔
          float flameAlpha = flame * mix(0.58, 0.4, isSpark) * (1.0 - 0.26 * tip);
          vAlpha = max((smoothstep(0.0, 0.5, rv) * (0.34 + 0.36 * smoothstep(0.2, 1.0, rv)) + flameAlpha + ember * 0.1) * (1.0 - dv), prelA);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          if (d > 0.5) discard;
          // 柔边：雾态要更虚
          float a = smoothstep(0.5, 0.02, d);
          a = pow(a, 1.4);
          gl_FragColor = vec4(vColor, a * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geo, material);
    points.frustumCulled = false;
    points.renderOrder = 2;
    group.add(points);

    items.push({ material, xn: 0, line: cell.line, index: ci, raw: cell.ch });
  }

  // 用全局归一化坐标给每个字一个代表值（雾锋位置比对用）
  items.forEach((it, i) => {
    const cell = cells[i];
    it.xn = ((cell.cx - minX) / spanX);
  });

  return { group, items, raw: rawChars };
}

/** 固定祝福语 */
export const DEFAULT_TEXT = 'Merry Christmas\n圣诞快乐';

export const SEQUENCE = {
  preludeMs: 2800,  // 首字之前：暗粒子从四周汇聚成淡淡轮廓
  revealMs: 9000,   // 火焰从左烧到右（放慢，让火团慢慢翻卷、凝聚）
  holdMs: 6500,     // 峰值停留
  dissolveMs: 3200, // 逐字化雾
  lineDelay: 0.16,  // 第二行延后（shader 里用 uLine 控制）
};
