import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { AudioManager } from '../engine/AudioManager';
import { Haptics } from '../engine/Haptics';
import { InputManager } from '../engine/InputManager';
import { OfflineAssetBank3D } from './OfflineLoader3D';
import {
  CinematicGradeShader,
  createAcidPoolShader,
  createVerticalSliceTerrain,
} from './PBRMaterials3D';
import { SpringBoneController } from './SpringBoneSystem';
import { VerticalSliceUI, type QualityTier } from './VerticalSliceUI';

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

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * Math.min(1, t);
}

/**
 * M1 — REAL-3D VISUAL VERTICAL SLICE CONTROLLER (STOP GATE!)
 * Showcases a handcrafted dark-fantasy graveyard arena hitting every Section 4 Visual Quality Bar rule:
 * - 100% REAL volumetric 3D PBR meshes & rigged skeletons (ZERO 2D character/prop sprites!)
 * - Strong pale-blue moonlight directional key + long soft shadows + warm amber lanterns + lime acid glow + player spotlight
 * - 4-layer height-blended Poly Haven CC0 PBR terrain with glossy wet rain puddles
 * - Real rigged 3D Green Reaper (Blender Studio CC0 Skull, bone ribcage, chains, torn cloth cloak + spring-bone physics)
 * - Real rigged 3D Shadow Witch (Blender Studio CC0 anatomy, glowing white eyes, 36 hair locks + spring-bone physics)
 * - Zoomed-in 36° FOV / 54° pitch Brawl-Stars 3/4 camera (Reaper ~15-16% screen height) + obstacle occlusion fade
 * - Always-visible bottom-left virtual joystick & bottom-right SLASH button
 */
export class VerticalSliceController {
  private renderer!: THREE.WebGLRenderer;
  private composer!: EffectComposer;
  private bloomPass!: UnrealBloomPass;
  private gradePass!: ShaderPass;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;

  private moonKeyLight!: THREE.DirectionalLight;
  private playerSpotLight!: THREE.SpotLight;
  private lanternLights: Array<{ light: THREE.PointLight; base: number; phase: number }> = [];
  private acidLight!: THREE.PointLight;
  private witchLight!: THREE.PointLight;

  private bank = new OfflineAssetBank3D();
  private input!: InputManager;
  private audio = new AudioManager();
  private haptics = new Haptics();
  private ui!: VerticalSliceUI;

  private getHeightAt: (x: number, z: number) => number = () => 0;
  private acidShader!: { material: THREE.ShaderMaterial; update: (t: number) => void };
  private acidCenter = new THREE.Vector2(3.4, 2.2);
  private acidRx = 3.6;
  private acidRz = 2.4;

  // Real Rigged 3D Hero: Green Reaper
  private reaperRoot = new THREE.Group();
  private reaperMixer!: THREE.AnimationMixer;
  private reaperActions = new Map<string, THREE.AnimationAction>();
  private reaperActiveClip = '';
  private reaperSprings = new SpringBoneController();
  private reaperX = -0.35;
  private reaperZ = 0.65;
  private reaperVx = 0;
  private reaperVz = 0;
  private reaperYaw = 0.28;
  private reaperHp = 3200;
  private dashCharges = 2;
  private dashRecharge = 0;
  private dashTimer = 0;
  private dashDirX = 0;
  private dashDirZ = 1;
  private isHidden = false;
  private bushPos = new THREE.Vector2(-3.9, 2.6);
  private bushObj: THREE.Object3D | null = null;
  private bushRustle = 0;

  // Real Rigged 3D Enemy: Shadow Witch
  private witchRoot = new THREE.Group();
  private witchMixer!: THREE.AnimationMixer;
  private witchActions = new Map<string, THREE.AnimationAction>();
  private witchActiveClip = '';
  private witchSprings = new SpringBoneController();
  private witchX = -3.8;
  private witchZ = -2.2;
  private witchYaw = 0.95;
  private witchCastCd = 3.2;
  private witchHurtFlash = 0;

  // Interactive Props & Occluders
  private occluders: OccludableProp[] = [];
  private chestLid: THREE.Object3D | null = null;
  private chestPos = new THREE.Vector2(4.9, -2.5);
  private chestOpened = false;
  private chestLidAngle = 0;
  private soulMesh!: THREE.Group;
  private updateSoulShader: (t: number) => void = () => {};
  private extraWitches: Array<{ root: THREE.Group; mixer: THREE.AnimationMixer; springs: SpringBoneController; baseY: number; phase: number }> = [];

  // Volumetric Atmosphere & Tiny VFX
  private mistPlanes: Array<{ mesh: THREE.Mesh; bx: number; bz: number; phase: number; op: number }> = [];
  private moonShafts: THREE.Mesh[] = [];
  private fallingLeaves: Array<{ sprite: THREE.Sprite; x: number; y: number; z: number; phase: number; spd: number }> = [];
  private particles: TinyVfxParticle[] = [];
  private slashArcMesh!: THREE.Mesh;
  private slashArcAge = 99;
  private acidBubbleAccum = 0;

  // Camera & Feel
  private camLookX = -0.35;
  private camLookZ = 0.65;
  private lookAheadX = 0;
  private lookAheadZ = 0;
  private shakeTrauma = 0;
  private zoomPulse = 0;
  private cameraOverride: 'gameplay' | 'reaper_closeup' | 'witch_closeup' | 'arena_wide' = 'gameplay';

  // Quality & Loop
  private quality: QualityTier = 'high';
  private usePost = true;
  private lastSceneCalls = 0;
  private lastSceneTris = 0;
  private totalTime = 0;
  private lastMs = 0;
  private fpsSamples: number[] = [];

  constructor(private canvasHost: HTMLElement, private uiRoot: HTMLElement) {}

  async init(): Promise<void> {
    this.ui = new VerticalSliceUI(this.uiRoot, {
      onDash: (dx, dy) => this.input.triggerDashFromButton(dx, dy),
      onQualityChange: (q) => this.setQuality(q),
      onToggleDebug: () => {},
    });

    // 1. Hardware-Accelerated WebGL2 PBR Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setClearColor(0x06101b, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.22;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.canvasHost.appendChild(this.renderer.domElement);

    // 2. Preload ALL Real 3D GLB Models, Poly Haven CC0 PBR Maps & Night HDRI offline!
    await this.bank.preloadVerticalSlice(this.renderer, (f) => {
      this.ui.setLoadProgress(f);
    });

    // 3. Scene, Night HDRI IBL & Deep Moonlit Blue/Teal Atmospheric Fog (NO MONOCHROME GREEN!)
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x06101b);
    this.scene.fog = new THREE.FogExp2(0x071321, 0.024);
    if (this.bank.envMap) {
      this.scene.environment = this.bank.envMap;
    }

