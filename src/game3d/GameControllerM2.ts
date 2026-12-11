import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { AudioManager } from '../engine/AudioManager';
import { Haptics } from '../engine/Haptics';
import { InputManager } from '../engine/InputManager';
import { OfflineAssetBank3D } from '../verticalslice/OfflineLoader3D';
import { CinematicGradeShader } from '../verticalslice/PBRMaterials3D';
import { SpringBoneController } from '../verticalslice/SpringBoneSystem';
import { GameHUD3D, type QualityTier, type WorldMarker } from './GameHUD3D';
import {
  generateProceduralGraveyard,
  hasLineOfSight,
  resolveWorldCollisions,
  type GraveyardWorldData,
  type WitchVariant,
} from './ProceduralGraveyard3D';
import {
  AURA_CATALOG,
  UPGRADE_CATALOG,
  computePlayerStats,
  getUpgradeCost,
  loadSaveData,
  persistSaveData,
  type AuraSkinId,
  type PersistentSaveData,
  type UpgradeLevels,
} from './SaveAndShop';
import { buildProceduralTerrainAndRiver } from './TerrainRiver3D';
import { CryptEscapePortal3D, FacelessWardenBoss3D } from './WavyRayBoss3D';

interface OccludableProp {
  root: THREE.Object3D;
  x: number;
  z: number;
  radius: number;
  materials: THREE.MeshStandardMaterial[];
  currentAlpha: number;
}

interface TinyVfxParticle {
  sprite: THREE.Sprite;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  s0: number;
  s1: number;
  alpha0: number;
  active: boolean;
}

interface ActiveSoul {
  id: number;
  x: number;
  z: number;
  collected: boolean;
  group: THREE.Group;
  updateShader: (t: number) => void;
  phase: number;
}

interface ActiveChest {
  id: number;
  x: number;
  z: number;
  goldAmount: number;
  opened: boolean;
  lid: THREE.Object3D | null;
  lidAngle: number;
  light: THREE.PointLight;
}

interface ActiveBush {
  id: number;
  x: number;
  z: number;
  obj: THREE.Object3D;
  rustle: number;
}

interface GoldCoinDrop {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  value: number;
  age: number;
  collected: boolean;
}

interface WitchBolt {
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  damage: number;
  variant: WitchVariant;
  age: number;
  maxLife: number;
  alive: boolean;
}

type WitchState = 'patrol' | 'alert' | 'chase' | 'cast_windup' | 'melee_windup' | 'search' | 'dissolve' | 'dead';

interface ActiveWitch {
  id: number;
  variant: WitchVariant;
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  activeClip: string;
  springs: SpringBoneController;
  castAnchor: THREE.Object3D;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  state: WitchState;
  stateTimer: number;
  patrol: Array<{ x: number; z: number }>;
  patrolIdx: number;
  lastKnownX: number;
  lastKnownZ: number;
  rangedCd: number;
  meleeCd: number;
  hurtFlash: number;
  dissolveAge: number;
  phase: number;
  accentHex: number;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * Math.min(1, t);
}

