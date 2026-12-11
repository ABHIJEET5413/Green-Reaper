import type { InputState } from '../engine/InputManager';

export type QualityTier = 'ultra' | 'high' | 'medium' | 'low';

export interface VerticalSliceHudState {
  hp: number;
  maxHp: number;
  souls: number;
  coins: number;
  hidden: boolean;
  dashCharges: number;
  maxDashCharges: number;
  dashRechargeFraction: number;
  input: InputState;
  fps: number;
  drawCalls: number;
  triangles: number;
  quality: QualityTier;
  reaperX: number;
  reaperZ: number;
  witchX: number;
  witchZ: number;
}

export interface VerticalSliceUICallbacks {
  onDash: (dx: number, dy: number) => void;
  onQualityChange: (q: QualityTier) => void;
  onToggleDebug: () => void;
  onCameraPreset?: (preset: 'gameplay' | 'reaper_closeup' | 'witch_closeup') => void;
}

/**
 * M1 Real-3D Visual Vertical Slice HUD:
 * - ALWAYS-VISIBLE bottom-left virtual joystick (crisp bone-white & emerald base ring + thumb knob!)
 * - Bottom-right large SLASH button with radial cooldown sweep & 2 charge pips
 * - Premium dark-slate & bone-white HUD respecting notches & safe areas
 * - Settings modal (Quality Tier Ultra/High/Med/Low, Joystick Size/Opacity, Debug Overlay toggle)
 */
export class VerticalSliceUI {
  private root: HTMLDivElement;
  private loadingEl: HTMLDivElement;
  private loadBarFill: HTMLDivElement;
  private loadSub: HTMLDivElement;

  private hpText!: HTMLSpanElement;
  private hpFill!: HTMLDivElement;
  private hideBadge!: HTMLDivElement;
  private soulsText!: HTMLSpanElement;
  private coinsText!: HTMLSpanElement;
  private debugBar!: HTMLDivElement;
  private miniCanvas!: HTMLCanvasElement;
  private miniCtx!: CanvasRenderingContext2D;

  // Always-Visible Bottom-Left Virtual Joystick!
  private joyRing!: HTMLDivElement;
  private joyKnob!: HTMLDivElement;
  private joyOpacity = 0.78;
  private joyRadiusPx = 62;

  // Bottom-Right SLASH button
  private dashBtn!: HTMLButtonElement;
  private dashArc!: SVGCircleElement;
  private dashPips!: HTMLDivElement;

  // Quick Settings Modal
  private settingsBackdrop!: HTMLDivElement;
  private showDebug = true;

  constructor(private host: HTMLElement, private cb: VerticalSliceUICallbacks) {
    this.host.innerHTML = '';
    this.root = document.createElement('div');
    this.root.className = 'vs-root';
    this.host.appendChild(this.root);

    this.injectStyles();

    // Loading overlay
    this.loadingEl = document.createElement('div');
    this.loadingEl.className = 'vs-loading';
    this.loadingEl.innerHTML = `
      <div class="vs-load-title">GREEN REAPER</div>
      <div class="vs-load-sub">LOADING REAL-3D PBR GRAVEYARD &amp; RIGGED MODELS...</div>
      <div class="vs-load-bar"><div class="vs-load-fill"></div></div>
    `;
    this.loadBarFill = this.loadingEl.querySelector('.vs-load-fill') as HTMLDivElement;
    this.loadSub = this.loadingEl.querySelector('.vs-load-sub') as HTMLDivElement;
    this.root.appendChild(this.loadingEl);

    this.buildHud();
    this.buildSettingsModal();
  }

