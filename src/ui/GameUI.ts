import { BALANCE } from '../engine/balance';
import type { InputState } from '../engine/InputManager';
import type { GameSettings, JoystickSize, QualityLevel, SaveData } from '../types/balance';
import { TileType, type GeneratedMap } from '../world/MapGenerator';

export interface CinematicUIState {
  active: boolean;
  mode: 'none' | 'intro' | 'victory';
  letterboxProgress: number;
  blackFadeAlpha: number;
  titleFlashAlpha: number;
  canSkip: boolean;
}

export interface HunterIndicator {
  screenX: number;
  screenY: number;
  color: string;
  isBoss: boolean;
}

export interface HudSnapshot {
  hp: number;
  maxHp: number;
  isRegenerating: boolean;
  souls: number;
  soulsRequired: number;
  coins: number;
  hidden: boolean;
  seed: number;
  showSeed: boolean;
  dashCharges: number;
  maxDashCharges: number;
  dashRechargeFraction: number;
  bossAwakened: boolean;
  bossAlive: boolean;
  bossHp: number;
  bossMaxHp: number;
  hunters: HunterIndicator[];
  input: InputState;
}

export interface MatchResultsData {
  won: boolean;
  soulsCollected: number;
  soulsRequired: number;
  coinsEarned: number;
  totalCoins: number;
  elapsedSec: number;
  witchesDefeated: number;
  wardenDefeated: boolean;
}

export interface UICallbacks {
  onPlay: () => void;
  onRetry: () => void;
  onResume: () => void;
  onQuitToMenu: () => void;
  onPauseClick: () => void;
  onSkipIntro: () => void;
  onDashTrigger: (aimDx: number, aimDy: number) => void;
  onSettingsChanged: (patch: Partial<GameSettings>) => void;
  onUiClick: () => void;
}

interface ActivePopup {
  el: HTMLDivElement;
  wx: number;
  wy: number;
  age: number;
  life: number;
}

export class GameUI {
  private loadingEl!: HTMLDivElement;
  private loadingFillEl!: HTMLDivElement;

  private menuEl!: HTMLDivElement;
  private menuCoinsEl!: HTMLSpanElement;
  private menuStatsEl!: HTMLDivElement;

  private shopEl!: HTMLDivElement;
  private shopCoinsEl!: HTMLSpanElement;

  private settingsEl!: HTMLDivElement;
  private pauseEl!: HTMLDivElement;
  private resultsEl!: HTMLDivElement;

  private hudEl!: HTMLDivElement;
  private hpTextEl!: HTMLSpanElement;
  private hpRegenEl!: HTMLSpanElement;
  private hpFillEl!: HTMLDivElement;
  private seedEl!: HTMLDivElement;
  private hideBadgeEl!: HTMLDivElement;
  private bossBarEl!: HTMLDivElement;
  private bossHpTextEl!: HTMLSpanElement;
  private bossFillEl!: HTMLDivElement;
  private soulsTextEl!: HTMLSpanElement;
  private hudCoinsTextEl!: HTMLSpanElement;
  private dashBtnEl!: HTMLButtonElement;
  private dashArcEl!: SVGCircleElement;
  private dashPipsEl!: HTMLDivElement;
  private joyBaseEl!: HTMLDivElement;
  private joyKnobEl!: HTMLDivElement;
  private arrowsLayerEl!: HTMLDivElement;
  private popupsLayerEl!: HTMLDivElement;
  private minimapWrapEl!: HTMLDivElement;
  private minimapCanvas!: HTMLCanvasElement;
  private minimapCtx!: CanvasRenderingContext2D;

  private lbTopEl!: HTMLDivElement;
  private lbBottomEl!: HTMLDivElement;
  private blackFadeEl!: HTMLDivElement;
  private cinTitleEl!: HTMLDivElement;
  private skipBtnEl!: HTMLButtonElement;
  private toastEl!: HTMLDivElement;
  private toastTimeout: number | null = null;

  private dashPointerId: number | null = null;
  private dashStartX = 0;
  private dashStartY = 0;
  private popups: ActivePopup[] = [];
  private settingsContext: 'menu' | 'pause' = 'menu';

  // Minimap exploration grid
  private explored: Uint8Array | null = null;
  private mapW = 0;
  private mapH = 0;

  constructor(private root: HTMLElement, private callbacks: UICallbacks) {
    this.buildDom();
  }