function angleDiffAbs(a: number, b: number): number {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

const VARIANT_HEX: Record<WitchVariant, number> = {
  violet: 0xa84dff,
  yellow: 0xe6ff2a,
  cyan: 0x22eeff,
};

const VARIANT_CSS: Record<WitchVariant, string> = {
  violet: '#c870ff',
  yellow: '#eeff44',
  cyan: '#42f4ff',
};

/**
 * COMPLETE REAL-3D GREEN REAPER GAME CONTROLLER (M1 + M2 + M3 + M4 + M5):
 * - Live 3D Main Menu framing the FULL unclipped v4 Green Reaper in the moonlit Crypt courtyard
 * - Persistent Offline Armory Shop (4 upgrades + 3 live-preview 3D scythe/cloak aura skins)
 * - Smooth Cinematic Camera Glide from Menu -> Gameplay
 * - Seeded 52m x 40m Procedural 3D Graveyard (4-layer PBR terrain + puddles, winding bubbling acid river, 3 stone bridges)
 * - 7 Living-Shadow Witches (Violet / Yellow / Cyan) + 12 3D Swirling Smoke Souls + 3 Coffin Chests + 5 Hiding Bushes
 * - The Faceless Warden 3D Boss (`boss_warden.glb`) with Volumetric 3D WAVY-RAY STAFF BEAM & 3 Phantom Shadow Clones!
 * - Glowing 3D North Crypt Escape Portal unlocking on 10/10 Souls (or Warden defeat)
 */
export class GameControllerM2 {
  private renderer!: THREE.WebGLRenderer;
  private composer!: EffectComposer;
  private bloomPass!: UnrealBloomPass;
  private gradePass!: ShaderPass;
  private scene!: THREE.Scene;
  private worldGroup = new THREE.Group();
  private camera!: THREE.PerspectiveCamera;

  private moonKeyLight!: THREE.DirectionalLight;
  private playerSpotLight!: THREE.SpotLight;
  private lanternLightPool: Array<{ light: THREE.PointLight; phase: number }> = [];
  private acidNearLight!: THREE.PointLight;

  private bank = new OfflineAssetBank3D();
  private input!: InputManager;
  private audio = new AudioManager();
  private haptics = new Haptics();
  private hud!: GameHUD3D;
  private saveData: PersistentSaveData = loadSaveData();

  private world!: GraveyardWorldData;
  private updateRiver: (t: number) => void = () => {};
  private boss: FacelessWardenBoss3D | null = null;
  private escapePortal: CryptEscapePortal3D | null = null;

  // Screen & Intro Transition Mode
  private screenMode: 'menu' | 'intro_glide' | 'playing' = 'menu';
  private introGlideT = 0;
  private cameraDebugMode: 'normal' | 'boss_closeup' = 'normal';

  // Player (Green Reaper)
  private reaperRoot = new THREE.Group();
  private reaperModel: THREE.Object3D | null = null;
  private reaperMixer!: THREE.AnimationMixer;
  private reaperActions = new Map<string, THREE.AnimationAction>();
  private reaperActiveClip = '';
  private reaperSprings = new SpringBoneController();
  private reaperX = 0;
  private reaperZ = -5.8;
  private reaperVx = 0;
  private reaperVz = 0;
  private reaperYaw = 0.24;
  private reaperHp = 3200;
  private reaperMaxHp = 3200;
  private playerDashDamage = 1300;
  private playerMoveSpeed = 5.8;
  private playerGoldMult = 1.0;
  private playerSoulPullRadius = 2.65;
  private playerAuraHex = 0x1ee880;
  private timeSinceDamage = 99;
  private invulnTimer = 0;
  private chillTimer = 0;
  private inAcid = false;
  private acidTickAccum = 0;
  private hiddenInBush = false;
  private revealTimer = 0;
  private footstepAccum = 0;

  // Dash-Slash combat state
  private dashCharges = 2;
  private readonly maxDashCharges = 2;
  private dashRecharge = 0;
  private dashCooldownSec = 1.35;
  private dashTimer = 0;
  private dashDirX = 0;
  private dashDirZ = 1;
  private dashHitIds = new Set<string>();

  // Run Objectives & Progression
  private soulsCollected = 0;
  private readonly soulsToWin = 10;
  private runGold = 0;
  private witchesSlain = 0;
  private bossDefeated = false;
  private runTimeSec = 0;
  private paused = false;
  private runEnded = false;
  private hitStopTimer = 0;

  // Dynamic World Entities
  private occluders: OccludableProp[] = [];
  private souls: ActiveSoul[] = [];
  private chests: ActiveChest[] = [];
  private bushes: ActiveBush[] = [];
  private witches: ActiveWitch[] = [];
  private bolts: WitchBolt[] = [];
  private coins: GoldCoinDrop[] = [];

  // Atmosphere & VFX Pools
  private mistPlanes: Array<{ mesh: THREE.Mesh; bx: number; bz: number; phase: number }> = [];
  private particles: TinyVfxParticle[] = [];
  private slashArcMesh!: THREE.Mesh;
  private slashArcAge = 99;
  private acidBubbleAccum = 0;

  // Camera & Feel
  private camLookX = 0;
  private camLookZ = -5.8;
  private lookAheadX = 0;
  private lookAheadZ = 0;
  private shakeTrauma = 0;
  private zoomPulse = 0;

  // Performance & Loop
  private quality: QualityTier = 'high';
  private usePost = true;
  private lastSceneCalls = 0;
  private lastSceneTris = 0;
  private totalTime = 0;
  private lastMs = 0;
  private fpsSamples: number[] = [];
  private projVec = new THREE.Vector3();

  constructor(private canvasHost: HTMLElement, private uiRoot: HTMLElement) {}

  async init(): Promise<void> {
    this.hud = new GameHUD3D(this.uiRoot, {
      onStartPlay: () => this.beginPlayFromMenu(),
      onReturnToMenu: () => this.returnToMainMenu(),
      onDash: (dx, dy) => this.input.triggerDashFromButton(dx, dy),
      onQualityChange: (q) => this.setQuality(q),
      onTogglePause: () => this.togglePause(),
      onRestartNewSeed: () => {
        this.startNewRun();
        this.enterPlayingImmediate();
      },
      onBuyUpgrade: (key) => this.handleBuyUpgrade(key),
      onSelectOrBuyAura: (id) => this.handleSelectOrBuyAura(id),
    });

    // 1. Hardware-Accelerated WebGL2 PBR Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setClearColor(0x06101b, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.20;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.canvasHost.appendChild(this.renderer.domElement);

    // 2. Offline Preload ALL Real-3D Models (incl. boss_warden.glb!), PBR Maps & Night HDRI!
    await this.bank.preloadVerticalSlice(this.renderer, (f) => this.hud.setLoadProgress(f));

    // 3. Scene, Night HDRI IBL & Atmospheric Fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x06101b);
    this.scene.fog = new THREE.FogExp2(0x071321, 0.021);
    if (this.bank.envMap) this.scene.environment = this.bank.envMap;
    this.scene.add(this.worldGroup);

    // 4. Console-Grade Dark-Fantasy Lighting Rig
    const hemi = new THREE.HemisphereLight(0x4b7bb0, 0x0c1118, 0.46);
    this.scene.add(hemi);

    this.moonKeyLight = new THREE.DirectionalLight(0xaad6ff, 3.15);
    this.moonKeyLight.castShadow = true;
    this.moonKeyLight.shadow.mapSize.set(2048, 2048);
    this.moonKeyLight.shadow.camera.near = 2;
    this.moonKeyLight.shadow.camera.far = 52;
    const sb = 16;
    this.moonKeyLight.shadow.camera.left = -sb;
    this.moonKeyLight.shadow.camera.right = sb;
    this.moonKeyLight.shadow.camera.top = sb;
    this.moonKeyLight.shadow.camera.bottom = -sb;
    this.moonKeyLight.shadow.bias = -0.0005;
    this.moonKeyLight.shadow.normalBias = 0.025;
    this.scene.add(this.moonKeyLight, this.moonKeyLight.target);

    const rimDir = new THREE.DirectionalLight(0x6eb6ff, 0.70);
    rimDir.position.set(14, 10, -14);
    this.scene.add(rimDir);

    this.playerSpotLight = new THREE.SpotLight(0xdaf6ff, 12.0, 18, Math.PI * 0.25, 0.75, 1.35);
    this.scene.add(this.playerSpotLight, this.playerSpotLight.target);

    for (let i = 0; i < 4; i++) {
      const pt = new THREE.PointLight(0xff9b3d, 9.2, 12.5, 1.42);
      this.scene.add(pt);
      this.lanternLightPool.push({ light: pt, phase: i * 1.9 + 0.4 });
    }

    this.acidNearLight = new THREE.PointLight(0xb8ff1e, 4.8, 10.5, 1.45);
    this.scene.add(this.acidNearLight);

    // 5. Perspective Camera
    const w = Math.max(1, this.canvasHost.clientWidth);
    const h = Math.max(1, this.canvasHost.clientHeight);
    this.camera = new THREE.PerspectiveCamera(36, w / h, 0.4, 120);

    // 6. Post-Processing Pipeline (Render -> Half-Res Bloom -> ACES Output -> Cinematic Grade)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
      0.28,
      0.38,
      0.92
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.gradePass = new ShaderPass(CinematicGradeShader);
    this.composer.addPass(this.gradePass);

    // 7. Build Hero & Shared VFX, Apply Saved Shop Upgrades/Aura, Build World, Start in LIVE 3D MAIN MENU!
    this.buildSharedVfxAndHero();
    this.applySavedStatsAndAura();
    this.hud.syncSaveUI(this.saveData);
    this.startNewRun(402819);
    this.returnToMainMenu(false);

    // 8. Input, Audio & Quality
    this.input = new InputManager(this.canvasHost);
    this.input.setEnabled(false);
    window.addEventListener('resize', () => this.onResize());
    window.addEventListener('keydown', (e) => {
      if ((e.code === 'Escape' || e.code === 'KeyP') && this.screenMode === 'playing') this.togglePause();
    });
    window.addEventListener(
      'pointerdown',
      () => {
        this.audio.unlock();
        this.audio.setMode(this.screenMode === 'playing' ? 'gameplay' : 'menu');
      },
      { once: true }
    );

    const cores = navigator.hardwareConcurrency || 4;
    this.setQuality(cores >= 4 ? 'high' : 'medium');
    this.onResize();

    this.exposeDebugApi();
    this.hud.hideLoading();

    this.lastMs = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  private buildSharedVfxAndHero(): void {
    const { scene, animations } = this.bank.cloneRiggedCharacter('green_reaper');
    this.reaperModel = scene;
    this.reaperRoot.add(scene);
    this.scene.add(this.reaperRoot);

    this.reaperMixer = new THREE.AnimationMixer(scene);
    for (const clip of animations) {
      this.reaperActions.set(clip.name, this.reaperMixer.clipAction(clip));
    }
    this.playReaperClip('Idle', 0);

    this.reaperSprings.attachByPrefix(scene, ['Cloak_'], {
      stiffness: 34,
      damping: 7.2,
      windFactor: 0.11,
      velFactor: 0.055,
    });

    for (let i = 0; i < 180; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.bank.glowHalo,
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      sp.visible = false;
      this.scene.add(sp);
      this.particles.push({
        sprite: sp,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.5,
        s0: 0.2,
        s1: 0.05,
        alpha0: 0.8,
        active: false,
      });
    }

    const arcGeo = new THREE.PlaneGeometry(3.8, 3.8);
    arcGeo.rotateX(-Math.PI / 2);
    this.slashArcMesh = new THREE.Mesh(
      arcGeo,
      new THREE.MeshBasicMaterial({
        map: this.bank.slashArcTex,
        color: 0x32ff9a,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.slashArcMesh.visible = false;
    this.scene.add(this.slashArcMesh);
  }

  private applySavedStatsAndAura(): void {
    const stats = computePlayerStats(this.saveData);
    this.reaperMaxHp = stats.maxHp;
    this.reaperHp = Math.min(this.reaperMaxHp, Math.max(this.reaperHp, this.reaperMaxHp));
    this.playerDashDamage = stats.dashDamage;
    this.playerMoveSpeed = stats.moveSpeed;
    this.dashCooldownSec = stats.dashCooldownSec;
    this.playerGoldMult = stats.goldMult;
    this.playerSoulPullRadius = stats.soulPullRadius;
    this.playerAuraHex = stats.aura.bladeHex;

    // Live-update Green Reaper's 3D cloak rim, scythe glowing blade edge & slash crescent color!
    if (this.reaperModel) {
      this.bank.applySubtleRimHighlight(this.reaperModel, stats.aura.rimHex, 0.17, { rimPower: 4.2 });
      const bladeCol = new THREE.Color(stats.aura.bladeHex);
      this.reaperModel.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mats = Array.isArray((obj as THREE.Mesh).material)
          ? ((obj as THREE.Mesh).material as THREE.Material[])
          : [(obj as THREE.Mesh).material as THREE.Material];
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial;
          if (!std || !std.isMeshStandardMaterial) continue;
          if (std.name.includes('ScytheEmeraldEdge') || std.name.includes('ReaperEmeraldEyes')) {
            std.color.copy(bladeCol);
            std.emissive.copy(bladeCol);
          }
        }
      });
    }
    if (this.slashArcMesh) {
      (this.slashArcMesh.material as THREE.MeshBasicMaterial).color.setHex(stats.aura.bladeHex);
    }
  }

  private handleBuyUpgrade(key: keyof UpgradeLevels): void {
    const item = UPGRADE_CATALOG.find((u) => u.key === key);
    if (!item) return;
    const lv = this.saveData.upgrades[key];
    if (lv >= item.maxLevel) return;
    const cost = getUpgradeCost(item, lv);
    if (this.saveData.gold < cost) return;
    this.saveData.gold -= cost;
    this.saveData.upgrades[key] = lv + 1;
    persistSaveData(this.saveData);
    this.applySavedStatsAndAura();
    this.hud.syncSaveUI(this.saveData);
    this.audio.playSfx('ui_click', 0.85, 0.04);
  }

  private handleSelectOrBuyAura(id: AuraSkinId): void {
    const aura = AURA_CATALOG.find((a) => a.id === id);
    if (!aura) return;
    if (!this.saveData.unlockedAuras.includes(id)) {
      if (this.saveData.gold < aura.cost) return;
      this.saveData.gold -= aura.cost;
      this.saveData.unlockedAuras.push(id);
    }
    this.saveData.equippedAura = id;
    persistSaveData(this.saveData);
    this.applySavedStatsAndAura();
    this.hud.syncSaveUI(this.saveData);
    this.audio.playSfx('soul_pickup', 0.72, 0.05);
  }

  private beginPlayFromMenu(): void {
    this.audio.unlock();
    this.audio.playSfx('intro_swell', 0.85, 0);
    this.audio.setMode('gameplay');
    this.applySavedStatsAndAura();
    this.reaperHp = this.reaperMaxHp;
    this.screenMode = 'intro_glide';
    this.introGlideT = 0;
    this.hud.setScreenMode('playing');
    this.hud.showBanner('HARVEST 10 SMOKE SOULS TO UNLOCK THE CRYPT PORTAL', 3.6);
  }

  private enterPlayingImmediate(): void {
    this.screenMode = 'playing';
    this.input?.setEnabled(true);
    this.hud.setScreenMode('playing');
    this.audio.setMode('gameplay');
  }

  private returnToMainMenu(regenSeed = true): void {
    if (regenSeed) this.startNewRun();
    this.screenMode = 'menu';
    this.cameraDebugMode = 'normal';
    this.paused = false;
    this.input?.setEnabled(false);
    this.hud.hideEndScreen();
    this.hud.setPaused(false);
    this.hud.setScreenMode('menu');
    this.hud.syncSaveUI(this.saveData);
    this.reaperYaw = -0.28; // Heroic 3/4 stance facing menu camera!
    this.playReaperClip('Idle', 0.1);
    this.audio.setMode('menu');
  }

  public startNewRun(explicitSeed?: number): void {
    while (this.worldGroup.children.length > 0) {
      this.worldGroup.remove(this.worldGroup.children[0]);
    }
    if (this.boss) {
      this.boss.dispose();
      this.boss = null;
    }
    for (const b of this.bolts) this.scene.remove(b.mesh);
    for (const c of this.coins) this.scene.remove(c.mesh);
    this.bolts = [];
    this.coins = [];
    this.occluders = [];
    this.souls = [];
    this.chests = [];
    this.bushes = [];
    this.witches = [];
    this.mistPlanes = [];

    this.world = generateProceduralGraveyard(explicitSeed);
    this.hud.setWorld(this.world);
    this.hud.hideEndScreen();
    this.hud.setPaused(false);
    this.paused = false;
    this.runEnded = false;
    this.bossDefeated = false;

    this.applySavedStatsAndAura();
    this.reaperX = this.world.playerSpawn.x;
    this.reaperZ = this.world.playerSpawn.z;
    this.reaperVx = 0;
    this.reaperVz = 0;
    this.reaperYaw = -0.28;
    this.reaperHp = this.reaperMaxHp;
    this.timeSinceDamage = 99;
    this.invulnTimer = 0;
    this.chillTimer = 0;
    this.inAcid = false;
    this.hiddenInBush = false;
    this.revealTimer = 0;
    this.dashCharges = this.maxDashCharges;
    this.dashRecharge = 0;
    this.dashTimer = 0;
    this.soulsCollected = 0;
    this.runGold = 0;
    this.witchesSlain = 0;
    this.runTimeSec = 0;
    this.hitStopTimer = 0;
    this.camLookX = this.reaperX;
    this.camLookZ = this.reaperZ;
    this.lookAheadX = 0;
    this.lookAheadZ = 0;
    this.reaperRoot.visible = true;
    this.reaperRoot.scale.setScalar(1);
    this.playReaperClip('Idle', 0);

    // 1. 4-Layer PBR Terrain + World-Space Bubbling Yellow-Green Acid River
    const { terrainMesh, riverMesh, updateRiver } = buildProceduralTerrainAndRiver(this.bank, this.world);
    this.updateRiver = updateRiver;
    this.worldGroup.add(terrainMesh, riverMesh);

    // 2. 3 Carved 3D Stone Bridges
    for (const br of this.world.bridges) {
      const m = this.bank.cloneProp('prop_stone_bridge');
      m.position.set(br.x, -0.02, br.z);
      m.rotation.y = br.yaw;
      m.scale.set((br.halfLength * 2) / 2.1, 1.15, (br.halfWidth * 2) / 1.35);
      this.worldGroup.add(m);
    }

    // 3. North Crypt Escape Portal Vortex right in front of the Crypt steps!
    const px = this.world.cryptPos.x;
    const pz = this.world.cryptPos.z + 2.85;
    this.escapePortal = new CryptEscapePortal3D(this.worldGroup, px, this.world.getHeightAt(px, pz), pz);

    // 4. Crypt, Dead Trees (occludable), Tombstones & Mossy Rocks
    for (const p of this.world.props) {
      const m = this.bank.cloneProp(p.key);
      const yOff = p.key.includes('rock') ? -0.08 : p.key.includes('tree') ? -0.04 : 0;
      m.position.set(p.x, this.world.getHeightAt(p.x, p.z) + yOff, p.z);
      m.scale.setScalar(p.scale);
      m.rotation.y = p.rotY;
      this.worldGroup.add(m);
      if (p.occluderRadius) this.registerOccluder(m, p.x, p.z, p.occluderRadius);
    }

    // 5. Ornate Wrought-Iron Lampposts
    for (const ln of this.world.lanterns) {
      const post = this.bank.cloneProp('prop_lantern_post');
      const ly = this.world.getHeightAt(ln.x, ln.z);
      post.position.set(ln.x, ly, ln.z);
      post.rotation.y = ln.rotY;
      this.worldGroup.add(post);

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.bank.glowHalo,
          color: 0xffa64d,
          transparent: true,
          opacity: 0.48,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      halo.position.set(ln.x + Math.sin(ln.rotY) * 0.58, ly + 2.65, ln.z + Math.cos(ln.rotY) * 0.58);
      halo.scale.set(1.15, 1.15, 1);
      this.worldGroup.add(halo);
    }

    // 6. Perimeter Wrought-Iron Fences
    for (let x = -this.world.halfW; x <= this.world.halfW; x += 3) {
      for (const fz of [-this.world.halfH, this.world.halfH]) {
        const f = this.bank.cloneProp('prop_iron_fence');
        f.position.set(x, this.world.getHeightAt(x, fz), fz);
        f.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.castShadow = false;
        });
        this.worldGroup.add(f);
      }
    }
    for (let z = -this.world.halfH + 1.5; z <= this.world.halfH - 1.5; z += 3) {
      for (const fx of [-this.world.halfW, this.world.halfW]) {
        const f = this.bank.cloneProp('prop_iron_fence');
        f.position.set(fx, this.world.getHeightAt(fx, z), z);
        f.rotation.y = Math.PI / 2;
        f.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.castShadow = false;
        });
        this.worldGroup.add(f);
      }
    }

    // 7. Volumetric 3D Hiding Bushes & Coffin Chests
    for (const bs of this.world.bushes) {
      const obj = this.bank.cloneProp('prop_bush');
      obj.position.set(bs.x, this.world.getHeightAt(bs.x, bs.z), bs.z);
      obj.scale.setScalar(bs.scale);
      this.worldGroup.add(obj);
      this.bushes.push({ id: bs.id, x: bs.x, z: bs.z, obj, rustle: 0 });
    }

    for (const cs of this.world.chests) {
      const ch = this.bank.cloneProp('prop_coffin_chest');
      const cy = this.world.getHeightAt(cs.x, cs.z);
      ch.position.set(cs.x, cy, cs.z);
      ch.rotation.y = cs.rotY;
      ch.scale.setScalar(1.12);
      this.worldGroup.add(ch);
      const lid = ch.getObjectByName('LidPivot') ?? null;
      const light = new THREE.PointLight(0xffcb3b, 2.2, 5.5, 1.5);
      light.position.set(cs.x, cy + 0.95, cs.z);
      this.worldGroup.add(light);
      this.chests.push({ id: cs.id, x: cs.x, z: cs.z, goldAmount: cs.goldAmount, opened: false, lid, lidAngle: 0, light });
    }

    // 8. 12 Swirling Real-3D Smoke Souls
    for (const ss of this.world.souls) {
      const inst = this.bank.createSwirlingSmokeSoul();
      inst.group.position.set(ss.x, this.world.getHeightAt(ss.x, ss.z) + 1.08, ss.z);
      inst.group.scale.setScalar(1.06);
      this.worldGroup.add(inst.group);
      this.souls.push({ id: ss.id, x: ss.x, z: ss.z, collected: false, group: inst.group, updateShader: inst.update, phase: ss.id * 1.13 });
    }

    // 9. 7 Patrolling Living-Shadow Witches (Violet / Yellow / Cyan)
    for (const ws of this.world.witches) {
      const { scene, animations } = this.bank.cloneRiggedCharacter(`witch_${ws.variant}`);
      const accentHex = VARIANT_HEX[ws.variant];
      this.bank.applySubtleRimHighlight(scene, accentHex, 0.20, { rimPower: 4.0, shadowInkOnly: true });

      const root = new THREE.Group();
      root.position.set(ws.x, this.world.getHeightAt(ws.x, ws.z), ws.z);
      root.add(scene);

      const castAnchor = scene.getObjectByName('SpellOrb_Bone') ?? scene.getObjectByName('Forearm_L') ?? root;
      const castHalo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.bank.glowHalo,
          color: accentHex,
          transparent: true,
          opacity: 0.28,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      castHalo.position.set(0, 0.08, 0);
      castHalo.scale.set(0.42, 0.50, 1);
      castAnchor.add(castHalo);
      this.worldGroup.add(root);

      const mixer = new THREE.AnimationMixer(scene);
      const actions = new Map<string, THREE.AnimationAction>();
      for (const clip of animations) actions.set(clip.name, mixer.clipAction(clip));
      actions.get('HoverIdle')?.play();

      const springs = new SpringBoneController();
      springs.attachByPrefix(scene, ['Hair_', 'Skirt_'], { stiffness: 28, damping: 6.0, windFactor: 0.12, velFactor: 0.05 });

      this.witches.push({
        id: ws.id,
        variant: ws.variant,
        root,
        mixer,
        actions,
        activeClip: 'HoverIdle',
        springs,
        castAnchor,
        x: ws.x,
        z: ws.z,
        vx: 0,
        vz: 0,
        yaw: Math.random() * Math.PI * 2,
        hp: 1800,
        maxHp: 1800,
        state: 'patrol',
        stateTimer: 0,
        patrol: ws.patrol,
        patrolIdx: 0,
        lastKnownX: ws.x,
        lastKnownZ: ws.z,
        rangedCd: 1.0 + Math.random() * 0.8,
        meleeCd: 0,
        hurtFlash: 0,
        dissolveAge: 0,
        phase: ws.id * 1.37,
        accentHex,
      });
    }

    // 10. THE FACELESS WARDEN REAL-3D BOSS (`boss_warden.glb`) WITH 3D WAVY-RAY BEAM & SHADOW CLONES!
    this.boss = new FacelessWardenBoss3D(this.scene, this.worldGroup, this.bank, this.world, {
      onDamagePlayer: (dmg, sx, sz) => this.damagePlayer(dmg, sx, sz, false),
      onShake: (tr) => {
        this.shakeTrauma = Math.max(this.shakeTrauma, tr);
      },
      onSfx: (key, vol = 0.9) => this.audio.playSfx(key, vol, 0.04),
      onBanner: (txt, sec = 3.2) => this.hud.showBanner(txt, sec),
      onSpawnParticle: (x, y, z, vx, vy, vz, col, life, s0, s1, alpha = 0.85) =>
        this.spawnTinyParticle(x, y, z, vx, vy, vz, col, life, s0, s1, alpha),
      onWorldText: (x, y, z, txt, col) => this.spawnWorldText(x, y, z, txt, col),
      onBossDefeated: (bx, bz) => {
        this.bossDefeated = true;
        this.saveData.bossKills++;
        const bounty = Math.round(250 * this.playerGoldMult);
        for (let i = 0; i < 10; i++) this.spawnGoldCoin(bx, bz, Math.ceil(bounty / 10));
        this.escapePortal?.unlock();
        this.hud.showBanner('NORTH CRYPT ESCAPE PORTAL UNLOCKED!', 4.2);
      },
    });

    // 11. Low Ground-Hugging Mist
    const mistGeo = new THREE.PlaneGeometry(1, 1);
    mistGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.bank.mistPuff,
        color: 0x8cc0ea,
        transparent: true,
        opacity: 0.045 + (i % 3) * 0.015,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const m = new THREE.Mesh(mistGeo, mat);
      const bx = -20 + ((i * 7.3) % 40);
      const bz = -15 + ((i * 6.1) % 30);
      const sc = 6.5 + (i % 4) * 2.0;
      m.position.set(bx, 0.06 + (i % 3) * 0.03, bz);
      m.scale.set(sc, 1, sc * 0.72);
      m.rotation.y = i * 0.9;
      this.worldGroup.add(m);
      this.mistPlanes.push({ mesh: m, bx, bz, phase: i * 1.1 });
    }
  }

  private finishRun(victory: boolean): void {
    if (this.runEnded) return;
    this.runEnded = true;
    const bonusGold = victory ? Math.round(100 * this.playerGoldMult) : 0;
    this.runGold += bonusGold;

    // Persist banked Gold & lifetime milestones 100% offline!
    this.saveData.gold += this.runGold;
    this.saveData.bestSouls = Math.max(this.saveData.bestSouls, this.soulsCollected);
    this.saveData.totalWitchesSlain += this.witchesSlain;
    if (victory) this.saveData.runsCompleted++;
    persistSaveData(this.saveData);
    this.hud.syncSaveUI(this.saveData);

    this.audio.playSfx(victory ? 'victory_fanfare' : 'death_smoke', 0.95, 0);
    this.hud.showEndScreen(victory, {
      souls: this.soulsCollected,
      gold: this.runGold,
      witchesSlain: this.witchesSlain,
      bossDefeated: this.bossDefeated,
      seconds: this.runTimeSec,
    });
  }

  private registerOccluder(root: THREE.Object3D, x: number, z: number, radius: number): void {
    const materials: THREE.MeshStandardMaterial[] = [];
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const clonedList = list.map((m) => {
          const c = m.clone() as THREE.MeshStandardMaterial;
          if (c.isMeshStandardMaterial) materials.push(c);
          return c;
        });
        mesh.material = Array.isArray(mesh.material) ? clonedList : clonedList[0];
      }
    });
    this.occluders.push({ root, x, z, radius, materials, currentAlpha: 1 });
  }

  private playReaperClip(name: string, fadeSec = 0.14, loopOnce = false): void {
    if (this.reaperActiveClip === name && !loopOnce) return;
    const next = this.reaperActions.get(name);
    if (!next) return;
    const prev = this.reaperActions.get(this.reaperActiveClip);
    next.reset();
    next.setLoop(loopOnce ? THREE.LoopOnce : THREE.LoopRepeat, loopOnce ? 1 : Infinity);
    next.clampWhenFinished = loopOnce;
    next.play();
    if (prev && prev !== next && fadeSec > 0) prev.crossFadeTo(next, fadeSec, false);
    this.reaperActiveClip = name;
  }

  private playWitchClip(w: ActiveWitch, name: string, fadeSec = 0.14, loopOnce = false): void {
    if (w.activeClip === name && !loopOnce) return;
    const next = w.actions.get(name);
    if (!next) return;
    const prev = w.actions.get(w.activeClip);
    next.reset();
    next.setLoop(loopOnce ? THREE.LoopOnce : THREE.LoopRepeat, loopOnce ? 1 : Infinity);
    next.clampWhenFinished = loopOnce;
    next.play();
    if (prev && prev !== next && fadeSec > 0) prev.crossFadeTo(next, fadeSec, false);
    w.activeClip = name;
  }

  private spawnTinyParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    color: number,
    life: number,
    s0: number,
    s1: number,
    alpha0 = 0.85
  ): void {
    const slot = this.particles.find((p) => !p.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.life = life;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.s0 = s0;
    slot.s1 = s1;
    slot.alpha0 = alpha0;
    const mat = slot.sprite.material as THREE.SpriteMaterial;
    mat.color.setHex(color);
    mat.opacity = alpha0;
    slot.sprite.position.set(x, y, z);
    slot.sprite.scale.set(s0, s0, 1);
    slot.sprite.visible = true;
  }

  private projectToScreen(wx: number, wy: number, wz: number): { x: number; y: number; visible: boolean } {
    this.projVec.set(wx, wy, wz).project(this.camera);
    const w = this.canvasHost.clientWidth;
    const h = this.canvasHost.clientHeight;
    return {
      x: (this.projVec.x * 0.5 + 0.5) * w,
      y: (-this.projVec.y * 0.5 + 0.5) * h,
      visible: this.projVec.z < 1 && this.projVec.x >= -1.15 && this.projVec.x <= 1.15 && this.projVec.y >= -1.15 && this.projVec.y <= 1.15,
    };
  }

  private spawnWorldText(wx: number, wy: number, wz: number, text: string, color: string): void {
    const p = this.projectToScreen(wx, wy, wz);
    if (p.visible) this.hud.spawnFloatingText(p.x, p.y, text, color);
  }

  private togglePause(): void {
    if (this.runEnded || this.screenMode !== 'playing') return;
    this.paused = !this.paused;
    this.hud.setPaused(this.paused);
  }

  private triggerDashSlash(aimX: number, aimZ: number): void {
    if (this.screenMode !== 'playing' || this.paused || this.runEnded || this.dashCharges <= 0 || this.dashTimer > 0) return;

    this.dashCharges--;
    this.revealTimer = Math.max(this.revealTimer, 1.25);

    // Brawl-Stars Auto-Aim Assist toward nearest living Witch, Shadow Clone, or Faceless Warden!
    let dirX = aimX;
    let dirZ = aimZ;
    if (Math.hypot(dirX, dirZ) < 0.15) {
      let bestTx = 0;
      let bestTz = 0;
      let bestDist = 6.2;
      let hasTarget = false;
      for (const w of this.witches) {
        if (w.state === 'dead' || w.state === 'dissolve') continue;
        const d = Math.hypot(w.x - this.reaperX, w.z - this.reaperZ);
        if (d < bestDist) {
          bestDist = d;
          bestTx = w.x;
          bestTz = w.z;
          hasTarget = true;
        }
      }
      if (this.boss && this.boss.state !== 'dead' && this.boss.state !== 'dissolve') {
        const bd = Math.hypot(this.boss.x - this.reaperX, this.boss.z - this.reaperZ);
        if (bd < bestDist + 1.2) {
          bestDist = bd;
          bestTx = this.boss.x;
          bestTz = this.boss.z;
          hasTarget = true;
        }
        for (const cl of this.boss.clones) {
          if (!cl.alive) continue;
          const cd = Math.hypot(cl.x - this.reaperX, cl.z - this.reaperZ);
          if (cd < bestDist) {
            bestDist = cd;
            bestTx = cl.x;
            bestTz = cl.z;
            hasTarget = true;
          }
        }
      }
      if (hasTarget) {
        const dx = bestTx - this.reaperX;
        const dz = bestTz - this.reaperZ;
        const dl = Math.hypot(dx, dz) || 1;
        dirX = dx / dl;
        dirZ = dz / dl;
      } else {
        dirX = Math.sin(this.reaperYaw);
        dirZ = Math.cos(this.reaperYaw);
      }
    } else {
      const l = Math.hypot(dirX, dirZ) || 1;
      dirX /= l;
      dirZ /= l;
    }

    this.dashDirX = dirX;
    this.dashDirZ = dirZ;
    this.reaperYaw = Math.atan2(dirX, dirZ);
    this.dashTimer = 0.24;
    this.dashHitIds.clear();
    this.zoomPulse = 0.14;
    this.shakeTrauma = Math.max(this.shakeTrauma, 0.28);

    this.playReaperClip('DashSlash', 0.04, true);
    this.audio.playSfx('reaper_dash_slash', 0.88, 0.06);
    this.haptics.hitLight();

    for (const w of this.witches) {
      if ((w.state === 'patrol' || w.state === 'search') && Math.hypot(w.x - this.reaperX, w.z - this.reaperZ) < 6.2) {
        this.alertWitch(w, this.reaperX, this.reaperZ);
      }
    }

    this.slashArcAge = 0;
    this.slashArcMesh.visible = true;
    this.slashArcMesh.position.set(
      this.reaperX + dirX * 1.05,
      this.world.getHeightAt(this.reaperX, this.reaperZ) + 1.05,
      this.reaperZ + dirZ * 1.05
    );
    this.slashArcMesh.rotation.y = this.reaperYaw - Math.PI * 0.5;
    this.slashArcMesh.scale.setScalar(0.95);

    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawnTinyParticle(
        this.reaperX,
        1.0 + Math.random() * 0.5,
        this.reaperZ,
        Math.cos(a) * 2.5 + dirX * 3.5,
        0.8 + Math.random() * 1.6,
        Math.sin(a) * 2.5 + dirZ * 3.5,
        this.playerAuraHex,
        0.36,
        0.24,
        0.02,
        0.9
      );
    }
  }

  private damageWitch(w: ActiveWitch, dmg: number, knockX: number, knockZ: number): void {
    if (w.state === 'dead' || w.state === 'dissolve') return;
    w.hp = Math.max(0, w.hp - dmg);
    w.hurtFlash = 0.22;
    w.vx += knockX * 7.5;
    w.vz += knockZ * 7.5;
    this.hitStopTimer = 0.042;
    this.shakeTrauma = Math.max(this.shakeTrauma, 0.48);
    this.audio.playSfx('hit_impact', 0.92, 0.06);
    this.haptics.hitHeavy();

    if (this.dashCharges < this.maxDashCharges) {
      this.dashRecharge += this.dashCooldownSec * 0.42;
    }

    this.spawnWorldText(w.x, this.world.getHeightAt(w.x, w.z) + 2.3, w.z, `-${dmg}`, '#56ffad');

    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawnTinyParticle(w.x, 1.25, w.z, Math.cos(a) * 3.6, 1.2 + Math.random() * 2.0, Math.sin(a) * 3.6, i % 2 === 0 ? this.playerAuraHex : w.accentHex, 0.38, 0.28, 0.03);
    }

    if (w.hp <= 0) {
      w.state = 'dissolve';
      w.dissolveAge = 0;
      this.witchesSlain++;
      this.audio.playSfx('death_smoke', 0.9, 0.05);
      this.spawnWorldText(w.x, this.world.getHeightAt(w.x, w.z) + 2.6, w.z, 'WITCH SLAIN!', VARIANT_CSS[w.variant]);

      const dropTotal = Math.round((14 + Math.random() * 10) * this.playerGoldMult);
      for (let c = 0; c < 3; c++) this.spawnGoldCoin(w.x, w.z, Math.ceil(dropTotal / 3));
    } else if (w.state === 'patrol' || w.state === 'search') {
      this.alertWitch(w, this.reaperX, this.reaperZ);
    }
  }

  private damagePlayer(dmg: number, sourceX: number, sourceZ: number, chill = false): void {
    if (this.runEnded || this.invulnTimer > 0 || this.screenMode !== 'playing') return;
    this.reaperHp = Math.max(0, this.reaperHp - dmg);
    this.timeSinceDamage = 0;
    this.invulnTimer = 0.24;
    if (chill) this.chillTimer = 1.6;
    this.shakeTrauma = Math.max(this.shakeTrauma, 0.56);
    this.hud.flashDamage();
    this.audio.playSfx('reaper_hurt', 0.9, 0.05);
    this.haptics.hitHeavy();
    this.playReaperClip('Hurt', 0.05, true);

    const dx = this.reaperX - sourceX;
    const dz = this.reaperZ - sourceZ;
    const len = Math.hypot(dx, dz) || 1;
    this.reaperVx += (dx / len) * 5.2;
    this.reaperVz += (dz / len) * 5.2;

    this.spawnWorldText(this.reaperX, this.world.getHeightAt(this.reaperX, this.reaperZ) + 2.2, this.reaperZ, `-${dmg}`, '#ff5c6c');

    if (this.reaperHp <= 0) {
      this.finishRun(false);
    }
  }

  private spawnGoldCoin(x: number, z: number, value: number): void {
    const geo = new THREE.CylinderGeometry(0.18, 0.18, 0.06, 12);
    geo.rotateX(Math.PI * 0.5);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffcf33,
      emissive: 0xffa812,
      emissiveIntensity: 0.9,
      roughness: 0.22,
      metalness: 0.92,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const y = this.world.getHeightAt(x, z) + 0.5;
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    const a = Math.random() * Math.PI * 2;
    this.coins.push({
      mesh,
      x,
      y,
      z,
      vx: Math.cos(a) * (1.8 + Math.random() * 1.4),
      vy: 3.4 + Math.random() * 1.4,
      vz: Math.sin(a) * (1.8 + Math.random() * 1.4),
      value,
      age: 0,
      collected: false,
    });
  }

  private spawnWitchBolt(w: ActiveWitch, dirX: number, dirZ: number, speed: number, damage: number): void {
    const g = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(w.variant === 'cyan' ? 0.24 : 0.19, 1),
      new THREE.MeshBasicMaterial({ color: w.accentHex })
    );
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.bank.glowHalo,
        color: w.accentHex,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    halo.scale.set(0.95, 0.95, 1);
    g.add(core, halo);
    const sy = this.world.getHeightAt(w.x, w.z) + 1.38;
    const sx = w.x + dirX * 0.65;
    const sz = w.z + dirZ * 0.65;
    g.position.set(sx, sy, sz);
    this.scene.add(g);

    this.bolts.push({ mesh: g, x: sx, y: sy, z: sz, vx: dirX * speed, vz: dirZ * speed, damage, variant: w.variant, age: 0, maxLife: 2.2, alive: true });
  }

  private alertWitch(w: ActiveWitch, tx: number, tz: number): void {
    w.state = 'alert';
    w.stateTimer = 0.30;
    w.lastKnownX = tx;
    w.lastKnownZ = tz;
    this.audio.playSfx('witch_alert', 0.65, 0.08);
  }

  private openChest(ch: ActiveChest): void {
    if (ch.opened) return;
    ch.opened = true;
    this.audio.playSfx('chest_open', 0.92, 0.02);
    this.haptics.hitLight();
    const goldVal = Math.round(ch.goldAmount * this.playerGoldMult);
    this.spawnWorldText(ch.x, this.world.getHeightAt(ch.x, ch.z) + 1.6, ch.z, `+${goldVal} GOLD!`, '#ffd447');

    const heal = Math.min(400, this.reaperMaxHp - this.reaperHp);
    if (heal > 0) {
      this.reaperHp += heal;
      this.spawnWorldText(this.reaperX, this.world.getHeightAt(this.reaperX, this.reaperZ) + 2.3, this.reaperZ, `+${Math.round(heal)} HP`, '#54ffae');
    }
    for (let i = 0; i < 5; i++) this.spawnGoldCoin(ch.x, ch.z, Math.ceil(goldVal / 5));
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawnTinyParticle(ch.x, 0.8, ch.z, Math.cos(a) * 2.4, 1.8 + Math.random() * 1.8, Math.sin(a) * 2.4, 0xffd040, 0.55, 0.25, 0.04);
    }
  }

  setQuality(q: QualityTier): void {
    this.quality = q;
    this.hud.setActiveTierUI(q);
    const dpr = window.devicePixelRatio || 1;
    if (q === 'ultra') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.5));
      this.renderer.shadowMap.enabled = true;
      this.moonKeyLight.shadow.mapSize.set(2048, 2048);
      this.usePost = true;
      this.bloomPass.strength = 0.34;
      this.gradePass.uniforms.uGrain.value = 0.022;
    } else if (q === 'high') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.3));
      this.renderer.shadowMap.enabled = true;
      this.moonKeyLight.shadow.mapSize.set(2048, 2048);
      this.usePost = true;
      this.bloomPass.strength = 0.28;
      this.gradePass.uniforms.uGrain.value = 0.018;
    } else if (q === 'medium') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.05));
      this.renderer.shadowMap.enabled = true;
      this.moonKeyLight.shadow.mapSize.set(1024, 1024);
      this.usePost = true;
      this.bloomPass.strength = 0.20;
      this.gradePass.uniforms.uGrain.value = 0.0;
    } else {
      this.renderer.setPixelRatio(Math.min(dpr, 0.88));
      this.renderer.shadowMap.enabled = false;
      this.usePost = false;
    }
    this.onResize();
  }

  private onResize(): void {
    const w = Math.max(1, this.canvasHost.clientWidth);
    const h = Math.max(1, this.canvasHost.clientHeight);
    this.camera.aspect = w / h;
    this.camera.fov = w / h > 1.95 ? 38 : 36;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
      this.bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    }
  }

  private loop(nowMs: number): void {
    requestAnimationFrame((t) => this.loop(t));
    const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastMs) / 1000));
    this.lastMs = nowMs;

    this.fpsSamples.push(1 / rawDt);
    if (this.fpsSamples.length > 40) this.fpsSamples.shift();

    if (!this.paused) {
      if (this.hitStopTimer > 0) {
        this.hitStopTimer = Math.max(0, this.hitStopTimer - rawDt);
      } else {
        this.totalTime += rawDt;
        this.updateSimulation(rawDt);
      }
    }

    this.renderFrame();
  }

  private updateSimulation(dt: number): void {
    const reaperY = this.world.getHeightAt(this.reaperX, this.reaperZ);

    // LIVE 3D MAIN MENU OR CINEMATIC INTRO CAMERA GLIDE!
    if (this.screenMode === 'menu' || this.screenMode === 'intro_glide') {
      this.reaperRoot.position.set(this.reaperX, reaperY, this.reaperZ);
      this.reaperRoot.rotation.y = -0.28 + Math.sin(this.totalTime * 0.65) * 0.08;
      this.reaperMixer.update(dt);
      this.reaperSprings.update(dt, this.totalTime, 0.35, 0);

      for (const s of this.souls) {
        s.updateShader(this.totalTime + s.phase);
        s.group.position.y = this.world.getHeightAt(s.x, s.z) + 1.08 + Math.sin(this.totalTime * 2.6 + s.phase) * 0.16;
      }
      this.escapePortal?.update(this.totalTime);
      this.updateLightingAndAtmosphere(dt, reaperY);

      // Frame FULL v4 Green Reaper cleanly on the RIGHT side (x ~ 66% viewport — ZERO head/feet/scythe cut-off!)
      const menuCamPos = new THREE.Vector3(this.reaperX - 1.15, reaperY + 1.48, this.reaperZ + 4.35);
      const menuLookAt = new THREE.Vector3(this.reaperX - 0.85, reaperY + 1.12, this.reaperZ);

      if (this.screenMode === 'menu') {
        this.camera.position.set(
          menuCamPos.x + Math.sin(this.totalTime * 0.45) * 0.08,
          menuCamPos.y + Math.cos(this.totalTime * 0.55) * 0.04,
          menuCamPos.z
        );
        this.camera.lookAt(menuLookAt);
      } else {
        this.introGlideT = Math.min(1, this.introGlideT + dt / 1.15);
        const s = this.introGlideT * this.introGlideT * (3 - 2 * this.introGlideT);
        const pitchRad = (54 * Math.PI) / 180;
        const gameCamPos = new THREE.Vector3(
          this.reaperX,
          reaperY + Math.sin(pitchRad) * 14.8,
          this.reaperZ + Math.cos(pitchRad) * 14.8
        );
        const gameLookAt = new THREE.Vector3(this.reaperX, reaperY + 0.85, this.reaperZ);
        this.camera.position.lerpVectors(menuCamPos, gameCamPos, s);
        const curLook = new THREE.Vector3().lerpVectors(menuLookAt, gameLookAt, s);
        this.camera.lookAt(curLook);

        if (this.introGlideT >= 1) {
          this.screenMode = 'playing';
          this.input.setEnabled(true);
        }
      }
      return;
    }

    // ACTIVE M2 + M3 GAMEPLAY SIMULATION
    if (!this.runEnded) this.runTimeSec += dt;
    const input = this.input.poll();

    if (this.dashCharges < this.maxDashCharges) {
      this.dashRecharge += dt;
      if (this.dashRecharge >= this.dashCooldownSec) {
        this.dashRecharge -= this.dashCooldownSec;
        this.dashCharges++;
      }
    } else {
      this.dashRecharge = 0;
    }

    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.chillTimer > 0) this.chillTimer = Math.max(0, this.chillTimer - dt);
    if (this.revealTimer > 0) this.revealTimer = Math.max(0, this.revealTimer - dt);
    this.timeSinceDamage += dt;

    if (!this.runEnded && !this.inAcid && this.timeSinceDamage >= 4.0 && this.reaperHp < this.reaperMaxHp) {
      this.reaperHp = Math.min(this.reaperMaxHp, this.reaperHp + 160 * dt);
    }

    if (!this.runEnded && input.dashRequested) {
      const aimX = input.hasExplicitAim ? input.dashAimX : input.moveX;
      const aimZ = input.hasExplicitAim ? input.dashAimY : input.moveY;
      this.triggerDashSlash(aimX, aimZ);
    }

    let yawVel = 0;
    if (!this.runEnded) {
      if (this.dashTimer > 0) {
        this.dashTimer = Math.max(0, this.dashTimer - dt);
        const dashSpeed = 13.4;
        this.reaperVx = this.dashDirX * dashSpeed;
        this.reaperVz = this.dashDirZ * dashSpeed;

        // Dash-Slash Hit Check: Witches + Faceless Warden Boss + Shadow Clones + Chests!
        for (const w of this.witches) {
          const hitKey = `w-${w.id}`;
          if (w.state === 'dead' || w.state === 'dissolve' || this.dashHitIds.has(hitKey)) continue;
          if (Math.hypot(w.x - this.reaperX, w.z - this.reaperZ) < 2.25) {
            this.dashHitIds.add(hitKey);
            this.damageWitch(w, this.playerDashDamage, this.dashDirX, this.dashDirZ);
          }
        }
        if (this.boss && this.boss.state !== 'dead' && this.boss.state !== 'dissolve') {
          if (!this.dashHitIds.has('boss') && Math.hypot(this.boss.x - this.reaperX, this.boss.z - this.reaperZ) < 2.75) {
            this.dashHitIds.add('boss');
            this.boss.takeDamage(this.playerDashDamage);
            this.hitStopTimer = 0.045;
            this.shakeTrauma = Math.max(this.shakeTrauma, 0.50);
            this.audio.playSfx('hit_impact', 0.95, 0.04);
            this.haptics.hitHeavy();
            if (this.dashCharges < this.maxDashCharges) this.dashRecharge += this.dashCooldownSec * 0.42;
          }
          for (const cl of this.boss.clones) {
            const cKey = `cl-${cl.id}`;
            if (cl.alive && !this.dashHitIds.has(cKey) && Math.hypot(cl.x - this.reaperX, cl.z - this.reaperZ) < 2.3) {
              this.dashHitIds.add(cKey);
              this.boss.damageClone(cl, this.playerDashDamage);
              this.audio.playSfx('hit_impact', 0.8, 0.08);
            }
          }
        }
        for (const ch of this.chests) {
          if (!ch.opened && Math.hypot(ch.x - this.reaperX, ch.z - this.reaperZ) < 2.3) this.openChest(ch);
        }
      } else {
        const moveMag = Math.hypot(input.moveX, input.moveY);
        let speed = this.playerMoveSpeed;
        if (this.hiddenInBush) speed *= 0.82;
        if (this.inAcid) speed *= 0.65;
        if (this.chillTimer > 0) speed *= 0.72;

        if (moveMag > 0.06) {
          this.reaperVx = input.moveX * speed;
          this.reaperVz = input.moveY * speed;
          const targetYaw = Math.atan2(input.moveX, input.moveY);
          const prevYaw = this.reaperYaw;
          this.reaperYaw = lerpAngle(this.reaperYaw, targetYaw, dt * 15);
          yawVel = (this.reaperYaw - prevYaw) / Math.max(dt, 0.001);
          this.playReaperClip('Run', 0.12);

          this.footstepAccum += dt;
          if (this.footstepAccum >= 0.34) {
            this.footstepAccum = 0;
            this.audio.playSfx('reaper_footstep', 0.32, 0.12);
          }
        } else {
          this.reaperVx *= Math.pow(0.72, dt * 60);
          this.reaperVz *= Math.pow(0.72, dt * 60);
          if (Math.hypot(this.reaperVx, this.reaperVz) < 0.1) {
            this.reaperVx = 0;
            this.reaperVz = 0;
          }
          if (this.reaperActiveClip !== 'Hurt' || this.invulnTimer <= 0.02) {
            this.playReaperClip(this.hiddenInBush ? 'HideCrouch' : 'Idle', 0.16);
          }
        }
      }

      const resolved = resolveWorldCollisions(this.reaperX + this.reaperVx * dt, this.reaperZ + this.reaperVz * dt, 0.52, this.world);
      this.reaperX = resolved.x;
      this.reaperZ = resolved.z;
    }

    const newReaperY = this.world.getHeightAt(this.reaperX, this.reaperZ);
    this.reaperRoot.position.set(this.reaperX, newReaperY, this.reaperZ);
    this.reaperRoot.rotation.y = this.reaperYaw;
    this.reaperMixer.update(dt);
    this.reaperSprings.update(dt, this.totalTime, Math.hypot(this.reaperVx, this.reaperVz), yawVel);

    // Bush Stealth
    const wasHidden = this.hiddenInBush;
    this.hiddenInBush = false;
    for (const b of this.bushes) {
      if (Math.hypot(this.reaperX - b.x, this.reaperZ - b.z) < 1.48) {
        this.hiddenInBush = true;
        if (!wasHidden) {
          b.rustle = 0.55;
          this.audio.playSfx('bush_rustle', 0.68, 0.08);
        }
      }
      if (b.rustle > 0) {
        b.rustle = Math.max(0, b.rustle - dt);
        b.obj.rotation.z = Math.sin(b.rustle * 38) * b.rustle * 0.22;
      } else {
        b.obj.rotation.z = Math.sin(this.totalTime * 1.7 + b.id) * 0.015;
      }
    }

    // Acid Hazard
    this.inAcid = !this.runEnded && this.world.isInAcid(this.reaperX, this.reaperZ);
    if (this.inAcid) {
      this.reaperHp = Math.max(0, this.reaperHp - 350 * dt);
      this.timeSinceDamage = 0;
      this.acidTickAccum += dt;
      if (this.acidTickAccum >= 0.32) {
        this.acidTickAccum = 0;
        this.audio.playSfx('reaper_hurt', 0.45, 0.14);
        this.spawnWorldText(this.reaperX, newReaperY + 2.0, this.reaperZ, '-112 ACID', '#d4ff40');
        for (let i = 0; i < 6; i++) {
          this.spawnTinyParticle(this.reaperX + (Math.random() - 0.5) * 0.7, 0.15, this.reaperZ + (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.8, 1.4 + Math.random(), (Math.random() - 0.5) * 0.8, 0xc8ff2e, 0.45, 0.22, 0.05);
        }
      }
      if (this.reaperHp <= 0 && !this.runEnded) this.finishRun(false);
    }

    // Chests
    for (const ch of this.chests) {
      if (!ch.opened && !this.runEnded && Math.hypot(this.reaperX - ch.x, this.reaperZ - ch.z) < 1.95) this.openChest(ch);
      if (ch.opened && ch.lid) {
        ch.lidAngle = Math.min(Math.PI * 0.68, ch.lidAngle + dt * 4.5);
        ch.lid.rotation.x = -ch.lidAngle;
        ch.light.intensity = Math.max(0.8, ch.light.intensity - dt * 0.5);
      }
    }

    // 12 Swirling Smoke Souls
    for (const s of this.souls) {
      if (s.collected) continue;
      s.updateShader(this.totalTime + s.phase);
      const dist = Math.hypot(this.reaperX - s.x, this.reaperZ - s.z);
      if (!this.runEnded && dist < this.playerSoulPullRadius) {
        const pull = 10.5 * dt;
        s.x += ((this.reaperX - s.x) / (dist || 1)) * pull;
        s.z += ((this.reaperZ - s.z) / (dist || 1)) * pull;
      }
      if (!this.runEnded && dist < 1.05) {
        s.collected = true;
        s.group.visible = false;
        this.soulsCollected++;
        this.audio.playSfx('soul_pickup', 0.92, 0.04);
        this.haptics.hitLight();
        this.spawnWorldText(s.x, newReaperY + 2.2, s.z, `SOUL ${this.soulsCollected} / ${this.soulsToWin}`, '#64ffba');
        for (let i = 0; i < 18; i++) {
          const a = Math.random() * Math.PI * 2;
          this.spawnTinyParticle(s.x, 1.1, s.z, Math.cos(a) * 2.8, 1.5 + Math.random() * 2.0, Math.sin(a) * 2.8, 0x4dffae, 0.58, 0.30, 0.03);
        }
        if (this.soulsCollected === this.soulsToWin) {
          this.escapePortal?.unlock();
          this.boss?.wakeUp();
          this.hud.showBanner('PORTAL OPEN AT NORTH CRYPT — ESCAPE OR SLAY THE WARDEN!', 4.5);
        }
      } else {
        s.group.position.set(s.x, this.world.getHeightAt(s.x, s.z) + 1.08 + Math.sin(this.totalTime * 2.6 + s.phase) * 0.16, s.z);
        s.group.rotation.y = Math.sin(this.totalTime * 0.85 + s.phase) * 0.42;
      }
    }

    // North Crypt Escape Portal Check!
    if (this.escapePortal) {
      this.escapePortal.update(this.totalTime);
      if (this.escapePortal.unlocked && !this.runEnded && Math.hypot(this.reaperX - this.escapePortal.x, this.reaperZ - this.escapePortal.z) < 1.75) {
        this.finishRun(true);
      }
    }

    // Update Witches, Faceless Warden Boss + 3D Wavy-Ray Beam + Clones, Bolts & Coins!
    this.updateWitches(dt);
    this.boss?.update(dt, this.totalTime, this.reaperX, this.reaperZ, this.runEnded);
    this.updateBoltsAndCoins(dt);
    this.updateLightingAndAtmosphere(dt, newReaperY);
    this.updateCameraAndOccluders(dt, input, newReaperY);
  }

  private updateWitches(dt: number): void {
    const markers: WorldMarker[] = [];
    const playerStealthed = this.hiddenInBush && this.revealTimer <= 0;

    for (const w of this.witches) {
      if (w.state === 'dead') continue;
      if (w.state === 'dissolve') {
        w.dissolveAge += dt;
        const t = Math.min(1, w.dissolveAge / 0.85);
        w.root.scale.set(1 - t * 0.7, 1 + t * 0.35, 1 - t * 0.7);
        w.root.position.y = this.world.getHeightAt(w.x, w.z) + t * 0.8;
        w.root.rotation.y += dt * 7.5;
        if (Math.random() < 0.6) {
          this.spawnTinyParticle(w.x, 1.0 + Math.random(), w.z, (Math.random() - 0.5) * 1.6, 2.2, (Math.random() - 0.5) * 1.6, w.accentHex, 0.5, 0.28, 0.04);
        }
        if (t >= 1) {
          w.state = 'dead';
          w.root.visible = false;
        }
        continue;
      }

      const dxP = this.reaperX - w.x;
      const dzP = this.reaperZ - w.z;
      const distP = Math.hypot(dxP, dzP);
      const angToP = Math.atan2(dxP, dzP);

      const canSeePlayer =
        !this.runEnded &&
        (distP < 1.65 ||
          (!playerStealthed &&
            ((distP < 8.8 && angleDiffAbs(w.yaw, angToP) < Math.PI * 0.34 && hasLineOfSight(w.x, w.z, this.reaperX, this.reaperZ, this.world)) ||
              distP < 3.4)));

      if (w.rangedCd > 0) w.rangedCd -= dt;
      if (w.meleeCd > 0) w.meleeCd -= dt;
      if (w.hurtFlash > 0) w.hurtFlash = Math.max(0, w.hurtFlash - dt);
      w.vx *= Math.pow(0.82, dt * 60);
      w.vz *= Math.pow(0.82, dt * 60);

      let moveX = 0;
      let moveZ = 0;
      const chaseSpeed = w.variant === 'violet' ? 4.4 : w.variant === 'cyan' ? 4.1 : 3.6;

      if (w.state === 'patrol') {
        if (canSeePlayer) {
          this.alertWitch(w, this.reaperX, this.reaperZ);
        } else {
          const wp = w.patrol[w.patrolIdx % w.patrol.length];
          const dx = wp.x - w.x;
          const dz = wp.z - w.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.75) w.patrolIdx = (w.patrolIdx + 1) % w.patrol.length;
          else {
            moveX = (dx / d) * 2.2;
            moveZ = (dz / d) * 2.2;
            w.yaw = lerpAngle(w.yaw, Math.atan2(dx, dz), dt * 4.5);
          }
          this.playWitchClip(w, 'HoverIdle', 0.2);
        }
      } else if (w.state === 'alert') {
        w.yaw = lerpAngle(w.yaw, angToP, dt * 12);
        w.stateTimer -= dt;
        if (w.stateTimer <= 0) w.state = 'chase';
      } else if (w.state === 'chase') {
        if (canSeePlayer) {
          w.lastKnownX = this.reaperX;
          w.lastKnownZ = this.reaperZ;
          w.yaw = lerpAngle(w.yaw, angToP, dt * 8.5);
          if (distP < 1.85 && w.meleeCd <= 0) {
            w.state = 'melee_windup';
            w.stateTimer = 0.24;
            this.playWitchClip(w, 'ClawSlash', 0.08, true);
          } else if (distP < 7.8 && w.rangedCd <= 0 && hasLineOfSight(w.x, w.z, this.reaperX, this.reaperZ, this.world)) {
            w.state = 'cast_windup';
            w.stateTimer = 0.34;
            this.playWitchClip(w, 'CastBolt', 0.08, true);
          } else {
            const prefDist = w.variant === 'yellow' ? 5.2 : 3.2;
            if (distP > prefDist) {
              moveX = (dxP / (distP || 1)) * chaseSpeed;
              moveZ = (dzP / (distP || 1)) * chaseSpeed;
            } else if (w.variant === 'yellow' && distP < 3.4) {
              moveX = -(dxP / (distP || 1)) * 2.6;
              moveZ = -(dzP / (distP || 1)) * 2.6;
            }
            this.playWitchClip(w, 'ChaseFloat', 0.16);
          }
        } else {
          w.state = 'search';
          w.stateTimer = 4.6;
        }
      } else if (w.state === 'cast_windup') {
        w.yaw = lerpAngle(w.yaw, angToP, dt * 10);
        w.stateTimer -= dt;
        if (w.stateTimer <= 0) {
          const leadT = Math.min(0.45, distP / 10.5) * 0.45;
          const aimX = this.reaperX + this.reaperVx * leadT - w.x;
          const aimZ = this.reaperZ + this.reaperVz * leadT - w.z;
          const baseAng = Math.atan2(aimX, aimZ);
          if (w.variant === 'yellow') {
            for (const off of [-0.24, 0, 0.24]) this.spawnWitchBolt(w, Math.sin(baseAng + off), Math.cos(baseAng + off), 9.0, 520);
            w.rangedCd = 2.15;
          } else if (w.variant === 'cyan') {
            this.spawnWitchBolt(w, Math.sin(baseAng), Math.cos(baseAng), 10.6, 620);
            w.rangedCd = 1.95;
          } else {
            this.spawnWitchBolt(w, Math.sin(baseAng), Math.cos(baseAng), 10.2, 680);
            w.rangedCd = 1.75;
          }
          this.audio.playSfx('witch_cast', 0.72, 0.08);
          w.state = 'chase';
        }
      } else if (w.state === 'melee_windup') {
        w.stateTimer -= dt;
        if (w.stateTimer <= 0) {
          if (distP < 2.25) this.damagePlayer(w.variant === 'cyan' ? 1150 : 950, w.x, w.z, w.variant === 'cyan');
          w.meleeCd = 1.25;
          w.state = 'chase';
        }
      } else if (w.state === 'search') {
        if (canSeePlayer) this.alertWitch(w, this.reaperX, this.reaperZ);
        else {
          w.stateTimer -= dt;
          const dx = w.lastKnownX - w.x;
          const dz = w.lastKnownZ - w.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.8) {
            moveX = (dx / d) * 2.5;
            moveZ = (dz / d) * 2.5;
            w.yaw = lerpAngle(w.yaw, Math.atan2(dx, dz), dt * 5);
          }
          this.playWitchClip(w, 'HoverIdle', 0.2);
          if (w.stateTimer <= 0) w.state = 'patrol';
        }
      }

      for (const other of this.witches) {
        if (other === w || other.state === 'dead' || other.state === 'dissolve') continue;
        const sdx = w.x - other.x;
        const sdz = w.z - other.z;
        const sd = Math.hypot(sdx, sdz);
        if (sd > 0.01 && sd < 2.3) {
          moveX += (sdx / sd) * (2.3 - sd) * 1.4;
          moveZ += (sdz / sd) * (2.3 - sd) * 1.4;
        }
      }

      const res = resolveWorldCollisions(w.x + (moveX + w.vx) * dt, w.z + (moveZ + w.vz) * dt, 0.48, this.world);
      w.x = res.x;
      w.z = res.z;
      w.root.position.set(w.x, this.world.getHeightAt(w.x, w.z) + Math.sin(this.totalTime * 2.7 + w.phase) * 0.14, w.z);
      w.root.rotation.y = w.yaw;
      w.root.scale.setScalar(w.hurtFlash > 0 ? 1.0 + Math.sin(w.hurtFlash * 45) * 0.08 : 1.0);

      if (distP < 19.5) {
        w.mixer.update(dt);
        w.springs.update(dt, this.totalTime + w.phase, Math.hypot(moveX, moveZ) * 0.4, 0);
        if (Math.random() < 0.16) {
          const wp = new THREE.Vector3();
          w.castAnchor.getWorldPosition(wp);
          this.spawnTinyParticle(wp.x, wp.y + 0.06, wp.z, (Math.random() - 0.5) * 0.35, 0.9 + Math.random() * 0.5, (Math.random() - 0.5) * 0.35, w.accentHex, 0.38, 0.16, 0.02, 0.72);
        }
        const badge: '!' | '?' | '' = w.state === 'alert' ? '!' : w.state === 'search' ? '?' : '';
        if (badge || w.hp < w.maxHp) {
          const scr = this.projectToScreen(w.x, this.world.getHeightAt(w.x, w.z) + 2.55, w.z);
          markers.push({
            id: `w-${w.id}`,
            screenX: scr.x,
            screenY: scr.y,
            visible: scr.visible,
            hpRatio: w.hp / w.maxHp,
            badge,
            accentColor: badge === '!' ? '#ff445a' : VARIANT_CSS[w.variant],
          });
        }
      }
    }

    this.hud.updateWorldMarkers(markers);
  }

  private updateBoltsAndCoins(dt: number): void {
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.age += dt;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      b.mesh.position.set(b.x, b.y, b.z);
      b.mesh.rotation.y += dt * 9;
      b.mesh.rotation.x += dt * 6;
      if (Math.random() < 0.5) this.spawnTinyParticle(b.x, b.y, b.z, 0, 0.25, 0, VARIANT_HEX[b.variant], 0.24, 0.18, 0.02, 0.65);

      const hitWall =
        Math.abs(b.x) > this.world.halfW ||
        Math.abs(b.z) > this.world.halfH ||
        this.world.colliders.some((c) => c.kind !== 'rock' && Math.hypot(b.x - c.x, b.z - c.z) < c.radius * 0.9);
      const hitPlayer = !this.runEnded && Math.hypot(b.x - this.reaperX, b.z - this.reaperZ) < 0.72;
      if (hitPlayer) this.damagePlayer(b.damage, b.x - b.vx, b.z - b.vz, b.variant === 'cyan');

      if (hitWall || hitPlayer || b.age >= b.maxLife) {
        for (let k = 0; k < 6; k++) {
          const a = Math.random() * Math.PI * 2;
          this.spawnTinyParticle(b.x, b.y, b.z, Math.cos(a) * 2.2, 0.9, Math.sin(a) * 2.2, VARIANT_HEX[b.variant], 0.28, 0.22, 0.03);
        }
        this.scene.remove(b.mesh);
        this.bolts.splice(i, 1);
      }
    }

    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      c.age += dt;
      const groundY = this.world.getHeightAt(c.x, c.z) + 0.24;
      if (c.y > groundY || c.vy > 0) {
        c.vy -= 12.0 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.z += c.vz * dt;
        if (c.y < groundY) {
          c.y = groundY;
          c.vy = -c.vy * 0.32;
          c.vx *= 0.55;
          c.vz *= 0.55;
        }
      }
      const d = Math.hypot(this.reaperX - c.x, this.reaperZ - c.z);
      if (c.age > 0.28 && d < 3.6) {
        const pull = 12.5 * dt;
        c.x += ((this.reaperX - c.x) / (d || 1)) * pull;
        c.z += ((this.reaperZ - c.z) / (d || 1)) * pull;
        c.y += (this.world.getHeightAt(this.reaperX, this.reaperZ) + 0.85 - c.y) * dt * 8;
      }
      c.mesh.position.set(c.x, c.y, c.z);
      c.mesh.rotation.y += dt * 5.5;
      if (c.age > 0.28 && d < 0.85) {
        this.runGold += c.value;
        this.audio.playSfx('ui_click', 0.55, 0.14);
        this.scene.remove(c.mesh);
        this.coins.splice(i, 1);
      }
    }
  }

  private updateLightingAndAtmosphere(dt: number, reaperY: number): void {
    this.moonKeyLight.position.set(this.reaperX - 13, 18, this.reaperZ - 10);
    this.moonKeyLight.target.position.set(this.reaperX, 0, this.reaperZ);
    this.moonKeyLight.target.updateMatrixWorld();

    this.playerSpotLight.position.set(this.reaperX - 0.6, reaperY + 7.2, this.reaperZ + 1.4);
    this.playerSpotLight.target.position.set(this.reaperX, reaperY + 0.8, this.reaperZ);
    this.playerSpotLight.target.updateMatrixWorld();

    const sortedLanterns = [...this.world.lanterns].sort(
      (a, b) => Math.hypot(a.x - this.reaperX, a.z - this.reaperZ) - Math.hypot(b.x - this.reaperX, b.z - this.reaperZ)
    );
    for (let i = 0; i < this.lanternLightPool.length; i++) {
      const slot = this.lanternLightPool[i];
      const ln = sortedLanterns[i];
      if (!ln) {
        slot.light.intensity = 0;
        continue;
      }
      const ly = this.world.getHeightAt(ln.x, ln.z);
      slot.light.position.set(ln.x + Math.sin(ln.rotY) * 0.58, ly + 2.65, ln.z + Math.cos(ln.rotY) * 0.58);
      slot.light.intensity = 9.0 + Math.sin(this.totalTime * 7.2 + slot.phase) * 0.75 + Math.sin(this.totalTime * 15.1 + slot.phase) * 0.35;
    }

    let bestRp = this.world.riverPoints[0];
    let bestD = 999;
    for (const rp of this.world.riverPoints) {
      const d = Math.hypot(rp.x - this.reaperX, rp.z - this.reaperZ);
      if (d < bestD) {
        bestD = d;
        bestRp = rp;
      }
    }
    this.acidNearLight.position.set(bestRp.x, 0.75, bestRp.z);
    this.acidNearLight.intensity = 4.6 + Math.sin(this.totalTime * 4.2) * 0.65;

    this.updateRiver(this.totalTime);
    this.acidBubbleAccum += dt;
    if (this.acidBubbleAccum >= 0.16 && bestD < 14) {
      this.acidBubbleAccum = 0;
      this.spawnTinyParticle(bestRp.x + (Math.random() - 0.5) * 4.2, 0.04, bestRp.z + (Math.random() - 0.5) * 2.6, (Math.random() - 0.5) * 0.25, 0.9 + Math.random() * 0.6, (Math.random() - 0.5) * 0.25, 0xd4ff38, 0.65, 0.22, 0.44, 0.75);
    }

    for (const mp of this.mistPlanes) {
      mp.mesh.position.x = mp.bx + Math.sin(this.totalTime * 0.18 + mp.phase) * 1.4;
      mp.mesh.position.z = mp.bz + Math.cos(this.totalTime * 0.14 + mp.phase) * 1.0;
    }

    if (this.slashArcAge < 0.24) {
      this.slashArcAge += dt;
      const t = this.slashArcAge / 0.24;
      this.slashArcMesh.scale.setScalar(0.95 + t * 0.65);
      (this.slashArcMesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - t) * 0.92);
      if (this.slashArcAge >= 0.24) this.slashArcMesh.visible = false;
    }

    for (const p of this.particles) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const t = p.age / p.life;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      const s = p.s0 + (p.s1 - p.s0) * t;
      p.sprite.scale.set(s, s, 1);
      (p.sprite.material as THREE.SpriteMaterial).opacity = p.alpha0 * (1 - t);
    }
  }

  private updateCameraAndOccluders(
    dt: number,
    input: { moveX: number; moveY: number },
    reaperY: number
  ): void {
    this.lookAheadX += (input.moveX * 1.5 - this.lookAheadX) * Math.min(1, dt * 4.5);
    this.lookAheadZ += (input.moveY * 1.5 - this.lookAheadZ) * Math.min(1, dt * 4.5);
    this.camLookX += (this.reaperX + this.lookAheadX - this.camLookX) * Math.min(1, dt * 7.5);
    this.camLookZ += (this.reaperZ + this.lookAheadZ - this.camLookZ) * Math.min(1, dt * 7.5);

    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.2);
    this.zoomPulse = Math.max(0, this.zoomPulse - dt * 0.65);
    const shake = this.shakeTrauma * this.shakeTrauma * 0.34;
    const shX = (Math.sin(this.totalTime * 68) + Math.cos(this.totalTime * 43)) * 0.5 * shake;
    const shY = Math.cos(this.totalTime * 57) * shake;

    if (this.cameraDebugMode === 'boss_closeup' && this.boss) {
      const by = this.world.getHeightAt(this.boss.x, this.boss.z);
      this.camera.position.set(this.boss.x + 1.2, by + 2.15, this.boss.z - 5.2);
      this.camera.lookAt(this.boss.x, by + 1.75, this.boss.z);
    } else {
      const pitchRad = (54 * Math.PI) / 180;
      const dist = 14.8 - this.zoomPulse * 1.8;
      this.camera.position.set(this.camLookX + shX, reaperY + Math.sin(pitchRad) * dist + shY, this.camLookZ + Math.cos(pitchRad) * dist);
      this.camera.lookAt(this.camLookX, reaperY + 0.85, this.camLookZ);
    }

    for (const occ of this.occluders) {
      const dz = occ.z - this.reaperZ;
      const dx = Math.abs(occ.x - this.reaperX);
      const blocks = dz > 0.3 && dz < 8.2 && dx < occ.radius + 1.15;
      occ.currentAlpha += ((blocks ? 0.28 : 1.0) - occ.currentAlpha) * Math.min(1, dt * 10);
      const isFaded = occ.currentAlpha < 0.98;
      for (const mat of occ.materials) {
        if (mat.transparent !== isFaded) {
          mat.transparent = isFaded;
          mat.depthWrite = !isFaded;
          mat.needsUpdate = true;
        }
        mat.opacity = occ.currentAlpha;
      }
    }

    const avgFps = this.fpsSamples.length > 0 ? this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length : 60;
    const bossAlive = Boolean(this.boss && this.boss.state !== 'dead' && this.boss.state !== 'dissolve');

    this.hud.updateFrame(dt, {
      hp: this.reaperHp,
      maxHp: this.reaperMaxHp,
      souls: this.soulsCollected,
      gold: this.runGold,
      charges: this.dashCharges,
      rechargeRatio: this.dashRecharge / this.dashCooldownSec,
      joyX: input.moveX,
      joyY: input.moveY,
      hiddenInBush: this.hiddenInBush,
      inAcid: this.inAcid,
      chilled: this.chillTimer > 0,
      bossActive: Boolean(this.boss && this.boss.awakened && bossAlive),
      bossHp: this.boss?.hp ?? 0,
      bossMaxHp: this.boss?.maxHp ?? 14000,
      fps: avgFps,
      calls: this.lastSceneCalls,
      quality: this.quality,
      minimap: {
        playerX: this.reaperX,
        playerZ: this.reaperZ,
        playerYaw: this.reaperYaw,
        souls: this.souls.map((s) => ({ x: s.x, z: s.z, collected: s.collected })),
        chests: this.chests.map((c) => ({ x: c.x, z: c.z, opened: c.opened })),
        witches: this.witches.map((w) => ({
          x: w.x,
          z: w.z,
          variant: w.variant,
          alive: w.state !== 'dead' && w.state !== 'dissolve',
          alerted: w.state === 'alert' || w.state === 'chase' || w.state === 'cast_windup' || w.state === 'melee_windup',
        })),
        boss: this.boss
          ? { x: this.boss.x, z: this.boss.z, alive: bossAlive, awakened: this.boss.awakened }
          : undefined,
        portal: this.escapePortal
          ? { x: this.escapePortal.x, z: this.escapePortal.z, unlocked: this.escapePortal.unlocked }
          : undefined,
      },
    });
  }

  private renderFrame(): void {
    this.gradePass.uniforms.uTime.value = this.totalTime;
    this.renderer.info.reset();
    if (this.usePost) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.lastSceneCalls = this.renderer.info.render.calls;
    this.lastSceneTris = this.renderer.info.render.triangles;
  }

  private exposeDebugApi(): void {
    const api = {
      getState: () => {
        const bot = new THREE.Vector3(this.reaperX, this.world.getHeightAt(this.reaperX, this.reaperZ), this.reaperZ).project(this.camera);
        const top = new THREE.Vector3(this.reaperX, this.world.getHeightAt(this.reaperX, this.reaperZ) + 2.05, this.reaperZ).project(this.camera);
        const reaperPct = Math.abs(top.y - bot.y) * 50;
        const avgFps = this.fpsSamples.length > 0 ? this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length : 60;
        return {
          milestone: 'M5_COMPLETE_REAL3D',
          screenMode: this.screenMode,
          seed: this.world.seed,
          quality: this.quality,
          fps: Math.round(avgFps),
          drawCalls: this.lastSceneCalls,
          triangles: this.lastSceneTris,
          reaperScreenHeightPct: Number(reaperPct.toFixed(1)),
          reaperHp: Math.round(this.reaperHp),
          reaperMaxHp: this.reaperMaxHp,
          soulsCollected: this.soulsCollected,
          runGold: this.runGold,
          bankedGold: this.saveData.gold,
          equippedAura: this.saveData.equippedAura,
          witchesAlive: this.witches.filter((w) => w.state !== 'dead' && w.state !== 'dissolve').length,
          bossHp: Math.round(this.boss?.hp ?? 0),
          bossState: this.boss?.state ?? 'none',
          bossClones: this.boss?.clones.filter((c) => c.alive).length ?? 0,
          portalUnlocked: this.escapePortal?.unlocked ?? false,
          runEnded: this.runEnded,
        };
      },
      startPlayImmediate: () => this.enterPlayingImmediate(),
      openShop: (open: boolean) => this.hud.openShop(open),
      buyUpgrade: (key: keyof UpgradeLevels) => this.handleBuyUpgrade(key),
      setAura: (id: AuraSkinId) => {
        if (!this.saveData.unlockedAuras.includes(id)) this.saveData.unlockedAuras.push(id);
        this.handleSelectOrBuyAura(id);
      },
      showcaseBossCloseup: () => {
        this.enterPlayingImmediate();
        this.cameraDebugMode = 'boss_closeup';
        if (this.boss) {
          this.boss.awakened = true;
          this.boss.yaw = Math.PI;
          this.reaperX = this.boss.x - 3.0;
          this.reaperZ = this.boss.z - 6.0;
        }
      },
      showcaseBossWavyBeam: () => {
        this.enterPlayingImmediate();
        this.cameraDebugMode = 'normal';
        if (this.boss) {
          this.reaperX = this.boss.x - 1.8;
          this.reaperZ = this.boss.z - 7.5;
          this.camLookX = (this.reaperX + this.boss.x) * 0.5;
          this.camLookZ = (this.reaperZ + this.boss.z) * 0.5;
          this.reaperYaw = Math.atan2(this.boss.x - this.reaperX, this.boss.z - this.reaperZ);
          this.boss.triggerDemoWavyBeam(this.reaperX + 1.2, this.reaperZ);
        }
      },
      showcasePortalUnlocked: () => {
        this.runEnded = false;
        this.reaperHp = this.reaperMaxHp;
        this.hud.hideEndScreen();
        this.enterPlayingImmediate();
        this.cameraDebugMode = 'normal';
        this.soulsCollected = 10;
        this.escapePortal?.unlock();
        if (this.escapePortal) {
          this.reaperX = this.escapePortal.x;
          this.reaperZ = this.escapePortal.z + 2.4;
          this.camLookX = this.escapePortal.x;
          this.camLookZ = this.escapePortal.z + 1.0;
          this.reaperYaw = Math.PI;
        }
      },
      setQuality: (q: QualityTier) => this.setQuality(q),
    };
    (window as unknown as Record<string, unknown>).__GR_GAME_DEBUG = api;
    (window as unknown as Record<string, unknown>).__GR_M2_DEBUG = api;
  }
}
