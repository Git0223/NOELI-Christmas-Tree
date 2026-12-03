/*
 * 触屏操作：单指旋转、双指缩放、单击看祝福语、长按聚散。
 * 手势识别不可用（开发者工具 / 拒绝摄像头）时的兜底方案。
 */

export function createTouchControls({ onDrag, onPinch, onTap, onLongPress } = {}) {
  const pointers = new Map();
  let dragMoved = 0;
  let pinchPrev = 0;
  let longPressTimer = 0;
  let longPressed = false;
  let primaryX = 0;
  let primaryY = 0;

  function touchId(t) {
    return t.identifier !== undefined ? t.identifier : t.id;
  }

  function pointX(t) {
    return t.clientX !== undefined ? t.clientX : t.pageX;
  }

  function pointY(t) {
    return t.clientY !== undefined ? t.clientY : t.pageY;
  }

  function distance() {
    const pts = [...pointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  function cancelLongPress() {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = 0;
    }
  }

  function handleStart(e) {
    const list = e.changedTouches || e.touches || [];
    for (const t of list) {
      pointers.set(touchId(t), { x: pointX(t), y: pointY(t) });
    }
    if (pointers.size === 1) {
      const only = [...pointers.values()][0];
      primaryX = only.x;
      primaryY = only.y;
      dragMoved = 0;
      longPressed = false;
      cancelLongPress();
      longPressTimer = setTimeout(() => {
        longPressed = true;
        onLongPress?.();
      }, 560);
    } else {
      cancelLongPress();
      pinchPrev = distance();
    }
  }

  function handleMove(e) {
    const list = e.touches || e.changedTouches || [];
    const prevPrimary = { x: primaryX, y: primaryY };

    for (const t of list) {
      const id = touchId(t);
      if (!pointers.has(id)) pointers.set(id, { x: pointX(t), y: pointY(t) });
      else {
        pointers.set(id, { x: pointX(t), y: pointY(t) });
      }
    }

    if (pointers.size === 1) {
      const only = [...pointers.values()][0];
      const dx = only.x - prevPrimary.x;
      const dy = only.y - prevPrimary.y;
      primaryX = only.x;
      primaryY = only.y;
      dragMoved += Math.abs(dx) + Math.abs(dy);
      if (dragMoved > 10) cancelLongPress();
      if (dx || dy) onDrag?.(dx, dy);
    } else if (pointers.size >= 2) {
      cancelLongPress();
      const d = distance();
      if (pinchPrev > 0 && d > 0) onPinch?.(d / pinchPrev);
      pinchPrev = d;
      dragMoved += 20;
    }
  }

  function handleEnd(e) {
    const list = e.changedTouches || e.touches || [];
    const wasSingle = pointers.size === 1;
    for (const t of list) pointers.delete(touchId(t));

    if (pointers.size < 2) pinchPrev = 0;
    cancelLongPress();

    // 双指抬起一指后，用剩下那只手指重建拖拽基准，避免视角跳变
    if (pointers.size === 1) {
      const only = [...pointers.values()][0];
      primaryX = only.x;
      primaryY = only.y;
    }

    if (wasSingle && pointers.size === 0 && dragMoved < 10 && !longPressed) {
      onTap?.();
    }
    if (pointers.size === 0) {
      dragMoved = 0;
      longPressed = false;
    }
  }

  tt.onTouchStart(handleStart);
  tt.onTouchMove(handleMove);
  tt.onTouchEnd(handleEnd);
  tt.onTouchCancel?.(handleEnd);

  return {
    destroy() {
      cancelLongPress();
      pointers.clear();
      tt.offTouchStart?.(handleStart);
      tt.offTouchMove?.(handleMove);
      tt.offTouchEnd?.(handleEnd);
    },
  };
}