  private buildDom(): void {
    this.root.innerHTML = `
      <!-- LOADING -->
      <div class="gr-screen gr-loading active" id="gr-loading">
        <div class="gr-title" style="font-size:38px;"><span>GREEN</span> REAPER</div>
        <div class="gr-loading-bar"><div class="gr-loading-fill" id="gr-loading-fill"></div></div>
        <div class="gr-eyebrow" style="font-size:11px;">AWAKENING GRAVEYARD...</div>
      </div>

      <!-- MAIN MENU -->
      <div class="gr-screen gr-menu" id="gr-menu">
        <div class="gr-menu-bg" style="background-image: url('./assets/menu_graveyard_bg.jpg');"></div>
        <div class="gr-menu-vignette"></div>
        <img class="gr-menu-portrait" src="./assets/menu_reaper_portrait.png" alt="The Green Reaper" />
        <div class="gr-menu-top-bar">
          <div class="gr-pill"><span class="gr-coin-dot"></span><span id="gr-menu-coins">0</span></div>
        </div>
        <div class="gr-menu-left">
          <div class="gr-title-wrap">
            <div class="gr-eyebrow">OFFLINE DARK ACTION</div>
            <h1 class="gr-title"><span>GREEN</span><br/>REAPER</h1>
            <p class="gr-subtitle">Harvest 10 Smoke Souls across the acid graveyard. Outmaneuver roaming witches and survive the Faceless Warden.</p>
          </div>
          <div class="gr-menu-buttons">
            <button class="gr-btn gr-btn-primary" id="btn-play" data-ui-interactive="true">PLAY</button>
            <button class="gr-btn" id="btn-shop" data-ui-interactive="true">SHOP</button>
            <button class="gr-btn" id="btn-settings" data-ui-interactive="true">SETTINGS</button>
          </div>
          <div class="gr-menu-footer" id="gr-menu-stats">100% OFFLINE • WASD / TOUCH JOYSTICK • SPACE / DASH BUTTON</div>
        </div>
      </div>

      <!-- SHOP PLACEHOLDER -->
      <div class="gr-screen gr-modal-backdrop" id="gr-shop">
        <div class="gr-card" data-ui-interactive="true">
          <div class="gr-card-header">
            <div class="gr-card-title">CRYPT SHOP</div>
            <div class="gr-pill"><span class="gr-coin-dot"></span><span id="gr-shop-coins">0</span></div>
          </div>
          <p class="gr-subtitle" style="max-width:none;">Your cursed coins are saved locally on this device. Relic upgrades and Reaper cloaks are arriving in an upcoming update — <strong style="color:#ffc93c;">COMING SOON</strong>.</p>
          <div class="gr-shop-grid">
            <div class="gr-shop-item">
              <div class="gr-shop-tag">COMING SOON • SKIN</div>
              <div class="gr-shop-name">Chainbound Wraith</div>
              <div class="gr-shop-desc">Heavy spectral iron chains with pale turquoise flame trails.</div>
            </div>
            <div class="gr-shop-item">
              <div class="gr-shop-tag">COMING SOON • SKIN</div>
              <div class="gr-shop-name">Blight Monarch</div>
              <div class="gr-shop-desc">Tattered sovereign shroud dripping radioactive jade embers.</div>
            </div>
            <div class="gr-shop-item">
              <div class="gr-shop-tag">COMING SOON • RELIC</div>
              <div class="gr-shop-name">Soul Lantern</div>
              <div class="gr-shop-desc">Extends magnetic Smoke Soul harvest radius across acid banks.</div>
            </div>
          </div>
          <div class="gr-row-actions">
            <button class="gr-btn" id="btn-shop-close" data-ui-interactive="true">BACK</button>
          </div>
        </div>
      </div>

      <!-- SETTINGS MODAL -->
      <div class="gr-screen gr-modal-backdrop" id="gr-settings">
        <div class="gr-card" data-ui-interactive="true">
          <div class="gr-card-header">
            <div class="gr-card-title">SETTINGS</div>
          </div>
          <div class="gr-setting-row">
            <span class="gr-setting-label">Music & Ambience</span>
            <input class="gr-slider" type="range" min="0" max="100" id="set-music" />
          </div>
          <div class="gr-setting-row">
            <span class="gr-setting-label">Sound Effects</span>
            <input class="gr-slider" type="range" min="0" max="100" id="set-sfx" />
          </div>
          <div class="gr-setting-row">
            <span class="gr-setting-label">Haptic Feedback</span>
            <div class="gr-seg-group" id="set-haptics">
              <button class="gr-seg-btn" data-val="true">ON</button>
              <button class="gr-seg-btn" data-val="false">OFF</button>
            </div>
          </div>
          <div class="gr-setting-row">
            <span class="gr-setting-label">Graphics Quality</span>
            <div class="gr-seg-group" id="set-quality">
              <button class="gr-seg-btn" data-val="low">LOW</button>
              <button class="gr-seg-btn" data-val="medium">MED</button>
              <button class="gr-seg-btn" data-val="high">HIGH</button>
            </div>
          </div>
          <div class="gr-setting-row">
            <span class="gr-setting-label">FPS Cap</span>
            <div class="gr-seg-group" id="set-fps">
              <button class="gr-seg-btn" data-val="30">30</button>
              <button class="gr-seg-btn" data-val="60">60</button>
            </div>
          </div>
          <div class="gr-setting-row">
            <span class="gr-setting-label">Joystick Size</span>
            <div class="gr-seg-group" id="set-joy">
              <button class="gr-seg-btn" data-val="small">S</button>
              <button class="gr-seg-btn" data-val="medium">M</button>
              <button class="gr-seg-btn" data-val="large">L</button>
            </div>
          </div>
          <div class="gr-setting-row">
            <span class="gr-setting-label">Minimap</span>
            <div class="gr-seg-group" id="set-minimap">
              <button class="gr-seg-btn" data-val="true">ON</button>
              <button class="gr-seg-btn" data-val="false">OFF</button>
            </div>
          </div>
          <div class="gr-row-actions">
            <button class="gr-btn gr-btn-primary" id="btn-settings-close" style="font-size:15px;padding:11px 26px;">DONE</button>
          </div>
        </div>
      </div>

      <!-- PAUSE OVERLAY -->
      <div class="gr-screen gr-modal-backdrop" id="gr-pause">
        <div class="gr-card" style="max-width:410px;" data-ui-interactive="true">
          <div class="gr-card-header">
            <div class="gr-card-title">PAUSED</div>
          </div>
          <button class="gr-btn gr-btn-primary" id="btn-resume">RESUME</button>
          <button class="gr-btn" id="btn-pause-settings">SETTINGS</button>
          <button class="gr-btn" id="btn-pause-retry">NEW GRAVEYARD</button>
          <button class="gr-btn gr-btn-danger" id="btn-pause-home">MAIN MENU</button>
        </div>
      </div>

      <!-- VICTORY / GAME OVER RESULTS -->
      <div class="gr-screen gr-modal-backdrop" id="gr-results">
        <div class="gr-card" data-ui-interactive="true">
          <div class="gr-card-header">
            <div class="gr-card-title" id="res-title">VICTORY</div>
          </div>
          <div class="gr-stats-grid" id="res-stats"></div>
          <div class="gr-row-actions">
            <button class="gr-btn" id="btn-res-home">HOME</button>
            <button class="gr-btn gr-btn-primary" id="btn-res-retry" style="font-size:16px;padding:12px 28px;">PLAY AGAIN</button>
          </div>
        </div>
      </div>

      <!-- IN-GAME HUD -->
      <div class="gr-hud" id="gr-hud">
        <div class="gr-arrows-layer" id="gr-arrows"></div>
        <div class="gr-popups-layer" id="gr-popups"></div>

        <div class="gr-hud-top-left">
          <div class="gr-hp-shell">
            <div class="gr-hp-meta">
              <span id="hud-hp-text">3200 / 3200</span>
              <span id="hud-hp-regen" style="color:#39ff88;opacity:0;">+REGEN</span>
            </div>
            <div class="gr-hp-track"><div class="gr-hp-fill" id="hud-hp-fill"></div></div>
          </div>
          <div class="gr-hide-badge" id="hud-hide">● HIDDEN</div>
          <div class="gr-seed-tag" id="hud-seed"></div>
        </div>

        <div class="gr-boss-bar" id="hud-boss">
          <div class="gr-boss-title">
            <span>THE FACELESS WARDEN</span>
            <span id="hud-boss-hp">14000</span>
          </div>
          <div class="gr-boss-track"><div class="gr-boss-fill" id="hud-boss-fill"></div></div>
        </div>

        <div class="gr-hud-top-right">
          <div class="gr-top-pills">
            <div class="gr-pill" style="border-color:rgba(57,255,136,0.55);"><span class="gr-soul-dot"></span><span id="hud-souls">0 / 10</span></div>
            <div class="gr-pill"><span class="gr-coin-dot"></span><span id="hud-coins">0</span></div>
            <button class="gr-pause-btn" id="btn-hud-pause" data-ui-interactive="true" aria-label="Pause">❚❚</button>
          </div>
          <div class="gr-minimap-wrap" id="hud-minimap-wrap" data-ui-interactive="true" title="Tap or press M to toggle radar">
            <canvas class="gr-minimap-canvas" id="hud-minimap" width="112" height="70"></canvas>
          </div>
        </div>

        <!-- Dynamic Floating Virtual Joystick -->
        <div class="gr-joystick-base" id="hud-joy-base"></div>
        <div class="gr-joystick-knob" id="hud-joy-knob"></div>

        <!-- Tactile Dash-Slash Action Button -->
        <button class="gr-dash-btn" id="btn-dash" data-ui-interactive="true" aria-label="Dash-Slash">
          <svg class="gr-dash-ring" viewBox="0 0 112 112">
            <circle cx="56" cy="56" r="51" fill="none" stroke="rgba(57,255,136,0.16)" stroke-width="4" />
            <circle id="hud-dash-arc" cx="56" cy="56" r="51" fill="none" stroke="#39ff88" stroke-width="5" stroke-linecap="round" stroke-dasharray="320.44" stroke-dashoffset="0" />
          </svg>
          <span class="gr-dash-label">SLASH</span>
          <div class="gr-dash-pips" id="hud-dash-pips">
            <span class="gr-dash-pip ready"></span>
            <span class="gr-dash-pip ready"></span>
          </div>
        </button>
      </div>

      <!-- CINEMATIC OVERLAYS -->
      <div class="gr-black-fade" id="cin-fade"></div>
      <div class="gr-letterbox-top" id="cin-lb-top"></div>
      <div class="gr-letterbox-bottom" id="cin-lb-bot"></div>
      <div class="gr-cinematic-title" id="cin-title">
        <h1><span>GREEN</span> REAPER</h1>
      </div>
      <button class="gr-skip-btn" id="btn-skip-intro" data-ui-interactive="true">SKIP INTRO ▸</button>
      <div class="gr-toast" id="gr-toast"></div>
    `;

    this.loadingEl = this.root.querySelector('#gr-loading')!;
    this.loadingFillEl = this.root.querySelector('#gr-loading-fill')!;
    this.menuEl = this.root.querySelector('#gr-menu')!;
    this.menuCoinsEl = this.root.querySelector('#gr-menu-coins')!;
    this.menuStatsEl = this.root.querySelector('#gr-menu-stats')!;
    this.shopEl = this.root.querySelector('#gr-shop')!;
    this.shopCoinsEl = this.root.querySelector('#gr-shop-coins')!;
    this.settingsEl = this.root.querySelector('#gr-settings')!;
    this.pauseEl = this.root.querySelector('#gr-pause')!;
    this.resultsEl = this.root.querySelector('#gr-results')!;

    this.hudEl = this.root.querySelector('#gr-hud')!;
    this.hpTextEl = this.root.querySelector('#hud-hp-text')!;
    this.hpRegenEl = this.root.querySelector('#hud-hp-regen')!;
    this.hpFillEl = this.root.querySelector('#hud-hp-fill')!;
    this.seedEl = this.root.querySelector('#hud-seed')!;
    this.hideBadgeEl = this.root.querySelector('#hud-hide')!;
    this.bossBarEl = this.root.querySelector('#hud-boss')!;
    this.bossHpTextEl = this.root.querySelector('#hud-boss-hp')!;
    this.bossFillEl = this.root.querySelector('#hud-boss-fill')!;
    this.soulsTextEl = this.root.querySelector('#hud-souls')!;
    this.hudCoinsTextEl = this.root.querySelector('#hud-coins')!;
    this.dashBtnEl = this.root.querySelector('#btn-dash')!;
    this.dashArcEl = this.root.querySelector('#hud-dash-arc')!;
    this.dashPipsEl = this.root.querySelector('#hud-dash-pips')!;
    this.joyBaseEl = this.root.querySelector('#hud-joy-base')!;
    this.joyKnobEl = this.root.querySelector('#hud-joy-knob')!;
    this.arrowsLayerEl = this.root.querySelector('#gr-arrows')!;
    this.popupsLayerEl = this.root.querySelector('#gr-popups')!;
    this.minimapWrapEl = this.root.querySelector('#hud-minimap-wrap')!;
    this.minimapCanvas = this.root.querySelector('#hud-minimap')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;

    this.lbTopEl = this.root.querySelector('#cin-lb-top')!;
    this.lbBottomEl = this.root.querySelector('#cin-lb-bot')!;
    this.blackFadeEl = this.root.querySelector('#cin-fade')!;
    this.cinTitleEl = this.root.querySelector('#cin-title')!;
    this.skipBtnEl = this.root.querySelector('#btn-skip-intro')!;
    this.toastEl = this.root.querySelector('#gr-toast')!;

    this.bindEvents();
  }

