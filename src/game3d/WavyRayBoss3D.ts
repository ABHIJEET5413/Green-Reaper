import * as THREE from 'three';
import type { OfflineAssetBank3D } from '../verticalslice/OfflineLoader3D';
import { SpringBoneController } from '../verticalslice/SpringBoneSystem';
import { resolveWorldCollisions, type GraveyardWorldData } from './ProceduralGraveyard3D';

export type WardenState = 'dormant' | 'awakening' | 'chase' | 'beam_telegraph' | 'beam_fire' | 'summon' | 'dissolve' | 'dead';

export interface ShadowCloneEntity {
  id: number;
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  age: number;
  maxLife: number;
  attackCd: number;
  alive: boolean;
}

export interface BossCallbacks {
  onDamagePlayer: (dmg: number, sx: number, sz: number) => void;
  onShake: (trauma: number) => void;
  onSfx: (key: 'warden_step' | 'warden_charge' | 'warden_blast' | 'warden_summon' | 'death_smoke' | 'intro_swell', vol?: number) => void;
  onBanner: (text: string, sec?: number) => void;
  onSpawnParticle: (x: number, y: number, z: number, vx: number, vy: number, vz: number, col: number, life: number, s0: number, s1: number, alpha?: number) => void;
  onBossDefeated: (x: number, z: number) => void;
  onWorldText: (x: number, y: number, z: number, text: string, cssColor: string) => void;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * Math.min(1, t);
}

/**
 * M3 — THE FACELESS WARDEN REAL-3D BOSS + VOLUMETRIC 3D SINUSOIDAL WAVY-RAY BEAM + SHADOW CLONES!
 * Explicitly implements the user-requested undulating WAVY RAY long-distance attack (NOT a straight ray!):
 * - Dynamic multi-strand 3D sinusoidal waving ribbon & helical wave tubes erupting straight from StaffCrystal_Bone!
 * - Wavy ground telegraph warning ribbon before firing!
 * - 3 Translucent Violet-Shadow Phantom Warden Clones!
 */
export class FacelessWardenBoss3D {
  public root = new THREE.Group();
  public x = 0;
  public z = 13.4;
  public yaw = Math.PI;
  public hp = 14000;
  public readonly maxHp = 14000;
  public state: WardenState = 'dormant';
  public awakened = false;
  public clones: ShadowCloneEntity[] = [];

  private mixer!: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private activeClip = '';
  private springs = new SpringBoneController();
  private crystalAnchor!: THREE.Object3D;
  private crystalLight!: THREE.PointLight;
  private crystalHalo!: THREE.Sprite;

  // 3D WAVY-RAY STAFF BEAM MESHES (3 undulating sinusoidal waves + wavy telegraph!)
  private wavyBeamGroup = new THREE.Group();
  private beamCoreGeo!: THREE.BufferGeometry;
  private beamOuterGeo!: THREE.BufferGeometry;
  private beamHelixGeo!: THREE.BufferGeometry;
  private telegraphGeo!: THREE.BufferGeometry;
  private telegraphMesh!: THREE.Mesh;
  private beamDirX = 0;
  private beamDirZ = -1;
  private beamLength = 13.5;
  private beamDidHitPlayer = false;
  private beamSegments = 64;

  private stateTimer = 0;
  private beamCd = 2.6;
  private summonCd = 11.0;
  private summonUses = 0;
  private stepAccum = 0;
  private hurtFlash = 0;
  private dissolveAge = 0;
  private nextCloneId = 1;
  private tmpCrystalPos = new THREE.Vector3();

  constructor(
    private scene: THREE.Scene,
    private worldGroup: THREE.Group,
    private bank: OfflineAssetBank3D,
    private world: GraveyardWorldData,
    private cb: BossCallbacks
  ) {
    this.spawnWarden();
    this.buildWavyRayMeshes();
  }

