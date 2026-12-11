declare global {
  interface Window {
    AndroidBridge?: {
      vibrate: (durationMs: number, amplitude: number) => void;
      isAndroidNative: () => boolean;
    };
  }
}

export class Haptics {
  private enabled = true;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  pulse(durationMs: number, amplitude = 180): void {
    if (!this.enabled) return;
    try {
      if (window.AndroidBridge?.vibrate) {
        window.AndroidBridge.vibrate(durationMs, amplitude);
      } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(durationMs);
      }
    } catch {
      // Non-critical
    }
  }

  hitLight(): void {
    this.pulse(18, 130);
  }

  hitHeavy(): void {
    this.pulse(36, 220);
  }

  playerHurt(): void {
    this.pulse(55, 240);
  }

  playerDeath(): void {
    this.pulse(180, 255);
  }

  soulCollect(): void {
    this.pulse(22, 140);
  }

  uiTap(): void {
    this.pulse(10, 90);
  }
}