  private bindEvents(): void {
    const click = (sel: string, fn: () => void) => {
      this.root.querySelector(sel)?.addEventListener('click', () => {
        this.callbacks.onUiClick();
        fn();
      });
    };

    click('#btn-play', () => this.callbacks.onPlay());
    click('#btn-shop', () => this.showShop());
    click('#btn-shop-close', () => this.hideModals());
    click('#btn-settings', () => this.showSettings('menu'));
    click('#btn-pause-settings', () => this.showSettings('pause'));
    click('#btn-settings-close', () => {
      this.settingsEl.classList.remove('active');
      if (this.settingsContext === 'pause') {
        this.pauseEl.classList.add('active');
      }
    });
    click('#btn-hud-pause', () => this.callbacks.onPauseClick());
    click('#btn-resume', () => this.callbacks.onResume());
    click('#btn-pause-retry', () => this.callbacks.onRetry());
    click('#btn-pause-home', () => this.callbacks.onQuitToMenu());
    click('#btn-res-retry', () => this.callbacks.onRetry());
    click('#btn-res-home', () => this.callbacks.onQuitToMenu());
    click('#btn-skip-intro', () => this.callbacks.onSkipIntro());

    // Dash-Slash button supports instant tap AND Brawl-Stars drag-to-aim!
    this.dashBtnEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      this.dashPointerId = e.pointerId;
      this.dashStartX = e.clientX;
      this.dashStartY = e.clientY;
      this.dashBtnEl.setPointerCapture(e.pointerId);
    });
    this.dashBtnEl.addEventListener('pointerup', (e) => {
      if (this.dashPointerId !== e.pointerId) return;
      this.dashPointerId = null;
      const dx = e.clientX - this.dashStartX;
      const dy = e.clientY - this.dashStartY;
      if (Math.hypot(dx, dy) > 18) {
        this.callbacks.onDashTrigger(dx, dy);
      } else {
        this.callbacks.onDashTrigger(0, 0);
      }
    });
    this.dashBtnEl.addEventListener('pointercancel', () => {
      this.dashPointerId = null;
    });

    // Settings inputs
    const musicInput = this.root.querySelector<HTMLInputElement>('#set-music')!;
    const sfxInput = this.root.querySelector<HTMLInputElement>('#set-sfx')!;
    musicInput.addEventListener('input', () => {
      this.callbacks.onSettingsChanged({ musicVolume: Number(musicInput.value) / 100 });
    });
    sfxInput.addEventListener('input', () => {
      this.callbacks.onSettingsChanged({ sfxVolume: Number(sfxInput.value) / 100 });
    });

    const bindSeg = (id: string, onPick: (val: string) => void) => {
      const group = this.root.querySelector(`#${id}`)!;
      group.querySelectorAll<HTMLButtonElement>('.gr-seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.callbacks.onUiClick();
          onPick(btn.dataset.val!);
        });
      });
    };

    bindSeg('set-haptics', (v) => this.callbacks.onSettingsChanged({ hapticsEnabled: v === 'true' }));
    bindSeg('set-quality', (v) => this.callbacks.onSettingsChanged({ quality: v as QualityLevel }));
    bindSeg('set-fps', (v) => this.callbacks.onSettingsChanged({ fpsCap: Number(v) as 30 | 60 }));
    bindSeg('set-joy', (v) => this.callbacks.onSettingsChanged({ joystickSize: v as JoystickSize }));
    bindSeg('set-minimap', (v) => this.callbacks.onSettingsChanged({ showMinimap: v === 'true' }));
  }

  setLoadProgress(pct: number): void {
    this.loadingFillEl.style.width = `${Math.round(pct * 100)}%`;
  }

  hideLoading(): void {
    this.loadingEl.classList.remove('active');
  }

  syncSaveData(save: SaveData): void {
    this.menuCoinsEl.textContent = String(save.coins);
    this.shopCoinsEl.textContent = String(save.coins);
    const best = save.stats.bestTimeSec !== null ? `${save.stats.bestTimeSec.toFixed(1)}s` : '--';
    this.menuStatsEl.textContent = `WINS: ${save.stats.matchesWon}  •  BEST TIME: ${best}  •  100% OFFLINE`;

    const s = save.settings;
    (this.root.querySelector('#set-music') as HTMLInputElement).value = String(Math.round(s.musicVolume * 100));
    (this.root.querySelector('#set-sfx') as HTMLInputElement).value = String(Math.round(s.sfxVolume * 100));

    const markSeg = (id: string, val: string) => {
      this.root.querySelectorAll<HTMLButtonElement>(`#${id} .gr-seg-btn`).forEach((b) => {
        b.classList.toggle('selected', b.dataset.val === val);
      });
    };
    markSeg('set-haptics', String(s.hapticsEnabled));
    markSeg('set-quality', s.quality);
    markSeg('set-fps', String(s.fpsCap));
    markSeg('set-joy', s.joystickSize);
    markSeg('set-minimap', String(s.showMinimap));
    this.minimapWrapEl.style.display = s.showMinimap ? 'block' : 'none';
  }

  showMainMenu(): void {
    this.hideModals();
    this.hudEl.classList.remove('visible');
    this.menuEl.classList.add('active');
    this.setCinematicUI({
      active: false,
      mode: 'none',
      letterboxProgress: 0,
      blackFadeAlpha: 0,
      titleFlashAlpha: 0,
      canSkip: false,
    });
  }

  hideMainMenu(): void {
    this.menuEl.classList.remove('active');
  }

  showShop(): void {
    this.shopEl.classList.add('active');
  }

  showSettings(ctx: 'menu' | 'pause'): void {
    this.settingsContext = ctx;
    if (ctx === 'pause') this.pauseEl.classList.remove('active');
    this.settingsEl.classList.add('active');
  }

  showPause(show: boolean): void {
    if (show) {
      this.pauseEl.classList.add('active');
    } else {
      this.pauseEl.classList.remove('active');
      this.settingsEl.classList.remove('active');
    }
  }

  showHud(visible: boolean): void {
    this.hudEl.classList.toggle('visible', visible);
  }

  hideModals(): void {
    this.shopEl.classList.remove('active');
    this.settingsEl.classList.remove('active');
    this.pauseEl.classList.remove('active');
    this.resultsEl.classList.remove('active');
  }

  showResults(data: MatchResultsData): void {
    this.hideModals();
    this.hudEl.classList.remove('visible');
    const titleEl = this.root.querySelector('#res-title') as HTMLDivElement;
    titleEl.textContent = data.won ? 'VICTORY — SOULS HARVESTED' : 'DISSOLVED INTO SMOKE';
    titleEl.style.color = data.won ? '#39ff88' : '#ff4c60';

    const retryBtn = this.root.querySelector('#btn-res-retry') as HTMLButtonElement;
    retryBtn.textContent = data.won ? 'PLAY AGAIN' : 'RETRY';

    const mins = Math.floor(data.elapsedSec / 60);
    const secs = (data.elapsedSec % 60).toFixed(1).padStart(4, '0');
    const enemies = data.witchesDefeated + (data.wardenDefeated ? 1 : 0);

    const statsEl = this.root.querySelector('#res-stats') as HTMLDivElement;
    statsEl.innerHTML = `
      <div class="gr-stat-box">
        <span class="gr-stat-label">SMOKE SOULS</span>
        <span class="gr-stat-value" style="color:#39ff88;">${data.soulsCollected} / ${data.soulsRequired}</span>
      </div>
      <div class="gr-stat-box">
        <span class="gr-stat-label">COINS EARNED</span>
        <span class="gr-stat-value" style="color:#ffc93c;">+${data.coinsEarned} <small style="font-size:13px;color:#a8c8cc;">(${data.totalCoins})</small></span>
      </div>
      <div class="gr-stat-box">
        <span class="gr-stat-label">MATCH TIME</span>
        <span class="gr-stat-value">${mins > 0 ? `${mins}m ` : ''}${secs}s</span>
      </div>
      <div class="gr-stat-box">
        <span class="gr-stat-label">ENEMIES DEFEATED</span>
        <span class="gr-stat-value">${enemies}${data.wardenDefeated ? ' <small style="font-size:12px;color:#ff3b6b;">(BOSS!)</small>' : ''}</span>
      </div>
    `;

    this.resultsEl.classList.add('active');
  }

  showToast(msg: string, durationMs = 2000): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('shown');
    if (this.toastTimeout !== null) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      this.toastEl.classList.remove('shown');
    }, durationMs);
  }

  spawnFloatingText(wx: number, wy: number, text: string, color = '#39ff88'): void {
    const el = document.createElement('div');
    el.className = 'gr-popup';
    el.textContent = text;
    el.style.color = color;
    this.popupsLayerEl.appendChild(el);
    this.popups.push({ el, wx, wy, age: 0, life: 0.78 });
  }

  updateFloatingPopups(
    dt: number,
    worldToScreen: (wx: number, wy: number) => { x: number; y: number }
  ): void {
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.age += dt;
      if (p.age >= p.life) {
        p.el.remove();
        this.popups.splice(i, 1);
        continue;
      }
      const t = p.age / p.life;
      const sc = worldToScreen(p.wx, p.wy - t * 44);
      p.el.style.left = `${sc.x}px`;
      p.el.style.top = `${sc.y}px`;
      p.el.style.opacity = String(1 - t * t);
    }
  }

  clearPopups(): void {
    for (const p of this.popups) p.el.remove();
    this.popups = [];
  }

  setCinematicUI(st: CinematicUIState): void {
    const lbPct = (1 - st.letterboxProgress) * 100;
    this.lbTopEl.style.transform = `translateY(${-lbPct}%)`;
    this.lbBottomEl.style.transform = `translateY(${lbPct}%)`;
    this.blackFadeEl.style.opacity = String(st.blackFadeAlpha);
    this.cinTitleEl.style.opacity = String(st.titleFlashAlpha);
    this.skipBtnEl.style.display = st.active && st.canSkip ? 'block' : 'none';
  }

  resetMinimap(map: GeneratedMap): void {
    this.mapW = map.width;
    this.mapH = map.height;
    this.explored = new Uint8Array(map.width * map.height);
  }

  updateHud(snap: HudSnapshot): void {
    const pct = Math.max(0, Math.min(100, (snap.hp / snap.maxHp) * 100));
    this.hpTextEl.textContent = `${Math.ceil(snap.hp)} / ${snap.maxHp}`;
    this.hpFillEl.style.width = `${pct}%`;
    this.hpFillEl.classList.toggle('low', pct < 28);
    this.hpRegenEl.style.opacity = snap.isRegenerating ? '1' : '0';

    this.soulsTextEl.textContent = `${snap.souls} / ${snap.soulsRequired}`;
    this.hudCoinsTextEl.textContent = String(snap.coins);
    this.hideBadgeEl.classList.toggle('shown', snap.hidden);
    this.seedEl.textContent = snap.showSeed ? `SEED #${snap.seed}` : '';

    // Boss bar
    const showBoss = snap.bossAwakened && snap.bossAlive;
    this.bossBarEl.classList.toggle('shown', showBoss);
    if (showBoss) {
      this.bossHpTextEl.textContent = `${Math.ceil(snap.bossHp)} / ${snap.bossMaxHp}`;
      this.bossFillEl.style.width = `${Math.max(0, (snap.bossHp / snap.bossMaxHp) * 100)}%`;
    }

    // Dash-Slash radial cooldown ring & pips
    const circ = 320.44;
    const fillFrac = snap.dashCharges >= snap.maxDashCharges ? 1 : snap.dashRechargeFraction;
    this.dashArcEl.setAttribute('stroke-dashoffset', String(circ * (1 - fillFrac)));
    this.dashBtnEl.classList.toggle('depleted', snap.dashCharges === 0);
    const pips = this.dashPipsEl.children;
    for (let i = 0; i < pips.length; i++) {
      pips[i].classList.toggle('ready', i < snap.dashCharges);
    }

    // Floating virtual joystick
    if (snap.input.joystickActive) {
      const d = snap.input.joystickRadius * 2;
      this.joyBaseEl.style.display = 'block';
      this.joyBaseEl.style.width = `${d}px`;
      this.joyBaseEl.style.height = `${d}px`;
      this.joyBaseEl.style.left = `${snap.input.joystickOriginX}px`;
      this.joyBaseEl.style.top = `${snap.input.joystickOriginY}px`;

      this.joyKnobEl.style.display = 'block';
      this.joyKnobEl.style.left = `${snap.input.joystickKnobX}px`;
      this.joyKnobEl.style.top = `${snap.input.joystickKnobY}px`;
    } else {
      this.joyBaseEl.style.display = 'none';
      this.joyKnobEl.style.display = 'none';
    }

    // Off-screen hunting witch / Warden arrows
    this.arrowsLayerEl.innerHTML = '';
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 34;
    for (const h of snap.hunters) {
      if (h.screenX >= 20 && h.screenX <= vw - 20 && h.screenY >= 20 && h.screenY <= vh - 20) continue;
      const dx = h.screenX - vw * 0.5;
      const dy = h.screenY - vh * 0.5;
      const ang = Math.atan2(dy, dx);
      const scaleX = (vw * 0.5 - pad) / Math.max(Math.abs(Math.cos(ang)), 0.001);
      const scaleY = (vh * 0.5 - pad) / Math.max(Math.abs(Math.sin(ang)), 0.001);
      const dist = Math.min(scaleX, scaleY);
      const ax = vw * 0.5 + Math.cos(ang) * dist;
      const ay = vh * 0.5 + Math.sin(ang) * dist;

      const el = document.createElement('div');
      el.className = 'gr-edge-arrow';
      el.style.left = `${ax - 11}px`;
      el.style.top = `${ay - 10}px`;
      el.style.borderBottomColor = h.color;
      el.style.transform = `rotate(${ang + Math.PI / 2}rad) scale(${h.isBoss ? 1.25 : 0.92})`;
      this.arrowsLayerEl.appendChild(el);
    }
  }

  /**
   * Compact full-visibility tactical radar minimap tucked at top-right:
   * Clearly reveals the full graveyard layout, acid rivers, bridges, central crypt,
   * ALL roaming witches (variant colors), the Faceless Warden Boss (crimson diamond),
   * Smoke Souls, Coffin Chests, and Reaper's facing arrow!
   */
  renderMinimap(
    map: GeneratedMap,
    reaperX: number,
    reaperY: number,
    facingX: number,
    facingY: number,
    souls: Array<{ x: number; y: number; collected: boolean }>,
    chests: Array<{ x: number; y: number; opened: boolean }>,
    witches: Array<{ x: number; y: number; color: string; hunting: boolean }>,
    warden: { x: number; y: number; awakened: boolean } | null
  ): void {
    if (!this.explored || this.minimapWrapEl.style.display === 'none') return;
    const ts = map.tileSize;
    const ctx = this.minimapCtx;
    const cw = this.minimapCanvas.width;
    const ch = this.minimapCanvas.height;
    const sx = cw / map.width;
    const sy = ch / map.height;

    ctx.fillStyle = '#07141b';
    ctx.fillRect(0, 0, cw, ch);

    // Full clear graveyard layout (acid, bridges, walkable ground & obstacles)
    for (let ty = 0; ty < map.height; ty++) {
      for (let tx = 0; tx < map.width; tx++) {
        const idx = ty * map.width + tx;
        const t = map.tiles[idx] as TileType;
        if (t === TileType.Acid) {
          ctx.fillStyle = '#25d970';
          ctx.fillRect(tx * sx, ty * sy, sx + 0.5, sy + 0.5);
        } else if (t === TileType.BridgeStone || t === TileType.BridgePlank) {
          ctx.fillStyle = '#8cb6c2';
          ctx.fillRect(tx * sx, ty * sy, sx + 0.5, sy + 0.5);
        } else if (t === TileType.Border || map.blocked[idx]) {
          ctx.fillStyle = '#040a0e';
          ctx.fillRect(tx * sx, ty * sy, sx + 0.5, sy + 0.5);
        } else {
          ctx.fillStyle = '#142c36';
          ctx.fillRect(tx * sx, ty * sy, sx + 0.5, sy + 0.5);
        }
      }
    }

    // Central Crypt landmark icon
    const crx = (map.cryptCenter.x / ts) * sx;
    const cry = (map.cryptCenter.y / ts) * sy;
    ctx.fillStyle = '#537b87';
    ctx.fillRect(crx - 3, cry - 2.5, 6, 5);

    // Unopened Coffin Chests (gold squares)
    for (const c of chests) {
      if (c.opened) continue;
      ctx.fillStyle = '#ffc93c';
      ctx.fillRect((c.x / ts) * sx - 2, (c.y / ts) * sy - 2, 4, 4);
    }

    // Uncollected Smoke Souls (bright mint-white dots)
    for (const s of souls) {
      if (s.collected) continue;
      ctx.fillStyle = '#c8ffe6';
      ctx.beginPath();
      ctx.arc((s.x / ts) * sx, (s.y / ts) * sy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // ALL Alive Witches (distinct variant colors, pulsing brighter when hunting!)
    for (const w of witches) {
      const wx = (w.x / ts) * sx;
      const wy = (w.y / ts) * sy;
      ctx.fillStyle = w.color;
      ctx.beginPath();
      ctx.arc(wx, wy, w.hunting ? 2.8 : 2.2, 0, Math.PI * 2);
      ctx.fill();
      if (w.hunting) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    // Faceless Warden Boss (unmistakable crimson-pink diamond marker!)
    if (warden) {
      const bx = (warden.x / ts) * sx;
      const by = (warden.y / ts) * sy;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ff3b6b';
      ctx.fillRect(-3.2, -3.2, 6.4, 6.4);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(-3.2, -3.2, 6.4, 6.4);
      ctx.restore();
    }

    // Green Reaper (bright emerald directional arrow)
    const rx = (reaperX / ts) * sx;
    const ry = (reaperY / ts) * sy;
    const ang = Math.atan2(facingY, facingX);
    ctx.save();
    ctx.translate(rx, ry);
    ctx.rotate(ang);
    ctx.fillStyle = '#39ff88';
    ctx.beginPath();
    ctx.moveTo(4.5, 0);
    ctx.lineTo(-3, -2.8);
    ctx.lineTo(-1.8, 0);
    ctx.lineTo(-3, 2.8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