  private spawnWarden(): void {
    // Pick clear monumental Boss Sanctuary spot in Southern/South-East clearing away from river!
    let bx = 0.0;
    let bz = this.world.halfH - 4.2;
    for (let dx = 0; dx <= 12; dx += 2) {
      for (const sgn of [1, -1]) {
        const tx = dx * sgn;
        if (this.world.riverSignedDist(tx, bz) > 1.5 && !this.world.colliders.some((c) => Math.hypot(tx - c.x, bz - c.z) < c.radius + 1.4)) {
          bx = tx;
          break;
        }
      }
    }
    this.x = bx;
    this.z = bz;

    const { scene, animations } = this.bank.cloneRiggedCharacter('boss_warden');
    // Subtle dark crimson-violet silhouette edge rim matching warden_concept_sheet!
    this.bank.applySubtleRimHighlight(scene, 0xc43898, 0.24, { rimPower: 3.4 });

    this.root.add(scene);
    this.root.position.set(this.x, this.world.getHeightAt(this.x, this.z), this.z);
    this.root.rotation.y = this.yaw;
    this.worldGroup.add(this.root);

    this.crystalAnchor = scene.getObjectByName('StaffCrystal_Bone') ?? this.root;
    this.crystalLight = new THREE.PointLight(0xff2c88, 4.2, 10.5, 1.45);
    this.crystalAnchor.add(this.crystalLight);

    this.crystalHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.bank.glowHalo,
        color: 0xff3898,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.crystalHalo.scale.set(1.15, 1.45, 1);
    this.crystalAnchor.add(this.crystalHalo);

    this.mixer = new THREE.AnimationMixer(scene);
    for (const clip of animations) this.actions.set(clip.name, this.mixer.clipAction(clip));
    this.playClip('HoverIdle', 0);

    this.springs.attachByPrefix(scene, ['Robe_'], { stiffness: 26, damping: 6.0, windFactor: 0.12, velFactor: 0.05 });
  }

