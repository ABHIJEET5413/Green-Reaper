import type { GraveyardWorldData, WitchVariant } from './ProceduralGraveyard3D';
import {
  AURA_CATALOG,
  UPGRADE_CATALOG,
  getUpgradeCost,
  type AuraSkinId,
  type PersistentSaveData,
  type UpgradeLevels,
} from './SaveAndShop';

export type QualityTier = 'ultra' | 'high' | 'medium' | 'low';

export interface MinimapEntityState {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  souls: Array<{ x: number; z: number; collected: boolean }>;
  chests: Array<{ x: number; z: number; opened: boolean }>;
  witches: Array<{ x: number; z: number; variant: WitchVariant; alive: boolean; alerted: boolean }>;
  boss?: { x: number; z: number; alive: boolean; awakened: boolean };
  portal?: { x: number; z: number; unlocked: boolean };
}

export interface WorldMarker {
  id: string;
  screenX: number;
  screenY: number;
  visible: boolean;
  hpRatio?: number;
  badge?: '!' | '?' | '';
  accentColor?: string;
}

export interface GameHUDCallbacks {
  onStartPlay: () => void;
  onReturnToMenu: () => void;
  onDash: (aimX: number, aimY: number) => void;
  onQualityChange: (q: QualityTier) => void;
  onTogglePause: () => void;
  onRestartNewSeed: () => void;
  onBuyUpgrade: (key: keyof UpgradeLevels) => void;
  onSelectOrBuyAura: (id: AuraSkinId) => void;
}

/**
 * M4 Complete Real-3D Presentation & Gameplay HUD:
 * - Live 3D Main Menu overlay (left-aligned gothic panel leaving right 60% unobstructed for full unclipped 3D Reaper!)
 * - Persistent Offline Armory Shop (4 upgrades + 3 live-preview 3D scythe/cloak aura cosmetics!)
 * - Top-center Faceless Warden Boss Health Bar + Crimson Boss marker & Escape Portal on compact top-right minimap
 * - Always-visible bottom-left virtual joystick & bottom-right SLASH button + floating combat numbers
 */
export class GameHUD3D {
  private root: HTMLElement;
  private loadingEl!: HTMLElement;
  private loadingBar!: HTMLElement;
  private gameplayHudEl!: HTMLElement;
  private menuOverlayEl!: HTMLElement;
  private menuGoldEl!: HTMLElement;
  private menuStatsEl!: HTMLElement;

  // Gameplay HUD
  private hpFill!: HTMLElement;
  private hpText!: HTMLElement;
  private seedText!: HTMLElement;
  private soulCountEl!: HTMLElement;
  private goldCountEl!: HTMLElement;
  private statusRowEl!: HTMLElement;
  private perfText!: HTMLElement;
  private bannerEl!: HTMLElement;
  private damageFlashEl!: HTMLElement;

  // Boss HP Bar
  private bossBarEl!: HTMLElement;
  private bossHpFill!: HTMLElement;
  private bossHpText!: HTMLElement;

  // Controls
  private joyKnob!: HTMLElement;
  private slashRing!: SVGCircleElement;
  private slashPips: HTMLElement[] = [];
  private slashBtn!: HTMLElement;

  // Compact Top-Right Minimap
  private minimapCanvas!: HTMLCanvasElement;
  private minimapCtx!: CanvasRenderingContext2D;
  private worldRef: GraveyardWorldData | null = null;

  // World-Projected Floating Layer
  private worldLayer!: HTMLElement;
  private markerEls = new Map<string, HTMLElement>();

  // Modals
  private shopModal!: HTMLElement;
  private shopGoldEl!: HTMLElement;
  private shopUpgradesList!: HTMLElement;
  private shopAurasList!: HTMLElement;
  private settingsModal!: HTMLElement;
  private pauseModal!: HTMLElement;
  private endModal!: HTMLElement;
  private endTitle!: HTMLElement;
  private endSub!: HTMLElement;
  private endStats!: HTMLElement;

  private bannerTimer = 0;

  constructor(private host: HTMLElement, private cb: GameHUDCallbacks) {
    this.root = document.createElement('div');
    this.root.id = 'gr-m2-hud';
    this.root.innerHTML = this.buildMarkup();
    this.injectStyles();
    this.host.appendChild(this.root);
    this.bindElements();
    this.bindInteractions();
  }

  setWorld(world: GraveyardWorldData): void {
    this.worldRef = world;
    this.seedText.textContent = `SEED #${world.seed}`;
    this.markerEls.forEach((el) => el.remove());
    this.markerEls.clear();
  }

  setScreenMode(mode: 'menu' | 'playing'): void {
    this.menuOverlayEl.classList.toggle('hidden', mode !== 'menu');
    this.gameplayHudEl.classList.toggle('hidden', mode !== 'playing');
    if (mode === 'menu') {
      this.bossBarEl.classList.remove('show');
      this.markerEls.forEach((el) => el.remove());
      this.markerEls.clear();
    }
  }

