/* ------------------------------------------------------------------ */
/*  Boot                                                               */
/* ------------------------------------------------------------------ */

try {
  engine = createEngine(hud);
  setStatus('点击进入 · 开启手势', 'idle');
} catch (err) {
  console.warn('WebGL unavailable', err);
  hud.setState({ status: '当前设备未启用 WebGL', tone: 'warn' });
}