  private buildRibbonGeometry(segs: number): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array((segs + 1) * 2 * 3);
    const uvs = new Float32Array((segs + 1) * 2 * 2);
    const indices: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      uvs[i * 4 + 0] = u;
      uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = u;
      uvs[i * 4 + 3] = 1;
      if (i < segs) {
        const a = i * 2;
        const b = (i + 1) * 2;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  private buildWavyRayMeshes(): void {
    const segs = this.beamSegments;

    // 1. Wavy Crimson Ground Warning Telegraph Ribbon!
    this.telegraphGeo = this.buildRibbonGeometry(segs);
    this.telegraphMesh = new THREE.Mesh(
      this.telegraphGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff2876,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.telegraphMesh.visible = false;
    this.telegraphMesh.frustumCulled = false;
    this.telegraphMesh.renderOrder = 4;
    this.scene.add(this.telegraphMesh);

    // 2. Active 3-Layer Real 3D Volumetric Sinusoidal WAVY-RAY BEAM!
    this.beamCoreGeo = this.buildRibbonGeometry(segs);
    const coreMesh = new THREE.Mesh(
      this.beamCoreGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffe6f8,
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );

    this.beamOuterGeo = this.buildRibbonGeometry(segs);
    const outerMesh = new THREE.Mesh(
      this.beamOuterGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff1e7a,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );

    this.beamHelixGeo = this.buildRibbonGeometry(segs);
    const helixMesh = new THREE.Mesh(
      this.beamHelixGeo,
      new THREE.MeshBasicMaterial({
        color: 0xa434ff,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );

    for (const m of [coreMesh, outerMesh, helixMesh]) {
      m.frustumCulled = false;
      m.renderOrder = 6;
    }
    this.wavyBeamGroup.add(outerMesh, helixMesh, coreMesh);
    this.wavyBeamGroup.visible = false;
    this.scene.add(this.wavyBeamGroup);
  }

  /** Updates dynamic sinusoidal wavy vertex positions for the 3D WAVY-RAY BEAM! */
  private updateWavyRibbon(
    geo: THREE.BufferGeometry,
    origin: THREE.Vector3,
    dirX: number,
    dirZ: number,
    length: number,
    halfWidth: number,
    waveAmp: number,
    waveFreq: number,
    phase: number,
    verticalTilt: number,
    targetYOffset = 0
  ): void {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const perpX = -dirZ;
    const perpZ = dirX;
    const segs = this.beamSegments;

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const dist = t * length;
      // Smooth wave envelope: locked to crystal at t=0, full dramatic sinusoidal slither along beam!
      const env = Math.sin(Math.min(1, t * 4.5) * Math.PI * 0.5) * (1 - t * 0.12);
      const lateralWave = Math.sin(t * waveFreq - phase) * waveAmp * env;
      const verticalWave = Math.cos(t * waveFreq * 0.85 - phase * 1.15) * (waveAmp * 0.35) * env;

      const cx = origin.x + dirX * dist + perpX * lateralWave;
      const cz = origin.z + dirZ * dist + perpZ * lateralWave;
      const cy = origin.y * (1 - t * verticalTilt) + (1.25 + targetYOffset) * (t * verticalTilt) + verticalWave;

      const w = halfWidth * (0.55 + 0.65 * Math.sin(t * Math.PI * 0.85 + 0.25));
      pos.setXYZ(i * 2, cx - perpX * w, cy + (verticalTilt === 0 ? 0 : w * 0.22), cz - perpZ * w);
      pos.setXYZ(i * 2 + 1, cx + perpX * w, cy - (verticalTilt === 0 ? 0 : w * 0.22), cz + perpZ * w);
    }
    pos.needsUpdate = true;
  }

  private playClip(name: string, fadeSec = 0.16, loopOnce = false): void {
    if (this.activeClip === name && !loopOnce) return;
    const next = this.actions.get(name);
    if (!next) return;
    const prev = this.actions.get(this.activeClip);
    next.reset();
    next.setLoop(loopOnce ? THREE.LoopOnce : THREE.LoopRepeat, loopOnce ? 1 : Infinity);
    next.clampWhenFinished = loopOnce;
    next.play();
    if (prev && prev !== next && fadeSec > 0) prev.crossFadeTo(next, fadeSec, false);
    this.activeClip = name;
  }

  public wakeUp(): void {
    if (this.awakened || this.state === 'dead' || this.state === 'dissolve') return;
    this.awakened = true;
    this.state = 'awakening';
    this.stateTimer = 0.9;
    this.playClip('SummonClones', 0.12, true);
    this.cb.onSfx('intro_swell', 0.92);
    this.cb.onShake(0.55);
    this.cb.onBanner('THE FACELESS WARDEN AWAKENS!', 3.6);
  }

  public takeDamage(dmg: number): boolean {
    if (this.state === 'dead' || this.state === 'dissolve') return false;
    if (!this.awakened) this.wakeUp();
    this.hp = Math.max(0, this.hp - dmg);
    this.hurtFlash = 0.22;
    this.cb.onWorldText(this.x, this.world.getHeightAt(this.x, this.z) + 3.25, this.z, `-${dmg}`, '#ff8ce0');

    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      this.cb.onSpawnParticle(this.x, 1.8, this.z, Math.cos(a) * 3.8, 1.5 + Math.random() * 2.0, Math.sin(a) * 3.8, i % 2 === 0 ? 0x26f08a : 0xff3094, 0.42, 0.34, 0.04);
    }

    if (this.hp <= 0) {
      this.state = 'dissolve';
      this.dissolveAge = 0;
      this.telegraphMesh.visible = false;
      this.wavyBeamGroup.visible = false;
      this.clearClones();
      this.cb.onSfx('death_smoke', 1.0);
      this.cb.onShake(0.85);
      this.cb.onBanner('FACELESS WARDEN VANQUISHED! +250 GOLD!', 4.0);
      this.cb.onBossDefeated(this.x, this.z);
    }
    return true;
  }

  public damageClone(clone: ShadowCloneEntity, dmg: number): void {
    if (!clone.alive) return;
    clone.hp -= dmg;
    if (clone.hp <= 0) {
      clone.alive = false;
      clone.root.visible = false;
      this.scene.remove(clone.root);
      this.cb.onWorldText(clone.x, 2.2, clone.z, 'CLONE SHATTERED', '#c87cff');
      for (let i = 0; i < 12; i++) {
        const a = Math.random() * Math.PI * 2;
        this.cb.onSpawnParticle(clone.x, 1.4, clone.z, Math.cos(a) * 3.2, 1.6, Math.sin(a) * 3.2, 0xb84aff, 0.42, 0.30, 0.03);
      }
    }
  }

  private summonShadowClones(): void {
    this.summonUses++;
    this.cb.onSfx('warden_summon', 0.95);
    this.cb.onBanner('WARDEN SUMMONS SHADOW CLONES!', 2.2);

    for (let i = 0; i < 3; i++) {
      const ang = this.yaw + (i - 1) * 1.15;
      const cx = this.x + Math.sin(ang) * 2.8;
      const cz = this.z + Math.cos(ang) * 2.8;
      const resolved = resolveWorldCollisions(cx, cz, 0.65, this.world);

      const { scene, animations } = this.bank.cloneRiggedCharacter('boss_warden');
      // Translucent phantom violet-black shadow clone material!
      scene.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const m = obj as THREE.Mesh;
        m.castShadow = false;
        m.material = new THREE.MeshStandardMaterial({
          color: 0x160824,
          emissive: 0x9b2eff,
          emissiveIntensity: 0.72,
          roughness: 0.85,
          transparent: true,
          opacity: 0.48,
          side: THREE.DoubleSide,
        });
      });

      const root = new THREE.Group();
      root.scale.setScalar(0.84);
      root.position.set(resolved.x, this.world.getHeightAt(resolved.x, resolved.z), resolved.z);
      root.add(scene);
      this.scene.add(root);

      const mixer = new THREE.AnimationMixer(scene);
      const chaseClip = animations.find((a) => a.name === 'FloatChase') ?? animations[0];
      if (chaseClip) mixer.clipAction(chaseClip).play();

      this.clones.push({
        id: this.nextCloneId++,
        root,
        mixer,
        x: resolved.x,
        z: resolved.z,
        yaw: ang,
        hp: 800,
        age: 0,
        maxLife: 9.5,
        attackCd: 0.4,
        alive: true,
      });

      for (let k = 0; k < 10; k++) {
        const pa = Math.random() * Math.PI * 2;
        this.cb.onSpawnParticle(resolved.x, 1.5, resolved.z, Math.cos(pa) * 2.5, 1.8, Math.sin(pa) * 2.5, 0xb84aff, 0.55, 0.35, 0.04);
      }
    }
  }

