import type { InputController } from '../game/input';

/**
 * Responsive touch controls (virtual joystick + Interact/Phone quick actions)
 * rendered on touch devices or narrow mobile viewports.
 */
export class TouchControls {
  readonly element: HTMLElement;
  private readonly input: InputController;
  private readonly knob: HTMLElement;
  private readonly base: HTMLElement;
  private touchId: number | null = null;
  private originX = 0;
  private originY = 0;
  private readonly maxRadius = 42;

  constructor(input: InputController, onPhone: () => void, onInteract: () => void) {
    this.input = input;
    this.element = document.createElement('div');
    this.element.className = 'touch-controls';
    this.element.innerHTML = `
      <div class="joy-base" id="joy-base" aria-label="Move joystick">
        <div class="joy-knob" id="joy-knob"></div>
      </div>
      <div class="touch-actions">
        <button class="touch-btn interact" id="touch-interact" type="button">Interact</button>
        <button class="touch-btn phone" id="touch-phone" type="button">Phone</button>
      </div>
    `;
    this.base = this.element.querySelector('#joy-base')!;
    this.knob = this.element.querySelector('#joy-knob')!;

    this.element.querySelector('#touch-phone')!.addEventListener('click', (e) => {
      e.stopPropagation();
      onPhone();
    });
    this.element.querySelector('#touch-interact')!.addEventListener('click', (e) => {
      e.stopPropagation();
      onInteract();
    });

    this.bindJoystick();
  }

  private bindJoystick(): void {
    this.base.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.input.onFirstGesture?.();
      this.touchId = e.pointerId;
      const rect = this.base.getBoundingClientRect();
      this.originX = rect.left + rect.width * 0.5;
      this.originY = rect.top + rect.height * 0.5;
      this.base.setPointerCapture(e.pointerId);
      this.updateKnob(e.clientX, e.clientY);
    });

    this.base.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.touchId) return;
      this.updateKnob(e.clientX, e.clientY);
    });

    const release = (e: PointerEvent) => {
      if (e.pointerId !== this.touchId) return;
      this.touchId = null;
      this.input.touchMove.x = 0;
      this.input.touchMove.y = 0;
      this.knob.style.transform = 'translate(0px, 0px)';
    };

    this.base.addEventListener('pointerup', release);
    this.base.addEventListener('pointercancel', release);
  }

  private updateKnob(clientX: number, clientY: number): void {
    let dx = clientX - this.originX;
    let dy = clientY - this.originY;
    const dist = Math.hypot(dx, dy);
    if (dist > this.maxRadius) {
      dx = (dx / dist) * this.maxRadius;
      dy = (dy / dist) * this.maxRadius;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    this.input.touchMove.x = dx / this.maxRadius;
    this.input.touchMove.y = -dy / this.maxRadius;
  }
}