    // 4. Console-Grade Dark-Fantasy Lighting Rig (Low Ambient + Strong Moon Key + Soft Shadows + Warm/Cool Accents!)
    const hemi = new THREE.HemisphereLight(0x4b7bb0, 0x0c1118, 0.44);
    this.scene.add(hemi);

    // Pale-Blue Moonlight Directional Key Light casting LONG dramatic soft shadows!
    this.moonKeyLight = new THREE.DirectionalLight(0xaad6ff, 3.2);
    this.moonKeyLight.position.set(-12, 16, -9);
    this.moonKeyLight.castShadow = true;
    this.moonKeyLight.shadow.mapSize.set(2048, 2048);
    this.moonKeyLight.shadow.camera.near = 2;
    this.moonKeyLight.shadow.camera.far = 48;
    const sb = 15;
    this.moonKeyLight.shadow.camera.left = -sb;
    this.moonKeyLight.shadow.camera.right = sb;
    this.moonKeyLight.shadow.camera.top = sb;
    this.moonKeyLight.shadow.camera.bottom = -sb;
    this.moonKeyLight.shadow.bias = -0.0005;
    this.moonKeyLight.shadow.normalBias = 0.025;
    this.scene.add(this.moonKeyLight, this.moonKeyLight.target);

    // Subtle cool moon rim light from rear-right to separate silhouettes cleanly
    const rimDir = new THREE.DirectionalLight(0x6eb6ff, 0.72);
    rimDir.position.set(11, 8, -12);
    this.scene.add(rimDir);

    // Soft overhead Player Spotlight gently illuminating the ground & sculpted bone details around the Reaper!
    this.playerSpotLight = new THREE.SpotLight(0xdaf6ff, 11.5, 16, Math.PI * 0.24, 0.75, 1.35);
    this.playerSpotLight.position.set(this.reaperX, 7.2, this.reaperZ + 1.2);
    this.playerSpotLight.target.position.set(this.reaperX, 0.5, this.reaperZ);
    this.scene.add(this.playerSpotLight, this.playerSpotLight.target);

    // 5. Perspective Camera (Narrow 36° FOV, 54° downward pitch -> Reaper ~15-16% screen height!)
    const w = Math.max(1, this.canvasHost.clientWidth);
    const h = Math.max(1, this.canvasHost.clientHeight);
    this.camera = new THREE.PerspectiveCamera(36, w / h, 0.5, 110);

    // 6. Post-Processing Pipeline: Render -> Half-Res Bloom -> ACES OutputPass (HDR->LDR) -> Cinematic Grade/Vignette/Grain!
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
      0.30,
      0.38,
      0.92
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.gradePass = new ShaderPass(CinematicGradeShader);
    this.composer.addPass(this.gradePass);

    // 7. Build Arena, Real 3D Props, Real Rigged Reaper, Real Rigged Witch & Volumetric Atmosphere!
    this.buildArena();
    this.spawnRiggedReaper();
    this.spawnRiggedWitch();
    this.buildAtmosphereAndVfx();

    // 8. Input, Resize & Quality Auto-Detect
    this.input = new InputManager(this.canvasHost);
    this.input.setEnabled(true);
    window.addEventListener('resize', () => this.onResize());
    window.addEventListener('pointerdown', () => this.audio.unlock(), { once: true });

    // Auto-detect crisp default tier (High balances full shadows + bloom + puddles smoothly on phones)
    const cores = navigator.hardwareConcurrency || 4;
    this.setQuality(cores >= 8 ? 'high' : cores >= 4 ? 'high' : 'medium');
    this.onResize();

    this.exposeDebugApi();
    this.ui.hideLoading();

    this.lastMs = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  private buildArena(): void {
    const cryptCenter = new THREE.Vector2(0.0, -5.8);

    // 1. 4-Layer Height-Blended PBR Terrain (Mud/Leaves + Cobblestones + Moss + Glossy Rain Puddles!)
    const terrain = createVerticalSliceTerrain(
      this.bank,
      this.acidCenter,
      this.acidRx,
      this.acidRz,
      cryptCenter
    );
    this.getHeightAt = terrain.getHeightAt;
    this.scene.add(terrain.mesh);

    // 2. Sunken Flow-Map Toxic YELLOW-GREEN / LIME Acid Pool + Under-Glow Light + Carved Stone Bridge!
    this.acidShader = createAcidPoolShader();
    const acidMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(this.acidRx * 2.25, this.acidRz * 2.25, 28, 28),
      this.acidShader.material
    );
    acidMesh.rotation.x = -Math.PI / 2;
    acidMesh.position.set(this.acidCenter.x, -0.10, this.acidCenter.y);
    this.scene.add(acidMesh);

    this.acidLight = new THREE.PointLight(0xb6ff1e, 5.5, 9.5, 1.45);
    this.acidLight.position.set(this.acidCenter.x, 0.65, this.acidCenter.y);
    this.scene.add(this.acidLight);

    // Carved 3D Stone Bridge spanning the bubbling yellow-green acid pool!
    const bridge = this.bank.cloneProp('prop_stone_bridge');
    bridge.position.set(this.acidCenter.x - 0.1, -0.02, this.acidCenter.y - 0.15);
    bridge.rotation.y = 0.22;
    bridge.scale.setScalar(1.22);
    this.scene.add(bridge);

    // Photoscanned Poly Haven CC0 Mossy Rocks framing the acid shoreline!
    const rockSpots: Array<[string, number, number, number, number]> = [
      ['prop_moss_rock_a', this.acidCenter.x - 2.6, this.acidCenter.y + 1.2, 0.68, 0.5],
      ['prop_moss_rock_b', this.acidCenter.x + 2.7, this.acidCenter.y + 1.1, 0.72, 2.1],
      ['prop_moss_rock_a', this.acidCenter.x + 2.4, this.acidCenter.y - 1.5, 0.58, 3.8],
      ['prop_moss_rock_b', this.acidCenter.x - 2.3, this.acidCenter.y - 1.6, 0.55, 1.2],
      ['prop_moss_rock_a', -5.6, 3.6, 0.62, 4.4],
    ];
    for (const [key, rx, rz, sc, rot] of rockSpots) {
      const r = this.bank.cloneProp(key);
      r.position.set(rx, this.getHeightAt(rx, rz) - 0.08, rz);
      r.scale.setScalar(sc);
      r.rotation.y = rot;
      this.scene.add(r);
    }