  public clearClones(): void {
    for (const c of this.clones) this.scene.remove(c.root);
    this.clones = [];
  }

  public dispose(): void {
    this.clearClones();
    this.scene.remove(this.telegraphMesh);
    this.scene.remove(this.wavyBeamGroup);
  }

  public triggerDemoWavyBeam(targetX: number, targetZ: number): void {
    this.awakened = true;
    const dx = targetX - this.x;
    const dz = targetZ - this.z;
    const len = Math.hypot(dx, dz) || 1;
    this.beamDirX = dx / len;
    this.beamDirZ = dz / len;
    this.yaw = Math.atan2(this.beamDirX, this.beamDirZ);
    this.root.rotation.y = this.yaw;
    this.state = 'beam_fire';
    this.stateTimer = 0.9;
    this.beamDidHitPlayer = true; // non-lethal showcase flag when triggered via QA demo
    this.telegraphMesh.visible = false;
    this.wavyBeamGroup.visible = true;
    this.playClip('ChargeBeam', 0.05, true);
    if (this.clones.length === 0) this.summonShadowClones();
  }

  public update(dt: number, time: number, playerX: number, playerZ: number, playerDead: boolean): void {
    if (this.state === 'dead') return;

    if (this.state === 'dissolve') {
      this.dissolveAge += dt;
      const t = Math.min(1, this.dissolveAge / 2.0);
      this.root.scale.set(1 - t * 0.65, 1 + t * 0.45, 1 - t * 0.65);
      this.root.position.y = this.world.getHeightAt(this.x, this.z) + t * 1.4;
      this.root.rotation.y += dt * 4.5;
      this.crystalLight.intensity = Math.max(0, 6.0 * (1 - t));
      if (Math.random() < 0.75) {
        this.cb.onSpawnParticle(this.x + (Math.random() - 0.5) * 1.2, 1.5 + Math.random() * 1.5, this.z + (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 2.2, 2.8, (Math.random() - 0.5) * 2.2, 0xff3494, 0.65, 0.44, 0.05);
      }
      if (t >= 1) {
        this.state = 'dead';
        this.root.visible = false;
      }
      return;
    }

    const dxP = playerX - this.x;
    const dzP = playerZ - this.z;
    const distP = Math.hypot(dxP, dzP);
    const angToP = Math.atan2(dxP, dzP);

    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    if (this.beamCd > 0) this.beamCd -= dt;
    if (this.summonCd > 0) this.summonCd -= dt;

    this.crystalAnchor.getWorldPosition(this.tmpCrystalPos);

    if (this.state === 'dormant') {
      this.yaw = lerpAngle(this.yaw, angToP, dt * 1.2);
      if (!playerDead && distP < 10.5) {
        this.wakeUp();
      }
    } else if (this.state === 'awakening') {
      this.yaw = lerpAngle(this.yaw, angToP, dt * 6);
      this.stateTimer -= dt;
      this.crystalLight.intensity = 7.5 + Math.sin(time * 22) * 2.0;
      if (this.stateTimer <= 0) this.state = 'chase';
    } else if (this.state === 'chase') {
      this.telegraphMesh.visible = false;
      this.wavyBeamGroup.visible = false;
      this.yaw = lerpAngle(this.yaw, angToP, dt * 5.2);

      if (!playerDead) {
        // Trigger Shadow Clone Summon (up to 3x per match when player engaged!)
        if (this.summonUses < 3 && this.summonCd <= 0 && distP < 15.0) {
          this.state = 'summon';
          this.stateTimer = 0.85;
          this.summonCd = 16.5;
          this.playClip('SummonClones', 0.12, true);
        } else if (this.beamCd <= 0 && distP < 13.0) {
          // Begin 3D WAVY-RAY STAFF BEAM TELEGRAPH!
          this.state = 'beam_telegraph';
          this.stateTimer = 0.52;
          const len = distP || 1;
          this.beamDirX = dxP / len;
          this.beamDirZ = dzP / len;
          this.beamDidHitPlayer = false;
          this.telegraphMesh.visible = true;
          this.playClip('ChargeBeam', 0.10, true);
          this.cb.onSfx('warden_charge', 0.92);
        } else {
          // Imposing floating pursuit toward Reaper!
          if (distP > 4.2) {
            const spd = 3.15;
            const res = resolveWorldCollisions(this.x + (dxP / (distP || 1)) * spd * dt, this.z + (dzP / (distP || 1)) * spd * dt, 0.82, this.world);
            this.x = res.x;
            this.z = res.z;
          }
          this.playClip('FloatChase', 0.2);

          // Heavy boss presence ground-step pulse!
          this.stepAccum += dt;
          if (this.stepAccum >= 0.85 && distP < 13.5) {
            this.stepAccum = 0;
            this.cb.onSfx('warden_step', Math.max(0.15, (1 - distP / 14) * 0.6));
            this.cb.onShake(Math.max(0.06, (1 - distP / 14) * 0.24));
          }
        }
      }
      this.crystalLight.intensity = 4.2 + Math.sin(time * 5.5) * 0.7;
    } else if (this.state === 'beam_telegraph') {
      this.stateTimer -= dt;
      // Gently track aim during first half of telegraph, lock on second half so player can dodge!
      if (this.stateTimer > 0.22) {
        const len = distP || 1;
        this.beamDirX = dxP / len;
        this.beamDirZ = dzP / len;
        this.yaw = lerpAngle(this.yaw, Math.atan2(this.beamDirX, this.beamDirZ), dt * 10);
      }

      // Update undulating wavy ground telegraph ribbon!
      const groundOrig = new THREE.Vector3(this.x, this.world.getHeightAt(this.x, this.z) + 0.16, this.z);
      this.updateWavyRibbon(this.telegraphGeo, groundOrig, this.beamDirX, this.beamDirZ, this.beamLength, 0.42, 0.52, 22.0, time * 16.0, 0);
      (this.telegraphMesh.material as THREE.MeshBasicMaterial).opacity = 0.45 + Math.sin(time * 32) * 0.25;
      this.crystalLight.intensity = 9.5 + Math.sin(time * 35) * 2.5;

      // Converging charge sparks into the staff crystal!
      if (Math.random() < 0.7) {
        const a = Math.random() * Math.PI * 2;
        this.cb.onSpawnParticle(
          this.tmpCrystalPos.x + Math.cos(a) * 0.9,
          this.tmpCrystalPos.y + (Math.random() - 0.5) * 0.8,
          this.tmpCrystalPos.z + Math.sin(a) * 0.9,
          -Math.cos(a) * 3.0,
          0,
          -Math.sin(a) * 3.0,
          0xff3898,
          0.26,
          0.24,
          0.04
        );
      }

      if (this.stateTimer <= 0) {
        this.state = 'beam_fire';
        this.stateTimer = 0.65;
        this.telegraphMesh.visible = false;
        this.wavyBeamGroup.visible = true;
        this.cb.onSfx('warden_blast', 1.0);
        this.cb.onShake(0.62);
      }
    } else if (this.state === 'beam_fire') {
      this.stateTimer -= dt;
      this.crystalLight.intensity = 12.5;

      // LIVE 3-LAYER 3D SINUSOIDAL WAVY-RAY BEAM erupting straight from StaffCrystal_Bone!
      this.updateWavyRibbon(this.beamCoreGeo, this.tmpCrystalPos, this.beamDirX, this.beamDirZ, this.beamLength, 0.14, 0.56, 24.0, time * 28.0, 0.55);
      this.updateWavyRibbon(this.beamOuterGeo, this.tmpCrystalPos, this.beamDirX, this.beamDirZ, this.beamLength, 0.34, 0.64, 24.0, time * 28.0 - 0.22, 0.55);
      this.updateWavyRibbon(this.beamHelixGeo, this.tmpCrystalPos, this.beamDirX, this.beamDirZ, this.beamLength, 0.22, 0.78, 28.0, -time * 24.0 + 1.5, 0.55, 0.15);

      // Crackling arcane sparks flying off the undulating waves!
      for (let s = 0; s < 2; s++) {
        const t = Math.random();
        const dist = t * this.beamLength;
        const perpX = -this.beamDirZ;
        const perpZ = this.beamDirX;
        const wave = Math.sin(t * 22.0 - time * 26.0) * 0.62;
        this.cb.onSpawnParticle(
          this.tmpCrystalPos.x + this.beamDirX * dist + perpX * wave,
          1.35 + (Math.random() - 0.5) * 0.5,
          this.tmpCrystalPos.z + this.beamDirZ * dist + perpZ * wave,
          (Math.random() - 0.5) * 2.4,
          1.4 + Math.random() * 1.4,
          (Math.random() - 0.5) * 2.4,
          s === 0 ? 0xff2888 : 0xbd4aff,
          0.32,
          0.26,
          0.03
        );
      }

      // Wavy corridor hit detection against Green Reaper!
      if (!this.beamDidHitPlayer && !playerDead) {
        const rx = playerX - this.x;
        const rz = playerZ - this.z;
        const along = rx * this.beamDirX + rz * this.beamDirZ;
        if (along > 0.6 && along < this.beamLength) {
          const perp = Math.abs(rx * -this.beamDirZ + rz * this.beamDirX);
          if (perp < 1.15) {
            this.beamDidHitPlayer = true;
            this.cb.onDamagePlayer(1450, this.x, this.z);
          }
        }
      }

      if (this.stateTimer <= 0) {
        this.wavyBeamGroup.visible = false;
        this.beamCd = 3.1;
        this.state = 'chase';
      }
    } else if (this.state === 'summon') {
      this.stateTimer -= dt;
      this.crystalLight.intensity = 8.5 + Math.sin(time * 18) * 2.0;
      if (this.stateTimer <= 0) {
        this.summonShadowClones();
        this.state = 'chase';
      }
    }

    // Update Boss transform, skeletal mixer & spring-bone tattered robe hem
    const bob = Math.sin(time * 2.1) * 0.16;
    this.root.position.set(this.x, this.world.getHeightAt(this.x, this.z) + bob, this.z);
    this.root.rotation.y = this.yaw;
    const sc = this.hurtFlash > 0 ? 1.0 + Math.sin(this.hurtFlash * 42) * 0.06 : 1.0;
    this.root.scale.setScalar(sc);
    this.mixer.update(dt);
    this.springs.update(dt, time, this.state === 'chase' ? 1.2 : 0.35, 0);

    // Update active Shadow Clones!
    for (let i = this.clones.length - 1; i >= 0; i--) {
      const c = this.clones[i];
      if (!c.alive) {
        this.clones.splice(i, 1);
        continue;
      }
      c.age += dt;
      if (c.age >= c.maxLife) {
        c.alive = false;
        this.scene.remove(c.root);
        this.clones.splice(i, 1);
        continue;
      }
      const cdx = playerX - c.x;
      const cdz = playerZ - c.z;
      const cd = Math.hypot(cdx, cdz) || 1;
      const cSpd = 4.9;
      const res = resolveWorldCollisions(c.x + (cdx / cd) * cSpd * dt, c.z + (cdz / cd) * cSpd * dt, 0.55, this.world);
      c.x = res.x;
      c.z = res.z;
      c.yaw = lerpAngle(c.yaw, Math.atan2(cdx, cdz), dt * 9);
      c.root.position.set(c.x, this.world.getHeightAt(c.x, c.z) + Math.sin(time * 4 + c.id) * 0.14, c.z);
      c.root.rotation.y = c.yaw;
      c.mixer.update(dt);

      if (c.attackCd > 0) c.attackCd -= dt;
      if (!playerDead && cd < 1.35 && c.attackCd <= 0) {
        c.attackCd = 1.05;
        this.cb.onDamagePlayer(480, c.x, c.z);
      }
    }
  }
}

/**
 * Glowing 3D North Crypt Escape Portal Vortex (activates once 10/10 Smoke Souls are harvested!).
 */
export class CryptEscapePortal3D {
  public group = new THREE.Group();
  public unlocked = false;
  public x = 0;
  public z = -10.5;
  private ringMesh!: THREE.Mesh;
  private vortexMesh!: THREE.Mesh;
  private portalLight!: THREE.PointLight;
  private timeUniform = { value: 0 };

