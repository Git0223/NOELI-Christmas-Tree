/* ------------------------------------------------------------------ */
/*  Boot                                                               */
/* ------------------------------------------------------------------ */

try {
  engine = createEngine(hud);
  setStatus('点击进入 · 开启手势', 'idle');
} catch (err) {
  console.error('[boot] WebGL init failed', err);
  hud.setState({ status: '当前设备未启用 WebGL', tone: 'warn' });
  // 真机没有控制台时，用系统弹窗把错误暴露出来，方便定位
  try {
    tt.showModal({
      title: '启动失败',
      content: String((err && (err.message || err)) || 'unknown error').slice(0, 180),
      showCancel: false,
    });
  } catch (e) {
    /* ignore */
  }
}
