/*
 * Canvas 2D HUD：小游戏没有 DOM，所有界面都画在离屏画布上，
 * 再作为 CanvasTexture 叠加在 WebGL 画面之上。
 */

const GOLD = '#e8c987';
const GOLD_DIM = 'rgba(232, 201, 135, 0.55)';
const MUTED = 'rgba(196, 214, 208, 0.62)';
const JADE = '#72d1d4';

const PHASE_HINT = {
  idle: '握拳 · 让星光聚成一棵树',
  tree: '并指左右滑 · 旋转视角     握拳缩小 · 拉近镜头',
  pull: '镜头拉近 · 祝福语正在逐字亮起',
  hold: '张开手掌 · 让星光重新散开',
  disperse: '星光正在散开…',
};

const STATUS_TEXT = {
  idle: '散作星尘',
  tree: '圣诞树已聚合',
  pull: '拉近 · 祝福语',
  hold: 'Merry Christmas',
  disperse: '星光散开',
};

export function createHud({ width, height, pixelRatio = 2, safeArea }) {
  const dpr = Math.min(pixelRatio, 2);
  const canvas = tt.createCanvas();
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const safeTop = safeArea?.top || 0;
  const safeBottom = safeArea ? Math.max(0, height - safeArea.bottom) : 0;

  const state = {
    entered: false,
    status: '正在准备粒子场景',
    tone: 'idle',
    phase: 'idle',
    assembled: false,
    gestureOn: false,
    handPresent: false,
    toastText: '',
    toastUntil: 0,
  };

  let dirty = true;

  function mark() {
    dirty = true;
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawSpacedText(text, cx, y, font, color, spacing) {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const chars = [...text];
    const widths = chars.map((c) => ctx.measureText(c).width);
    const total = widths.reduce((s, w) => s + w, 0) + spacing * (chars.length - 1);
    let x = cx - total / 2;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], x, y);
      x += widths[i] + spacing;
    }
  }

  function wrapText(text, cx, y, maxWidth, lineHeight, font, color, align = 'center') {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    const chars = [...text];
    let line = '';
    let cursorY = y;
    for (const ch of chars) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, cx, cursorY);
        line = ch;
        cursorY += lineHeight;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, cx, cursorY);
    return cursorY;
  }

  function toneColor(tone) {
    if (tone === 'warn') return '#ffb37a';
    if (tone === 'ok') return JADE;
    if (tone === 'live') return GOLD;
    return MUTED;
  }

  function drawIntro() {
    ctx.clearRect(0, 0, width, height);

    const g = ctx.createLinearGradient(0, 0, 0, height);
    g.addColorStop(0, 'rgba(4, 8, 10, 0.92)');
    g.addColorStop(0.52, 'rgba(4, 8, 10, 0.58)');
    g.addColorStop(1, 'rgba(4, 8, 10, 0.94)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);

    // 细金线
    ctx.strokeStyle = 'rgba(232, 201, 135, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(width * 0.18, height * 0.265);
    ctx.lineTo(width * 0.82, height * 0.265);
    ctx.stroke();

    drawSpacedText('NOËLI', width / 2, height * 0.225, '500 12px "PingFang SC", sans-serif', GOLD_DIM, 6);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f4efe4';
    ctx.font = '300 44px "Songti SC", "Noto Serif CJK SC", Georgia, serif';
    ctx.fillText('Merry', width / 2, height * 0.33);
    ctx.fillStyle = GOLD;
    ctx.font = 'italic 400 54px "Songti SC", "Noto Serif CJK SC", Georgia, serif';
    ctx.fillText('Christmas', width / 2, height * 0.405);

    wrapText(
      '两万余粒微光，在冬夜里聚成一棵树。举起手，让星光随你的手势聚合、散开与流转。',
      width / 2,
      height * 0.495,
      width - 72,
      24,
      '400 13px "PingFang SC", "Noto Sans CJK SC", sans-serif',
      MUTED
    );

    // 主按钮
    const bw = Math.min(280, width - 84);
    const bh = 54;
    const bx = (width - bw) / 2;
    const by = height * 0.62;
    const bg = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    bg.addColorStop(0, 'rgba(232, 201, 135, 0.96)');
    bg.addColorStop(1, 'rgba(201, 160, 92, 0.96)');
    roundRect(bx, by, bw, bh, bh / 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.fillStyle = '#12100c';
    ctx.font = '500 16px "PingFang SC", "Noto Sans CJK SC", sans-serif';
    ctx.fillText('点击进入 · 开启手势', width / 2, by + bh / 2 + 1);

    ctx.fillStyle = 'rgba(196, 214, 208, 0.45)';
    ctx.font = '400 11px "PingFang SC", "Noto Sans CJK SC", sans-serif';
    ctx.fillText('摄像头画面仅在本机处理 · 不会上传至任何服务器', width / 2, by + bh + 30);
    ctx.fillText('不授权摄像头也可以触屏观赏', width / 2, by + bh + 50);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(196, 214, 208, 0.3)';
    ctx.font = '400 9px "PingFang SC", sans-serif';
    ctx.fillText('BUILD 1.1', width - 16, height - 14);
  }

  function drawInGame() {
    ctx.clearRect(0, 0, width, height);

    const topY = safeTop + 26;

    // 品牌
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(232, 201, 135, 0.9)';
    ctx.font = '500 13px "PingFang SC", sans-serif';
    ctx.fillText('NOËLI', 22, topY);
    ctx.fillStyle = 'rgba(196, 214, 208, 0.42)';
    ctx.font = '400 8px "PingFang SC", sans-serif';
    ctx.fillText('PARTICLE TREE · GESTURE', 22, topY + 15);

    // 状态胶囊（下移，避开右上角原生菜单按钮）
    const label = state.status || STATUS_TEXT[state.phase] || '';
    ctx.font = '400 11px "PingFang SC", "Noto Sans CJK SC", sans-serif';
    const textWidth = Math.min(ctx.measureText(label).width, width * 0.48);
    const pillW = textWidth + 34;
    const pillH = 26;
    const pillX = width - 22 - pillW;
    const pillY = topY + 22;

    roundRect(pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fillStyle = 'rgba(8, 20, 22, 0.62)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(114, 209, 212, 0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const pillMidY = pillY + pillH / 2;
    ctx.beginPath();
    ctx.arc(pillX + 13, pillMidY, 3, 0, Math.PI * 2);
    ctx.fillStyle = toneColor(state.tone);
    ctx.fill();

    ctx.fillStyle = toneColor(state.tone);
    ctx.textAlign = 'left';
    ctx.fillText(ellipsis(label, textWidth), pillX + 23, pillMidY + 1);

    // 手势状态
    if (state.gestureOn) {
      ctx.fillStyle = state.handPresent ? 'rgba(114, 209, 212, 0.9)' : 'rgba(196, 214, 208, 0.4)';
      ctx.font = '400 9px "PingFang SC", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(state.handPresent ? 'HAND ● LIVE' : 'HAND ○ WAITING', width - 22, pillY + pillH + 14);
    }

    // 底部提示
    const hint = PHASE_HINT[state.phase] || PHASE_HINT.idle;
    const baseY = height - safeBottom - 22;

    const panelH = 72;
    const panelY = baseY - panelH;
    const pg = ctx.createLinearGradient(0, panelY, 0, baseY);
    pg.addColorStop(0, 'rgba(4, 8, 10, 0)');
    pg.addColorStop(1, 'rgba(4, 8, 10, 0.72)');
    ctx.fillStyle = pg;
    ctx.fillRect(0, panelY, width, panelH);

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(232, 201, 135, 0.86)';
    ctx.font = '400 12px "PingFang SC", "Noto Sans CJK SC", sans-serif';
    ctx.fillText(hint, width / 2, baseY - 34);

    ctx.fillStyle = 'rgba(196, 214, 208, 0.4)';
    ctx.font = '400 10px "PingFang SC", "Noto Sans CJK SC", sans-serif';
    ctx.fillText('单指旋转 · 双指缩放 · 单击看祝福 · 长按聚散', width / 2, baseY - 12);

    // Toast
    if (state.toastText) {
      ctx.font = '400 12px "PingFang SC", "Noto Sans CJK SC", sans-serif';
      const tw = Math.min(ctx.measureText(state.toastText).width + 36, width - 44);
      const th = 38;
      const tx = (width - tw) / 2;
      const ty = baseY - 118;
      roundRect(tx, ty, tw, th, 19);
      ctx.fillStyle = 'rgba(10, 24, 26, 0.9)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(232, 201, 135, 0.28)';
      ctx.stroke();
      ctx.fillStyle = 'rgba(240, 226, 196, 0.92)';
      ctx.textAlign = 'center';
      ctx.fillText(state.toastText, width / 2, ty + th / 2 + 1);
    }
  }

  function ellipsis(text, maxWidth) {
    ctx.font = '400 11px "PingFang SC", "Noto Sans CJK SC", sans-serif';
    if (ctx.measureText(text).width <= maxWidth) return text;
    let out = text;
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
      out = out.slice(0, -1);
    }
    return `${out}…`;
  }

  function draw() {
    if (state.entered) drawInGame();
    else drawIntro();
    dirty = true;
  }

  function setState(patch) {
    Object.assign(state, patch);
    draw();
  }

  function toast(text, duration = 3200) {
    state.toastText = text;
    state.toastUntil = Date.now() + duration;
    draw();
  }

  function tick() {
    if (state.toastText && Date.now() > state.toastUntil) {
      state.toastText = '';
      draw();
    }
  }

  draw();

  return {
    canvas,
    setState,
    toast,
    tick,
    get dirty() {
      return dirty;
    },
    clearDirty() {
      dirty = false;
    },
  };
}