    // 3. Monumental 3D Gothic Crypt Mausoleum (Center-North Anchor)
    const crypt = this.bank.cloneProp('prop_crypt');
    crypt.position.set(cryptCenter.x, this.getHeightAt(cryptCenter.x, cryptCenter.y), cryptCenter.y);
    crypt.scale.setScalar(1.05);
    this.scene.add(crypt);
    this.registerOccluder(crypt, cryptCenter.x, cryptCenter.y, 2.3);

    // 4. Ornate Wrought-Iron Gothic Lampposts casting WARM AMBER Light Pools onto Cold Blue Stone!
    const lampSpots: Array<[number, number, number]> = [
      [-2.75, -3.1, 0.32],   // Left crypt approach
      [2.85, -3.1, -0.32],   // Right crypt approach
      [-4.9, 1.0, 0.65],     // West clearing warm anchor
    ];
    for (let i = 0; i < lampSpots.length; i++) {
      const [lx, lz, lrot] = lampSpots[i];
      const post = this.bank.cloneProp('prop_lantern_post');
      const ly = this.getHeightAt(lx, lz);
      post.position.set(lx, ly, lz);
      post.rotation.y = lrot;
      this.scene.add(post);

      // Warm Amber PointLight hanging directly inside the Poly Haven Lantern_01 glass cage!
      const lxOff = Math.sin(lrot) * 0.58;
      const lzOff = Math.cos(lrot) * 0.58;
      const light = new THREE.PointLight(0xff9b3d, 9.5, 11.5, 1.4);
      light.position.set(lx + lxOff, ly + 2.65, lz + lzOff);
      this.scene.add(light);
      this.lanternLights.push({ light, base: 9.5, phase: i * 2.1 + 0.5 });

      // Tiny warm amber glow sprite inside the lantern glass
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
      halo.position.set(lx + lxOff, ly + 2.65, lz + lzOff);
      halo.scale.set(1.1, 1.1, 1);
      this.scene.add(halo);
    }