  private injectStyles(): void {
    if (document.getElementById('vs-m1-styles')) return;
    const style = document.createElement('style');
    style.id = 'vs-m1-styles';
    style.textContent = `
      .vs-root {
        position: fixed; inset: 0; pointer-events: none;
        font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
        color: #eef4f0; user-select: none; -webkit-user-select: none;
        z-index: 10;
      }
      .vs-loading {
        position: fixed; inset: 0; background: radial-gradient(circle at 50% 42%, #0e2030 0%, #050b12 85%);
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        gap: 14px; z-index: 100; pointer-events: auto; transition: opacity 0.45s ease;
      }
      .vs-loading.hidden { opacity: 0; pointer-events: none; }
      .vs-load-title {
        font-family: Georgia, serif; font-size: clamp(28px, 5vw, 48px);
        letter-spacing: 0.16em; color: #26f08a; text-shadow: 0 0 28px rgba(38,240,138,0.45);
      }
      .vs-load-sub { font-size: 12px; letter-spacing: 0.18em; color: #9eb7c7; text-transform: uppercase; }
      .vs-load-bar {
        width: min(300px, 70vw); height: 6px; border-radius: 99px;
        background: rgba(255,255,255,0.08); overflow: hidden; border: 1px solid rgba(38,240,138,0.3);
      }
      .vs-load-fill {
        width: 0%; height: 100%; background: linear-gradient(90deg, #169c5b, #26f08a);
        transition: width 0.12s linear;
      }

      /* Top-Left HP & Stealth */
      .vs-top-left {
        position: absolute; top: max(12px, env(safe-area-inset-top)); left: max(14px, env(safe-area-inset-left));
        display: flex; flex-direction: column; gap: 7px;
      }
      .vs-hp-card {
        width: clamp(168px, 24vw, 232px); padding: 8px 11px; border-radius: 12px;
        background: rgba(7, 14, 21, 0.78); backdrop-filter: blur(8px);
        border: 1px solid rgba(38, 240, 138, 0.38); box-shadow: 0 6px 22px rgba(0,0,0,0.45);
      }
      .vs-hp-row { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 5px; }
      .vs-hp-label { font-size: 10px; letter-spacing: 0.14em; color: #96b0be; font-weight: 700; }
      .vs-hp-val { font-size: 12px; font-weight: 700; color: #eef4f0; font-variant-numeric: tabular-nums; }
      .vs-hp-track { height: 9px; border-radius: 99px; background: rgba(255,255,255,0.08); overflow: hidden; }
      .vs-hp-fill {
        height: 100%; width: 100%; border-radius: 99px;
        background: linear-gradient(90deg, #169e5c, #26f08a);
        box-shadow: 0 0 12px rgba(38, 240, 138, 0.55); transition: width 0.14s ease;
      }
      .vs-hide-pill {
        display: inline-flex; align-items: center; gap: 6px; width: fit-content;
        padding: 4px 10px; border-radius: 99px; font-size: 11px; font-weight: 700; letter-spacing: 0.12em;
        background: rgba(10, 34, 24, 0.86); border: 1px solid #26f08a; color: #9effcc;
        opacity: 0; transform: translateY(-4px); transition: all 0.2s ease;
      }
      .vs-hide-pill.active { opacity: 1; transform: translateY(0); }

      /* Top-Right Resources, Settings & Compact Radar */
      .vs-top-right {
        position: absolute; top: max(12px, env(safe-area-inset-top)); right: max(14px, env(safe-area-inset-right));
        display: flex; flex-direction: column; align-items: flex-end; gap: 8px;
      }
      .vs-pill-row { display: flex; align-items: center; gap: 7px; }
      .vs-pill {
        display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px; border-radius: 99px;
        background: rgba(7, 14, 21, 0.80); border: 1px solid rgba(230, 240, 236, 0.18);
        font-size: 12px; font-weight: 700; color: #eef4f0; backdrop-filter: blur(8px);
      }
      .vs-dot-soul { width: 10px; height: 10px; border-radius: 50%; background: radial-gradient(#fff, #5ef9b0); box-shadow: 0 0 8px #39ff88; }
      .vs-dot-coin { width: 10px; height: 10px; border-radius: 50%; background: radial-gradient(#fff3a8, #f2a91a); box-shadow: 0 0 7px #f2a91a; }
      .vs-icon-btn {
        pointer-events: auto; width: 34px; height: 34px; border-radius: 10px; cursor: pointer;
        background: rgba(7, 14, 21, 0.82); border: 1px solid rgba(38, 240, 138, 0.35);
        color: #eef4f0; font-size: 15px; display: grid; place-items: center;
      }
      .vs-icon-btn:active { transform: scale(0.94); }
      .vs-minimap-wrap {
        width: 96px; height: 68px; border-radius: 10px; overflow: hidden;
        background: rgba(6, 12, 18, 0.84); border: 1px solid rgba(38, 240, 138, 0.34);
        box-shadow: 0 6px 18px rgba(0,0,0,0.45);
      }
      .vs-minimap-wrap canvas { width: 100%; height: 100%; display: block; }

      /* Dev Telemetry Bar (Top-Center, subtle) */
      .vs-debug-bar {
        position: absolute; top: max(12px, env(safe-area-inset-top)); left: 50%; transform: translateX(-50%);
        padding: 4px 12px; border-radius: 99px; font-size: 10px; font-weight: 600;
        letter-spacing: 0.08em; color: #b9d2df; background: rgba(6, 13, 20, 0.72);
        border: 1px solid rgba(156, 203, 255, 0.22); white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      .vs-debug-bar.hidden { display: none; }

      /* ALWAYS-VISIBLE BOTTOM-LEFT VIRTUAL JOYSTICK! */
      .vs-joy-ring {
        position: fixed; pointer-events: none; border-radius: 50%;
        border: 2px solid rgba(230, 242, 238, 0.44);
        background: radial-gradient(circle, rgba(16, 36, 32, 0.34) 0%, rgba(7, 16, 22, 0.56) 100%);
        box-shadow: 0 0 22px rgba(0,0,0,0.45), inset 0 0 18px rgba(38, 240, 138, 0.12);
        transform: translate(-50%, -50%); transition: border-color 0.15s ease, box-shadow 0.15s ease;
      }
      .vs-joy-ring.active {
        border-color: rgba(38, 240, 138, 0.88);
        box-shadow: 0 0 24px rgba(38, 240, 138, 0.28), inset 0 0 18px rgba(38, 240, 138, 0.22);
      }
      .vs-joy-arrows {
        position: absolute; inset: 10px; border-radius: 50%;
        border: 1px dashed rgba(230, 242, 238, 0.18);
      }
      .vs-joy-knob {
        position: fixed; pointer-events: none; width: 46px; height: 46px; border-radius: 50%;
        background: radial-gradient(circle at 35% 32%, #f4faf7 0%, #9ceec4 45%, #1d8a55 100%);
        border: 2px solid rgba(255, 255, 255, 0.78);
        box-shadow: 0 4px 14px rgba(0,0,0,0.55), 0 0 14px rgba(38, 240, 138, 0.42);
        transform: translate(-50%, -50%);
      }

      /* Bottom-Right Large SLASH Action Button */
      .vs-dash-btn {
        pointer-events: auto; position: absolute;
        right: max(22px, env(safe-area-inset-right)); bottom: max(20px, env(safe-area-inset-bottom));
        width: clamp(82px, 14vh, 106px); height: clamp(82px, 14vh, 106px);
        border-radius: 50%; border: none; cursor: pointer; padding: 0;
        background: radial-gradient(circle at 35% 30%, #174435 0%, #091d19 72%, #051114 100%);
        box-shadow: 0 8px 28px rgba(0,0,0,0.6), 0 0 22px rgba(38, 240, 138, 0.26);
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
      }
      .vs-dash-btn:active { transform: scale(0.94); }
      .vs-dash-svg { position: absolute; inset: 0; width: 100%; height: 100%; transform: rotate(-90deg); }
      .vs-dash-label {
        position: relative; z-index: 2; font-family: Georgia, serif; font-size: 13px;
        font-weight: 700; letter-spacing: 0.14em; color: #eef4f0;
        text-shadow: 0 2px 6px rgba(0,0,0,0.7);
      }
      .vs-dash-pips { position: relative; z-index: 2; display: flex; gap: 6px; }
      .vs-pip { width: 8px; height: 8px; border-radius: 50%; background: rgba(255,255,255,0.16); border: 1px solid rgba(38,240,138,0.45); }
      .vs-pip.ready { background: #26f08a; box-shadow: 0 0 8px #26f08a; }

      /* Quick Settings / Quality Modal */
      .vs-modal-bg {
        position: fixed; inset: 0; background: rgba(3, 8, 14, 0.72); backdrop-filter: blur(8px);
        display: none; align-items: center; justify-content: center; z-index: 60; pointer-events: auto;
      }
      .vs-modal-bg.open { display: flex; }
      .vs-modal {
        width: min(390px, 88vw); padding: 20px; border-radius: 16px;
        background: rgba(10, 18, 27, 0.96); border: 1px solid rgba(38, 240, 138, 0.42);
        box-shadow: 0 18px 48px rgba(0,0,0,0.7);
      }
      .vs-modal h3 { margin: 0 0 14px; font-family: Georgia, serif; letter-spacing: 0.12em; color: #26f08a; font-size: 17px; }
      .vs-opt-group { margin-bottom: 14px; }
      .vs-opt-label { font-size: 11px; letter-spacing: 0.12em; color: #9db7c7; margin-bottom: 6px; text-transform: uppercase; }
      .vs-seg-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
      .vs-seg-btn {
        padding: 7px 4px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16);
        background: rgba(255,255,255,0.05); color: #dce8ee; font-size: 11px; font-weight: 700; cursor: pointer;
      }
      .vs-seg-btn.active { background: rgba(38, 240, 138, 0.22); border-color: #26f08a; color: #ffffff; }
      .vs-modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
      .vs-btn-primary {
        padding: 8px 18px; border-radius: 9px; border: 1px solid #26f08a;
        background: linear-gradient(180deg, #1eb86c, #137846); color: #fff; font-weight: 700; cursor: pointer;
      }
    `;
    document.head.appendChild(style);
  }

