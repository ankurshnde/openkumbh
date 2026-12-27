export interface MoveInput {
  x: number; // -1 left .. +1 right
  y: number; // -1 backward .. +1 forward
  sprint: boolean;
}

/**
 * Unified desktop (WASD/Arrows + mouse drag/wheel + hotkeys)
 * and mobile touch input state.
 */
export class InputController {
  private keys = new Set<string>();
  touchMove: MoveInput = { x: 0, y: 0, sprint: false };
  lookDeltaX = 0;
  lookDeltaY = 0;
  zoomDelta = 0;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private lookTouchId: number | null = null;

  onInteract?: () => void;
  onTogglePhone?: () => void;
  onCycleScenario?: () => void;
  onFirstGesture?: () => void;

  private readonly canvas: HTMLCanvasElement;
  private pausedForUI = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.bind();
  }

  setPausedForUI(paused: boolean): void {
    this.pausedForUI = paused;
    if (paused) {
      this.keys.clear();
      this.touchMove.x = 0;
      this.touchMove.y = 0;
    }
  }

  getMove(): MoveInput {
    if (this.pausedForUI) return { x: 0, y: 0, sprint: false };
    let x = this.touchMove.x;
    let y = this.touchMove.y;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;
    const mag = Math.hypot(x, y);
    if (mag > 1) {
      x /= mag;
      y /= mag;
    }
    return {
      x,
      y,
      sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchMove.sprint,
    };
  }

  consumeLook(): { dx: number; dy: number; zoom: number } {
    const out = { dx: this.lookDeltaX, dy: this.lookDeltaY, zoom: this.zoomDelta };
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.zoomDelta = 0;
    return out;
  }

  private bind(): void {
    const onKeyDown = (e: KeyboardEvent) => {
      this.onFirstGesture?.();
      const target = e.target as HTMLElement | null;
      const inTextInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (e.code === 'KeyP' && !inTextInput) {
        e.preventDefault();
        this.onTogglePhone?.();
        return;
      }
      if (inTextInput) return;

      if (e.code === 'KeyE') {
        e.preventDefault();
        this.onInteract?.();
        return;
      }
      if (e.code === 'Tab') {
        e.preventDefault();
        this.onCycleScenario?.();
        return;
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };

    const onBlur = () => {
      this.keys.clear();
      this.dragging = false;
    };

    const onPointerDown = (e: PointerEvent) => {
      this.onFirstGesture?.();
      if (e.pointerType === 'touch') {
        // Right half drag controls camera look; left half is handled by virtual joystick
        if (this.lookTouchId === null && e.clientX > window.innerWidth * 0.42) {
          this.lookTouchId = e.pointerId;
          this.lastX = e.clientX;
          this.lastY = e.clientY;
        }
        return;
      }
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        if (e.pointerId !== this.lookTouchId) return;
      } else if (!this.dragging) {
        return;
      }
      this.lookDeltaX += e.clientX - this.lastX;
      this.lookDeltaY += e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        if (e.pointerId === this.lookTouchId) this.lookTouchId = null;
      } else {
        this.dragging = false;
      }
    };

    const onWheel = (e: WheelEvent) => {
      this.zoomDelta += e.deltaY * 0.01;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    this.canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    this.canvas.addEventListener('wheel', onWheel, { passive: true });
  }
}