    // 5. Real 3D Gnarled Dead Trees (casting long tangled branch shadows + occlusion fade!)
    const treeSpots: Array<[string, number, number, number, number]> = [
      ['prop_dead_tree_a', -6.8, -4.6, 1.08, 0.4],
      ['prop_dead_tree_b', 6.4, -4.4, 1.04, 2.3],
      ['prop_dead_tree_a', -7.2, 2.4, 0.98, 1.5],
      ['prop_dead_tree_b', 7.4, 2.8, 1.05, 4.1],
      ['prop_dead_tree_a', -2.6, 5.4, 0.92, 0.9],   // Foreground occluder test!
      ['prop_dead_tree_b', 4.6, 6.2, 0.96, 3.2],
      ['prop_dead_tree_a', -10.5, -1.2, 1.22, 5.1],
      ['prop_dead_tree_b', 10.6, -0.8, 1.18, 2.8],
      ['prop_dead_tree_a', -4.2, -10.2, 1.25, 1.1],
      ['prop_dead_tree_b', 4.8, -10.4, 1.20, 3.7],
    ];
    for (const [key, tx, tz, sc, rot] of treeSpots) {
      const tr = this.bank.cloneProp(key);
      tr.position.set(tx, this.getHeightAt(tx, tz) - 0.04, tz);
      tr.scale.setScalar(sc);
      tr.rotation.y = rot;
      // Outer perimeter background trees skip shadow map for crisp 60 FPS mobile performance!
      if (Math.hypot(tx, tz) > 9.2) {
        tr.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.castShadow = false;
        });
      }
      this.scene.add(tr);
      this.registerOccluder(tr, tx, tz, 1.45);
    }

    // 6. Chiseled Gothic Tombstones & Celtic Stone Crosses (casting crisp moonlit shadows!)
    const monumentSpots: Array<[string, number, number, number, number]> = [
      ['prop_tombstone_arch', -2.4, 1.6, 0.96, 0.24],
      ['prop_tombstone_cross', -4.8, -0.8, 1.02, 0.42],
      ['prop_tombstone_arch', 2.6, -1.1, 0.92, -0.35],
      ['prop_tombstone_cross', 5.2, -0.2, 0.96, -0.52],
      ['prop_tombstone_arch', -1.2, 4.1, 0.94, 0.14],
      ['prop_tombstone_cross', 1.6, 4.6, 0.90, -0.22],
      ['prop_tombstone_arch', -5.4, -3.5, 1.04, 0.55],
      ['prop_tombstone_arch', 5.6, -3.6, 1.0, -0.48],
    ];
    for (const [key, mx, mz, sc, rot] of monumentSpots) {
      const m = this.bank.cloneProp(key);
      m.position.set(mx, this.getHeightAt(mx, mz) - 0.02, mz);
      m.scale.setScalar(sc);
      m.rotation.y = rot;
      this.scene.add(m);
    }

    // 7. Perimeter Wrought-Iron Cemetery Fences enclosing the sanctuary
    for (let x = -9; x <= 9; x += 3) {
      if (Math.abs(x) < 2) continue;
      const f = this.bank.cloneProp('prop_iron_fence');
      f.position.set(x, this.getHeightAt(x, -9.2), -9.2);
      this.scene.add(f);
    }
    for (let z = -6.5; z <= 6.5; z += 3) {
      for (const sx of [-9.6, 9.6]) {
        const f = this.bank.cloneProp('prop_iron_fence');
        f.position.set(sx, this.getHeightAt(sx, z), z);
        f.rotation.y = Math.PI / 2;
        this.scene.add(f);
      }
    }

    // 8. Volumetric 3D Haunted Hiding Bush (walk inside -> HideCrouch + bush rustle!)
    this.bushObj = this.bank.cloneProp('prop_bush');
    this.bushObj.position.set(this.bushPos.x, this.getHeightAt(this.bushPos.x, this.bushPos.y), this.bushPos.y);
    this.bushObj.scale.setScalar(1.22);
    this.scene.add(this.bushObj);

    // 9. Iron-Bound 3D Coffin Treasure Chest (warm gold accent + hinged LidPivot!)
    const chest = this.bank.cloneProp('prop_coffin_chest');
    chest.position.set(this.chestPos.x, this.getHeightAt(this.chestPos.x, this.chestPos.y), this.chestPos.y);
    chest.rotation.y = -0.58;
    chest.scale.setScalar(1.12);
    this.scene.add(chest);
    this.chestLid = chest.getObjectByName('LidPivot') ?? null;

    const chestLight = new THREE.PointLight(0xffcb3b, 2.2, 5.2, 1.5);
    chestLight.position.set(this.chestPos.x, this.getHeightAt(this.chestPos.x, this.chestPos.y) + 0.9, this.chestPos.y);
    this.scene.add(chestLight);

    // 10. REAL 3D Sculpted Swirling Smoke Soul (prop_smoke_soul.glb + Animated FBM Volumetric Ectoplasm Shader!)
    const soulInst = this.bank.createSwirlingSmokeSoul();
    this.soulMesh = soulInst.group;
    this.updateSoulShader = soulInst.update;
    const soulLight = new THREE.PointLight(0x4effa6, 2.8, 5.8, 1.45);
    soulLight.position.y = 0.15;
    this.soulMesh.add(soulLight);
    this.soulMesh.scale.setScalar(1.08);
    this.soulMesh.position.set(1.55, 1.05, -1.55);
    this.scene.add(this.soulMesh);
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

  private spawnRiggedReaper(): void {
    const { scene, animations } = this.bank.cloneRiggedCharacter('green_reaper');
    // Signature crisp thin emerald rim ONLY on silhouette edge (keeps cloak deep dark charcoal-black!)
    this.bank.applySubtleRimHighlight(scene, 0x1ee880, 0.17, { rimPower: 4.2 });

    this.reaperRoot.add(scene);
    this.reaperRoot.position.set(this.reaperX, this.getHeightAt(this.reaperX, this.reaperZ), this.reaperZ);
    this.reaperRoot.rotation.y = this.reaperYaw;
    this.scene.add(this.reaperRoot);

    this.reaperMixer = new THREE.AnimationMixer(scene);
    for (const clip of animations) {
      this.reaperActions.set(clip.name, this.reaperMixer.clipAction(clip));
    }
    this.playReaperClip('Idle', 0.0);

    // Attach real-time spring-bone cloth physics to Reaper's draped cape & robe tail bones!
    this.reaperSprings.attachByPrefix(scene, ['Cloak_'], {
      stiffness: 34,
      damping: 7.2,
      windFactor: 0.11,
      velFactor: 0.055,
    });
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
    if (prev && prev !== next && fadeSec > 0) {
      prev.crossFadeTo(next, fadeSec, false);
    }
    this.reaperActiveClip = name;
  }

  private spawnRiggedWitch(): void {
    const { scene, animations } = this.bank.cloneRiggedCharacter('witch_violet');
    // Pure velvet pitch-black living-shadow ink shader + razor-thin violet silhouette edge!
    this.bank.applySubtleRimHighlight(scene, 0xa84dff, 0.19, { rimPower: 4.1, shadowInkOnly: true });

    this.witchRoot.add(scene);
    this.witchRoot.position.set(this.witchX, this.getHeightAt(this.witchX, this.witchZ), this.witchZ);
    this.witchRoot.rotation.y = this.witchYaw;
    this.scene.add(this.witchRoot);

    // Subtle localized violet flame glow locked to her raised clawed casting hand (NO blinding white belly orb!)
    const orbAnchor =
      scene.getObjectByName('SpellOrb_Bone') ??
      scene.getObjectByName('Forearm_L') ??
      this.witchRoot;

    this.witchLight = new THREE.PointLight(0xb24aff, 2.4, 5.4, 1.5);
    this.witchLight.position.set(0, 0.08, 0);
    orbAnchor.add(this.witchLight);

    const castHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.bank.glowHalo,
        color: 0xa84dff,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    castHalo.position.set(0, 0.08, 0);
    castHalo.scale.set(0.42, 0.50, 1);
    orbAnchor.add(castHalo);

    this.witchMixer = new THREE.AnimationMixer(scene);
    for (const clip of animations) {
      this.witchActions.set(clip.name, this.witchMixer.clipAction(clip));
    }
    this.playWitchClip('HoverIdle', 0.0);

    // Attach gentle real-time spring-bone physics to her floating Flame-Hair & tattered Skirt hem!
    this.witchSprings.attachByPrefix(scene, ['Hair_', 'Skirt_'], {
      stiffness: 28,
      damping: 6.0,
      windFactor: 0.12,
      velFactor: 0.05,
    });

    // Showcase the Yellow Hexer & Cyan Banshee Witch variants nearby so all 3 distinct v4 silhouettes can be audited!
    const extraSpecs: Array<{ key: string; rim: number; x: number; z: number; yaw: number; phase: number }> = [
      { key: 'witch_yellow', rim: 0xe6ff2a, x: -5.3, z: -2.4, yaw: 0.72, phase: 1.4 },
      { key: 'witch_cyan', rim: 0x22eeff, x: 4.0, z: -3.2, yaw: -0.68, phase: 2.8 },
    ];
    for (const sp of extraSpecs) {
      const w = this.bank.cloneRiggedCharacter(sp.key);
      this.bank.applySubtleRimHighlight(w.scene, sp.rim, 0.19, { rimPower: 4.1, shadowInkOnly: true });
      const root = new THREE.Group();
      const baseY = this.getHeightAt(sp.x, sp.z);
      root.position.set(sp.x, baseY, sp.z);
      root.rotation.y = sp.yaw;
      root.add(w.scene);
      const anchor = w.scene.getObjectByName('SpellOrb_Bone') ?? root;
      const pt = new THREE.PointLight(sp.rim, 2.0, 4.8, 1.5);
      pt.position.set(0, 0.08, 0);
      anchor.add(pt);
      const mixer = new THREE.AnimationMixer(w.scene);
      const idleClip = w.animations.find((c) => c.name === 'HoverIdle') ?? w.animations[0];
      if (idleClip) mixer.clipAction(idleClip).play();
      const springs = new SpringBoneController();
      springs.attachByPrefix(w.scene, ['Hair_', 'Skirt_'], { stiffness: 28, damping: 6.0, windFactor: 0.12, velFactor: 0.05 });
      this.scene.add(root);
      this.extraWitches.push({ root, mixer, springs, baseY, phase: sp.phase });
    }
  }

  private playWitchClip(name: string, fadeSec = 0.16, loopOnce = false): void {
    if (this.witchActiveClip === name && !loopOnce) return;
    const next = this.witchActions.get(name);
    if (!next) return;
    const prev = this.witchActions.get(this.witchActiveClip);
    next.reset();
    next.setLoop(loopOnce ? THREE.LoopOnce : THREE.LoopRepeat, loopOnce ? 1 : Infinity);
    next.clampWhenFinished = loopOnce;
    next.play();
    if (prev && prev !== next && fadeSec > 0) {
      prev.crossFadeTo(next, fadeSec, false);
    }
    this.witchActiveClip = name;
  }

  private buildAtmosphereAndVfx(): void {
    // 1. Drifting Low-Altitude Translucent Graveyard Mist Cards (VFX only!)
    const mistGeo = new THREE.PlaneGeometry(1, 1);
    mistGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 14; i++) {
      const op = 0.045 + (i % 3) * 0.018;
      const mat = new THREE.MeshBasicMaterial({
        map: this.bank.mistPuff,
        color: 0x8cc0ea,
        transparent: true,
        opacity: op,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const m = new THREE.Mesh(mistGeo, mat);
      const bx = -10 + ((i * 5.3) % 20);
      const bz = -8 + ((i * 4.7) % 16);
      const sc = 5.5 + (i % 4) * 1.8;
      m.position.set(bx, 0.06 + (i % 3) * 0.035, bz);
      m.scale.set(sc, 1, sc * 0.72);
      m.rotation.y = i * 0.9;
      this.scene.add(m);
      this.mistPlanes.push({ mesh: m, bx, bz, phase: i * 1.3, op });
    }

    // 2. Angled Volumetric-Look Pale-Blue Moonlight God-Rays!
    const shaftSpots = [
      { x: -0.4, z: -4.2, w: 4.5, h: 12.5, op: 0.12 },
      { x: -1.8, z: 0.5, w: 3.8, h: 11.5, op: 0.10 },
      { x: 3.4, z: 1.5, w: 3.6, h: 11.5, op: 0.08 },
    ];
    for (const s of shaftSpots) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(s.w, s.h),
        new THREE.MeshBasicMaterial({
          map: this.bank.moonShaftTex,
          color: 0xa8d4ff,
          transparent: true,
          opacity: s.op,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      m.position.set(s.x - 1.2, s.h * 0.42, s.z - 0.6);
      m.rotation.z = 0.36;
      m.rotation.x = -0.18;
      this.scene.add(m);
      this.moonShafts.push(m);
    }

    // 3. Gently Falling Dead Graveyard Leaves (tiny VFX sprites)
    for (let i = 0; i < 18; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.bank.leafTex,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
        })
      );
      const x = -8 + Math.random() * 16;
      const y = 1.5 + Math.random() * 5.5;
      const z = -7 + Math.random() * 14;
      sp.position.set(x, y, z);
      sp.scale.set(0.18, 0.18, 1);
      this.scene.add(sp);
      this.fallingLeaves.push({
        sprite: sp,
        x,
        y,
        z,
        phase: Math.random() * Math.PI * 2,
        spd: 0.45 + Math.random() * 0.35,
      });
    }

    // 4. Pooled Tiny VFX Particle Sprites (acid bubbles, arcane sparks, scythe sparks, dust)
    for (let i = 0; i < 120; i++) {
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

    // 5. Cold-Emerald Scythe Slash Trail Ribbon (VFX only)
    const arcGeo = new THREE.PlaneGeometry(3.5, 3.5);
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

  private triggerDashSlash(dx: number, dz: number): void {
    if (this.dashCharges <= 0 || this.dashTimer > 0) return;
    this.dashCharges--;
    const len = Math.hypot(dx, dz);
    this.dashDirX = len > 0.1 ? dx / len : Math.sin(this.reaperYaw);
    this.dashDirZ = len > 0.1 ? dz / len : Math.cos(this.reaperYaw);
    this.reaperYaw = Math.atan2(this.dashDirX, this.dashDirZ);
    this.dashTimer = 0.34;
    this.zoomPulse = 0.14;
    this.shakeTrauma = 0.32;

    this.playReaperClip('DashSlash', 0.04, true);
    this.audio.playSfx('reaper_dash_slash', 0.88, 0.06);
    this.haptics.hitLight();

    // Launch blazing cold-emerald crescent slash ribbon!
    this.slashArcAge = 0;
    this.slashArcMesh.visible = true;
    this.slashArcMesh.position.set(
      this.reaperX + this.dashDirX * 0.9,
      this.getHeightAt(this.reaperX, this.reaperZ) + 1.05,
      this.reaperZ + this.dashDirZ * 0.9
    );
    this.slashArcMesh.rotation.y = this.reaperYaw - Math.PI * 0.5;
    this.slashArcMesh.scale.setScalar(0.9);

    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawnTinyParticle(
        this.reaperX,
        1.0 + Math.random() * 0.6,
        this.reaperZ,
        Math.cos(a) * 2.6 + this.dashDirX * 3.0,
        0.8 + Math.random() * 1.8,
        Math.sin(a) * 2.6 + this.dashDirZ * 3.0,
        0x26f08a,
        0.38,
        0.26,
        0.03,
        0.92
      );
    }
  }

  setQuality(q: QualityTier): void {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    if (q === 'ultra') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.6));
      this.renderer.shadowMap.enabled = true;
      this.moonKeyLight.shadow.mapSize.set(2048, 2048);
      this.usePost = true;
      this.bloomPass.strength = 0.40;
      this.gradePass.uniforms.uGrain.value = 0.024;
    } else if (q === 'high') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.35));
      this.renderer.shadowMap.enabled = true;
      this.moonKeyLight.shadow.mapSize.set(2048, 2048);
      this.usePost = true;
      this.bloomPass.strength = 0.36;
      this.gradePass.uniforms.uGrain.value = 0.02;
    } else if (q === 'medium') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.1));
      this.renderer.shadowMap.enabled = true;
      this.moonKeyLight.shadow.mapSize.set(1024, 1024);
      this.usePost = true;
      this.bloomPass.strength = 0.24;
      this.gradePass.uniforms.uGrain.value = 0.0;
    } else {
      this.renderer.setPixelRatio(Math.min(dpr, 0.9));
      this.renderer.shadowMap.enabled = false;
      this.usePost = false;
    }

    for (let i = 0; i < this.mistPlanes.length; i++) {
      this.mistPlanes[i].mesh.visible = q === 'ultra' || q === 'high' ? true : q === 'medium' ? i % 2 === 0 : false;
    }
    for (const s of this.moonShafts) s.visible = q !== 'low';
    this.onResize();
  }

  private onResize(): void {
    const w = Math.max(1, this.canvasHost.clientWidth);
    const h = Math.max(1, this.canvasHost.clientHeight);
    this.camera.aspect = w / h;
    // Narrow cinematic 36° FOV (38° on 20:9 phones -> Reaper stays ~15-16% screen height!)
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
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastMs) / 1000));
    this.lastMs = nowMs;
    this.totalTime += dt;

    this.fpsSamples.push(1 / dt);
    if (this.fpsSamples.length > 45) this.fpsSamples.shift();

    this.updateFrame(dt);
    this.renderFrame();
  }

  private updateFrame(dt: number): void {
    const input = this.input.poll();

    // 1. Dash Charge Recovery
    if (this.dashCharges < 2) {
      this.dashRecharge += dt;
      if (this.dashRecharge >= 1.15) {
        this.dashRecharge = 0;
        this.dashCharges++;
      }
    }

    if (input.dashRequested) {
      const aimX = input.hasExplicitAim ? input.dashAimX : input.moveX;
      const aimZ = input.hasExplicitAim ? input.dashAimY : input.moveY;
      this.triggerDashSlash(aimX, aimZ);
    }

    // 2. Green Reaper Movement & Skeletal Animation
    let yawVel = 0;
    if (this.dashTimer > 0) {
      this.dashTimer = Math.max(0, this.dashTimer - dt);
      const dashSpd = 11.5;
      this.reaperVx = this.dashDirX * dashSpd;
      this.reaperVz = this.dashDirZ * dashSpd;
      if (Math.hypot(this.reaperX - this.witchX, this.reaperZ - this.witchZ) < 2.2 && this.witchHurtFlash <= 0) {
        this.witchHurtFlash = 0.35;
        this.shakeTrauma = 0.52;
        this.audio.playSfx('hit_impact', 0.9, 0.06);
        this.haptics.hitHeavy();
        for (let i = 0; i < 14; i++) {
          const a = Math.random() * Math.PI * 2;
          this.spawnTinyParticle(
            this.witchX,
            1.2,
            this.witchZ,
            Math.cos(a) * 3.4,
            1.4 + Math.random() * 2.0,
            Math.sin(a) * 3.4,
            0x26f08a,
            0.35,
            0.28,
            0.02
          );
        }
      }
    } else {
      const moveMag = Math.hypot(input.moveX, input.moveY);
      const baseSpeed = this.isHidden ? 3.8 : 5.4;
      if (moveMag > 0.06) {
        this.reaperVx = input.moveX * baseSpeed;
        this.reaperVz = input.moveY * baseSpeed;
        const targetYaw = Math.atan2(input.moveX, input.moveY);
        const prevYaw = this.reaperYaw;
        this.reaperYaw = lerpAngle(this.reaperYaw, targetYaw, dt * 14);
        yawVel = (this.reaperYaw - prevYaw) / Math.max(dt, 0.001);
        this.playReaperClip('Run', 0.14);
      } else {
        this.reaperVx *= Math.pow(0.72, dt * 60);
        this.reaperVz *= Math.pow(0.72, dt * 60);
        if (Math.hypot(this.reaperVx, this.reaperVz) < 0.12) {
          this.reaperVx = 0;
          this.reaperVz = 0;
        }
        this.playReaperClip(this.isHidden ? 'HideCrouch' : 'Idle', 0.18);
      }
    }

    this.reaperX = Math.max(-8.2, Math.min(8.2, this.reaperX + this.reaperVx * dt));
    this.reaperZ = Math.max(-7.5, Math.min(6.4, this.reaperZ + this.reaperVz * dt));
    const reaperY = this.getHeightAt(this.reaperX, this.reaperZ);
    this.reaperRoot.position.set(this.reaperX, reaperY, this.reaperZ);
    this.reaperRoot.rotation.y = this.reaperYaw;

    // Bush hiding check + rustle sway!
    const wasHidden = this.isHidden;
    this.isHidden = Math.hypot(this.reaperX - this.bushPos.x, this.reaperZ - this.bushPos.y) < 1.35;
    if (this.isHidden && !wasHidden) {
      this.bushRustle = 0.55;
      this.audio.playSfx('bush_rustle', 0.7, 0.08);
    }
    if (this.bushObj) {
      if (this.bushRustle > 0) {
        this.bushRustle = Math.max(0, this.bushRustle - dt);
        this.bushObj.rotation.z = Math.sin(this.bushRustle * 38) * this.bushRustle * 0.22;
      } else {
        this.bushObj.rotation.z = Math.sin(this.totalTime * 1.8) * 0.015;
      }
    }

    // Coffin Chest hinged lid open!
    if (!this.chestOpened && Math.hypot(this.reaperX - this.chestPos.x, this.reaperZ - this.chestPos.y) < 2.1) {
      this.chestOpened = true;
      this.audio.playSfx('chest_open', 0.9, 0.02);
    }
    if (this.chestOpened && this.chestLid) {
      this.chestLidAngle = Math.min(Math.PI * 0.65, this.chestLidAngle + dt * 4.5);
      this.chestLid.rotation.x = -this.chestLidAngle;
    }

    // Update Reaper Skeletal Mixer + Real-Time Spring-Bone Cloak Physics!
    this.reaperMixer.update(dt);
    const fwdSpd = Math.hypot(this.reaperVx, this.reaperVz);
    this.reaperSprings.update(dt, this.totalTime, fwdSpd, yawVel);

    // Track Overhead Player Spotlight smoothly onto Reaper!
    this.playerSpotLight.position.set(this.reaperX - 0.6, reaperY + 7.2, this.reaperZ + 1.4);
    this.playerSpotLight.target.position.set(this.reaperX, reaperY + 0.8, this.reaperZ);
    this.playerSpotLight.target.updateMatrixWorld();

    // 3. Shadow Witch Eerie Hover, Gaze Tracking, Occasional Cast & Hair/Skirt Spring Physics!
    const dxW = this.reaperX - this.witchX;
    const dzW = this.reaperZ - this.witchZ;
    this.witchYaw = lerpAngle(this.witchYaw, Math.atan2(dxW, dzW), dt * 3.5);
    const wBob = Math.sin(this.totalTime * 2.8) * 0.14;
    this.witchRoot.position.set(this.witchX, this.getHeightAt(this.witchX, this.witchZ) + wBob, this.witchZ);
    this.witchRoot.rotation.y = this.witchYaw;

    this.witchCastCd -= dt;
    if (this.witchCastCd <= 0) {
      this.witchCastCd = 4.6;
      this.playWitchClip('CastBolt', 0.14, true);
      // Emit swirling violet arcane embers from her casting hand
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        this.spawnTinyParticle(
          this.witchX + Math.sin(this.witchYaw + 0.5) * 0.55,
          1.45 + wBob,
          this.witchZ + Math.cos(this.witchYaw + 0.5) * 0.55,
          Math.cos(a) * 1.4,
          0.6 + Math.random() * 1.2,
          Math.sin(a) * 1.4,
          0xc05cff,
          0.55,
          0.26,
          0.03
        );
      }
    } else if (this.witchActiveClip === 'CastBolt' && this.witchCastCd < 3.85) {
      this.playWitchClip('HoverIdle', 0.2);
    }

    if (this.witchHurtFlash > 0) this.witchHurtFlash = Math.max(0, this.witchHurtFlash - dt);
    this.witchMixer.update(dt);
    this.witchSprings.update(dt, this.totalTime, 0.8 + Math.sin(this.totalTime * 1.9) * 0.4, 0);
    this.witchLight.intensity = 2.2 + Math.sin(this.totalTime * 6.5) * 0.45;

    for (const ew of this.extraWitches) {
      ew.root.position.y = ew.baseY + Math.sin(this.totalTime * 2.6 + ew.phase) * 0.14;
      ew.mixer.update(dt);
      ew.springs.update(dt, this.totalTime + ew.phase, 0.7, 0);
    }

    // 4. Real 3D Swirling Smoke Soul Animation & Ethereal Shader!
    this.updateSoulShader(this.totalTime);
    this.soulMesh.position.y = 1.08 + Math.sin(this.totalTime * 2.6) * 0.15;
    // Gently drift & face mostly toward the viewer so the hollow face reads unmistakably!
    this.soulMesh.rotation.y = Math.sin(this.totalTime * 0.9) * 0.35;

    // 5. Acid Pool Shader + Rising Glossy Yellow-Lime Bubbles!
    this.acidShader.update(this.totalTime);
    this.acidLight.intensity = 5.0 + Math.sin(this.totalTime * 4.2) * 0.75;
    this.acidBubbleAccum += dt;
    if (this.acidBubbleAccum >= 0.14) {
      this.acidBubbleAccum = 0;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 0.78;
      this.spawnTinyParticle(
        this.acidCenter.x + Math.cos(a) * this.acidRx * r,
        0.02,
        this.acidCenter.y + Math.sin(a) * this.acidRz * r,
        (Math.random() - 0.5) * 0.25,
        0.85 + Math.random() * 0.65,
        (Math.random() - 0.5) * 0.25,
        0xd4ff38,
        0.65,
        0.24,
        0.48,
        0.78
      );
    }

    // 6. Warm Amber Lantern Flame Flicker
    for (const ln of this.lanternLights) {
      const f = 0.9 + Math.sin(this.totalTime * 7.8 + ln.phase) * 0.07 + Math.sin(this.totalTime * 15 + ln.phase) * 0.03;
      ln.light.intensity = ln.base * f;
    }

    // 7. Drifting Ground Mist, Falling Leaves, Slash Trail & Particles
    for (const mp of this.mistPlanes) {
      if (!mp.mesh.visible) continue;
      mp.mesh.position.x = mp.bx + Math.sin(this.totalTime * 0.22 + mp.phase) * 2.2;
      mp.mesh.position.z = mp.bz + Math.cos(this.totalTime * 0.18 + mp.phase) * 1.4;
      (mp.mesh.material as THREE.MeshBasicMaterial).opacity = mp.op * (0.78 + 0.22 * Math.sin(this.totalTime * 0.9 + mp.phase));
    }
    for (const lf of this.fallingLeaves) {
      lf.y -= lf.spd * dt;
      lf.x += Math.sin(this.totalTime * 1.8 + lf.phase) * 0.45 * dt;
      lf.z += Math.cos(this.totalTime * 1.4 + lf.phase) * 0.35 * dt;
      if (lf.y < 0.1) {
        lf.y = 6.5;
        lf.x = -8 + Math.random() * 16;
        lf.z = -7 + Math.random() * 14;
      }
      lf.sprite.position.set(lf.x, lf.y, lf.z);
    }

    if (this.slashArcMesh.visible) {
      this.slashArcAge += dt;
      const t = this.slashArcAge / 0.26;
      if (t >= 1) {
        this.slashArcMesh.visible = false;
      } else {
        this.slashArcMesh.rotation.y += dt * 5.2;
        this.slashArcMesh.scale.setScalar(0.9 + t * 0.45);
        (this.slashArcMesh.material as THREE.MeshBasicMaterial).opacity = 0.95 * (1 - t) * (1 - t);
      }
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
      const sc = p.s0 + (p.s1 - p.s0) * t;
      p.sprite.scale.set(sc, sc, 1);
      (p.sprite.material as THREE.SpriteMaterial).opacity = p.alpha0 * (1 - t);
    }

    // 8. Camera Follow (36° FOV, 54° Pitch -> Reaper ~15-16% Screen Height!) + Obstacle Occlusion Fade!
    this.updateCameraAndOcclusion(dt);

    // 9. Update Grade Shader Time & HUD + Always-Visible Virtual Joystick
    this.gradePass.uniforms.uTime.value = this.totalTime;
    const avgFps = this.fpsSamples.length
      ? Math.round(this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length)
      : 60;

    this.ui.update({
      hp: this.reaperHp,
      maxHp: 3200,
      souls: 0,
      coins: this.chestOpened ? 85 : 0,
      hidden: this.isHidden,
      dashCharges: this.dashCharges,
      maxDashCharges: 2,
      dashRechargeFraction: this.dashCharges >= 2 ? 1 : Math.min(1, this.dashRecharge / 1.15),
      input,
      fps: avgFps,
      drawCalls: this.lastSceneCalls,
      triangles: this.lastSceneTris,
      quality: this.quality,
      reaperX: this.reaperX,
      reaperZ: this.reaperZ,
      witchX: this.witchX,
      witchZ: this.witchZ,
    });
  }

  private updateCameraAndOcclusion(dt: number): void {
    if (this.shakeTrauma > 0) this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.4);
    this.zoomPulse += (0 - this.zoomPulse) * Math.min(1, dt * 4.5);

    if (this.cameraOverride === 'reaper_closeup') {
      const ry = this.getHeightAt(this.reaperX, this.reaperZ);
      this.camera.position.set(this.reaperX + 1.15, ry + 2.15, this.reaperZ + 3.05);
      this.camera.lookAt(this.reaperX, ry + 1.25, this.reaperZ);
      return;
    }
    if (this.cameraOverride === 'witch_closeup') {
      const wy = this.getHeightAt(this.witchX, this.witchZ);
      this.camera.position.set(this.witchX + 1.35, wy + 2.1, this.witchZ + 2.95);
      this.camera.lookAt(this.witchX, wy + 1.25, this.witchZ);
      return;
    }
    if (this.cameraOverride === 'arena_wide') {
      this.camera.position.set(0.2, 11.4, 10.6);
      this.camera.lookAt(0.0, 0.8, -1.2);
      return;
    }

    const spd = Math.hypot(this.reaperVx, this.reaperVz);
    const desLAx = spd > 0.4 ? (this.reaperVx / spd) * 0.85 : 0;
    const desLAz = spd > 0.4 ? (this.reaperVz / spd) * 0.72 : 0;
    const laT = 1 - Math.exp(-5.0 * dt);
    this.lookAheadX += (desLAx - this.lookAheadX) * laT;
    this.lookAheadZ += (desLAz - this.lookAheadZ) * laT;

    const fT = 1 - Math.exp(-7.5 * dt);
    this.camLookX += (this.reaperX + this.lookAheadX - this.camLookX) * fT;
    this.camLookZ += (this.reaperZ + this.lookAheadZ - this.camLookZ) * fT;

    // 54° downward pitch, zoomed in so our 2.05m Reaper measures ~15.5-16.5% vertical screen height (dead-center 12-18%)!
    const zScale = 1 - this.zoomPulse * 0.25;
    const camY = 10.2 * zScale;
    const camBack = 7.5 * zScale; // atan2(10.2, 7.5) = 53.7° pitch!

    const sh = this.shakeTrauma * this.shakeTrauma * 0.35;
    const sx = (Math.random() * 2 - 1) * sh;
    const sz = (Math.random() * 2 - 1) * sh;

    this.camera.position.set(this.camLookX + sx, camY, this.camLookZ + camBack + sz);
    this.camera.lookAt(this.camLookX, 0.95, this.camLookZ - 0.4);

    // Smooth Obstacle Occlusion Fade when trees/walls pass between Camera & Reaper!
    for (const occ of this.occluders) {
      const inFrontZ = occ.z > this.reaperZ + 0.6 && occ.z < this.camera.position.z - 0.5;
      const closeX = Math.abs(occ.x - this.reaperX) < occ.radius + 1.1;
      const targetA = inFrontZ && closeX ? 0.28 : 1.0;
      occ.currentAlpha += (targetA - occ.currentAlpha) * Math.min(1, dt * 10);
      const isFaded = occ.currentAlpha < 0.98;
      for (const m of occ.materials) {
        if (m.transparent !== isFaded) {
          m.transparent = isFaded;
          m.depthWrite = !isFaded;
          m.needsUpdate = true;
        }
        m.opacity = occ.currentAlpha;
      }
    }
  }

  private renderFrame(): void {
    this.renderer.info.reset();
    if (this.usePost && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.lastSceneCalls = this.renderer.info.render.calls;
    this.lastSceneTris = this.renderer.info.render.triangles;
  }

  private exposeDebugApi(): void {
    const win = window as unknown as Record<string, unknown>;
    win.__greenReaperM1 = {
      getTelemetry: () => {
        // Compute exact vertical screen-height fraction of the 2.05m Reaper right now!
        const ry = this.getHeightAt(this.reaperX, this.reaperZ);
        const foot = new THREE.Vector3(this.reaperX, ry, this.reaperZ).project(this.camera);
        const head = new THREE.Vector3(this.reaperX, ry + 2.05, this.reaperZ).project(this.camera);
        const screenHeightPct = Math.round(Math.abs(head.y - foot.y) * 50 * 10) / 10;

        return {
          milestone: 'M1_VISUAL_VERTICAL_SLICE',
          quality: this.quality,
          fps: this.fpsSamples.length
            ? Math.round(this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length)
            : 0,
          drawCalls: this.lastSceneCalls,
          triangles: this.lastSceneTris,
          reaperScreenHeightPct: screenHeightPct,
          cameraFovDeg: this.camera.fov,
          reaperClip: this.reaperActiveClip,
          witchClip: this.witchActiveClip,
          reaperPos: [Number(this.reaperX.toFixed(2)), Number(this.reaperZ.toFixed(2))],
          hiddenInBush: this.isHidden,
          reaperClipsAvailable: Array.from(this.reaperActions.keys()),
          witchClipsAvailable: Array.from(this.witchActions.keys()),
        };
      },
      setCameraPreset: (p: 'gameplay' | 'reaper_closeup' | 'witch_closeup' | 'arena_wide') => {
        this.cameraOverride = p;
      },
      setQuality: (q: QualityTier) => this.setQuality(q),
      triggerDash: () => this.triggerDashSlash(0.8, -0.5),
      moveToBush: () => {
        this.reaperX = this.bushPos.x + 0.15;
        this.reaperZ = this.bushPos.y + 0.15;
        this.camLookX = this.reaperX;
        this.camLookZ = this.reaperZ;
      },
      moveToHeroClearing: () => {
        this.reaperX = -0.35;
        this.reaperZ = 0.65;
        this.reaperYaw = 0.28;
        this.camLookX = this.reaperX;
        this.camLookZ = this.reaperZ;
        this.cameraOverride = 'gameplay';
      },
      setDebugBar: (v: boolean) => this.ui.setDebugVisible(v),
    };
  }
}