  private buildHud(): void {
    const tl = document.createElement('div');
    tl.className = 'vs-top-left';
    tl.innerHTML = `
      <div class="vs-hp-card">
        <div class="vs-hp-row">
          <span class="vs-hp-label">GREEN REAPER</span>
          <span class="vs-hp-val">3200 / 3200</span>
        </div>
        <div class="vs-hp-track"><div class="vs-hp-fill"></div></div>
      </div>
      <div class="vs-hide-pill">● HIDDEN IN BUSH</div>
    `;
    this.hpText = tl.querySelector('.vs-hp-val') as HTMLSpanElement;
    this.hpFill = tl.querySelector('.vs-hp-fill') as HTMLDivElement;
    this.hideBadge = tl.querySelector('.vs-hide-pill') as HTMLDivElement;
    this.root.appendChild(tl);

    this.debugBar = document.createElement('div');
    this.debugBar.className = 'vs-debug-bar';
    this.debugBar.textContent = 'M1 REAL-3D SLICE • ULTRA • 60 FPS';
    this.root.appendChild(this.debugBar);

    const tr = document.createElement('div');
    tr.className = 'vs-top-right';
    tr.innerHTML = `
      <div class="vs-pill-row">
        <div class="vs-pill"><span class="vs-dot-soul"></span><span class="vs-souls-v">0 / 10</span></div>
        <div class="vs-pill"><span class="vs-dot-coin"></span><span class="vs-coins-v">0</span></div>
        <button class="vs-icon-btn" data-ui-interactive="true" title="Graphics & Controls Settings">⚙</button>
      </div>
      <div class="vs-minimap-wrap"><canvas width="192" height="136"></canvas></div>
    `;
    this.soulsText = tr.querySelector('.vs-souls-v') as HTMLSpanElement;
    this.coinsText = tr.querySelector('.vs-coins-v') as HTMLSpanElement;
    this.miniCanvas = tr.querySelector('canvas') as HTMLCanvasElement;
    this.miniCtx = this.miniCanvas.getContext('2d')!;
    const gearBtn = tr.querySelector('.vs-icon-btn') as HTMLButtonElement;
    gearBtn.addEventListener('click', () => this.settingsBackdrop.classList.add('open'));
    this.root.appendChild(tr);

    // ALWAYS-VISIBLE Bottom-Left Virtual Joystick!
    this.joyRing = document.createElement('div');
    this.joyRing.className = 'vs-joy-ring';
    this.joyRing.innerHTML = `<div class="vs-joy-arrows"></div>`;
    this.joyKnob = document.createElement('div');
    this.joyKnob.className = 'vs-joy-knob';
    this.root.appendChild(this.joyRing);
    this.root.appendChild(this.joyKnob);

    // Bottom-Right SLASH Button with Swipe-Aim!
    this.dashBtn = document.createElement('button');
    this.dashBtn.className = 'vs-dash-btn';
    this.dashBtn.dataset.uiInteractive = 'true';
    this.dashBtn.innerHTML = `
      <svg class="vs-dash-svg" viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="45" fill="none" stroke="rgba(230,242,238,0.16)" stroke-width="5"></circle>
        <circle class="vs-dash-arc" cx="50" cy="50" r="45" fill="none" stroke="#26f08a" stroke-width="5"
          stroke-dasharray="282.7" stroke-dashoffset="0" stroke-linecap="round"></circle>
      </svg>
      <span class="vs-dash-label">SLASH</span>
      <div class="vs-dash-pips"><span class="vs-pip ready"></span><span class="vs-pip ready"></span></div>
    `;
    this.dashArc = this.dashBtn.querySelector('.vs-dash-arc') as SVGCircleElement;
    this.dashPips = this.dashBtn.querySelector('.vs-dash-pips') as HTMLDivElement;

    let dashPtr: number | null = null;
    let sx = 0;
    let sy = 0;
    this.dashBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      dashPtr = e.pointerId;
      sx = e.clientX;
      sy = e.clientY;
      this.dashBtn.setPointerCapture(e.pointerId);
    });
    this.dashBtn.addEventListener('pointerup', (e) => {
      if (dashPtr !== e.pointerId) return;
      dashPtr = null;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      this.cb.onDash(Math.hypot(dx, dy) > 14 ? dx : 0, Math.hypot(dx, dy) > 14 ? dy : 0);
    });
    this.root.appendChild(this.dashBtn);
  }

  private buildSettingsModal(): void {
    this.settingsBackdrop = document.createElement('div');
    this.settingsBackdrop.className = 'vs-modal-bg';
    this.settingsBackdrop.dataset.uiInteractive = 'true';
    this.settingsBackdrop.innerHTML = `
      <div class="vs-modal" data-ui-interactive="true">
        <h3>M1 VISUAL SLICE SETTINGS</h3>
        <div class="vs-opt-group">
          <div class="vs-opt-label">Graphics Quality Tier</div>
          <div class="vs-seg-row" data-group="quality">
            <button class="vs-seg-btn" data-val="ultra">ULTRA</button>
            <button class="vs-seg-btn active" data-val="high">HIGH</button>
            <button class="vs-seg-btn" data-val="medium">MED</button>
            <button class="vs-seg-btn" data-val="low">LOW</button>
          </div>
        </div>
        <div class="vs-opt-group">
          <div class="vs-opt-label">Joystick Opacity</div>
          <input type="range" min="35" max="100" value="78" style="width:100%" class="vs-joy-op" />
        </div>
        <div class="vs-opt-group">
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;cursor:pointer;">
            <input type="checkbox" checked class="vs-dbg-chk" /> Show Dev Overlay (FPS / Draw Calls / Triangles)
          </label>
        </div>
        <div class="vs-modal-actions">
          <button class="vs-btn-primary">CLOSE</button>
        </div>
      </div>
    `;

    const qBtns = this.settingsBackdrop.querySelectorAll('[data-group="quality"] button');
    qBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = (btn as HTMLElement).dataset.val as QualityTier;
        qBtns.forEach((b) => b.classList.toggle('active', b === btn));
        this.cb.onQualityChange(val);
      });
    });

    const opSlider = this.settingsBackdrop.querySelector('.vs-joy-op') as HTMLInputElement;
    opSlider.addEventListener('input', () => {
      this.joyOpacity = Number(opSlider.value) / 100;
    });

    const dbgChk = this.settingsBackdrop.querySelector('.vs-dbg-chk') as HTMLInputElement;
    dbgChk.addEventListener('change', () => {
      this.showDebug = dbgChk.checked;
      this.debugBar.classList.toggle('hidden', !this.showDebug);
      this.cb.onToggleDebug();
    });

    this.settingsBackdrop.querySelector('.vs-btn-primary')!.addEventListener('click', () => {
      this.settingsBackdrop.classList.remove('open');
    });
    this.root.appendChild(this.settingsBackdrop);
  }

  setLoadProgress(fraction: number, label?: string): void {
    this.loadBarFill.style.width = `${Math.round(Math.min(1, fraction) * 100)}%`;
    if (label) this.loadSub.textContent = label;
  }

  hideLoading(): void {
    this.loadingEl.classList.add('hidden');
  }

  setDebugVisible(visible: boolean): void {
    this.showDebug = visible;
    this.debugBar.classList.toggle('hidden', !visible);
  }

  update(state: VerticalSliceHudState): void {
    this.hpText.textContent = `${Math.round(state.hp)} / ${state.maxHp}`;
    this.hpFill.style.width = `${Math.max(0, Math.min(100, (state.hp / state.maxHp) * 100))}%`;
    this.hideBadge.classList.toggle('active', state.hidden);
    this.soulsText.textContent = `${state.souls} / 10`;
    this.coinsText.textContent = `${state.coins}`;

    // Dash cooldown ring & pips
    const circ = 282.7;
    this.dashArc.style.strokeDashoffset = `${circ * (1 - state.dashRechargeFraction)}`;
    const pips = this.dashPips.children;
    for (let i = 0; i < pips.length; i++) {
      pips[i].classList.toggle('ready', i < state.dashCharges);
    }

    // ALWAYS-VISIBLE Virtual Joystick: anchored cleanly bottom-left at rest, follows thumb when touched!
    const w = window.innerWidth;
    const h = window.innerHeight;
    const r = Math.min(state.input.joystickRadius || this.joyRadiusPx, Math.round(h * 0.145));
    const restX = Math.max(24 + r, w * 0.11);
    const restY = h - Math.max(22 + r, h * 0.19);

    const active = state.input.joystickActive;
    const ox = active ? state.input.joystickOriginX : restX;
    const oy = active ? state.input.joystickOriginY : restY;
    const kx = active ? state.input.joystickKnobX : restX + state.input.moveX * r * 0.72;
    const ky = active ? state.input.joystickKnobY : restY + state.input.moveY * r * 0.72;

    this.joyRing.style.width = `${r * 2}px`;
    this.joyRing.style.height = `${r * 2}px`;
    this.joyRing.style.left = `${ox}px`;
    this.joyRing.style.top = `${oy}px`;
    this.joyRing.style.opacity = `${active ? Math.min(1, this.joyOpacity + 0.2) : this.joyOpacity}`;
    this.joyRing.classList.toggle('active', active);

    this.joyKnob.style.left = `${kx}px`;
    this.joyKnob.style.top = `${ky}px`;
    this.joyKnob.style.opacity = `${active ? 1 : Math.min(1, this.joyOpacity + 0.12)}`;

    if (this.showDebug) {
      this.debugBar.textContent =
        `M1 3D SLICE • ${state.quality.toUpperCase()} • ${state.fps} FPS • ${state.drawCalls} CALLS • ${(state.triangles / 1000).toFixed(1)}K TRIS`;
    }

    this.drawMinimap(state);
  }

  private drawMinimap(state: VerticalSliceHudState): void {
    const ctx = this.miniCtx;
    const cw = this.miniCanvas.width;
    const ch = this.miniCanvas.height;
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = '#07111a';
    ctx.fillRect(0, 0, cw, ch);

    const toX = (wx: number) => ((wx + 14) / 28) * cw;
    const toY = (wz: number) => ((wz + 12) / 24) * ch;

    // Acid pool in yellow-lime
    ctx.fillStyle = '#b4ff1e';
    ctx.beginPath();
    ctx.ellipse(toX(3.6), toY(2.2), 24, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    // Stone bridge
    ctx.fillStyle = '#9aaeb8';
    ctx.fillRect(toX(2.4), toY(1.6), 16, 10);

    // Crypt
    ctx.fillStyle = '#5c758a';
    ctx.fillRect(toX(-1.8), toY(-7.8), 24, 20);

    // Witch (violet dot)
    ctx.fillStyle = '#c05cff';
    ctx.beginPath();
    ctx.arc(toX(state.witchX), toY(state.witchZ), 5, 0, Math.PI * 2);
    ctx.fill();

    // Reaper (crisp bone-white & emerald dot)
    ctx.fillStyle = '#26f08a';
    ctx.beginPath();
    ctx.arc(toX(state.reaperX), toY(state.reaperZ), 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}
