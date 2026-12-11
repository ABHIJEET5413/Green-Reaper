import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { AudioManager } from '../engine/AudioManager';
import { BALANCE } from '../engine/balance';
import { Haptics } from '../engine/Haptics';
import { InputManager, type InputState } from '../engine/InputManager';
import { SaveManager } from '../engine/SaveManager';
import { generateRandomSeed } from '../engine/SeededPRNG';
import type { GameSettings, WitchVariant } from '../types/balance';
import { GameUI, type HunterIndicator } from '../ui/GameUI';
import { CollisionWorld } from '../world/CollisionWorld';
import { generateGraveyardMap, type BushSpot, type GeneratedMap } from '../world/MapGenerator';
import {
  buildCoffinChest3D,
  buildFacelessWarden3D,
  buildGreenReaper3D,
  buildShadowClone3D,
  buildSmokeSoul3D,
  buildWitch3D,
  type CoffinChestRig3D,
  type ReaperRig3D,
  type ShadowCloneRig3D,
  type SmokeSoulRig3D,
  type WardenRig3D,
  type WitchRig3D,
} from './CharacterModels';
import { TextureBank3D } from './TextureBank3D';
import { VfxSystem3D } from './Vfx3D';
import { World3D, WORLD_UNIT } from './World3D';

export type ScreenPhase = 'loading' | 'menu' | 'intro' | 'playing' | 'paused' | 'dying' | 'victory_cin' | 'results';
type ReaperState = 'idle' | 'run' | 'dash_anticipation' | 'dash_slash' | 'dash_follow' | 'dying' | 'dead' | 'victory';
type WitchState = 'patrol' | 'alert' | 'investigate' | 'chase' | 'attack' | 'return' | 'dying' | 'dead';
type WardenState = 'patrol' | 'chase' | 'telegraph_wavy' | 'summon_clones' | 'dying' | 'dead';

interface WitchActor {
  id: number;
  variant: WitchVariant;
  accentHex: number;
  accentCss: string;
  rig: WitchRig3D;
  x: number; // logical px
  y: number;
  vx: number;
  vy: number;
  yaw: number;
  facingX: number;
  facingY: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  state: WitchState;
  patrolPoints: Array<{ x: number; y: number }>;
  patrolIndex: number;
  lastKnownX: number;
  lastKnownY: number;
  alertTimer: number;
  searchTimer: number;
  rangedCooldown: number;
  meleeCooldown: number;
  windupTimer: number;
  pendingAttack: 'none' | 'bolt' | 'claw';
  hurtFlash: number;
  dissolveTimer: number;
  hoverPhase: number;
  sawReaperLastFrame: boolean;
  watchedReaperHide: boolean;
  lastHitSlashId: number;
}

interface ShadowCloneActor {
  id: number;
  rig: ShadowCloneRig3D;
  x: number;
  y: number;
  yaw: number;
  alive: boolean;
  age: number;
  smokeTimer: number;
}

interface SoulActor {
  id: number;
  x: number;
  y: number;
  collected: boolean;
  pulling: boolean;
  bobPhase: number;
  rig: SmokeSoulRig3D;
  trailTimer: number;
}

interface ChestActor {
  id: number;
  x: number;
  y: number;
  opened: boolean;
  openProgress: number;
  lidAngle: number;
  rig: CoffinChestRig3D;
}

interface CoinActor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  value: number;
  age: number;
  mesh: THREE.Mesh;
}

interface BoltActor {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  color: number;
  age: number;
  life: number;
  mesh: THREE.Mesh;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * Math.min(1, t);
}

const WITCH_META: Record<WitchVariant, { hex: number; css: string }> = {
  violet: { hex: 0xb84dff, css: '#b84dff' },
  yellow: { hex: 0xd9ff3b, css: '#d9ff3b' },
  teal: { hex: 0x2ce6d6, css: '#2ce6d6' },
};

export class GameController3D {
  private renderer!: THREE.WebGLRenderer;
  private composer!: EffectComposer;
  private bloomPass!: UnrealBloomPass;
  private useBloom = true;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private moonLight!: THREE.DirectionalLight;

  private bank = new TextureBank3D();
  private saveManager = new SaveManager();
  private audio = new AudioManager();
  private haptics = new Haptics();
  private input!: InputManager;
  private vfx!: VfxSystem3D;
  private world3D!: World3D;
  private ui!: GameUI;

  private entitiesGroup = new THREE.Group();
  private boltsGroup = new THREE.Group();
  private victorySwirlGroup = new THREE.Group();
  private victorySwirlSouls: SmokeSoulRig3D[] = [];

  private phase: ScreenPhase = 'loading';
  private map: GeneratedMap | null = null;
  private collision: CollisionWorld | null = null;

  // --- GREEN REAPER 3D STATE ---
  private reaperRig!: ReaperRig3D;
  private reaperX = 0;
  private reaperY = 0;
  private reaperVx = 0;
  private reaperVy = 0;
  private reaperYaw = 0;
  private reaperFacingX = 1;
  private reaperFacingY = 0;
  private reaperFlipSign = 1;
  private reaperHp = BALANCE.reaper.maxHp;
  private reaperAlive = true;
  private reaperState: ReaperState = 'idle';
  private dashCharges = BALANCE.reaper.maxDashCharges;
  private dashRechargeTimer = 0;
  private isDashing = false;
  private dashDirX = 0;
  private dashDirY = 1;
  private dashPhaseTimer = 0;
  private dashQueuedChain = false;
  private slashAttackId = 0;
  private afterimageTimer = 0;
  private inAcid = false;
  private hiddenInBush = false;
  private currentBush: BushSpot | null = null;
  private attackRevealTimer = 0;
  private timeSinceDamaged = BALANCE.reaper.regenDelaySec;
  private isRegenerating = false;
  private invulnTimer = 0;
  private hurtFlashTimer = 0;
  private acidTickVfxTimer = 0;
  private footstepTimer = 0;
  private deathTimer = 0;
  private deathSmokeTimer = 0;
  private deathCompleted = false;
  private runCycle = 0;

  // --- ENEMIES & BOSS ---
  private witches: WitchActor[] = [];
  private wardenRig: WardenRig3D | null = null;
  private wardenX = 0;
  private wardenY = 0;
  private wardenYaw = 0;
  private wardenFacingX = 0;
  private wardenFacingY = 1;
  private wardenHp = BALANCE.warden.maxHp;
  private wardenAlive = true;
  private wardenAwakened = false;
  private wardenState: WardenState = 'patrol';
  private wardenPatrol: Array<{ x: number; y: number }> = [];
  private wardenPatrolIdx = 0;
  private wardenBlastCd = 1.6;
  private wardenCloneCd = 8.5;
  private wardenStateTimer = 0;
  private wardenAimX = 1;
  private wardenAimY = 0;
  private wardenStepTimer = 0;
  private wardenHemSmokeTimer = 0;
  private wardenHurtFlash = 0;
  private wardenDissolveTimer = 0;
  private wardenLastSlashId = -1;
  private wardenCloneUsesLeft = BALANCE.warden.shadowCloneMaxUsesPerMatch;
  private wardenClones: ShadowCloneActor[] = [];
  private nextCloneId = 1;

  // --- OBJECTIVES & PROJECTILES ---
  private souls: SoulActor[] = [];
  private chests: ChestActor[] = [];
  private coins: CoinActor[] = [];
  private bolts: BoltActor[] = [];

  // --- CAMERA & CINEMATICS ---
  private camLookX = 0;
  private camLookZ = 0;
  private lookAheadX = 0;
  private lookAheadZ = 0;
  private shakeTrauma = 0;
  private zoomPulse = 0;
  private introTimer = 0;
  private introSwellPlayed = false;
  private victoryTimer = 0;

  // --- TELEMETRY & LOOP ---
  private matchTimeSec = 0;
  private soulsCollected = 0;
  private coinsEarnedThisMatch = 0;
  private witchesDefeated = 0;
  private wardenDefeated = false;
  private totalTime = 0;
  private hitStopTimer = 0;
  private deathSlowMoTimer = 0;
  private desaturateAmount = 0;
  private minimapAccum = 0;
  private lastFrameMs = 0;
  private frameAccumSec = 0;
  private fpsSamples: number[] = [];
  private rafId = 0;

  // Reusable projection vector (zero GC)
  private projVec = new THREE.Vector3();

  constructor(private canvasHost: HTMLElement, private uiRoot: HTMLElement) {}

  async init(): Promise<void> {
    this.ui = new GameUI(this.uiRoot, {
      onPlay: () => {
        this.audio.unlock();
        this.startNewMatch();
      },
      onRetry: () => {
        this.audio.unlock();
        this.startNewMatch();
      },
      onResume: () => this.setPaused(false),
      onQuitToMenu: () => this.returnToMenu(),
      onPauseClick: () => this.togglePause(),
      onSkipIntro: () => this.skipIntro(),
      onDashTrigger: (dx, dy) => this.input.triggerDashFromButton(dx, dy),
      onSettingsChanged: (patch) => this.applySettings(patch),
      onUiClick: () => {
        this.audio.unlock();
        this.audio.playSfx('ui_click', 0.65, 0.04);
        this.haptics.uiTap();
      },
    });
    this.ui.setLoadProgress(0.25);

    // 1. Initialize Crisp Full-DPR Three.js WebGL2 Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setClearColor(0x061219, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.canvasHost.appendChild(this.renderer.domElement);

    // 1b. Preload all 35 AAA HD-2.5D sprites, normal maps & selective HDR emissive masks offline!
    await this.bank.preloadAll(this.renderer, (frac) => {
      this.ui.setLoadProgress(0.25 + frac * 0.55);
    });

    // 2. Scene, Atmospheric Haunted Fog & Studio Gothic Moonlit Lighting Rig
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x061219);
    this.scene.fog = new THREE.FogExp2(0x071720, 0.0155);

    const hemi = new THREE.HemisphereLight(0x9ff5f0, 0x16313d, 1.48);
    this.scene.add(hemi);

    this.moonLight = new THREE.DirectionalLight(0xc2faf7, 2.05);
    this.moonLight.position.set(16, 26, -12);
    this.moonLight.castShadow = true;
    this.moonLight.shadow.mapSize.set(1024, 1024);
    this.moonLight.shadow.camera.near = 2;
    this.moonLight.shadow.camera.far = 70;
    const shBound = 19;
    this.moonLight.shadow.camera.left = -shBound;
    this.moonLight.shadow.camera.right = shBound;
    this.moonLight.shadow.camera.top = shBound;
    this.moonLight.shadow.camera.bottom = -shBound;
    this.moonLight.shadow.bias = -0.0007;
    this.scene.add(this.moonLight, this.moonLight.target);

    // Subtle toxic emerald gothic rim light from back-left
    const rimLight = new THREE.DirectionalLight(0x39ff88, 0.48);
    rimLight.position.set(-14, 12, 16);
    this.scene.add(rimLight);