  syncSaveUI(save: PersistentSaveData): void {
    this.menuGoldEl.textContent = `${save.gold}`;
    this.shopGoldEl.textContent = `${save.gold}`;
    this.menuStatsEl.textContent = `RUNS WON: ${save.runsCompleted}  ·  WARDEN KILLS: ${save.bossKills}`;

    // Render 4 Permanent Upgrades
    this.shopUpgradesList.innerHTML = UPGRADE_CATALOG.map((item) => {
      const lv = save.upgrades[item.key];
      const maxed = lv >= item.maxLevel;
      const cost = getUpgradeCost(item, lv);
      const canBuy = !maxed && save.gold >= cost;
      const pips = Array.from({ length: item.maxLevel }, (_, i) => `<span class="sh-pip ${i < lv ? 'on' : ''}"></span>`).join('');
      return `
        <div class="sh-row">
          <div class="sh-info">
            <div class="sh-name">${item.title} <span class="sh-pips">${pips}</span></div>
            <div class="sh-desc">${item.desc}</div>
          </div>
          <button class="sh-buy ${canBuy ? '' : 'disabled'}" data-upg="${item.key}" ${maxed ? 'disabled' : ''}>
            ${maxed ? 'MAX' : `● ${cost}`}
          </button>
        </div>
      `;
    }).join('');

    this.shopUpgradesList.querySelectorAll<HTMLButtonElement>('[data-upg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.upg as keyof UpgradeLevels;
        this.cb.onBuyUpgrade(key);
      });
    });

    // Render 3 Live 3D Aura Cosmetics!
    this.shopAurasList.innerHTML = AURA_CATALOG.map((a) => {
      const unlocked = save.unlockedAuras.includes(a.id);
      const equipped = save.equippedAura === a.id;
      const canAfford = save.gold >= a.cost;
      const label = equipped ? 'EQUIPPED' : unlocked ? 'EQUIP' : `● ${a.cost}`;
      return `
        <button class="sh-aura-btn ${equipped ? 'active' : ''} ${!unlocked && !canAfford ? 'disabled' : ''}" data-aura="${a.id}">
          <span class="sh-aura-dot" style="background:${a.cssHex}; box-shadow:0 0 10px ${a.cssHex};"></span>
          <span class="sh-aura-title">${a.title}</span>
          <span class="sh-aura-tag">${label}</span>
        </button>
      `;
    }).join('');

    this.shopAurasList.querySelectorAll<HTMLButtonElement>('[data-aura]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cb.onSelectOrBuyAura(btn.dataset.aura as AuraSkinId);
      });
    });
  }

  openShop(open: boolean): void {
    this.shopModal.classList.toggle('open', open);
  }

  private injectStyles(): void {
    if (document.getElementById('gr-m2-hud-css')) return;
    const style = document.createElement('style');
    style.id = 'gr-m2-hud-css';
    style.textContent = `
      #gr-m2-hud {
        position: fixed; inset: 0; pointer-events: none; z-index: 20;
        font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
        color: #eef3f7; user-select: none; -webkit-user-select: none; overflow: hidden;
      }
      .hidden { opacity: 0 !important; pointer-events: none !important; visibility: hidden !important; }
      .m2-dmg-flash {
        position: fixed; inset: 0; pointer-events: none; opacity: 0;
        background: radial-gradient(circle at 50% 50%, rgba(255,30,45,0) 48%, rgba(220,24,42,0.58) 100%);
        transition: opacity 0.14s ease-out;
      }
      .m2-world-layer { position: fixed; inset: 0; pointer-events: none; overflow: hidden; }
      .m2-loading {
        position: fixed; inset: 0; z-index: 70; background: radial-gradient(circle at 50% 42%, #101e2e 0%, #050a11 100%);
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px;
        pointer-events: auto; transition: opacity 0.35s ease;
      }
      .m2-loading-title {
        font-family: Georgia, serif; font-size: clamp(26px, 5vw, 44px); font-weight: 800; letter-spacing: 0.14em;
        background: linear-gradient(180deg, #f3f7fa 0%, #26f08a 100%); -webkit-background-clip: text; color: transparent;
      }
      .m2-loading-sub { font-size: 13px; color: #96adc2; letter-spacing: 0.08em; }
      .m2-loading-track { width: min(320px, 72vw); height: 7px; border-radius: 99px; background: rgba(255,255,255,0.09); overflow: hidden; }
      .m2-loading-fill { height: 100%; width: 4%; background: linear-gradient(90deg, #16c770, #59ffae); transition: width 0.15s ease; }

      /* LIVE 3D MAIN MENU (Left column panel leaving right 60% 100% open for full unclipped 3D Green Reaper!) */
      .m4-menu {
        position: fixed; inset: 0; z-index: 30; pointer-events: none;
        background: linear-gradient(90deg, rgba(5, 11, 18, 0.88) 0%, rgba(5, 11, 18, 0.62) 38%, rgba(5, 11, 18, 0.06) 66%, rgba(5, 11, 18, 0.0) 100%);
        display: flex; align-items: center; padding: max(18px, env(safe-area-inset-top)) max(26px, env(safe-area-inset-left));
        transition: opacity 0.45s ease;
      }
      .m4-menu-col {
        width: clamp(236px, 38vw, 370px); display: flex; flex-direction: column; gap: clamp(8px, 1.8vh, 14px);
        pointer-events: auto;
      }
      .m4-kicker {
        font-size: 10px; font-weight: 800; letter-spacing: 0.24em; color: #52f7a4; text-transform: uppercase;
      }
      .m4-title {
        font-family: Georgia, serif; font-size: clamp(28px, 5.4vw, 52px); font-weight: 900; line-height: 0.96;
        letter-spacing: 0.07em; margin: 0;
        background: linear-gradient(180deg, #ffffff 0%, #c6f9df 56%, #24e884 100%);
        -webkit-background-clip: text; color: transparent;
        filter: drop-shadow(0 6px 18px rgba(0, 0, 0, 0.72));
      }
      .m4-sub { font-size: clamp(11px, 1.6vw, 13px); color: #adc2d6; line-height: 1.4; margin: 0; max-width: 310px; }
      .m4-menu-meta {
        display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
      }
      .m4-gold-pill {
        display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 99px;
        background: rgba(14, 22, 32, 0.86); border: 1px solid rgba(255, 204, 64, 0.45);
        font-size: 13px; font-weight: 800; color: #ffe388;
      }
      .m4-stats-line { font-size: 10px; font-weight: 700; letter-spacing: 0.09em; color: #8aa3ba; }
      .m4-menu-btns { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; }
      .m4-play-btn {
        padding: clamp(11px, 2vh, 14px) 18px; border-radius: 12px; border: 1px solid #48ffa2;
        background: linear-gradient(180deg, #22e380 0%, #109650 100%); color: #04130b;
        font-family: Georgia, serif; font-size: clamp(15px, 2.2vw, 18px); font-weight: 900; letter-spacing: 0.16em;
        cursor: pointer; box-shadow: 0 10px 28px rgba(24, 214, 118, 0.34); transition: transform 0.1s ease;
      }
      .m4-play-btn:active { transform: scale(0.96); }
      .m4-sec-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .m4-sec-btn {
        padding: 10px 10px; border-radius: 10px; border: 1px solid rgba(168, 200, 228, 0.28);
        background: rgba(13, 21, 31, 0.84); backdrop-filter: blur(8px); color: #e4eef7;
        font-size: 12px; font-weight: 800; letter-spacing: 0.11em; cursor: pointer;
      }
      .m4-sec-btn:active { transform: scale(0.96); }

      /* GAMEPLAY HUD WRAPPER */
      .m2-gameplay-hud { position: fixed; inset: 0; pointer-events: none; transition: opacity 0.35s ease; }

      .m2-top-left {
        position: fixed; top: max(12px, env(safe-area-inset-top)); left: max(14px, env(safe-area-inset-left));
        display: flex; flex-direction: column; gap: 5px;
      }
      .m2-hp-card {
        width: clamp(186px, 25vw, 246px); padding: 7px 11px 8px;
        background: rgba(11, 17, 25, 0.78); backdrop-filter: blur(8px);
        border: 1px solid rgba(52, 232, 146, 0.36); border-radius: 11px;
        box-shadow: 0 6px 18px rgba(0,0,0,0.45);
      }
      .m2-hp-head { display: flex; justify-content: space-between; align-items: baseline; font-size: 11px; margin-bottom: 4px; }
      .m2-hp-name { font-weight: 800; letter-spacing: 0.10em; color: #dce7f2; }
      .m2-hp-val { font-weight: 700; color: #f6fafc; font-variant-numeric: tabular-nums; }
      .m2-hp-track { height: 9px; border-radius: 99px; background: rgba(255,255,255,0.10); overflow: hidden; }
      .m2-hp-fill { height: 100%; width: 100%; border-radius: 99px; background: linear-gradient(90deg, #10b968, #34f798); transition: width 0.10s ease-out; }
      .m2-seed { font-size: 10px; font-weight: 700; letter-spacing: 0.12em; color: rgba(182, 204, 224, 0.65); padding-left: 4px; }
      .m2-status-row { display: flex; flex-wrap: wrap; gap: 5px; }
      .m2-pill-status {
        display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 99px; font-size: 10px; font-weight: 800; letter-spacing: 0.08em;
      }
      .m2-pill-status.hidden-bush { background: rgba(14, 42, 32, 0.88); border: 1px solid rgba(56, 240, 148, 0.55); color: #8dffca; }
      .m2-pill-status.acid-burn { background: rgba(48, 56, 8, 0.88); border: 1px solid rgba(196, 255, 42, 0.68); color: #dcff66; }
      .m2-pill-status.chilled { background: rgba(10, 38, 52, 0.88); border: 1px solid rgba(46, 232, 255, 0.65); color: #88f6ff; }

      /* TOP-CENTER FACELESS WARDEN BOSS HEALTH BAR */
      .m3-boss-bar {
        position: fixed; top: max(12px, env(safe-area-inset-top)); left: 50%; transform: translateX(-50%) translateY(-16px);
        width: clamp(220px, 34vw, 380px); padding: 7px 14px 9px; border-radius: 12px;
        background: rgba(20, 8, 22, 0.86); backdrop-filter: blur(8px);
        border: 1px solid rgba(255, 56, 138, 0.56); box-shadow: 0 8px 26px rgba(180, 18, 92, 0.35);
        opacity: 0; pointer-events: none; transition: opacity 0.35s ease, transform 0.35s ease;
      }
      .m3-boss-bar.show { opacity: 1; transform: translateX(-50%) translateY(0); }
      .m3-boss-head { display: flex; justify-content: space-between; font-size: 11px; margin-bottom: 5px; }
      .m3-boss-name { font-family: Georgia, serif; font-weight: 900; letter-spacing: 0.14em; color: #ff98cc; }
      .m3-boss-val { font-weight: 800; color: #ffe4f2; font-variant-numeric: tabular-nums; }
      .m3-boss-track { height: 9px; border-radius: 99px; background: rgba(255,255,255,0.12); overflow: hidden; }
      .m3-boss-fill { height: 100%; width: 100%; background: linear-gradient(90deg, #b81464 0%, #ff368e 60%, #ff8ce0 100%); transition: width 0.12s ease-out; }

      .m2-top-right {
        position: fixed; top: max(12px, env(safe-area-inset-top)); right: max(14px, env(safe-area-inset-right));
        display: flex; flex-direction: column; align-items: flex-end; gap: 7px;
      }
      .m2-counters { display: flex; align-items: center; gap: 6px; pointer-events: auto; }
      .m2-chip {
        display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px;
        background: rgba(11, 17, 25, 0.78); backdrop-filter: blur(8px);
        border: 1px solid rgba(164, 198, 224, 0.22); border-radius: 99px;
        font-size: 13px; font-weight: 800; font-variant-numeric: tabular-nums;
      }
      .m2-dot-soul { width: 10px; height: 10px; border-radius: 50%; background: radial-gradient(circle, #e8fff6 15%, #26f08a 70%); box-shadow: 0 0 8px #26f08a; }
      .m2-dot-gold { width: 10px; height: 10px; border-radius: 50%; background: radial-gradient(circle, #fff3b0 15%, #f5b324 72%); box-shadow: 0 0 7px #f5b324; }
      .m2-icon-btn {
        width: 34px; height: 34px; border-radius: 9px; border: 1px solid rgba(164, 198, 224, 0.26);
        background: rgba(11, 17, 25, 0.82); color: #dce7f2; font-size: 15px; cursor: pointer;
        display: inline-flex; align-items: center; justify-content: center; pointer-events: auto;
      }
      .m2-minimap-box {
        width: 136px; height: 102px; border-radius: 10px; overflow: hidden;
        background: rgba(7, 13, 20, 0.82); border: 1px solid rgba(72, 232, 152, 0.34);
        box-shadow: 0 6px 18px rgba(0,0,0,0.48);
      }
      .m2-minimap-box canvas { width: 100%; height: 100%; display: block; }
      .m2-perf-mini { font-size: 9px; font-weight: 700; letter-spacing: 0.06em; color: rgba(162, 188, 210, 0.62); font-variant-numeric: tabular-nums; }

      .m2-banner {
        position: fixed; top: 68px; left: 50%; transform: translateX(-50%) translateY(-8px);
        padding: 7px 18px; border-radius: 99px;
        background: rgba(10, 18, 27, 0.88); border: 1px solid rgba(52, 240, 146, 0.52);
        font-family: Georgia, serif; font-size: 13px; font-weight: 700; letter-spacing: 0.12em; color: #e2fff0;
        opacity: 0; transition: opacity 0.25s ease, transform 0.25s ease; text-align: center;
        box-shadow: 0 6px 24px rgba(0,0,0,0.48);
      }
      .m2-banner.show { opacity: 1; transform: translateX(-50%) translateY(0); }

      /* ALWAYS-VISIBLE BOTTOM-LEFT VIRTUAL JOYSTICK */
      .m2-joy-zone {
        position: fixed; left: max(22px, env(safe-area-inset-left)); bottom: max(22px, env(safe-area-inset-bottom));
        width: 122px; height: 122px; pointer-events: none;
      }
      .m2-joy-base {
        position: absolute; inset: 0; border-radius: 50%;
        background: radial-gradient(circle, rgba(16, 26, 38, 0.38) 0%, rgba(16, 26, 38, 0.66) 100%);
        border: 2px solid rgba(196, 224, 245, 0.36);
        box-shadow: 0 6px 20px rgba(0,0,0,0.45), inset 0 0 18px rgba(38, 240, 138, 0.10);
      }
      .m2-joy-inner { position: absolute; inset: 16px; border-radius: 50%; border: 1px dashed rgba(196, 224, 245, 0.22); }
      .m2-joy-knob {
        position: absolute; left: 50%; top: 50%; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%;
        background: radial-gradient(circle at 36% 32%, #eafff5 0%, #6ce8ac 55%, #16804c 100%);
        border: 2px solid rgba(255,255,255,0.68); box-shadow: 0 4px 14px rgba(0,0,0,0.55), 0 0 12px rgba(38, 240, 138, 0.38);
      }

      /* BOTTOM-RIGHT SLASH BUTTON */
      .m2-slash-wrap {
        position: fixed; right: max(22px, env(safe-area-inset-right)); bottom: max(22px, env(safe-area-inset-bottom));
        width: 94px; height: 94px; pointer-events: auto; touch-action: none;
      }
      .m2-slash-btn {
        width: 100%; height: 100%; border-radius: 50%; position: relative;
        background: radial-gradient(circle at 50% 42%, rgba(20, 44, 38, 0.90) 0%, rgba(9, 18, 26, 0.96) 100%);
        border: 2px solid rgba(38, 240, 138, 0.72);
        box-shadow: 0 8px 24px rgba(0,0,0,0.55), 0 0 18px rgba(38, 240, 138, 0.28);
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; cursor: pointer;
      }
      .m2-slash-btn:active { transform: scale(0.92); }
      .m2-slash-btn.empty { border-color: rgba(140, 165, 184, 0.34); opacity: 0.76; }
      .m2-slash-svg { position: absolute; inset: -4px; width: calc(100% + 8px); height: calc(100% + 8px); transform: rotate(-90deg); pointer-events: none; }
      .m2-slash-label { font-family: Georgia, serif; font-weight: 800; font-size: 13px; letter-spacing: 0.14em; color: #f2fff8; }
      .m2-slash-pips { display: flex; gap: 6px; }
      .m2-pip { width: 8px; height: 8px; border-radius: 50%; background: #26f08a; box-shadow: 0 0 8px #26f08a; }
      .m2-pip.off { background: rgba(255,255,255,0.16); box-shadow: none; }

      .m2-wmarker { position: fixed; transform: translate(-50%, -100%); pointer-events: none; display: flex; flex-direction: column; align-items: center; gap: 3px; }
      .m2-wbadge { font-weight: 900; font-size: 16px; line-height: 1; text-shadow: 0 2px 6px rgba(0,0,0,0.9); }
      .m2-whp-track { width: 48px; height: 5px; border-radius: 99px; background: rgba(8, 12, 18, 0.85); border: 1px solid rgba(255,255,255,0.22); overflow: hidden; }
      .m2-whp-fill { height: 100%; background: linear-gradient(90deg, #ff385c, #ff708c); }
      .m2-float-txt {
        position: fixed; transform: translate(-50%, -50%); pointer-events: none;
        font-weight: 900; font-size: 15px; letter-spacing: 0.04em; text-shadow: 0 2px 8px rgba(0,0,0,0.92); white-space: nowrap;
        animation: m2FloatUp 0.88s ease-out forwards;
      }
      @keyframes m2FloatUp {
        0% { opacity: 1; transform: translate(-50%, -50%) scale(1.15); }
        100% { opacity: 0; transform: translate(-50%, -180%) scale(0.92); }
      }

      /* MODALS & ARMORY SHOP */
      .m2-modal {
        position: fixed; inset: 0; z-index: 55; background: rgba(4, 8, 14, 0.74); backdrop-filter: blur(8px);
        display: none; align-items: center; justify-content: center; pointer-events: auto; padding: 14px;
      }
      .m2-modal.open { display: flex; }
      .m2-card {
        width: min(380px, 92vw); max-height: 90vh; overflow-y: auto; padding: 18px 20px; border-radius: 16px;
        background: rgba(12, 19, 29, 0.96); border: 1px solid rgba(52, 232, 146, 0.36);
        box-shadow: 0 18px 48px rgba(0,0,0,0.72); text-align: center;
      }
      .m2-card.shop-wide { width: min(490px, 94vw); text-align: left; }
      .m2-card h3 { margin: 0 0 6px; font-family: Georgia, serif; font-size: 19px; letter-spacing: 0.11em; color: #f2f8fc; }
      .m2-card p { margin: 0 0 12px; font-size: 12px; color: #9db2c6; line-height: 1.42; }
      .sh-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
      .sh-sec-lbl { font-size: 10px; font-weight: 800; letter-spacing: 0.16em; color: #7fa2be; margin: 10px 0 6px; }
      .sh-list { display: flex; flex-direction: column; gap: 7px; }
      .sh-row {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        padding: 8px 11px; border-radius: 10px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08);
      }
      .sh-name { font-size: 12px; font-weight: 800; color: #eaf4fb; display: flex; align-items: center; gap: 8px; }
      .sh-desc { font-size: 11px; color: #91a8be; margin-top: 2px; }
      .sh-pips { display: inline-flex; gap: 3px; }
      .sh-pip { width: 7px; height: 7px; border-radius: 2px; background: rgba(255,255,255,0.14); }
      .sh-pip.on { background: #26f08a; box-shadow: 0 0 6px #26f08a; }
      .sh-buy {
        min-width: 72px; padding: 7px 10px; border-radius: 8px; border: 1px solid #f5b324;
        background: rgba(245, 179, 36, 0.18); color: #ffe388; font-weight: 800; font-size: 12px; cursor: pointer;
      }
      .sh-buy.disabled { opacity: 0.42; border-color: rgba(255,255,255,0.18); color: #99aec2; }
      .sh-auras { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; margin-bottom: 14px; }
      .sh-aura-btn {
        padding: 9px 6px; border-radius: 10px; border: 1px solid rgba(164, 198, 224, 0.22);
        background: rgba(255,255,255,0.04); color: #dce7f2; cursor: pointer;
        display: flex; flex-direction: column; align-items: center; gap: 4px;
      }
      .sh-aura-btn.active { border-color: #26f08a; background: rgba(38, 240, 138, 0.16); }
      .sh-aura-btn.disabled { opacity: 0.48; }
      .sh-aura-dot { width: 16px; height: 16px; border-radius: 50%; }
      .sh-aura-title { font-size: 10px; font-weight: 800; letter-spacing: 0.05em; }
      .sh-aura-tag { font-size: 10px; font-weight: 700; color: #ffe388; }

      .m2-tier-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-bottom: 14px; }
      .m2-tier-btn {
        padding: 9px 4px; border-radius: 8px; border: 1px solid rgba(164, 198, 224, 0.24);
        background: rgba(255,255,255,0.05); color: #dce7f2; font-size: 11px; font-weight: 800; cursor: pointer;
      }
      .m2-tier-btn.active { background: rgba(38, 240, 138, 0.22); border-color: #26f08a; color: #b8ffda; }
      .m2-stats-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 14px; text-align: left; }
      .m2-stat-cell { padding: 8px 10px; border-radius: 10px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); }
      .m2-stat-lbl { font-size: 10px; color: #8da4b8; letter-spacing: 0.08em; }
      .m2-stat-num { font-size: 16px; font-weight: 800; color: #f2faf6; margin-top: 2px; }
      .m2-btn-row { display: flex; flex-direction: column; gap: 8px; }
      .m2-primary-btn {
        width: 100%; padding: 11px; border-radius: 10px; border: 1px solid #26f08a;
        background: linear-gradient(180deg, #1ed678 0%, #109451 100%); color: #05120b;
        font-weight: 900; font-size: 13px; letter-spacing: 0.1em; cursor: pointer;
      }
      .m2-secondary-btn {
        width: 100%; padding: 10px; border-radius: 10px; border: 1px solid rgba(164, 198, 224, 0.28);
        background: rgba(255,255,255,0.06); color: #dce7f2; font-weight: 700; font-size: 12px; letter-spacing: 0.08em; cursor: pointer;
      }
    `;
    document.head.appendChild(style);
  }

  private buildMarkup(): string {
    return `
      <div class="m2-dmg-flash" id="m2-dmg-flash"></div>
      <div class="m2-world-layer" id="m2-world-layer"></div>

      <div class="m2-loading" id="m2-loading">
        <div class="m2-loading-title">GREEN REAPER</div>
        <div class="m2-loading-sub">LOADING REAL-3D GRAVEYARD SANCTUARY…</div>
        <div class="m2-loading-track"><div class="m2-loading-fill" id="m2-loading-fill"></div></div>
      </div>

      <!-- LIVE 3D MAIN MENU OVERLAY (Left column; right 60% shows full unclipped animated 3D Reaper!) -->
      <div class="m4-menu" id="m4-menu">
        <div class="m4-menu-col">
          <div class="m4-kicker">DARK FANTASY 3D ACTION</div>
          <h1 class="m4-title">GREEN<br/>REAPER</h1>
          <p class="m4-sub">Harvest 10 Smoke Souls across the acid graveyard, outmaneuver Shadow Witches, and survive the Faceless Warden.</p>
          <div class="m4-menu-meta">
            <div class="m4-gold-pill"><span class="m2-dot-gold"></span><span id="m4-menu-gold">120</span></div>
            <div class="m4-stats-line" id="m4-menu-stats">RUNS WON: 0 · WARDEN KILLS: 0</div>
          </div>
          <div class="m4-menu-btns">
            <button class="m4-play-btn" id="m4-play-btn">PLAY</button>
            <div class="m4-sec-row">
              <button class="m4-sec-btn" id="m4-shop-btn">ARMORY SHOP</button>
              <button class="m4-sec-btn" id="m4-menu-settings-btn">SETTINGS</button>
            </div>
          </div>
        </div>
      </div>

      <!-- GAMEPLAY HUD -->
      <div class="m2-gameplay-hud hidden" id="m2-gameplay-hud">
        <div class="m2-top-left">
          <div class="m2-hp-card">
            <div class="m2-hp-head">
              <span class="m2-hp-name">GREEN REAPER</span>
              <span class="m2-hp-val" id="m2-hp-text">3200 / 3200</span>
            </div>
            <div class="m2-hp-track"><div class="m2-hp-fill" id="m2-hp-fill"></div></div>
          </div>
          <div class="m2-seed" id="m2-seed-text">SEED #000000</div>
          <div class="m2-status-row" id="m2-status-row"></div>
        </div>

        <div class="m3-boss-bar" id="m3-boss-bar">
          <div class="m3-boss-head">
            <span class="m3-boss-name">THE FACELESS WARDEN</span>
            <span class="m3-boss-val" id="m3-boss-hp-text">14000 / 14000</span>
          </div>
          <div class="m3-boss-track"><div class="m3-boss-fill" id="m3-boss-hp-fill"></div></div>
        </div>

        <div class="m2-banner" id="m2-banner">HARVEST 10 SMOKE SOULS TO UNLOCK THE CRYPT PORTAL</div>

        <div class="m2-top-right">
          <div class="m2-counters">
            <div class="m2-chip"><span class="m2-dot-soul"></span><span id="m2-souls">0 / 10</span></div>
            <div class="m2-chip"><span class="m2-dot-gold"></span><span id="m2-gold">0</span></div>
            <button class="m2-icon-btn" id="m2-pause-btn" title="Pause">❚❚</button>
            <button class="m2-icon-btn" id="m2-settings-btn" title="Graphics Quality">⚙</button>
          </div>
          <div class="m2-minimap-box"><canvas id="m2-minimap" width="136" height="102"></canvas></div>
          <div class="m2-perf-mini" id="m2-perf-text">HIGH · 60 FPS</div>
        </div>

        <div class="m2-joy-zone" aria-hidden="true">
          <div class="m2-joy-base"><div class="m2-joy-inner"></div></div>
          <div class="m2-joy-knob" id="m2-joy-knob"></div>
        </div>

        <div class="m2-slash-wrap">
          <div class="m2-slash-btn" id="m2-slash-btn" role="button" aria-label="Dash Slash">
            <svg class="m2-slash-svg" viewBox="0 0 100 100">
              <circle cx="50" cy="50" r="46" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="4" />
              <circle id="m2-slash-ring" cx="50" cy="50" r="46" fill="none" stroke="#26f08a" stroke-width="4"
                stroke-dasharray="289" stroke-dashoffset="0" stroke-linecap="round" />
            </svg>
            <div class="m2-slash-label">SLASH</div>
            <div class="m2-slash-pips">
              <span class="m2-pip" id="m2-pip-0"></span>
              <span class="m2-pip" id="m2-pip-1"></span>
            </div>
          </div>
        </div>
      </div>

      <!-- ARMORY SHOP MODAL -->
      <div class="m2-modal" id="m4-shop-modal">
        <div class="m2-card shop-wide">
          <div class="sh-head">
            <h3>REAPER ARMORY</h3>
            <div class="m4-gold-pill"><span class="m2-dot-gold"></span><span id="m4-shop-gold">120</span></div>
          </div>
          <div class="sh-sec-lbl">PERMANENT UPGRADES</div>
          <div class="sh-list" id="m4-shop-upgrades"></div>
          <div class="sh-sec-lbl">SCYTHE & CLOAK 3D AURA SKINS</div>
          <div class="sh-auras" id="m4-shop-auras"></div>
          <button class="m2-secondary-btn" id="m4-shop-close">CLOSE ARMORY</button>
        </div>
      </div>

      <!-- GRAPHICS QUALITY MODAL -->
      <div class="m2-modal" id="m2-settings-modal">
        <div class="m2-card">
          <h3>GRAPHICS QUALITY</h3>
          <p>Real-time WebGL2 PBR lighting, shadows, puddles & bloom.</p>
          <div class="m2-tier-row">
            <button class="m2-tier-btn" data-tier="ultra">ULTRA</button>
            <button class="m2-tier-btn active" data-tier="high">HIGH</button>
            <button class="m2-tier-btn" data-tier="medium">MED</button>
            <button class="m2-tier-btn" data-tier="low">LOW</button>
          </div>
          <button class="m2-secondary-btn" id="m2-settings-close">DONE</button>
        </div>
      </div>

      <!-- PAUSE MODAL -->
      <div class="m2-modal" id="m2-pause-modal">
        <div class="m2-card">
          <h3>PAUSED</h3>
          <p>Harvest 10 Smoke Souls to open the North Crypt Escape Portal — or vanquish the Faceless Warden for +250 Gold.</p>
          <div class="m2-btn-row">
            <button class="m2-primary-btn" id="m2-resume-btn">RESUME RUN</button>
            <button class="m2-secondary-btn" id="m2-pause-restart">NEW GRAVEYARD SEED</button>
            <button class="m2-secondary-btn" id="m2-pause-menu">MAIN MENU & SHOP</button>
          </div>
        </div>
      </div>

      <!-- VICTORY / DEFEAT MODAL -->
      <div class="m2-modal" id="m2-end-modal">
        <div class="m2-card">
          <h3 id="m2-end-title">ESCAPE COMPLETE</h3>
          <p id="m2-end-sub">Your looted Gold has been banked in the Armory!</p>
          <div class="m2-stats-grid" id="m2-end-stats"></div>
          <div class="m2-btn-row">
            <button class="m2-primary-btn" id="m2-play-again">PLAY NEW SEED</button>
            <button class="m2-secondary-btn" id="m2-end-menu">MAIN MENU & ARMORY SHOP</button>
          </div>
        </div>
      </div>
    `;
  }

  private bindElements(): void {
    this.loadingEl = this.root.querySelector('#m2-loading')!;
    this.loadingBar = this.root.querySelector('#m2-loading-fill')!;
    this.gameplayHudEl = this.root.querySelector('#m2-gameplay-hud')!;
    this.menuOverlayEl = this.root.querySelector('#m4-menu')!;
    this.menuGoldEl = this.root.querySelector('#m4-menu-gold')!;
    this.menuStatsEl = this.root.querySelector('#m4-menu-stats')!;

    this.hpFill = this.root.querySelector('#m2-hp-fill')!;
    this.hpText = this.root.querySelector('#m2-hp-text')!;
    this.seedText = this.root.querySelector('#m2-seed-text')!;
    this.soulCountEl = this.root.querySelector('#m2-souls')!;
    this.goldCountEl = this.root.querySelector('#m2-gold')!;
    this.statusRowEl = this.root.querySelector('#m2-status-row')!;
    this.perfText = this.root.querySelector('#m2-perf-text')!;
    this.bannerEl = this.root.querySelector('#m2-banner')!;
    this.damageFlashEl = this.root.querySelector('#m2-dmg-flash')!;
    this.worldLayer = this.root.querySelector('#m2-world-layer')!;

    this.bossBarEl = this.root.querySelector('#m3-boss-bar')!;
    this.bossHpFill = this.root.querySelector('#m3-boss-hp-fill')!;
    this.bossHpText = this.root.querySelector('#m3-boss-hp-text')!;

    this.joyKnob = this.root.querySelector('#m2-joy-knob')!;
    this.slashBtn = this.root.querySelector('#m2-slash-btn')!;
    this.slashRing = this.root.querySelector('#m2-slash-ring')! as unknown as SVGCircleElement;
    this.slashPips = [this.root.querySelector('#m2-pip-0')!, this.root.querySelector('#m2-pip-1')!];

    this.minimapCanvas = this.root.querySelector('#m2-minimap') as HTMLCanvasElement;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;

    this.shopModal = this.root.querySelector('#m4-shop-modal')!;
    this.shopGoldEl = this.root.querySelector('#m4-shop-gold')!;
    this.shopUpgradesList = this.root.querySelector('#m4-shop-upgrades')!;
    this.shopAurasList = this.root.querySelector('#m4-shop-auras')!;
    this.settingsModal = this.root.querySelector('#m2-settings-modal')!;
    this.pauseModal = this.root.querySelector('#m2-pause-modal')!;
    this.endModal = this.root.querySelector('#m2-end-modal')!;
    this.endTitle = this.root.querySelector('#m2-end-title')!;
    this.endSub = this.root.querySelector('#m2-end-sub')!;
    this.endStats = this.root.querySelector('#m2-end-stats')!;
  }

  private bindInteractions(): void {
    this.root.querySelector('#m4-play-btn')!.addEventListener('click', () => this.cb.onStartPlay());
    this.root.querySelector('#m4-shop-btn')!.addEventListener('click', () => this.openShop(true));
    this.root.querySelector('#m4-shop-close')!.addEventListener('click', () => this.openShop(false));
    this.shopModal.addEventListener('click', (e) => {
      if (e.target === this.shopModal) this.openShop(false);
    });
    this.root.querySelector('#m4-menu-settings-btn')!.addEventListener('click', () => this.settingsModal.classList.add('open'));

    let slashPid = -1;
    let sx0 = 0;
    let sy0 = 0;
    this.slashBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      slashPid = e.pointerId;
      sx0 = e.clientX;
      sy0 = e.clientY;
      this.slashBtn.setPointerCapture?.(e.pointerId);
    });
    const finishSlash = (e: PointerEvent) => {
      if (e.pointerId !== slashPid) return;
      e.stopPropagation();
      slashPid = -1;
      const dx = e.clientX - sx0;
      const dy = e.clientY - sy0;
      const len = Math.hypot(dx, dy);
      if (len > 14) this.cb.onDash(dx / len, dy / len);
      else this.cb.onDash(0, 0);
    };
    this.slashBtn.addEventListener('pointerup', finishSlash);
    this.slashBtn.addEventListener('pointercancel', finishSlash);

    this.root.querySelector('#m2-settings-btn')!.addEventListener('click', () => this.settingsModal.classList.add('open'));
    this.root.querySelector('#m2-settings-close')!.addEventListener('click', () => this.settingsModal.classList.remove('open'));
    this.settingsModal.addEventListener('click', (e) => {
      if (e.target === this.settingsModal) this.settingsModal.classList.remove('open');
    });

    this.root.querySelectorAll('.m2-tier-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tier = (btn as HTMLElement).dataset.tier as QualityTier;
        this.setActiveTierUI(tier);
        this.cb.onQualityChange(tier);
      });
    });

    this.root.querySelector('#m2-pause-btn')!.addEventListener('click', () => this.cb.onTogglePause());
    this.root.querySelector('#m2-resume-btn')!.addEventListener('click', () => this.cb.onTogglePause());
    this.root.querySelector('#m2-pause-restart')!.addEventListener('click', () => {
      this.pauseModal.classList.remove('open');
      this.cb.onRestartNewSeed();
    });
    this.root.querySelector('#m2-pause-menu')!.addEventListener('click', () => {
      this.pauseModal.classList.remove('open');
      this.cb.onReturnToMenu();
    });
    this.root.querySelector('#m2-play-again')!.addEventListener('click', () => {
      this.endModal.classList.remove('open');
      this.cb.onRestartNewSeed();
    });
    this.root.querySelector('#m2-end-menu')!.addEventListener('click', () => {
      this.endModal.classList.remove('open');
      this.cb.onReturnToMenu();
    });
  }

  setLoadProgress(f: number): void {
    this.loadingBar.style.width = `${Math.max(4, Math.min(100, Math.round(f * 100)))}%`;
  }

  hideLoading(): void {
    this.loadingEl.classList.add('hidden');
  }

  setActiveTierUI(tier: QualityTier): void {
    this.root.querySelectorAll('.m2-tier-btn').forEach((b) => {
      b.classList.toggle('active', (b as HTMLElement).dataset.tier === tier);
    });
  }

  setPaused(paused: boolean): void {
    this.pauseModal.classList.toggle('open', paused);
  }

  showBanner(text: string, durationSec = 3.0): void {
    this.bannerEl.textContent = text;
    this.bannerEl.classList.add('show');
    this.bannerTimer = durationSec;
  }

  flashDamage(): void {
    this.damageFlashEl.style.opacity = '1';
    window.setTimeout(() => {
      this.damageFlashEl.style.opacity = '0';
    }, 150);
  }

  spawnFloatingText(screenX: number, screenY: number, text: string, color = '#52ffab'): void {
    const el = document.createElement('div');
    el.className = 'm2-float-txt';
    el.style.left = `${screenX}px`;
    el.style.top = `${screenY}px`;
    el.style.color = color;
    el.textContent = text;
    this.worldLayer.appendChild(el);
    window.setTimeout(() => el.remove(), 880);
  }

  showEndScreen(victory: boolean, stats: { souls: number; gold: number; witchesSlain: number; bossDefeated: boolean; seconds: number }): void {
    this.endTitle.textContent = victory ? 'GRAVEYARD ESCAPED' : 'REAPER FALLEN';
    this.endTitle.style.color = victory ? '#52ffab' : '#ff6b7a';
    this.endSub.textContent = victory
      ? `Victory! +${stats.gold} Gold banked in the Armory Shop.`
      : `The shadows claimed you, but +${stats.gold} Gold was banked for Armory upgrades!`;
    const mins = Math.floor(stats.seconds / 60);
    const secs = Math.floor(stats.seconds % 60);
    this.endStats.innerHTML = `
      <div class="m2-stat-cell"><div class="m2-stat-lbl">SMOKE SOULS</div><div class="m2-stat-num">${stats.souls} / 10</div></div>
      <div class="m2-stat-cell"><div class="m2-stat-lbl">WARDEN BOSS</div><div class="m2-stat-num">${stats.bossDefeated ? 'VANQUISHED' : 'SURVIVED'}</div></div>
      <div class="m2-stat-cell"><div class="m2-stat-lbl">WITCHES SLAIN</div><div class="m2-stat-num">${stats.witchesSlain}</div></div>
      <div class="m2-stat-cell"><div class="m2-stat-lbl">GOLD BANKED (${mins}:${secs.toString().padStart(2, '0')})</div><div class="m2-stat-num">+${stats.gold}</div></div>
    `;
    this.endModal.classList.add('open');
  }

  hideEndScreen(): void {
    this.endModal.classList.remove('open');
  }

  updateWorldMarkers(markers: WorldMarker[]): void {
    const activeIds = new Set<string>();
    for (const m of markers) {
      if (!m.visible) continue;
      activeIds.add(m.id);
      let el = this.markerEls.get(m.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'm2-wmarker';
        el.innerHTML = `<div class="m2-wbadge"></div><div class="m2-whp-track"><div class="m2-whp-fill"></div></div>`;
        this.worldLayer.appendChild(el);
        this.markerEls.set(m.id, el);
      }
      el.style.left = `${m.screenX}px`;
      el.style.top = `${m.screenY}px`;
      const badgeEl = el.children[0] as HTMLElement;
      const trackEl = el.children[1] as HTMLElement;
      const fillEl = trackEl.children[0] as HTMLElement;
      badgeEl.textContent = m.badge ?? '';
      badgeEl.style.color = m.accentColor ?? '#ff526b';
      badgeEl.style.display = m.badge ? 'block' : 'none';
      if (m.hpRatio !== undefined && m.hpRatio < 0.995) {
        trackEl.style.display = 'block';
        fillEl.style.width = `${Math.max(0, Math.min(100, m.hpRatio * 100))}%`;
      } else {
        trackEl.style.display = 'none';
      }
    }
    for (const [id, el] of this.markerEls.entries()) {
      if (!activeIds.has(id)) {
        el.remove();
        this.markerEls.delete(id);
      }
    }
  }

  updateFrame(
    dt: number,
    state: {
      hp: number;
      maxHp: number;
      souls: number;
      gold: number;
      charges: number;
      rechargeRatio: number;
      joyX: number;
      joyY: number;
      hiddenInBush: boolean;
      inAcid: boolean;
      chilled: boolean;
      bossActive: boolean;
      bossHp: number;
      bossMaxHp: number;
      fps: number;
      calls: number;
      quality: QualityTier;
      minimap: MinimapEntityState;
    }
  ): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerEl.classList.remove('show');
    }

    const hpPct = Math.max(0, Math.min(100, (state.hp / state.maxHp) * 100));
    this.hpFill.style.width = `${hpPct}%`;
    this.hpFill.style.background =
      hpPct > 35 ? 'linear-gradient(90deg, #10b968, #34f798)' : 'linear-gradient(90deg, #d62839, #ff5e6c)';
    this.hpText.textContent = `${Math.ceil(state.hp)} / ${state.maxHp}`;
    this.soulCountEl.textContent = `${state.souls} / 10`;
    this.goldCountEl.textContent = `${state.gold}`;

    // Boss HP bar
    this.bossBarEl.classList.toggle('show', state.bossActive && state.bossHp > 0);
    if (state.bossActive) {
      const bp = Math.max(0, Math.min(100, (state.bossHp / state.bossMaxHp) * 100));
      this.bossHpFill.style.width = `${bp}%`;
      this.bossHpText.textContent = `${Math.ceil(state.bossHp)} / ${state.bossMaxHp}`;
    }

    let statusHtml = '';
    if (state.hiddenInBush) statusHtml += `<div class="m2-pill-status hidden-bush">● HIDDEN IN BUSH</div>`;
    if (state.inAcid) statusHtml += `<div class="m2-pill-status acid-burn">▲ ACID BURN</div>`;
    if (state.chilled) statusHtml += `<div class="m2-pill-status chilled">❄ CHILLED</div>`;
    if (this.statusRowEl.innerHTML !== statusHtml) this.statusRowEl.innerHTML = statusHtml;

    this.joyKnob.style.transform = `translate(${state.joyX * 38}px, ${state.joyY * 38}px)`;

    this.slashBtn.classList.toggle('empty', state.charges <= 0);
    this.slashPips[0].classList.toggle('off', state.charges < 1);
    this.slashPips[1].classList.toggle('off', state.charges < 2);
    const offset = state.charges >= 2 ? 0 : 289 * (1 - state.rechargeRatio);
    this.slashRing.style.strokeDashoffset = `${offset.toFixed(1)}`;
    this.perfText.textContent = `${state.quality.toUpperCase()} · ${Math.round(state.fps)} FPS · ${state.calls} CALLS`;

    this.drawMinimap(state.minimap);
  }

  private drawMinimap(mm: MinimapEntityState): void {
    const world = this.worldRef;
    if (!world) return;
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;

    const toMx = (wx: number) => ((wx + world.halfW) / (world.halfW * 2)) * (w - 10) + 5;
    const toMy = (wz: number) => ((wz + world.halfH) / (world.halfH * 2)) * (h - 10) + 5;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#09121c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(130, 175, 210, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    // Acid river
    ctx.beginPath();
    for (let i = 0; i < world.riverPoints.length; i++) {
      const rp = world.riverPoints[i];
      if (i === 0) ctx.moveTo(toMx(rp.x), toMy(rp.z));
      else ctx.lineTo(toMx(rp.x), toMy(rp.z));
    }
    ctx.strokeStyle = 'rgba(168, 240, 34, 0.85)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Stone bridges
    ctx.fillStyle = '#b4c5d6';
    for (const br of world.bridges) {
      ctx.save();
      ctx.translate(toMx(br.x), toMy(br.z));
      ctx.rotate(-br.yaw);
      ctx.fillRect(-5, -3.5, 10, 7);
      ctx.restore();
    }

    // North Crypt & Unlocked Escape Portal!
    ctx.fillStyle = '#6c859e';
    ctx.fillRect(toMx(world.cryptPos.x) - 5, toMy(world.cryptPos.z) - 4, 10, 8);
    if (mm.portal?.unlocked) {
      ctx.strokeStyle = '#48ffa2';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(toMx(mm.portal.x), toMy(mm.portal.z), 5.2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Bushes & Chests
    ctx.fillStyle = 'rgba(28, 138, 92, 0.72)';
    for (const b of world.bushes) {
      ctx.beginPath();
      ctx.arc(toMx(b.x), toMy(b.z), 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const ch of mm.chests) {
      if (ch.opened) continue;
      ctx.fillStyle = '#ffcb38';
      ctx.fillRect(toMx(ch.x) - 2.5, toMy(ch.z) - 2.5, 5, 5);
    }

    // Smoke Souls
    for (const s of mm.souls) {
      if (s.collected) continue;
      ctx.fillStyle = 'rgba(64, 255, 168, 0.34)';
      ctx.beginPath();
      ctx.arc(toMx(s.x), toMy(s.z), 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d8fff0';
      ctx.beginPath();
      ctx.arc(toMx(s.x), toMy(s.z), 2.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Shadow Witches (color-coded by variant)
    for (const wt of mm.witches) {
      if (!wt.alive) continue;
      const wx = toMx(wt.x);
      const wy = toMy(wt.z);
      const col = wt.variant === 'violet' ? '#c864ff' : wt.variant === 'yellow' ? '#eeff34' : '#28f2ff';
      if (wt.alerted) {
        ctx.strokeStyle = '#ff445a';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(wx, wy, 4.4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(wx, wy, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // FACELESS WARDEN BOSS (Prominent Crimson Diamond + Halo so player ALWAYS spots the Boss!)
    if (mm.boss && mm.boss.alive) {
      const bx = toMx(mm.boss.x);
      const by = toMy(mm.boss.z);
      ctx.fillStyle = 'rgba(255, 42, 128, 0.36)';
      ctx.beginPath();
      ctx.arc(bx, by, 7.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(Math.PI * 0.25);
      ctx.fillStyle = '#ff2880';
      ctx.strokeStyle = '#ffe2f4';
      ctx.lineWidth = 1.2;
      ctx.fillRect(-3.6, -3.6, 7.2, 7.2);
      ctx.strokeRect(-3.6, -3.6, 7.2, 7.2);
      ctx.restore();
    }

    // Green Reaper directional chevron
    const px = toMx(mm.playerX);
    const py = toMy(mm.playerZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(Math.atan2(Math.sin(mm.playerYaw), Math.cos(mm.playerYaw)));
    ctx.fillStyle = '#38ff98';
    ctx.strokeStyle = '#04120b';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, 5.2);
    ctx.lineTo(-3.6, -3.5);
    ctx.lineTo(0, -1.6);
    ctx.lineTo(3.6, -3.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
