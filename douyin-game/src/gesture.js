/*
 * 抖音原生手势识别适配层。
 *
 * tt.createCamera + tt.createHandDetector 返回 22 个手部关键点、36 种静态手势
 * 与少量动态手势；本文件只做“原始结果 → 统一手部帧”的归一化，状态机在 main.js。
 *
 * 注意：开发者工具不支持摄像头与手势识别，必须真机调试。
 */

const ACTION_TO_STATE = {
  fist: 'Closed_Fist',
  hand_open: 'Open_Palm',
  double_finger_up: 'Two_Finger',
  victory: 'Victory',
  palm_up: 'Open_Palm',
  palm_down: 'Open_Palm',
};

function neither(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function createHandTracker({ onFrame, onStatus, onError } = {}) {
  let active = false;
  let camera = null;
  let detector = null;
  let video = null;
  let timer = 0;
  let errorFrames = 0;
  let videoWidth = 0;
  let videoHeight = 0;

  function schedule() {
    if (!active) return;
    timer = setTimeout(tick, 66);
  }

  function normalize(hand) {
    const bb = hand.boundingBox || {};
    const bw = neither(bb.width, 0);
    const bh = neither(bb.height, 0);
    const vw = videoWidth || 375;
    const vh = videoHeight || 667;
    const span = Math.hypot(bw / vw, bh / vh);
    // 摄像头画面是镜像的，这里翻成“用户视角”，与 Web 版手势方向一致
    const centerX = 1 - (neither(bb.x, 0) + bw / 2) / vw;
    const centerY = (neither(bb.y, 0) + bh / 2) / vh;

    return {
      present: true,
      action: hand.actions || 'unknown',
      state: ACTION_TO_STATE[hand.actions] || 'None',
      score: neither(hand.score, 0),
      span,
      centerX,
      centerY,
      rotAngle: neither(hand.rotAngle, 0),
      seqAction: neither(hand.seqAction, 0),
      keyPoints: hand.keyPoints || [],
      bbox: bb,
    };
  }

  function tick() {
    if (!active) return;
    try {
      const result = detector ? detector.detect(video) : null;
      const hand = result && result.length ? result[0] : null;
      onFrame?.(hand ? normalize(hand) : null);
      errorFrames = 0;
    } catch (err) {
      errorFrames++;
      if (errorFrames === 5) {
        // eslint-disable-next-line no-console
        console.warn('[hand] detect failed', err);
      }
      if (errorFrames > 40) {
        stop();
        onError?.(err);
        return;
      }
      onFrame?.(null);
    }
    schedule();
  }

  async function start() {
    if (active) return;
    if (typeof tt.createHandDetector !== 'function') {
      throw new Error('hand-detector-unsupported');
    }
    onStatus?.('正在开启摄像头', 'idle');
    camera = tt.createCamera();
    video = await camera.start('front', true, { gesture: true });
    videoWidth = video?.videoWidth || 0;
    videoHeight = video?.videoHeight || 0;
    detector = tt.createHandDetector();
    active = true;
    onStatus?.('把手举到镜头前', 'ok');
    tick();
  }

  function stop() {
    active = false;
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
    try {
      camera?.stop?.();
      camera?.destroy?.();
    } catch (e) {
      /* ignore */
    }
    camera = null;
    detector = null;
    video = null;
    errorFrames = 0;
  }

  return {
    start,
    stop,
    get active() {
      return active;
    },
  };
}