    // 3. Elevated 3/4 Brawl-Stars Perspective Camera (WIDE TACTICAL VISIBILITY!)
    const w = Math.max(1, this.canvasHost.clientWidth);
    const h = Math.max(1, this.canvasHost.clientHeight);
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.5, 160);

    // 3b. Selective Half-Res HDR Bloom Post-Processing (AAA Unreal/Unity pattern: crisp bloom at locked 60 FPS!)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
      0.38,
      0.42,
      0.86
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // 4. Core 3D Systems
    this.vfx = new VfxSystem3D(this.bank, 280);
    this.world3D = new World3D(this.vfx, this.bank);
    this.scene.add(this.world3D.root, this.entitiesGroup, this.boltsGroup, this.vfx.group, this.victorySwirlGroup);

    // Pre-allocate glowing 3D enemy magic bolt pool (outer aura + hot bright core!)
    const boltGeo = new THREE.SphereGeometry(0.24, 10, 10);
    for (let i = 0; i < 32; i++) {
      const mesh = new THREE.Mesh(
        boltGeo,
        new THREE.MeshBasicMaterial({ color: 0xb84dff })
      );
      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.bank.glowHalo,
          color: 0xffffff,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      halo.scale.set(1.15, 1.15, 1);
      mesh.add(halo);
      mesh.visible = false;
      this.boltsGroup.add(mesh);
      this.bolts.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        radius: 11,
        damage: 700,
        color: 0xb84dff,
        age: 0,
        life: 2,
        mesh,
      });
    }

    this.ui.setLoadProgress(0.88);

    // 5. Input & Resize
    this.input = new InputManager(this.canvasHost);
    this.input.setCallbacks(
      () => this.handleBackOrEsc(),
      () => {
        const cur = this.saveManager.getSettings().showMinimap;
        this.applySettings({ showMinimap: !cur });
      }
    );

    window.addEventListener('resize', () => this.onResize());
    this.applySettings(this.saveManager.getSettings());
    this.onResize();

    this.ui.syncSaveData(this.saveManager.getData());
    this.ui.setLoadProgress(1);
    this.ui.hideLoading();

    const unlockOnce = () => {
      this.audio.unlock();
      if (this.phase === 'menu') this.audio.setMode('menu');
    };
    window.addEventListener('pointerdown', unlockOnce, { once: true });
    window.addEventListener('keydown', unlockOnce, { once: true });

    const win = window as unknown as Record<string, unknown>;
    win.__greenReaperBack = () => this.handleBackOrEsc();
    win.__greenReaperPause = () => {
      if (this.phase === 'playing') this.setPaused(true);
    };
    win.__greenReaperDebug = this.buildDebugApi();

    this.returnToMenu();
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  private onResize(): void {
    const w = Math.max(1, this.canvasHost.clientWidth);
    const h = Math.max(1, this.canvasHost.clientHeight);
    this.camera.aspect = w / h;
    this.camera.fov = w / h > 1.95 ? 46 : 42;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
      this.bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    }
  }

  private renderScene(): void {
    if (this.useBloom && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private applySettings(patch: Partial<GameSettings>): void {
    this.saveManager.updateSettings(patch);
    const s = this.saveManager.getSettings();

    this.audio.setVolumes(s.musicVolume, s.sfxVolume);
    this.haptics.setEnabled(s.hapticsEnabled);
    this.input.setJoystickSize(s.joystickSize);
    this.world3D.setQuality(s.quality);

    if (s.quality === 'high') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      this.renderer.shadowMap.enabled = true;
      this.useBloom = true;
      if (this.bloomPass) {
        this.bloomPass.strength = 0.38;
        this.bloomPass.radius = 0.42;
        this.bloomPass.threshold = 0.86;
      }
      this.vfx.setMaxParticles(240);
    } else if (s.quality === 'medium') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.05));
      this.renderer.shadowMap.enabled = true;
      this.useBloom = true;
      if (this.bloomPass) {
        this.bloomPass.strength = 0.24;
        this.bloomPass.radius = 0.34;
        this.bloomPass.threshold = 0.90;
      }
      this.vfx.setMaxParticles(150);
    } else {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 0.9));
      this.renderer.shadowMap.enabled = false;
      this.useBloom = false;
      this.vfx.setMaxParticles(80);
    }

    this.onResize();
    this.ui.syncSaveData(this.saveManager.getData());
  }

  private handleBackOrEsc(): void {
    if (this.phase === 'playing') this.setPaused(true);
    else if (this.phase === 'paused') this.setPaused(false);
    else if (this.phase === 'intro') this.skipIntro();
    else if (this.phase === 'menu') this.ui.hideModals();
  }

  private togglePause(): void {
    if (this.phase === 'playing') this.setPaused(true);
    else if (this.phase === 'paused') this.setPaused(false);
  }

  private setPaused(paused: boolean): void {
    if (paused && this.phase === 'playing') {
      this.phase = 'paused';
      this.input.setEnabled(false);
      this.ui.showPause(true);
    } else if (!paused && this.phase === 'paused') {
      this.phase = 'playing';
      this.input.setEnabled(true);
      this.ui.showPause(false);
    }
  }

  private returnToMenu(): void {
    this.phase = 'menu';
    this.input.setEnabled(false);
    this.ui.clearPopups();
    this.ui.syncSaveData(this.saveManager.getData());
    this.ui.showMainMenu();
    this.audio.setMode('menu');
    this.audio.setDynamicLayers(0, 0);
    this.desaturateAmount = 0;
    this.canvasHost.style.filter = '';
  }

  public startNewMatch(explicitSeed?: number, skipIntroImmediately = false): void {
    const seed = explicitSeed ?? generateRandomSeed();
    const map = generateGraveyardMap(seed);
    this.map = map;
    this.collision = new CollisionWorld(map);

    // Clear previous match 3D objects cleanly
    this.vfx.clear();
    this.entitiesGroup.clear();
    this.victorySwirlGroup.clear();
    this.victorySwirlSouls = [];
    this.ui.clearPopups();
    this.canvasHost.style.filter = '';
    for (const b of this.bolts) {
      b.active = false;
      b.mesh.visible = false;
    }

    this.world3D.buildMap(map);
    this.ui.resetMinimap(map);

    // 1. Spawn AAA HD-2.5D Green Reaper
    this.reaperRig = buildGreenReaper3D(this.bank);
    this.entitiesGroup.add(this.reaperRig.root);
    this.reaperX = map.reaperSpawn.x;
    this.reaperY = map.reaperSpawn.y;
    this.reaperVx = 0;
    this.reaperVy = 0;
    this.reaperYaw = 0;
    this.reaperFacingX = 1;
    this.reaperFacingY = 0;
    this.reaperFlipSign = 1;
    this.reaperHp = BALANCE.reaper.maxHp;
    this.reaperAlive = true;
    this.reaperState = 'idle';
    this.dashCharges = BALANCE.reaper.maxDashCharges;
    this.dashRechargeTimer = 0;
    this.isDashing = false;
    this.dashQueuedChain = false;
    this.inAcid = false;
    this.hiddenInBush = false;
    this.currentBush = null;
    this.attackRevealTimer = 0;
    this.timeSinceDamaged = BALANCE.reaper.regenDelaySec;
    this.isRegenerating = false;
    this.invulnTimer = 0;
    this.hurtFlashTimer = 0;
    this.deathTimer = 0;
    this.deathCompleted = false;
    this.reaperRig.root.position.set(this.reaperX * WORLD_UNIT, 0, this.reaperY * WORLD_UNIT);

    // 2. Spawn 5–8 AAA HD-2.5D Shadow Witches (3 variants)
    this.witches = map.witches.map((ws, idx) => {
      const rig = buildWitch3D(ws.variant, this.bank);
      rig.root.position.set(ws.x * WORLD_UNIT, 0, ws.y * WORLD_UNIT);
      this.entitiesGroup.add(rig.root);
      const meta = WITCH_META[ws.variant];
      return {
        id: idx + 1,
        variant: ws.variant,
        accentHex: meta.hex,
        accentCss: meta.css,
        rig,
        x: ws.x,
        y: ws.y,
        vx: 0,
        vy: 0,
        yaw: 0,
        facingX: 1,
        facingY: 0,
        hp: BALANCE.witch.maxHp,
        maxHp: BALANCE.witch.maxHp,
        alive: true,
        state: 'patrol',
        patrolPoints: ws.patrolPoints,
        patrolIndex: 0,
        lastKnownX: ws.x,
        lastKnownY: ws.y,
        alertTimer: 0,
        searchTimer: 0,
        rangedCooldown: 0.6,
        meleeCooldown: 0,
        windupTimer: 0,
        pendingAttack: 'none',
        hurtFlash: 0,
        dissolveTimer: 0,
        hoverPhase: Math.random() * Math.PI * 2,
        sawReaperLastFrame: false,
        watchedReaperHide: false,
        lastHitSlashId: -1,
      };
    });

    // 3. Spawn Towering 1.85x AAA HD-2.5D Faceless Warden Boss around Central Crypt
    this.wardenRig = buildFacelessWarden3D(this.bank);
    this.wardenX = map.wardenSpawn.x;
    this.wardenY = map.wardenSpawn.y;
    this.wardenYaw = 0;
    this.wardenFacingX = 0;
    this.wardenFacingY = 1;
    this.wardenHp = BALANCE.warden.maxHp;
    this.wardenAlive = true;
    this.wardenAwakened = false;
    this.wardenState = 'patrol';
    this.wardenPatrol = map.wardenSpawn.patrolPoints;
    this.wardenPatrolIdx = 0;
    this.wardenBlastCd = 1.6;
    this.wardenCloneCd = 8.5;
    this.wardenStateTimer = 0;
    this.wardenHurtFlash = 0;
    this.wardenDissolveTimer = 0;
    this.wardenLastSlashId = -1;
    this.wardenCloneUsesLeft = BALANCE.warden.shadowCloneMaxUsesPerMatch;
    this.wardenClones = [];
    this.wardenRig.root.position.set(this.wardenX * WORLD_UNIT, 0, this.wardenY * WORLD_UNIT);
    this.entitiesGroup.add(this.wardenRig.root);

    // 4. Spawn 12 Glowing Smoke Souls & 1–2 Gothic Coffin Chests
    this.souls = map.souls.map((s) => {
      const rig = buildSmokeSoul3D(this.bank);
      rig.root.position.set(s.x * WORLD_UNIT, 0, s.y * WORLD_UNIT);
      this.entitiesGroup.add(rig.root);
      return {
        id: s.id,
        x: s.x,
        y: s.y,
        collected: false,
        pulling: false,
        bobPhase: Math.random() * Math.PI * 2,
        rig,
        trailTimer: Math.random() * 0.25,
      };
    });

    this.chests = map.chests.map((c) => {
      const rig = buildCoffinChest3D(this.bank);
      rig.root.position.set(c.x * WORLD_UNIT, 0, c.y * WORLD_UNIT);
      this.entitiesGroup.add(rig.root);
      return {
        id: c.id,
        x: c.x,
        y: c.y,
        opened: false,
        openProgress: 0,
        lidAngle: 0,
        rig,
      };
    });

    this.coins = [];
    this.matchTimeSec = 0;
    this.soulsCollected = 0;
    this.coinsEarnedThisMatch = 0;
    this.witchesDefeated = 0;
    this.wardenDefeated = false;
    this.hitStopTimer = 0;
    this.deathSlowMoTimer = 0;
    this.desaturateAmount = 0;
    this.shakeTrauma = 0;
    this.zoomPulse = 0;

    this.camLookX = this.reaperX * WORLD_UNIT;
    this.camLookZ = this.reaperY * WORLD_UNIT;
    this.lookAheadX = 0;
    this.lookAheadZ = 0;

    this.ui.hideMainMenu();
    this.ui.hideModals();
    this.audio.setMode('gameplay');
    this.audio.setDynamicLayers(0, 0);

    if (skipIntroImmediately) {
      this.beginActivePlay();
    } else {
      this.phase = 'intro';
      this.introTimer = 0;
      this.introSwellPlayed = false;
      this.input.setEnabled(false);
      this.ui.showHud(false);
      // Rise Reaper dramatically from underground emerald smoke in Shot 2!
      this.reaperRig.root.position.y = -2.4;
      this.reaperRig.root.visible = false;
    }
  }

  private skipIntro(): void {
    if (this.phase !== 'intro') return;
    this.reaperRig.root.visible = true;
    this.reaperRig.root.position.y = 0;
    this.ui.setCinematicUI({
      active: false,
      mode: 'none',
      letterboxProgress: 0,
      blackFadeAlpha: 0,
      titleFlashAlpha: 0,
      canSkip: false,
    });
    this.camLookX = this.reaperX * WORLD_UNIT;
    this.camLookZ = this.reaperY * WORLD_UNIT;
    this.beginActivePlay();
  }

  private beginActivePlay(): void {
    this.phase = 'playing';
    this.input.setEnabled(true);
    this.ui.showHud(true);
    this.minimapAccum = 1; // Render radar immediately on frame 1 so minimap is never blank!
    this.ui.showToast('HARVEST 10 SMOKE SOULS TO ESCAPE', 2500);
  }

  private loop(nowMs: number): void {
    this.rafId = requestAnimationFrame((t) => this.loop(t));
    const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    const fpsCap = this.saveManager.getSettings().fpsCap;
    if (fpsCap === 30) {
      this.frameAccumSec += rawDt;
      if (this.frameAccumSec < 1 / 31.5) return;
      this.frameAccumSec = 0;
    }
    this.lastFrameMs = nowMs;

    this.fpsSamples.push(1 / rawDt);
    if (this.fpsSamples.length > 60) this.fpsSamples.shift();

    if (this.phase === 'loading' || this.phase === 'menu' || this.phase === 'paused' || this.phase === 'results') {
      return;
    }

    this.stepFrame(rawDt);
  }

  private stepFrame(rawDt: number): void {
    const map = this.map;
    const world = this.collision;
    if (!map || !world) return;

    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - rawDt);
      this.renderScene();
      return;
    }

    let dt = rawDt;
    if (this.phase === 'dying') {
      if (this.deathSlowMoTimer > 0) {
        this.deathSlowMoTimer = Math.max(0, this.deathSlowMoTimer - rawDt);
        dt = rawDt * BALANCE.reaper.deathSlowMoScale;
      }
      this.desaturateAmount = Math.min(1, this.desaturateAmount + rawDt * 2.3);
      this.canvasHost.style.filter = `grayscale(${(this.desaturateAmount * 92).toFixed(0)}%) contrast(${(100 + this.desaturateAmount * 14).toFixed(0)}%)`;
    }

    this.totalTime += dt;
    if (this.phase === 'playing') this.matchTimeSec += dt;

    const input = this.input.poll();

    // 1. Update 3D Intro or Victory Cinematic
    if (this.phase === 'intro') {
      this.updateIntro3D(dt, map);
    } else if (this.phase === 'victory_cin') {
      this.updateVictory3D(dt);
    }

    // 2. Update Green Reaper (3D Brawl-Stars Movement & Dash-Slash)
    if (this.phase === 'playing' || this.phase === 'dying' || this.phase === 'victory_cin') {
      this.updateReaper3D(dt, input, world);
      if (this.reaperState === 'dash_slash') {
        this.resolveReaperSlashHits();
      }
    }

    // 3. Update 3D Witches (3 Variants, 5-State AI, Bush Hiding)
    let anyHunting = false;
    for (const wt of this.witches) {
      this.updateWitch3D(wt, dt, world, this.phase === 'playing');
      if (wt.alive && (wt.state === 'alert' || wt.state === 'chase' || wt.state === 'attack' || wt.state === 'investigate')) {
        anyHunting = true;
      }
    }

    // 4. Update Towering 3D Faceless Warden Boss, WAVY RAY & Shadow Clones!
    if (this.phase === 'playing' || this.phase === 'dying' || this.phase === 'intro') {
      this.updateWarden3D(dt, world, this.phase === 'playing');
      if (this.wardenAwakened && this.wardenAlive) anyHunting = true;
    }

    // 5. Update 3D Smoke Souls, Coffin Chests, Coins, Magic Bolts & Boss Wavy Ray Hit
    this.updateObjectivesAndBolts3D(dt, world);

    // 6. Update Dynamic Audio (Chase Music + Proximity Acid Bubbling)
    if (this.phase === 'playing') {
      const acidDist = world.nearestAcidDistance(this.reaperX, this.reaperY, 4);
      const acidProx = Math.max(0, 1 - acidDist / (BALANCE.world.tileSize * 4));
      this.audio.setDynamicLayers(anyHunting ? 1 : 0, acidProx);
    }

    // 7. Update 3D World Shaders, Pooled VFX & Follow Camera
    const rx3 = this.reaperX * WORLD_UNIT;
    const rz3 = this.reaperY * WORLD_UNIT;
    this.world3D.update(dt, this.totalTime, rx3, rz3);
    this.vfx.update(dt);
    this.updateCamera3D(dt);

    // Keep real-time shadow frustum crisply locked onto player area!
    this.moonLight.position.set(this.camLookX + 14, 24, this.camLookZ - 11);
    this.moonLight.target.position.set(this.camLookX, 0, this.camLookZ);
    this.moonLight.target.updateMatrixWorld();

    // 8. Render Crisp HDR Bloom 3D Scene!
    this.renderScene();

    // 9. Update HUD, Compact Top-Right Tactical Minimap & Off-Screen Arrows
    if (this.phase === 'playing') {
      this.pushHudAndMinimap(map, input);
    }
    this.ui.updateFloatingPopups(rawDt, (wx, wy) => this.worldPxToScreen(wx, wy, 1.8));
  }

  private updateCamera3D(dt: number): void {
    if (this.shakeTrauma > 0) {
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.5);
    }
    this.zoomPulse += (0 - this.zoomPulse) * Math.min(1, dt * 4.2);

    if (this.phase === 'intro' || this.phase === 'victory_cin') return;

    const rx = this.reaperX * WORLD_UNIT;
    const rz = this.reaperY * WORLD_UNIT;
    const spd = Math.hypot(this.reaperVx, this.reaperVy);
    const desLAx = spd > 15 ? (this.reaperVx / spd) * 1.4 : 0;
    const desLAz = spd > 15 ? (this.reaperVy / spd) * 1.15 : 0;
    const laLerp = 1 - Math.exp(-5.5 * dt);
    this.lookAheadX += (desLAx - this.lookAheadX) * laLerp;
    this.lookAheadZ += (desLAz - this.lookAheadZ) * laLerp;

    const fLerp = 1 - Math.exp(-8.0 * dt);
    this.camLookX += (rx + this.lookAheadX - this.camLookX) * fLerp;
    this.camLookZ += (rz + this.lookAheadZ - this.camLookZ) * fLerp;

    // True Brawl-Stars ~41° heroic 3/4 perspective: huge visibility AND clear front-3/4 view of 3D characters!
    const distScale = 1 - this.zoomPulse * 0.28;
    const camH = 12.6 * distScale;
    const camBack = 14.2 * distScale;

    const shakeMag = this.shakeTrauma * this.shakeTrauma * 0.65;
    const sx = (Math.random() * 2 - 1) * shakeMag;
    const sz = (Math.random() * 2 - 1) * shakeMag;

    this.camera.position.set(this.camLookX + sx, camH, this.camLookZ + camBack + sz);
    this.camera.lookAt(this.camLookX + sx * 0.4, 0.85, this.camLookZ + sz * 0.4);
  }

  private updateIntro3D(dt: number, map: GeneratedMap): void {
    this.introTimer += dt;
    const s1 = BALANCE.cinematic.shot1DurationSec;
    const s2 = BALANCE.cinematic.shot2DurationSec;
    const s3 = BALANCE.cinematic.shot3DurationSec;
    const total = s1 + s2 + s3;

    const cryptX = map.cryptCenter.x * WORLD_UNIT;
    const cryptZ = map.cryptCenter.y * WORLD_UNIT;
    const rx = this.reaperX * WORLD_UNIT;
    const rz = this.reaperY * WORLD_UNIT;

    let lb = 1;
    let fade = 0;
    let titleA = 0;

    if (this.introTimer < s1) {
      // Shot 1: Sweeping 3D crane flyover across the moonlit mausoleum, acid rivers & witches!
      const p = this.introTimer / s1;
      fade = Math.max(0, 1 - this.introTimer / 1.2);
      const lx = cryptX - 5.5 + p * 11.0;
      const lz = cryptZ - 1.5 + Math.sin(p * Math.PI) * 2.5;
      this.camLookX = lx;
      this.camLookZ = lz;
      this.camera.position.set(lx - 2.0 + p * 4.0, 17.5 - p * 2.0, lz + 15.5);
      this.camera.lookAt(lx, 0.8, lz);
    } else if (this.introTimer < s1 + s2) {
      // Shot 2: Dramatic 3D glide into Reaper rising out of green emerald smoke!
      const t2 = this.introTimer - s1;
      const p = t2 / s2;
      const ease = 1 - Math.pow(1 - p, 3);
      const sx = cryptX + 5.5;
      const sz = cryptZ - 1.5;
      this.camLookX = sx + (rx - sx) * ease;
      this.camLookZ = sz + (rz - sz) * ease;
      this.camera.position.set(
        this.camLookX,
        15.5 - ease * 6.5,
        this.camLookZ + 15.5 - ease * 6.8
      );
      this.camera.lookAt(this.camLookX, 0.9, this.camLookZ);

      if (!this.introSwellPlayed && t2 > 0.3) {
        this.introSwellPlayed = true;
        this.audio.playSfx('intro_swell', 0.9, 0.0);
      }
      if (t2 > 0.55) {
        this.reaperRig.root.visible = true;
        const riseP = Math.min(1, (t2 - 0.55) / 1.35);
        this.reaperRig.root.position.y = -2.2 * (1 - riseP * riseP);
        if (riseP < 0.95 && Math.random() < 0.6) {
          this.vfx.spawnDeathSmokePlume(rx, rz, 0x39ff88, 0.5);
        }
        if (riseP > 0.88 && riseP < 0.95) {
          this.vfx.spawnShockwave(rx, rz, 2.2, 0x39ff88, 0.45);
        }
      }
    } else if (this.introTimer < total) {
      // Shot 3: Title flash, smooth pullback to gameplay camera & letterbox slide out!
      const t3 = this.introTimer - (s1 + s2);
      const p = t3 / s3;
      const ease = 1 - Math.pow(1 - p, 2);
      this.reaperRig.root.visible = true;
      this.reaperRig.root.position.y = 0;
      this.camLookX = rx;
      this.camLookZ = rz;
      this.camera.position.set(rx, 9.0 + ease * 5.8, rz + 8.7 + ease * 3.5);
      this.camera.lookAt(rx, 0.65, rz);

      titleA = p < 0.25 ? p / 0.25 : Math.max(0, 1 - (p - 0.25) / 0.55);
      lb = Math.max(0, 1 - Math.max(0, (p - 0.35) / 0.65));
    } else {
      this.skipIntro();
      return;
    }

    this.ui.setCinematicUI({
      active: true,
      mode: 'intro',
      letterboxProgress: lb,
      blackFadeAlpha: fade,
      titleFlashAlpha: titleA,
      canSkip: true,
    });
  }

  private updateVictory3D(dt: number): void {
    this.victoryTimer += dt;
    const dur = BALANCE.cinematic.victoryCinematicDurationSec;
    const p = Math.min(1, this.victoryTimer / dur);
    const rx = this.reaperX * WORLD_UNIT;
    const rz = this.reaperY * WORLD_UNIT;

    // Orbiting camera hero shot while 10 3D Smoke Souls spiral upward around the Reaper!
    const orbitAng = p * 1.1;
    this.camera.position.set(
      rx + Math.sin(orbitAng) * (11.5 - p * 3.2),
      10.5 - p * 3.2,
      rz + Math.cos(orbitAng) * (11.5 - p * 3.2)
    );
    this.camera.lookAt(rx, 1.1, rz);

    for (let i = 0; i < this.victorySwirlSouls.length; i++) {
      const s = this.victorySwirlSouls[i];
      const ang = (i / this.victorySwirlSouls.length) * Math.PI * 2 + this.victoryTimer * (4.5 + p * 4);
      const rad = (1 - p * 0.72) * 2.8 + 0.45;
      s.root.position.set(rx + Math.cos(ang) * rad, 0.5 + p * 2.2 + Math.sin(ang * 2) * 0.25, rz + Math.sin(ang) * rad);
      s.ghostGroup.rotation.z = Math.sin(ang) * 0.14;
    }

    if (p > 0.65) {
      const flare = Math.sin(((p - 0.65) / 0.35) * Math.PI);
      this.canvasHost.style.filter = `brightness(${(100 + flare * 55).toFixed(0)}%) saturate(${(100 + flare * 50).toFixed(0)}%)`;
    }

    this.ui.setCinematicUI({
      active: true,
      mode: 'victory',
      letterboxProgress: Math.min(1, p * 2.5) * 0.72,
      blackFadeAlpha: 0,
      titleFlashAlpha: 0,
      canSkip: false,
    });

    if (this.victoryTimer >= dur) {
      this.canvasHost.style.filter = '';
      this.finishMatch(true);
    }
  }

  private resolveAutoAimDir(baseX: number, baseY: number, hasExplicit: boolean): { x: number; y: number } {
    const len = Math.hypot(baseX, baseY);
    let dx = len > 0.05 ? baseX / len : this.reaperFacingX;
    let dy = len > 0.05 ? baseY / len : this.reaperFacingY;
    const fl = Math.hypot(dx, dy);
    if (fl < 0.01) {
      dx = 0;
      dy = 1;
    } else {
      dx /= fl;
      dy /= fl;
    }
    if (hasExplicit) return { x: dx, y: dy };

    const ts = BALANCE.world.tileSize;
    const maxRange = BALANCE.reaper.autoAimRangeTiles * ts;
    const cosLimit = Math.cos((BALANCE.reaper.autoAimConeHalfAngleDeg * Math.PI) / 180);

    const targets: Array<{ x: number; y: number }> = [];
    for (const wt of this.witches) if (wt.alive) targets.push(wt);
    for (const cl of this.wardenClones) if (cl.alive) targets.push(cl);
    if (this.wardenAlive) targets.push({ x: this.wardenX, y: this.wardenY });

    let bestScore = Infinity;
    let bx = dx;
    let by = dy;
    for (const t of targets) {
      const tx = t.x - this.reaperX;
      const ty = t.y - this.reaperY;
      const d = Math.hypot(tx, ty);
      if (d < 8 || d > maxRange) continue;
      const nx = tx / d;
      const ny = ty / d;
      const dot = nx * dx + ny * dy;
      if (dot >= cosLimit) {
        const sc = d * (1.25 - dot * 0.45);
        if (sc < bestScore) {
          bestScore = sc;
          bx = nx;
          by = ny;
        }
      }
    }
    if (bestScore < Infinity) {
      const w = BALANCE.reaper.autoAimAssistStrength;
      const mx = dx * (1 - w) + bx * w;
      const my = dy * (1 - w) + by * w;
      const ml = Math.hypot(mx, my);
      if (ml > 0.01) return { x: mx / ml, y: my / ml };
    }
    return { x: dx, y: dy };
  }

  private beginReaperDash(input: InputState): void {
    const rawX = input.hasExplicitAim
      ? input.dashAimX
      : Math.hypot(input.moveX, input.moveY) > 0.1
      ? input.moveX
      : this.reaperFacingX;
    const rawY = input.hasExplicitAim
      ? input.dashAimY
      : Math.hypot(input.moveX, input.moveY) > 0.1
      ? input.moveY
      : this.reaperFacingY;

    const aimed = this.resolveAutoAimDir(rawX, rawY, input.hasExplicitAim);
    this.dashDirX = aimed.x;
    this.dashDirY = aimed.y;
    this.reaperFacingX = aimed.x;
    this.reaperFacingY = aimed.y;
    this.reaperYaw = Math.atan2(aimed.x, aimed.y);

    this.dashCharges = Math.max(0, this.dashCharges - 1);
    this.reaperState = 'dash_anticipation';
    this.dashPhaseTimer = BALANCE.reaper.dashAnticipationSec;
    this.isDashing = true;
    this.slashAttackId++;
    this.afterimageTimer = 0;

    if (this.hiddenInBush) {
      this.attackRevealTimer = BALANCE.reaper.bushAttackRevealSec;
    }

    this.audio.playSfx('reaper_dash_slash', 0.85, 0.08);
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.16);
    this.haptics.hitLight();
  }

  private updateReaper3D(dt: number, input: InputState, world: CollisionWorld): void {
    const rig = this.reaperRig;
    const ts = BALANCE.world.tileSize;

    // Victory heroic stance animation
    if (this.reaperState === 'victory') {
      rig.setPose('idle');
      rig.setFacingFlip(1, dt);
      rig.bodyGroup.position.y = Math.sin(this.totalTime * 5) * 0.1 + 0.14;
      rig.bodyGroup.scale.set(1.06 + Math.sin(this.totalTime * 5) * 0.04, 1.06 + Math.sin(this.totalTime * 5) * 0.04, 1);
      rig.bodyGroup.rotation.z = Math.sin(this.totalTime * 4) * 0.04;
      return;
    }

    // Death-to-Smoke Textured Feet-Upward 3D Dissolve (REF-3!)
    if (this.reaperState === 'dying' || this.reaperState === 'dead') {
      this.deathTimer += dt;
      const dur = BALANCE.reaper.deathDissolveDurationSec;
      const p = Math.min(1, this.deathTimer / dur);
      rig.updateDissolve(p, this.totalTime);
      rig.eyeLight.intensity = Math.max(0, 3.6 * (1 - p));

      this.deathSmokeTimer -= dt;
      if (this.deathSmokeTimer <= 0 && p < 0.92) {
        this.deathSmokeTimer = 0.065;
        this.vfx.spawnDeathSmokePlume(this.reaperX * WORLD_UNIT, this.reaperY * WORLD_UNIT, 0x39ff88, 0.85);
      }

      // Rising green-white Smoke Soul wisp ascends at end!
      if (p > 0.42) {
        const sp = (p - 0.42) / 0.58;
        rig.risingSoul.visible = true;
        rig.risingSoul.position.set(Math.sin(sp * 6) * 0.22, 0.85 + sp * 2.2, 0.1);
      }

      if (this.deathTimer >= dur + 0.38 && !this.deathCompleted) {
        this.deathCompleted = true;
        this.reaperState = 'dead';
        this.finishMatch(false);
      }
      return;
    }

    // Cooldowns & timers
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.hurtFlashTimer > 0) this.hurtFlashTimer = Math.max(0, this.hurtFlashTimer - dt);
    if (this.attackRevealTimer > 0) this.attackRevealTimer = Math.max(0, this.attackRevealTimer - dt);

    if (this.dashCharges < BALANCE.reaper.maxDashCharges) {
      this.dashRechargeTimer += dt;
      if (this.dashRechargeTimer >= BALANCE.reaper.dashCooldownSec) {
        this.dashRechargeTimer -= BALANCE.reaper.dashCooldownSec;
        this.dashCharges++;
      }
    } else {
      this.dashRechargeTimer = 0;
    }

    // Passive health regen after 4s without damage
    this.timeSinceDamaged += dt;
    if (this.timeSinceDamaged >= BALANCE.reaper.regenDelaySec && this.reaperHp < BALANCE.reaper.maxHp) {
      this.isRegenerating = true;
      this.reaperHp = Math.min(BALANCE.reaper.maxHp, this.reaperHp + BALANCE.reaper.regenHpPerSec * dt);
    } else {
      this.isRegenerating = false;
    }

    // Dash-Slash trigger & chain buffer
    if (input.dashRequested) {
      if (!this.isDashing && this.dashCharges > 0) {
        this.beginReaperDash(input);
      } else if (this.isDashing && this.dashCharges > 0 && (this.reaperState === 'dash_slash' || this.reaperState === 'dash_follow')) {
        this.dashQueuedChain = true;
      }
    }

    const baseSpeed = BALANCE.reaper.baseSpeedTilesPerSec * ts;

    if (this.reaperState === 'dash_anticipation') {
      this.dashPhaseTimer -= dt;
      this.reaperVx = -this.dashDirX * 55;
      this.reaperVy = -this.dashDirY * 55;
      if (Math.abs(this.dashDirX) > 0.08) this.reaperFlipSign = this.dashDirX >= 0 ? 1 : -1;
      rig.setPose('run');
      // Coiled Brawl-Stars squash wind-up!
      rig.bodyGroup.scale.set(1.16, 0.84, 1);
      rig.bodyGroup.rotation.z = this.reaperFlipSign * 0.18;

      if (this.dashPhaseTimer <= 0) {
        this.reaperState = 'dash_slash';
        this.dashPhaseTimer = BALANCE.reaper.dashDurationSec;
        this.vfx.spawnSlashArc(
          (this.reaperX + this.dashDirX * 26) * WORLD_UNIT,
          (this.reaperY + this.dashDirY * 26) * WORLD_UNIT,
          this.reaperYaw,
          BALANCE.reaper.sweepRangeTiles * 1.18,
          0x39ff88
        );
      }
    } else if (this.reaperState === 'dash_slash') {
      this.dashPhaseTimer -= dt;
      const dashSpd = (BALANCE.reaper.dashDistanceTiles * ts) / BALANCE.reaper.dashDurationSec;
      this.reaperVx = this.dashDirX * dashSpd;
      this.reaperVy = this.dashDirY * dashSpd;

      const prog = 1 - Math.max(0, this.dashPhaseTimer / BALANCE.reaper.dashDurationSec);
      if (Math.abs(this.dashDirX) > 0.08) this.reaperFlipSign = this.dashDirX >= 0 ? 1 : -1;
      rig.setPose('lunge');
      // Explosive forward skirmisher lunge stretch!
      rig.bodyGroup.scale.set(1.14 - prog * 0.08, 0.94 + prog * 0.06, 1);
      rig.bodyGroup.position.y = Math.sin(prog * Math.PI) * 0.24;
      rig.bodyGroup.rotation.z = -this.reaperFlipSign * (0.22 - prog * 0.14);

      // Real Green Reaper silhouette emerald ghost afterimages trailing behind dash!
      this.afterimageTimer -= dt;
      if (this.afterimageTimer <= 0) {
        this.afterimageTimer = 0.036;
        this.vfx.spawnAfterimage(this.reaperX * WORLD_UNIT, this.reaperY * WORLD_UNIT, this.reaperFlipSign, 0x39ff88);
      }

      if (this.dashPhaseTimer <= 0) {
        if (this.dashQueuedChain && this.dashCharges > 0) {
          this.dashQueuedChain = false;
          this.beginReaperDash(input);
        } else {
          this.reaperState = 'dash_follow';
          this.dashPhaseTimer = BALANCE.reaper.dashFollowThroughSec;
        }
      }
    } else if (this.reaperState === 'dash_follow') {
      this.dashPhaseTimer -= dt;
      this.reaperVx *= Math.pow(0.74, dt * 60);
      this.reaperVy *= Math.pow(0.74, dt * 60);
      rig.bodyGroup.scale.lerp(new THREE.Vector3(1, 1, 1), dt * 14);
      rig.bodyGroup.rotation.z *= 0.82;
      rig.bodyGroup.position.y *= 0.82;
      if (this.dashQueuedChain && this.dashCharges > 0) {
        this.dashQueuedChain = false;
        this.beginReaperDash(input);
      } else if (this.dashPhaseTimer <= 0) {
        this.isDashing = false;
        this.reaperState = 'idle';
      }
    } else {
      // Smooth Brawl-Stars HD-2.5D Skirmisher Run & Idle Animation!
      let speedMult = 1.0;
      if (this.inAcid) speedMult *= BALANCE.acid.slowMultiplier;
      if (this.hiddenInBush) speedMult *= BALANCE.reaper.bushSpeedMultiplier;

      const moveMag = Math.hypot(input.moveX, input.moveY);
      if (moveMag > 0.05) {
        this.reaperVx = input.moveX * baseSpeed * speedMult;
        this.reaperVy = input.moveY * baseSpeed * speedMult;
        this.reaperFacingX = input.moveX / moveMag;
        this.reaperFacingY = input.moveY / moveMag;
        if (Math.abs(this.reaperFacingX) > 0.14) {
          this.reaperFlipSign = this.reaperFacingX >= 0 ? 1 : -1;
        }
        const targetYaw = Math.atan2(this.reaperFacingX, this.reaperFacingY);
        this.reaperYaw = lerpAngle(this.reaperYaw, targetYaw, dt * 15);
        this.reaperState = 'run';

        this.runCycle += dt * (12.0 * speedMult);
        this.footstepTimer -= dt;
        if (this.footstepTimer <= 0) {
          this.footstepTimer = this.inAcid ? 0.34 : 0.28;
          this.audio.playSfx('reaper_footstep', 0.34, 0.14);
          // Subtle graveyard dust puff under boots while sprinting!
          this.vfx.spawnParticle({
            x: this.reaperX * WORLD_UNIT + (Math.random() - 0.5) * 0.25,
            y: 0.14,
            z: this.reaperY * WORLD_UNIT + 0.1,
            vx: -this.reaperFacingX * 0.45,
            vy: 0.45,
            vz: -this.reaperFacingY * 0.45,
            life: 0.36,
            startScale: 0.45,
            endScale: 0.95,
            color: this.inAcid ? 0x6dff4d : 0x5f858d,
            additive: this.inAcid,
            alpha: 0.38,
          });
        }
      } else {
        this.reaperVx *= Math.pow(0.72, dt * 60);
        this.reaperVy *= Math.pow(0.72, dt * 60);
        if (Math.hypot(this.reaperVx, this.reaperVy) < 6) {
          this.reaperVx = 0;
          this.reaperVy = 0;
        }
        this.reaperState = 'idle';
      }

      const speedRatio = Math.min(1, Math.hypot(this.reaperVx, this.reaperVy) / baseSpeed);
      if (speedRatio > 0.14) {
        // Use iconic back view when running north away from camera, energetic Mortis sprint otherwise!
        rig.setPose(this.reaperFacingY < -0.62 ? 'back' : 'run');
      } else {
        rig.setPose('idle');
      }

      const stride = Math.sin(this.runCycle) * speedRatio;
      const hop = Math.abs(Math.sin(this.runCycle)) * 0.19 * speedRatio;
      const breath = Math.sin(this.totalTime * 3.2) * 0.024;

      // Expressive Brawl-Stars hop, squash-stretch, and dynamic lean into movement!
      const sx = 1.0 + Math.cos(this.runCycle * 2) * 0.045 * speedRatio - breath * 0.4;
      const sy = 1.0 - Math.cos(this.runCycle * 2) * 0.05 * speedRatio + breath;
      rig.bodyGroup.scale.set(sx, this.hiddenInBush ? sy * 0.9 : sy, 1);
      rig.bodyGroup.position.y = (this.hiddenInBush ? -0.14 : 0) + hop;
      rig.bodyGroup.rotation.z = -this.reaperFacingX * 0.13 * speedRatio + stride * 0.04;
    }

    // Integrate collision
    const resolved = world.resolveCircleMovement(
      this.reaperX + this.reaperVx * dt,
      this.reaperY + this.reaperVy * dt,
      BALANCE.reaper.collisionRadiusPx,
      false
    );
    this.reaperX = resolved.x;
    this.reaperY = resolved.y;

    // Acid Hazard (Dash-Slash glides cleanly over narrow acid strips!)
    if (world.isAcidAt(this.reaperX, this.reaperY) && !this.isDashing) {
      this.inAcid = true;
      this.damageReaper(BALANCE.acid.damagePerSecond * dt, '#6dff4d', true);
      this.acidTickVfxTimer -= dt;
      if (this.acidTickVfxTimer <= 0) {
        this.acidTickVfxTimer = BALANCE.acid.tickVisualIntervalSec;
        this.ui.spawnFloatingText(
          this.reaperX,
          this.reaperY,
          `-${Math.round(BALANCE.acid.damagePerSecond * BALANCE.acid.tickVisualIntervalSec)}`,
          '#6dff4d'
        );
        this.vfx.spawnHitBurst(this.reaperX * WORLD_UNIT, 0.2, this.reaperY * WORLD_UNIT, 0x6dff4d, 5);
      }
    } else {
      this.inAcid = false;
    }

    // Bush Hiding
    const bush = world.getBushContaining(this.reaperX, this.reaperY);
    if (bush && !this.currentBush) {
      bush.rustleTimer = 0.48;
      bush.rustleDir = this.reaperVx >= 0 ? 1 : -1;
      this.vfx.spawnBushRustle(bush.x * WORLD_UNIT, bush.y * WORLD_UNIT);
      this.audio.playSfx('bush_rustle', 0.65, 0.1);
    }
    this.currentBush = bush;
    this.hiddenInBush = Boolean(bush) && this.attackRevealTimer <= 0;

    // Sync transform & shader visuals (smooth 3D facing flip — card always faces camera crisply!)
    rig.root.position.set(this.reaperX * WORLD_UNIT, 0, this.reaperY * WORLD_UNIT);
    rig.setFacingFlip(this.reaperFlipSign, dt);
    rig.setHideShimmer(this.hiddenInBush, this.totalTime);
    if (this.hurtFlashTimer > 0) rig.setHitFlash(this.hurtFlashTimer / 0.22);
    else rig.setHitFlash(0);
    rig.eyeLight.intensity = this.isDashing ? 6.2 : this.hiddenInBush ? 1.8 : 4.6;
  }

  private damageReaper(amount: number, popupColor: string, isDot = false): void {
    if (!this.reaperAlive || this.reaperState === 'victory') return;
    if (!isDot && this.invulnTimer > 0) return;

    const dmg = Math.max(0, amount);
    this.reaperHp = Math.max(0, this.reaperHp - dmg);
    this.timeSinceDamaged = 0;
    this.isRegenerating = false;
    if (!isDot) {
      this.invulnTimer = BALANCE.reaper.invulnAfterHitSec;
      this.hurtFlashTimer = 0.22;
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.34);
      this.ui.spawnFloatingText(this.reaperX, this.reaperY, `-${Math.round(dmg)}`, popupColor);
    }

    if (this.reaperHp <= 0) {
      this.reaperAlive = false;
      this.isDashing = false;
      this.reaperState = 'dying';
      this.deathTimer = 0;
      this.deathSmokeTimer = 0;
      this.deathCompleted = false;
      this.reaperRig.enterDissolve();

      this.phase = 'dying';
      this.input.setEnabled(false);
      this.ui.showHud(false);
      this.deathSlowMoTimer = BALANCE.reaper.deathSlowMoDurationSec;
      this.zoomPulse = 0.52;
      this.shakeTrauma = 0.65;
      this.audio.playSfx('death_smoke', 1.0, 0.0);
      this.audio.setDynamicLayers(0, 0);
      this.haptics.playerDeath();
    } else if (!isDot) {
      this.audio.playSfx('reaper_hurt', 0.88, 0.08);
      this.haptics.playerHurt();
    }
  }

  private resolveReaperSlashHits(): void {
    const ts = BALANCE.world.tileSize;
    const sweepRange = BALANCE.reaper.sweepRangeTiles * ts;
    const dmg = BALANCE.reaper.dashSlashDamage;
    let hitAny = false;

    // 1. Witches
    for (const wt of this.witches) {
      if (!wt.alive || wt.lastHitSlashId === this.slashAttackId) continue;
      if (Math.hypot(wt.x - this.reaperX, wt.y - this.reaperY) <= sweepRange + BALANCE.witch.collisionRadiusPx) {
        wt.lastHitSlashId = this.slashAttackId;
        wt.hp = Math.max(0, wt.hp - dmg);
        wt.hurtFlash = 0.2;
        wt.x += this.dashDirX * 18;
        wt.y += this.dashDirY * 18;
        if (wt.state === 'patrol' || wt.state === 'return') {
          wt.state = 'chase';
          wt.searchTimer = BALANCE.witch.searchDurationSec;
        }
        hitAny = true;
        this.vfx.spawnHitBurst(wt.x * WORLD_UNIT, 1.0, wt.y * WORLD_UNIT, 0x39ff88, 12);
        this.ui.spawnFloatingText(wt.x, wt.y, `-${dmg}`, '#39ff88');
        if (wt.hp <= 0) {
          wt.alive = false;
          wt.state = 'dying';
          wt.dissolveTimer = 0;
          wt.rig.enterDissolve();
          this.witchesDefeated++;
          this.audio.playSfx('death_smoke', 0.78, 0.12);
          this.vfx.spawnDeathSmokePlume(wt.x * WORLD_UNIT, wt.y * WORLD_UNIT, wt.accentHex, 1.1);
          const drop =
            BALANCE.witch.coinDropMin +
            Math.floor(Math.random() * (BALANCE.witch.coinDropMax - BALANCE.witch.coinDropMin + 1));
          this.spawnCoinBurst3D(wt.x, wt.y, drop, 4);
        }
      }
    }

    // 2. Shadow Clones (1-hit kill!)
    for (const cl of this.wardenClones) {
      if (!cl.alive) continue;
      if (Math.hypot(cl.x - this.reaperX, cl.y - this.reaperY) <= sweepRange + BALANCE.warden.shadowCloneCollisionRadiusPx) {
        cl.alive = false;
        this.entitiesGroup.remove(cl.rig.root);
        hitAny = true;
        this.vfx.spawnDeathSmokePlume(cl.x * WORLD_UNIT, cl.y * WORLD_UNIT, 0x39ff88, 0.9);
        this.ui.spawnFloatingText(cl.x, cl.y, 'BANISHED!', '#c77dff');
      }
    }

    // 3. Faceless Warden Boss
    if (this.wardenAlive && this.wardenLastSlashId !== this.slashAttackId) {
      if (Math.hypot(this.wardenX - this.reaperX, this.wardenY - this.reaperY) <= sweepRange + BALANCE.warden.collisionRadiusPx) {
        this.wardenLastSlashId = this.slashAttackId;
        this.wardenAwakened = true;
        if (this.wardenState === 'patrol') this.wardenState = 'chase';
        this.wardenHp = Math.max(0, this.wardenHp - dmg);
        this.wardenHurtFlash = 0.18;
        hitAny = true;
        this.vfx.spawnHitBurst(this.wardenX * WORLD_UNIT, 1.5, this.wardenY * WORLD_UNIT, 0x39ff88, 16);
        this.ui.spawnFloatingText(this.wardenX, this.wardenY, `-${dmg}`, '#39ff88');
        if (this.wardenHp <= 0) {
          this.wardenAlive = false;
          this.wardenState = 'dying';
          this.wardenDissolveTimer = 0;
          this.vfx.hideWavyTelegraph();
          this.wardenRig?.enterDissolve();
          this.wardenDefeated = true;
          for (const cl of this.wardenClones) {
            cl.alive = false;
            this.entitiesGroup.remove(cl.rig.root);
          }
          this.wardenClones = [];
          this.audio.playSfx('death_smoke', 1.0, 0.0);
          this.shakeTrauma = 0.8;
          this.zoomPulse = 0.3;
          this.vfx.spawnDeathSmokePlume(this.wardenX * WORLD_UNIT, this.wardenY * WORLD_UNIT, 0xff3b6b, 2.2);
          this.spawnCoinBurst3D(this.wardenX, this.wardenY, BALANCE.warden.coinDropReward, 12);
          this.ui.showToast(`WARDEN SLAIN! +${BALANCE.warden.coinDropReward} COINS`, 3200);
        }
      }
    }

    if (hitAny) {
      // Mortis-style hit cooldown refund!
      const refund = BALANCE.reaper.dashCooldownSec * BALANCE.reaper.dashHitCooldownRefundRatio;
      if (this.dashCharges < BALANCE.reaper.maxDashCharges) {
        this.dashRechargeTimer += refund;
        if (this.dashRechargeTimer >= BALANCE.reaper.dashCooldownSec) {
          this.dashRechargeTimer -= BALANCE.reaper.dashCooldownSec;
          this.dashCharges = Math.min(BALANCE.reaper.maxDashCharges, this.dashCharges + 1);
        }
      }
      this.audio.playSfx('hit_impact', 0.9, 0.08);
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.28);
      this.haptics.hitHeavy();
      this.hitStopTimer = 0.04;
    }
  }

  private updateWitch3D(wt: WitchActor, dt: number, world: CollisionWorld, canAct: boolean): void {
    // Dissolve death
    if (wt.state === 'dying') {
      wt.dissolveTimer += dt;
      const p = Math.min(1, wt.dissolveTimer / BALANCE.witch.dissolveDurationSec);
      wt.rig.updateDissolve(p, this.totalTime);
      if (Math.random() < 0.35 && p < 0.85) {
        this.vfx.spawnDeathSmokePlume(wt.x * WORLD_UNIT, wt.y * WORLD_UNIT, wt.accentHex, 0.35);
      }
      if (p >= 1) {
        wt.state = 'dead';
        wt.rig.root.visible = false;
      }
      return;
    }
    if (wt.state === 'dead') return;

    // Constant eerie hovering float & arcane hand pulse (even during intro!)
    const hover = Math.sin(this.totalTime * 3.6 + wt.hoverPhase) * 0.16;
    wt.rig.bodyGroup.position.y = 0.14 + hover;
    const haloPulse = 1.15 + Math.sin(this.totalTime * 6.5 + wt.id) * 0.22;
    wt.rig.castHalo.scale.set(haloPulse, haloPulse, 1);

    if (!canAct) return;

    const ts = BALANCE.world.tileSize;
    const baseSpeed = BALANCE.reaper.baseSpeedTilesPerSec * ts;
    const patrolSpd = baseSpeed * BALANCE.witch.patrolSpeedMultiplier;
    const chaseSpd = baseSpeed * BALANCE.witch.chaseSpeedMultiplier;

    if (wt.rangedCooldown > 0) wt.rangedCooldown = Math.max(0, wt.rangedCooldown - dt);
    if (wt.meleeCooldown > 0) wt.meleeCooldown = Math.max(0, wt.meleeCooldown - dt);
    if (wt.hurtFlash > 0) wt.hurtFlash = Math.max(0, wt.hurtFlash - dt);

    // Vision cone + hearing + Bush hiding exception!
    const dxR = this.reaperX - wt.x;
    const dyR = this.reaperY - wt.y;
    const distR = Math.hypot(dxR, dyR);
    const visR = BALANCE.witch.visionRangeTiles * ts;
    const proxR = BALANCE.witch.bushProximityDetectTiles * ts;
    const hearR = (this.isDashing ? BALANCE.witch.dashHearingRadiusTiles : BALANCE.witch.hearingRadiusTiles) * ts;
    const hasLOS = this.reaperAlive && distR <= visR && world.hasLineOfSight(wt.x, wt.y, this.reaperX, this.reaperY);

    if (this.hiddenInBush) {
      if (wt.sawReaperLastFrame && hasLOS) wt.watchedReaperHide = true;
      if (!hasLOS) wt.watchedReaperHide = false;
    } else {
      wt.watchedReaperHide = false;
    }

    const loudMove = Math.hypot(this.reaperVx, this.reaperVy) > 40 || this.isDashing;
    const heard = this.reaperAlive && distR <= hearR && loudMove && (!this.hiddenInBush || distR <= proxR || this.isDashing);

    let inCone = false;
    if (hasLOS) {
      const fl = Math.max(Math.hypot(wt.facingX, wt.facingY), 0.01);
      const dot = (dxR / Math.max(distR, 1)) * (wt.facingX / fl) + (dyR / Math.max(distR, 1)) * (wt.facingY / fl);
      inCone = dot >= Math.cos((BALANCE.witch.visionConeHalfAngleDeg * Math.PI) / 180) || wt.state === 'chase' || wt.state === 'attack';
    }
    const seen = this.hiddenInBush
      ? hasLOS && (wt.watchedReaperHide || distR <= proxR || this.attackRevealTimer > 0)
      : inCone;
    wt.sawReaperLastFrame = seen && !this.hiddenInBush;

    if (seen || heard) {
      wt.lastKnownX = this.reaperX;
      wt.lastKnownY = this.reaperY;
    }

    let moveX = 0;
    let moveY = 0;
    let spd = patrolSpd;

    switch (wt.state) {
      case 'patrol': {
        wt.rig.alertSprite.visible = false;
        if (seen) {
          wt.state = 'alert';
          wt.alertTimer = BALANCE.witch.alertReactionDelaySec;
          wt.rig.alertSprite.visible = true;
          this.audio.playSfx('witch_alert', 0.82, 0.08);
          break;
        }
        if (heard) {
          wt.state = 'investigate';
          wt.searchTimer = BALANCE.witch.searchDurationSec;
          wt.rig.alertSprite.visible = true;
          break;
        }
        const wp = wt.patrolPoints[wt.patrolIndex];
        const d = Math.hypot(wp.x - wt.x, wp.y - wt.y);
        if (d < 24) wt.patrolIndex = (wt.patrolIndex + 1) % wt.patrolPoints.length;
        else {
          moveX = (wp.x - wt.x) / d;
          moveY = (wp.y - wt.y) / d;
        }
        break;
      }
      case 'alert': {
        wt.rig.alertSprite.visible = true;
        wt.facingX = dxR;
        wt.facingY = dyR;
        wt.alertTimer -= dt;
        if (wt.alertTimer <= 0) {
          wt.state = 'chase';
          wt.searchTimer = BALANCE.witch.searchDurationSec;
        }
        break;
      }
      case 'chase': {
        wt.rig.alertSprite.visible = false;
        if (!this.reaperAlive) {
          wt.state = 'return';
          break;
        }
        if (!seen) {
          wt.state = 'investigate';
          wt.searchTimer = BALANCE.witch.searchDurationSec;
          break;
        }
        const meleeR = BALANCE.witch.meleeRangeTiles * ts;
        const rangedR = BALANCE.witch.rangedRangeTiles * ts;
        if (distR <= meleeR && wt.meleeCooldown <= 0) {
          wt.state = 'attack';
          wt.pendingAttack = 'claw';
          wt.windupTimer = BALANCE.witch.meleeWindupSec;
          break;
        }
        if (distR <= rangedR && distR > meleeR * 1.15 && wt.rangedCooldown <= 0) {
          wt.state = 'attack';
          wt.pendingAttack = 'bolt';
          wt.windupTimer = BALANCE.witch.rangedCastWindupSec;
          break;
        }
        const inv = 1 / Math.max(distR, 1);
        if (distR > rangedR * 0.72 || distR < meleeR * 1.5) {
          moveX = dxR * inv;
          moveY = dyR * inv;
        } else {
          const flk = wt.id % 2 === 0 ? 1 : -1;
          moveX = -dyR * inv * flk * 0.75 + dxR * inv * 0.25;
          moveY = dxR * inv * flk * 0.75 + dyR * inv * 0.25;
        }
        spd = chaseSpd;
        break;
      }
      case 'attack': {
        wt.facingX = dxR;
        wt.facingY = dyR;
        wt.windupTimer -= dt;
        // Expressive arcane wind-up scale & blazing casting aura!
        if (wt.pendingAttack === 'claw') {
          wt.rig.bodyGroup.scale.set(1.14, 0.94, 1);
          wt.rig.castHalo.scale.set(1.85, 1.85, 1);
        } else {
          wt.rig.bodyGroup.scale.set(1.06, 1.08, 1);
          wt.rig.castHalo.scale.set(2.15, 2.15, 1);
        }
        if (wt.windupTimer <= 0) {
          if (wt.pendingAttack === 'claw') {
            wt.meleeCooldown = BALANCE.witch.meleeCooldownSec;
            this.audio.playSfx('witch_claw', 0.9, 0.07);
            this.vfx.spawnSlashArc(wt.x * WORLD_UNIT, wt.y * WORLD_UNIT, wt.yaw, 1.35, wt.accentHex);
            if (this.reaperAlive && Math.hypot(this.reaperX - wt.x, this.reaperY - wt.y) <= BALANCE.witch.meleeRangeTiles * ts * 1.24) {
              this.damageReaper(BALANCE.witch.meleeDamage, '#ff5268');
            }
          } else if (wt.pendingAttack === 'bolt') {
            wt.rangedCooldown = BALANCE.witch.rangedCooldownSec;
            const bSpd = BALANCE.witch.boltSpeedTilesPerSec * ts;
            const ft = distR / bSpd;
            const lx = this.reaperX + this.reaperVx * ft * BALANCE.witch.boltAimLeadFactor - wt.x;
            const ly = this.reaperY + this.reaperVy * ft * BALANCE.witch.boltAimLeadFactor - wt.y;
            const lLen = Math.max(Math.hypot(lx, ly), 1);
            this.spawnBolt3D(
              wt.x + (lx / lLen) * 24,
              wt.y + (ly / lLen) * 24,
              (lx / lLen) * bSpd,
              (ly / lLen) * bSpd,
              BALANCE.witch.rangedDamage,
              wt.accentHex,
              (BALANCE.witch.rangedRangeTiles * ts * 1.28) / bSpd
            );
            this.audio.playSfx('witch_cast', 0.68, 0.1);
          }
          wt.pendingAttack = 'none';
          wt.state = seen ? 'chase' : 'investigate';
        }
        break;
      }
      case 'investigate': {
        wt.rig.alertSprite.visible = true;
        if (seen) {
          wt.state = 'chase';
          wt.rig.alertSprite.visible = false;
          break;
        }
        const d = Math.hypot(wt.lastKnownX - wt.x, wt.lastKnownY - wt.y);
        if (d > 28) {
          moveX = (wt.lastKnownX - wt.x) / d;
          moveY = (wt.lastKnownY - wt.y) / d;
          spd = chaseSpd * 0.85;
        } else {
          wt.searchTimer -= dt;
          wt.facingX = Math.cos(this.totalTime * 1.9 + wt.id);
          wt.facingY = Math.sin(this.totalTime * 1.9 + wt.id);
          if (wt.searchTimer <= 0) {
            wt.rig.alertSprite.visible = false;
            wt.state = 'return';
          }
        }
        break;
      }
      case 'return': {
        wt.rig.alertSprite.visible = false;
        if (seen) {
          wt.state = 'alert';
          wt.alertTimer = BALANCE.witch.alertReactionDelaySec;
          wt.rig.alertSprite.visible = true;
          this.audio.playSfx('witch_alert', 0.82, 0.08);
          break;
        }
        const home = wt.patrolPoints[wt.patrolIndex];
        const d = Math.hypot(home.x - wt.x, home.y - wt.y);
        if (d < 32) wt.state = 'patrol';
        else {
          moveX = (home.x - wt.x) / d;
          moveY = (home.y - wt.y) / d;
        }
        break;
      }
    }

    // Boids separation so witches flank instead of clumping
    const sepR = BALANCE.witch.separationRadiusTiles * ts;
    let sepX = 0;
    let sepY = 0;
    for (const o of this.witches) {
      if (o.id === wt.id || !o.alive) continue;
      const od = Math.hypot(wt.x - o.x, wt.y - o.y);
      if (od > 0.1 && od < sepR) {
        const push = ((sepR - od) / sepR) * BALANCE.witch.separationWeight;
        sepX += ((wt.x - o.x) / od) * push;
        sepY += ((wt.y - o.y) / od) * push;
      }
    }

    const dirX = moveX + sepX;
    const dirY = moveY + sepY;
    const dl = Math.hypot(dirX, dirY);
    if (dl > 0.05 && wt.state !== 'attack' && wt.state !== 'alert') {
      wt.vx = (dirX / dl) * spd;
      wt.vy = (dirY / dl) * spd;
      wt.facingX = dirX / dl;
      wt.facingY = dirY / dl;
    } else {
      wt.vx *= 0.8;
      wt.vy *= 0.8;
    }

    // Witches avoid acid (avoidAcid = true)!
    const res = world.resolveCircleMovement(wt.x + wt.vx * dt, wt.y + wt.vy * dt, BALANCE.witch.collisionRadiusPx, true);
    wt.x = res.x;
    wt.y = res.y;

    if (wt.state !== 'attack') {
      wt.rig.bodyGroup.scale.lerp(new THREE.Vector3(1, 1, 1), dt * 10);
    }

    wt.yaw = lerpAngle(wt.yaw, Math.atan2(wt.facingX, wt.facingY), dt * 10);
    wt.rig.root.position.set(wt.x * WORLD_UNIT, 0, wt.y * WORLD_UNIT);
    wt.rig.setFacingFlip(wt.facingX >= 0 ? 1 : -1, dt);
    wt.rig.bodyGroup.rotation.z = -Math.max(-0.18, Math.min(0.18, wt.vx / Math.max(chaseSpd, 1) * 0.16));
    wt.rig.setHitFlash(wt.hurtFlash > 0 ? wt.hurtFlash / 0.2 : 0);

    // Orient mini HP bar toward camera when damaged
    const damaged = wt.hp < wt.maxHp;
    wt.rig.hpBarBg.visible = damaged;
    wt.rig.hpBarFill.visible = damaged;
    if (damaged) {
      wt.rig.hpBarBg.quaternion.copy(this.camera.quaternion);
      wt.rig.hpBarFill.quaternion.copy(this.camera.quaternion);
      wt.rig.hpBarFill.scale.x = Math.max(0.001, wt.hp / wt.maxHp);
    }
  }

  private updateWarden3D(dt: number, world: CollisionWorld, canAct: boolean): void {
    const rig = this.wardenRig;
    if (!rig) return;

    // Update active 3D Shadow Clones (exact 10.0s lifetime!)
    const ts = BALANCE.world.tileSize;
    const cloneSpd = BALANCE.reaper.baseSpeedTilesPerSec * ts * BALANCE.warden.shadowCloneSpeedMultiplier;
    for (let i = this.wardenClones.length - 1; i >= 0; i--) {
      const cl = this.wardenClones[i];
      if (!cl.alive) {
        this.wardenClones.splice(i, 1);
        continue;
      }
      cl.age += dt;
      if (cl.age >= BALANCE.warden.shadowCloneLifetimeSec) {
        cl.alive = false;
        this.entitiesGroup.remove(cl.rig.root);
        this.vfx.spawnDeathSmokePlume(cl.x * WORLD_UNIT, cl.y * WORLD_UNIT, 0x9e3bff, 0.85);
        this.wardenClones.splice(i, 1);
        continue;
      }
      if (this.reaperAlive) {
        const dx = this.reaperX - cl.x;
        const dy = this.reaperY - cl.y;
        const d = Math.max(Math.hypot(dx, dy), 1);
        const nxt = world.resolveCircleMovement(
          cl.x + (dx / d) * cloneSpd * dt,
          cl.y + (dy / d) * cloneSpd * dt,
          BALANCE.warden.shadowCloneCollisionRadiusPx,
          false
        );
        cl.x = nxt.x;
        cl.y = nxt.y;
        cl.yaw = lerpAngle(cl.yaw, Math.atan2(dx, dy), dt * 14);
        cl.rig.root.position.set(cl.x * WORLD_UNIT, 0, cl.y * WORLD_UNIT);
        cl.rig.setFacingFlip(dx >= 0 ? 1 : -1, dt);
        cl.rig.bodyGroup.rotation.z = -(dx / d) * 0.14;
        cl.rig.bodyGroup.position.y = Math.abs(Math.sin(this.totalTime * 14 + cl.id)) * 0.18;

        if (canAct && d <= BALANCE.warden.shadowCloneRangeTiles * ts * 0.82) {
          this.damageReaper(BALANCE.warden.shadowCloneContactDamage, '#c77dff');
          cl.alive = false;
          this.entitiesGroup.remove(cl.rig.root);
          this.vfx.spawnDeathSmokePlume(cl.x * WORLD_UNIT, cl.y * WORLD_UNIT, 0x9e3bff, 0.85);
          this.wardenClones.splice(i, 1);
          continue;
        }
      }
      const rem = BALANCE.warden.shadowCloneLifetimeSec - cl.age;
      cl.rig.material.opacity = rem < 1.5 ? 0.3 + 0.38 * Math.abs(Math.sin(this.totalTime * 22)) : 0.72;
    }

    // Dissolve death
    if (this.wardenState === 'dying') {
      this.wardenDissolveTimer += dt;
      const p = Math.min(1, this.wardenDissolveTimer / BALANCE.warden.dissolveDurationSec);
      rig.updateDissolve(p, this.totalTime);
      if (Math.random() < 0.55 && p < 0.9) {
        this.vfx.spawnDeathSmokePlume(this.wardenX * WORLD_UNIT, this.wardenY * WORLD_UNIT, 0xff3b6b, 0.85);
      }
      if (p >= 1) {
        this.wardenState = 'dead';
        rig.root.visible = false;
      }
      return;
    }
    if (this.wardenState === 'dead') return;

    // Constant eerie hover breathe & dark smoke leaking from Warden's hem
    this.wardenHemSmokeTimer -= dt;
    if (this.wardenHemSmokeTimer <= 0) {
      this.wardenHemSmokeTimer = 0.16;
      this.vfx.spawnParticle({
        x: this.wardenX * WORLD_UNIT + (Math.random() - 0.5) * 0.8,
        y: 0.25,
        z: this.wardenY * WORLD_UNIT + (Math.random() - 0.5) * 0.8,
        vx: (Math.random() - 0.5) * 0.35,
        vy: 0.75,
        vz: (Math.random() - 0.5) * 0.35,
        life: 0.65,
        startScale: 0.75,
        endScale: 1.6,
        color: 0x090b10,
        alpha: 0.55,
      });
    }

    if (!canAct) return;

    const speed = BALANCE.reaper.baseSpeedTilesPerSec * ts * BALANCE.warden.moveSpeedMultiplier;
    if (this.wardenBlastCd > 0) this.wardenBlastCd = Math.max(0, this.wardenBlastCd - dt);
    if (this.wardenCloneCd > 0) this.wardenCloneCd = Math.max(0, this.wardenCloneCd - dt);
    if (this.wardenHurtFlash > 0) this.wardenHurtFlash = Math.max(0, this.wardenHurtFlash - dt);

    const dx = this.reaperX - this.wardenX;
    const dy = this.reaperY - this.wardenY;
    const dist = Math.hypot(dx, dy);
    const wakeR = BALANCE.warden.wakeupRangeTiles * ts;
    const blastR = BALANCE.warden.staffBlastRangeTiles * ts;

    let moveX = 0;
    let moveY = 0;

    switch (this.wardenState) {
      case 'patrol': {
        if (this.reaperAlive && dist <= wakeR && (!this.hiddenInBush || dist <= ts * 2.4)) {
          this.wardenAwakened = true;
          this.wardenState = 'chase';
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.45);
          this.zoomPulse = -0.14;
          this.audio.playSfx('warden_step', 1.0, 0.04);
          this.ui.showToast('THE FACELESS WARDEN AWAKENS!', 2500);
          break;
        }
        const wp = this.wardenPatrol[this.wardenPatrolIdx];
        const wd = Math.hypot(wp.x - this.wardenX, wp.y - this.wardenY);
        if (wd < 28) this.wardenPatrolIdx = (this.wardenPatrolIdx + 1) % this.wardenPatrol.length;
        else {
          moveX = (wp.x - this.wardenX) / wd;
          moveY = (wp.y - this.wardenY) / wd;
        }
        break;
      }

      case 'chase': {
        if (!this.reaperAlive) {
          this.wardenState = 'patrol';
          break;
        }
        // Super: Shadow Clones (max 3 uses per match!)
        if (this.wardenCloneUsesLeft > 0 && this.wardenCloneCd <= 0 && dist <= blastR * 1.05 && this.wardenClones.length === 0) {
          this.wardenState = 'summon_clones';
          this.wardenStateTimer = BALANCE.warden.shadowCloneSummonAnimSec;
          this.audio.playSfx('warden_summon', 0.96, 0.03);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.42);
          this.ui.showToast('SHADOW CLONES SUMMONED!', 2000);
          break;
        }
        // Long-Range WAVY RAY Staff Blast!
        if (this.wardenBlastCd <= 0 && dist <= blastR && world.hasLineOfSight(this.wardenX, this.wardenY, this.reaperX, this.reaperY)) {
          this.wardenState = 'telegraph_wavy';
          this.wardenStateTimer = BALANCE.warden.staffBlastTelegraphSec;
          const inv = 1 / Math.max(dist, 1);
          this.wardenAimX = dx * inv;
          this.wardenAimY = dy * inv;
          this.wardenFacingX = this.wardenAimX;
          this.wardenFacingY = this.wardenAimY;
          this.audio.playSfx('warden_charge', 0.9, 0.02);
          break;
        }
        if (dist > ts * 2.3) {
          moveX = dx / Math.max(dist, 1);
          moveY = dy / Math.max(dist, 1);
        }
        break;
      }

      case 'telegraph_wavy': {
        this.wardenStateTimer -= dt;
        const prog = 1 - Math.max(0, this.wardenStateTimer / BALANCE.warden.staffBlastTelegraphSec);
        // Dramatic staff thrust pose + flaring crimson crystal + animated undulating WAVY RAY telegraph!
        rig.setPose('side');
        rig.setFacingFlip(this.wardenAimX >= 0 ? 1 : -1, dt);
        rig.bodyGroup.scale.set(1.0 + prog * 0.08, 1.0 + prog * 0.08, 1);
        rig.orbHalo.scale.setScalar(2.1 + prog * 1.8);
        rig.orbLight.intensity = 6.5 + prog * 6.5;

        const ox = this.wardenX * WORLD_UNIT + this.wardenAimX * 1.15;
        const oz = this.wardenY * WORLD_UNIT + this.wardenAimY * 1.15;
        this.vfx.showWavyTelegraph(ox, oz, this.wardenAimX, this.wardenAimY, BALANCE.warden.staffBlastRangeTiles, prog, this.totalTime);

        if (this.wardenStateTimer <= 0) {
          this.vfx.fireWavyRay(
            ox,
            oz,
            this.wardenAimX,
            this.wardenAimY,
            BALANCE.warden.staffBlastRangeTiles,
            BALANCE.warden.staffBlastDamage
          );
          this.vfx.spawnHitBurst(ox, 1.5, oz, 0xff3b6b, 18);
          this.audio.playSfx('warden_blast', 0.96, 0.04);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.36);
          this.wardenBlastCd = BALANCE.warden.staffBlastCooldownSec;
          this.wardenState = 'chase';
        }
        break;
      }

      case 'summon_clones': {
        this.wardenStateTimer -= dt;
        const prog = 1 - Math.max(0, this.wardenStateTimer / BALANCE.warden.shadowCloneSummonAnimSec);
        rig.setPose('front');
        rig.bodyGroup.position.y = prog * 0.65;
        rig.bodyGroup.scale.set(1.0 + prog * 0.1, 1.0 + prog * 0.12, 1);
        rig.orbLight.color.setHex(0x9e3bff);
        rig.orbLight.intensity = 8.5;

        if (Math.random() < 0.45) {
          this.vfx.spawnShockwave(this.wardenX * WORLD_UNIT, this.wardenY * WORLD_UNIT, 2.2 + prog * 1.4, 0x9e3bff, 0.35);
        }

        if (this.wardenStateTimer <= 0) {
          this.wardenCloneUsesLeft = Math.max(0, this.wardenCloneUsesLeft - 1);
          this.wardenCloneCd = BALANCE.warden.shadowCloneCooldownSec;
          rig.orbLight.color.setHex(0xff3377);
          const baseAng = Math.atan2(dy, dx);
          for (let i = 0; i < BALANCE.warden.shadowCloneCount; i++) {
            const ang = baseAng + ((i - 1) * Math.PI * 2) / 3;
            const pos = world.resolveCircleMovement(
              this.wardenX + Math.cos(ang) * 96,
              this.wardenY + Math.sin(ang) * 96,
              BALANCE.warden.shadowCloneCollisionRadiusPx,
              false
            );
            const cRig = buildShadowClone3D(this.bank);
            cRig.root.position.set(pos.x * WORLD_UNIT, 0, pos.y * WORLD_UNIT);
            this.entitiesGroup.add(cRig.root);
            this.vfx.spawnDeathSmokePlume(pos.x * WORLD_UNIT, pos.y * WORLD_UNIT, 0x9e3bff, 0.85);
            this.wardenClones.push({
              id: this.nextCloneId++,
              rig: cRig,
              x: pos.x,
              y: pos.y,
              yaw: ang,
              alive: true,
              age: 0,
              smokeTimer: 0,
            });
          }
          this.wardenState = 'chase';
        }
        break;
      }
    }

    if (Math.hypot(moveX, moveY) > 0.05) {
      this.wardenFacingX = moveX;
      this.wardenFacingY = moveY;
      const res = world.resolveCircleMovement(
        this.wardenX + moveX * speed * dt,
        this.wardenY + moveY * speed * dt,
        BALANCE.warden.collisionRadiusPx,
        false
      );
      this.wardenX = res.x;
      this.wardenY = res.y;

      this.wardenStepTimer -= dt;
      if (this.wardenStepTimer <= 0) {
        this.wardenStepTimer = BALANCE.warden.footstepShakeIntervalSec;
        this.vfx.spawnShockwave(this.wardenX * WORLD_UNIT, this.wardenY * WORLD_UNIT, 1.35, 0x457b8a, 0.35);
        if (dist < 820) {
          const att = Math.max(0.15, 1 - dist / 820);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.24 * att);
          this.audio.playSfx('warden_step', 0.78 * att, 0.06);
        }
      }
    }

    if (this.wardenState !== 'telegraph_wavy' && this.wardenState !== 'summon_clones') {
      const moving = Math.hypot(moveX, moveY) > 0.05;
      if (this.wardenFacingY < -0.62) rig.setPose('back');
      else if (Math.abs(this.wardenFacingX) > 0.52) rig.setPose('side');
      else rig.setPose('front');

      rig.setFacingFlip(this.wardenFacingX >= 0 ? 1 : -1, dt);
      rig.bodyGroup.scale.lerp(new THREE.Vector3(1, 1, 1), dt * 8);
      rig.bodyGroup.position.y = moving ? Math.abs(Math.sin(this.totalTime * 4.2)) * 0.14 : Math.sin(this.totalTime * 2.5) * 0.07;
      rig.bodyGroup.rotation.z = Math.sin(this.totalTime * 3.8) * (moving ? 0.05 : 0.015);
      const hp = 2.0 + Math.sin(this.totalTime * 4) * 0.22;
      rig.orbHalo.scale.set(hp, hp, 1);
      rig.orbLight.intensity = 5.2;
    }

    this.wardenYaw = lerpAngle(this.wardenYaw, Math.atan2(this.wardenFacingX, this.wardenFacingY), dt * 7);
    rig.root.position.set(this.wardenX * WORLD_UNIT, 0, this.wardenY * WORLD_UNIT);
    rig.setHitFlash(this.wardenHurtFlash > 0 ? this.wardenHurtFlash / 0.18 : 0);
  }

  private spawnBolt3D(x: number, y: number, vx: number, vy: number, damage: number, color: number, life: number): void {
    const slot = this.bolts.find((b) => !b.active);
    if (!slot) return;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.radius = BALANCE.witch.boltRadiusPx;
    slot.damage = damage;
    slot.color = color;
    slot.age = 0;
    slot.life = life;
    (slot.mesh.material as THREE.MeshBasicMaterial).color.setHex(color);
    const halo = slot.mesh.children[0] as THREE.Sprite | undefined;
    if (halo) (halo.material as THREE.SpriteMaterial).color.setHex(color);
    slot.mesh.position.set(x * WORLD_UNIT, 1.05, y * WORLD_UNIT);
    slot.mesh.visible = true;
  }

  private spawnCoinBurst3D(x: number, y: number, totalCoins: number, pieces: number): void {
    const per = Math.floor(totalCoins / pieces);
    let rem = totalCoins - per * pieces;
    const coinGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.05, 10);
    for (let i = 0; i < pieces; i++) {
      const val = per + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
      const ang = (Math.PI * 2 * i) / pieces + Math.random() * 0.5;
      const spd = 95 + Math.random() * 90;
      const mesh = new THREE.Mesh(coinGeo, this.world3D.materials.goldCoin);
      mesh.rotation.x = Math.PI * 0.35;
      mesh.position.set(x * WORLD_UNIT, 0.35, y * WORLD_UNIT);
      this.entitiesGroup.add(mesh);
      this.coins.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        value: val,
        age: 0,
        mesh,
      });
    }
  }

  private updateObjectivesAndBolts3D(dt: number, world: CollisionWorld): void {
    const ts = BALANCE.world.tileSize;
    const playing = this.phase === 'playing' && this.reaperAlive;

    // 1. Check Boss WAVY RAY hit on Reaper!
    if (playing && this.vfx.testWavyRayHit(this.reaperX * WORLD_UNIT, this.reaperY * WORLD_UNIT, BALANCE.reaper.collisionRadiusPx * WORLD_UNIT)) {
      this.vfx.wavyRay.hitPlayerAlready = true;
      this.vfx.spawnHitBurst(this.reaperX * WORLD_UNIT, 1.1, this.reaperY * WORLD_UNIT, 0xff3b6b, 20);
      this.damageReaper(this.vfx.wavyRay.damage, '#ff3b6b');
    }

    // 2. Smoke Souls
    const pullR = BALANCE.objectives.soulPullRadiusTiles * ts;
    const pickR = BALANCE.objectives.soulPickupRadiusTiles * ts;
    const pullSpd = BALANCE.objectives.soulPullSpeedTilesPerSec * ts;

    for (const s of this.souls) {
      if (s.collected) continue;
      const dx = this.reaperX - s.x;
      const dy = this.reaperY - s.y;
      const d = Math.hypot(dx, dy);

      if (playing && d < pullR) s.pulling = true;
      if (s.pulling && playing) {
        const inv = 1 / Math.max(d, 1);
        s.x += dx * inv * pullSpd * dt;
        s.y += dy * inv * pullSpd * dt;
      }

      const bob = Math.sin(this.totalTime * 3.0 + s.bobPhase) * 0.18;
      s.rig.root.position.set(s.x * WORLD_UNIT, bob, s.y * WORLD_UNIT);
      s.rig.ghostGroup.rotation.z = Math.sin(this.totalTime * 2.2 + s.bobPhase) * 0.06;
      const haloSc = 2.0 + Math.sin(this.totalTime * 4.5 + s.bobPhase) * 0.25;
      s.rig.haloSprite.scale.set(haloSc, haloSc, 1);

      s.trailTimer -= dt;
      if (s.trailTimer <= 0) {
        s.trailTimer = s.pulling ? 0.04 : 0.22;
        this.vfx.spawnParticle({
          x: s.x * WORLD_UNIT,
          y: 0.6 + bob,
          z: s.y * WORLD_UNIT,
          vx: (Math.random() - 0.5) * 0.3,
          vy: 0.65,
          vz: (Math.random() - 0.5) * 0.3,
          life: 0.45,
          startScale: 0.32,
          endScale: 0.04,
          color: 0x52ffa4,
          additive: true,
        });
      }

      if (playing && d <= pickR) {
        s.collected = true;
        s.rig.root.visible = false;
        this.soulsCollected++;
        this.audio.playSfx('soul_pickup', 0.92, 0.04);
        this.haptics.soulCollect();
        this.vfx.spawnHitBurst(s.x * WORLD_UNIT, 0.8, s.y * WORLD_UNIT, 0x39ff88, 16);
        this.vfx.spawnShockwave(s.x * WORLD_UNIT, s.y * WORLD_UNIT, 1.5, 0x7effbf, 0.38);
        this.ui.spawnFloatingText(this.reaperX, this.reaperY, `SOUL ${this.soulsCollected}/${BALANCE.world.soulsToWin}`, '#39ff88');

        if (this.soulsCollected >= BALANCE.world.soulsToWin) {
          this.phase = 'victory_cin';
          this.victoryTimer = 0;
          this.reaperState = 'victory';
          this.isDashing = false;
          this.input.setEnabled(false);
          this.ui.showHud(false);
          this.audio.playSfx('victory_fanfare', 0.92, 0.0);
          this.audio.setDynamicLayers(0, 0);
          for (let k = 0; k < BALANCE.world.soulsToWin; k++) {
            const sr = buildSmokeSoul3D(this.bank);
            sr.root.scale.setScalar(0.8);
            this.victorySwirlGroup.add(sr.root);
            this.victorySwirlSouls.push(sr);
          }
        }
      }
    }

    // 3. Coffin Chests (Gothic Closed -> Overflowing Gold Open Swap!)
    const chestR = BALANCE.objectives.chestInteractRadiusTiles * ts;
    for (const c of this.chests) {
      if (c.opened) {
        c.rig.glowLight.intensity = 2.6 + Math.sin(this.totalTime * 4) * 0.4;
        continue;
      }
      const d = Math.hypot(this.reaperX - c.x, this.reaperY - c.y);
      if (playing && d <= chestR) {
        c.openProgress = Math.min(1, c.openProgress + dt / BALANCE.objectives.chestOpenDurationSec);
        c.rig.root.rotation.z = Math.sin(this.totalTime * 34) * 0.06 * c.openProgress;
        (c.rig.progressRing.material as THREE.MeshBasicMaterial).opacity = 0.82;
        c.rig.progressRing.scale.setScalar(0.6 + c.openProgress * 0.55);

        if (c.openProgress >= 1) {
          c.opened = true;
          c.rig.root.rotation.z = 0;
          c.rig.setOpened(true);
          (c.rig.progressRing.material as THREE.MeshBasicMaterial).opacity = 0;
          const reward =
            BALANCE.objectives.chestCoinsMin +
            Math.floor(Math.random() * (BALANCE.objectives.chestCoinsMax - BALANCE.objectives.chestCoinsMin + 1));
          this.audio.playSfx('chest_open', 0.92, 0.03);
          this.haptics.hitLight();
          this.vfx.spawnHitBurst(c.x * WORLD_UNIT, 0.8, c.y * WORLD_UNIT, 0xffc93c, 22);
          this.vfx.spawnShockwave(c.x * WORLD_UNIT, c.y * WORLD_UNIT, 2.0, 0xffc93c, 0.45);
          this.spawnCoinBurst3D(c.x, c.y, reward, 8);
          this.ui.spawnFloatingText(c.x, c.y, `+${reward} COINS`, '#ffc93c');
        }
      } else {
        c.openProgress = Math.max(0, c.openProgress - dt * 1.5);
        c.rig.root.rotation.z = 0;
        (c.rig.progressRing.material as THREE.MeshBasicMaterial).opacity = c.openProgress * 0.5;
      }
    }

    // 4. Dropped 3D Gold Coins
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const coin = this.coins[i];
      coin.age += dt;
      coin.vx *= Math.pow(0.88, dt * 60);
      coin.vy *= Math.pow(0.88, dt * 60);
      if (playing && coin.age > 0.22) {
        const dx = this.reaperX - coin.x;
        const dy = this.reaperY - coin.y;
        const d = Math.hypot(dx, dy);
        if (d < 220) {
          coin.x += (dx / Math.max(d, 1)) * 560 * dt;
          coin.y += (dy / Math.max(d, 1)) * 560 * dt;
        }
        if (d < 34) {
          this.coinsEarnedThisMatch += coin.value;
          this.saveManager.addCoins(coin.value);
          this.audio.playSfx('ui_click', 0.32, 0.18);
          this.entitiesGroup.remove(coin.mesh);
          this.coins.splice(i, 1);
          continue;
        }
      }
      coin.x += coin.vx * dt;
      coin.y += coin.vy * dt;
      coin.mesh.position.set(coin.x * WORLD_UNIT, 0.35 + Math.sin(this.totalTime * 7 + i) * 0.1, coin.y * WORLD_UNIT);
      coin.mesh.rotation.y += dt * 4.5;
    }

    // 5. Witch Magic Bolts
    for (const b of this.bolts) {
      if (!b.active) continue;
      b.age += dt;
      if (b.age >= b.life) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.mesh.position.set(b.x * WORLD_UNIT, 1.05, b.y * WORLD_UNIT);

      if (Math.random() < 0.65) {
        this.vfx.spawnParticle({
          x: b.x * WORLD_UNIT,
          y: 1.05,
          z: b.y * WORLD_UNIT,
          vx: 0,
          vy: 0.2,
          vz: 0,
          life: 0.2,
          startScale: 0.35,
          endScale: 0.03,
          color: b.color,
          additive: true,
        });
      }

      if (world.hitsObstacle(b.x, b.y, b.radius * 0.65)) {
        b.active = false;
        b.mesh.visible = false;
        this.vfx.spawnHitBurst(b.x * WORLD_UNIT, 1.0, b.y * WORLD_UNIT, b.color, 10);
        continue;
      }

      if (playing && Math.hypot(b.x - this.reaperX, b.y - this.reaperY) <= b.radius + BALANCE.reaper.collisionRadiusPx) {
        b.active = false;
        b.mesh.visible = false;
        this.vfx.spawnHitBurst(b.x * WORLD_UNIT, 1.0, b.y * WORLD_UNIT, b.color, 14);
        this.damageReaper(b.damage, '#e2a8ff');
      }
    }
  }

  private worldPxToScreen(wx: number, wy: number, height3D = 1.0): { x: number; y: number } {
    this.projVec.set(wx * WORLD_UNIT, height3D, wy * WORLD_UNIT).project(this.camera);
    const w = this.canvasHost.clientWidth;
    const h = this.canvasHost.clientHeight;
    return {
      x: (this.projVec.x * 0.5 + 0.5) * w,
      y: (-this.projVec.y * 0.5 + 0.5) * h,
    };
  }

  private pushHudAndMinimap(map: GeneratedMap, input: InputState): void {
    const hunters: HunterIndicator[] = [];
    const minimapWitches: Array<{ x: number; y: number; color: string; hunting: boolean }> = [];

    for (const wt of this.witches) {
      if (!wt.alive) continue;
      const hunting = wt.state === 'alert' || wt.state === 'chase' || wt.state === 'attack' || wt.state === 'investigate';
      minimapWitches.push({ x: wt.x, y: wt.y, color: wt.accentCss, hunting });
      if (hunting) {
        const sc = this.worldPxToScreen(wt.x, wt.y, 1.4);
        hunters.push({ screenX: sc.x, screenY: sc.y, color: wt.accentCss, isBoss: false });
      }
    }

    if (this.wardenAwakened && this.wardenAlive) {
      const sc = this.worldPxToScreen(this.wardenX, this.wardenY, 2.2);
      hunters.push({ screenX: sc.x, screenY: sc.y, color: '#ff3b6b', isBoss: true });
    }

    const dashFrac =
      this.dashCharges >= BALANCE.reaper.maxDashCharges
        ? 1
        : Math.min(1, this.dashRechargeTimer / BALANCE.reaper.dashCooldownSec);

    this.ui.updateHud({
      hp: this.reaperHp,
      maxHp: BALANCE.reaper.maxHp,
      isRegenerating: this.isRegenerating,
      souls: this.soulsCollected,
      soulsRequired: BALANCE.world.soulsToWin,
      coins: this.saveManager.getCoins(),
      hidden: this.hiddenInBush,
      seed: map.seed,
      showSeed: this.saveManager.getSettings().showDebugSeed,
      dashCharges: this.dashCharges,
      maxDashCharges: BALANCE.reaper.maxDashCharges,
      dashRechargeFraction: dashFrac,
      bossAwakened: this.wardenAwakened,
      bossAlive: this.wardenAlive,
      bossHp: this.wardenHp,
      bossMaxHp: BALANCE.warden.maxHp,
      hunters,
      input,
    });

    this.minimapAccum += 1 / 60;
    if (this.minimapAccum >= 0.1) {
      this.minimapAccum = 0;
      this.ui.renderMinimap(
        map,
        this.reaperX,
        this.reaperY,
        this.reaperFacingX,
        this.reaperFacingY,
        this.souls,
        this.chests,
        minimapWitches,
        this.wardenAlive ? { x: this.wardenX, y: this.wardenY, awakened: this.wardenAwakened } : null
      );
    }
  }

  private finishMatch(won: boolean): void {
    if (this.phase === 'results') return;
    this.phase = 'results';
    this.input.setEnabled(false);
    this.audio.setDynamicLayers(0, 0);

    this.saveManager.recordMatchResult({
      won,
      elapsedSec: this.matchTimeSec,
      soulsCollected: this.soulsCollected,
      witchesDefeated: this.witchesDefeated,
      wardenDefeated: this.wardenDefeated,
    });
    this.ui.syncSaveData(this.saveManager.getData());

    this.ui.showResults({
      won,
      soulsCollected: this.soulsCollected,
      soulsRequired: BALANCE.world.soulsToWin,
      coinsEarned: this.coinsEarnedThisMatch,
      totalCoins: this.saveManager.getCoins(),
      elapsedSec: this.matchTimeSec,
      witchesDefeated: this.witchesDefeated,
      wardenDefeated: this.wardenDefeated,
    });
  }

  private buildDebugApi() {
    return {
      getState: () => ({
        phase: this.phase,
        is3D: true,
        seed: this.map?.seed ?? null,
        fps: this.fpsSamples.length
          ? Math.round(this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length)
          : 0,
        reaper: {
          x: Math.round(this.reaperX),
          y: Math.round(this.reaperY),
          hp: Math.round(this.reaperHp),
          hidden: this.hiddenInBush,
          inAcid: this.inAcid,
          dashCharges: this.dashCharges,
          state: this.reaperState,
        },
        soulsCollected: this.soulsCollected,
        soulsTotal: this.souls.length,
        witchesAlive: this.witches.filter((w) => w.alive).length,
        warden: {
          hp: this.wardenHp,
          awakened: this.wardenAwakened,
          state: this.wardenState,
          wavyRayActive: this.vfx.wavyRay.active,
          clonesActive: this.wardenClones.length,
          cloneUsesLeft: this.wardenCloneUsesLeft,
        },
        coins: this.saveManager.getCoins(),
      }),
      startMatch: (seed?: number, skipIntro = false) => this.startNewMatch(seed, skipIntro),
      skipIntro: () => this.skipIntro(),
      teleportReaperToWarden: () => {
        this.reaperX = this.wardenX - 240;
        this.reaperY = this.wardenY + 90;
        this.camLookX = this.reaperX * WORLD_UNIT;
        this.camLookZ = this.reaperY * WORLD_UNIT;
      },
      fireWardenWavyRayNow: () => {
        this.wardenAwakened = true;
        this.wardenState = 'chase';
        const dx = this.reaperX - this.wardenX;
        const dy = this.reaperY - this.wardenY;
        const d = Math.max(Math.hypot(dx, dy), 1);
        this.wardenAimX = dx / d;
        this.wardenAimY = dy / d;
        const ox = this.wardenX * WORLD_UNIT + this.wardenAimX * 0.85;
        const oz = this.wardenY * WORLD_UNIT + this.wardenAimY * 0.85;
        this.vfx.fireWavyRay(ox, oz, this.wardenAimX, this.wardenAimY, BALANCE.warden.staffBlastRangeTiles, BALANCE.warden.staffBlastDamage);
      },
      teleportReaperToBush: () => {
        if (this.map && this.map.bushes.length > 0) {
          const b = this.map.bushes[0];
          this.reaperX = b.x;
          this.reaperY = b.y;
          this.camLookX = this.reaperX * WORLD_UNIT;
          this.camLookZ = this.reaperY * WORLD_UNIT;
        }
      },
      teleportReaperToWitch: () => {
        const wt = this.witches.find((w) => w.alive);
        if (wt) {
          this.reaperX = wt.x - 115;
          this.reaperY = wt.y + 30;
          this.camLookX = this.reaperX * WORLD_UNIT;
          this.camLookZ = this.reaperY * WORLD_UNIT;
        }
      },
      triggerDash: () => this.input.triggerDashFromButton(1, 0),
      triggerDeath: () => this.damageReaper(99999, '#ff4242'),
      setQuality: (q: 'high' | 'medium' | 'low') => this.applySettings({ quality: q }),
    };
  }
}