  constructor(worldGroup: THREE.Group, x: number, y: number, z: number) {
    this.x = x;
    this.z = z;

    const ringGeo = new THREE.TorusGeometry(1.38, 0.10, 10, 36);
    ringGeo.rotateX(Math.PI / 2);
    this.ringMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshStandardMaterial({
        color: 0x26323e,
        emissive: 0x22ff92,
        emissiveIntensity: 0.0,
        roughness: 0.85,
        metalness: 0.2,
      })
    );
    this.ringMesh.position.y = 0.06;
    this.ringMesh.visible = false; // Appears dramatically when 10/10 Souls unlock the Escape Portal!

    const vortexGeo = new THREE.CircleGeometry(1.32, 32);
    vortexGeo.rotateX(-Math.PI / 2);
    const vortexMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.timeUniform },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0) discard;
          float a = atan(p.y, p.x);
          float swirl = sin(a * 5.0 + r * 10.0 - uTime * 5.5) * 0.5 + 0.5;
          float ring = smoothstep(0.98, 0.72, r) * smoothstep(0.12, 0.65, r);
          vec3 col = mix(vec3(0.10, 1.0, 0.56), vec3(0.92, 1.0, 0.62), swirl * (1.0 - r * 0.4));
          gl_FragColor = vec4(col * 1.4, (0.28 + swirl * 0.65) * smoothstep(1.0, 0.2, r) + ring * 0.25);
        }
      `,
    });
    this.vortexMesh = new THREE.Mesh(vortexGeo, vortexMat);
    this.vortexMesh.position.y = 0.12;
    this.vortexMesh.visible = false;

    this.portalLight = new THREE.PointLight(0x28ff96, 0, 10, 1.4);
    this.portalLight.position.y = 1.4;

    this.group.position.set(x, y, z);
    this.group.add(this.ringMesh, this.vortexMesh, this.portalLight);
    worldGroup.add(this.group);
  }

  public unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    this.ringMesh.visible = true;
    this.vortexMesh.visible = true;
    (this.ringMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 2.8;
  }

  public update(t: number): void {
    this.timeUniform.value = t;
    if (this.unlocked) {
      this.portalLight.intensity = 6.2 + Math.sin(t * 5.5) * 1.2;
      this.ringMesh.rotation.z = t * 0.6;
    }
  }
}
