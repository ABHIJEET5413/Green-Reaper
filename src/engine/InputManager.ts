import type { JoystickSize } from '../types/balance';

export interface InputState {
  moveX: number;
  moveY: number;
  dashRequested: boolean;
  dashAimX: number;
  dashAimY: number;
  hasExplicitAim: boolean;
  joystickActive: boolean;
  joystickOriginX: number;
  joystickOriginY: number;
  joystickKnobX: number;
  joystickKnobY: number;
  joystickRadius: number;
}

const JOYSTICK_RADII: Record<JoystickSize, number> = {
  small: 54,
  medium: 70,
  large: 88,
};

export class InputManager {
  private keys = new Set<string>();
  private enabled = false;
  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyCurX = 0;
  private joyCurY = 0;
  private joyRadius = JOYSTICK_RADII.medium;

  private dashQueued = false;
  private dashAimX = 0;
  private dashAimY = 0;
  private hasExplicitAim = false;

  private onPauseCallback: (() => void) | null = null;
  private onToggleMapCallback: (() => void) | null = null;
  private mouseScreenX = 0;
  private mouseScreenY = 0;
  private mouseActive = false;

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundMouseMove: (e: MouseEvent) => void;

  constructor(private host: HTMLElement) {
    this.boundKeyDown = (e) => this.handleKeyDown(e);
    this.boundKeyUp = (e) => this.handleKeyUp(e);
    this.boundPointerDown = (e) => this.handlePointerDown(e);
    this.boundPointerMove = (e) => this.handlePointerMove(e);
    this.boundPointerUp = (e) => this.handlePointerUp(e);
    this.boundMouseMove = (e) => {
      this.mouseScreenX = e.clientX;
      this.mouseScreenY = e.clientY;
      this.mouseActive = true;
    };

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    this.host.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('pointercancel', this.boundPointerUp);
    window.addEventListener('mousemove', this.boundMouseMove);
  }

  setCallbacks(onPause: () => void, onToggleMap: () => void): void {
    this.onPauseCallback = onPause;
    this.onToggleMapCallback = onToggleMap;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.joyPointerId = null;
      this.dashQueued = false;
    }
  }

  setJoystickSize(size: JoystickSize): void {
    this.joyRadius = JOYSTICK_RADII[size] ?? JOYSTICK_RADII.medium;
  }

  triggerDashFromButton(aimDx = 0, aimDy = 0): void {
    if (!this.enabled) return;
    this.dashQueued = true;
    const len = Math.hypot(aimDx, aimDy);
    if (len > 0.15) {
      this.dashAimX = aimDx / len;
      this.dashAimY = aimDy / len;
      this.hasExplicitAim = true;
    } else {
      this.hasExplicitAim = false;
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.code === 'Escape') {
      this.onPauseCallback?.();
      return;
    }
    if (e.code === 'KeyM' && this.enabled) {
      this.onToggleMapCallback?.();
      return;
    }
    this.keys.add(e.code);
    if (this.enabled && (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'KeyJ' || e.code === 'KeyK')) {
      e.preventDefault();
      this.dashQueued = true;
      this.hasExplicitAim = false;
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private handlePointerDown(e: PointerEvent): void {
    if (!this.enabled) return;
    // Ignore taps on UI buttons
    const target = e.target as HTMLElement | null;
    if (target && target.closest('[data-ui-interactive="true"]')) return;

    const rect = this.host.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const relY = e.clientY - rect.top;

    // Left half of screen spawns floating virtual joystick where thumb lands
    if (e.pointerType !== 'mouse' || relX < rect.width * 0.55) {
      if (relX < rect.width * 0.55 && this.joyPointerId === null) {
        this.joyPointerId = e.pointerId;
        this.joyOriginX = relX;
        this.joyOriginY = relY;
        this.joyCurX = relX;
        this.joyCurY = relY;
        return;
      }
    }

    // Desktop left-click on right side or anywhere triggers Dash-Slash toward pointer
    if (e.pointerType === 'mouse' && e.button === 0) {
      this.dashQueued = true;
      this.mouseScreenX = e.clientX;
      this.mouseScreenY = e.clientY;
      this.mouseActive = true;
      this.hasExplicitAim = false;
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.joyPointerId === e.pointerId) {
      const rect = this.host.getBoundingClientRect();
      this.joyCurX = e.clientX - rect.left;
      this.joyCurY = e.clientY - rect.top;
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (this.joyPointerId === e.pointerId) {
      this.joyPointerId = null;
    }
  }

  getMouseScreenPos(): { x: number; y: number; active: boolean } {
    return { x: this.mouseScreenX, y: this.mouseScreenY, active: this.mouseActive };
  }

  poll(): InputState {
    let moveX = 0;
    let moveY = 0;

    if (this.enabled) {
      // Keyboard
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveY -= 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveY += 1;

      const kLen = Math.hypot(moveX, moveY);
      if (kLen > 1) {
        moveX /= kLen;
        moveY /= kLen;
      }

      // Floating virtual joystick overrides keyboard if touched
      if (this.joyPointerId !== null) {
        const dx = this.joyCurX - this.joyOriginX;
        const dy = this.joyCurY - this.joyOriginY;
        const dist = Math.hypot(dx, dy);
        if (dist > 6) {
          const clamped = Math.min(dist, this.joyRadius);
          const norm = clamped / this.joyRadius;
          moveX = (dx / dist) * norm;
          moveY = (dy / dist) * norm;
        }
      }
    }

    const dashRequested = this.dashQueued;
    this.dashQueued = false;

    const dx = this.joyCurX - this.joyOriginX;
    const dy = this.joyCurY - this.joyOriginY;
    const d = Math.hypot(dx, dy);
    const scale = d > this.joyRadius ? this.joyRadius / d : 1;

    return {
      moveX,
      moveY,
      dashRequested,
      dashAimX: this.dashAimX,
      dashAimY: this.dashAimY,
      hasExplicitAim: this.hasExplicitAim,
      joystickActive: this.joyPointerId !== null,
      joystickOriginX: this.joyOriginX,
      joystickOriginY: this.joyOriginY,
      joystickKnobX: this.joyOriginX + dx * scale,
      joystickKnobY: this.joyOriginY + dy * scale,
      joystickRadius: this.joyRadius,
    };
  }

  destroy(): void {
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    this.host.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('pointercancel', this.boundPointerUp);
    window.removeEventListener('mousemove', this.boundMouseMove);
  }
}
