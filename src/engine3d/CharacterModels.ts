import * as THREE from 'three';
import type { WitchVariant } from '../types/balance';
import { createLitCardMesh, createTexturedDissolveMaterial3D } from './Materials3D';
import type { TextureBank3D } from './TextureBank3D';

export type ReaperPose = 'idle' | 'run' | 'lunge' | 'back';
export type WardenPose = 'front' | 'side' | 'back';

export interface ReaperRig3D {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  flipGroup: THREE.Group;
  cardMesh: THREE.Mesh;
  deathScytheMesh: THREE.Mesh;
  eyeLight: THREE.PointLight;
  groundAura: THREE.Mesh;
  hideRing: THREE.Mesh;
  risingSoul: THREE.Group;
  setPose: (pose: ReaperPose) => void;
  setFacingFlip: (flipSign: number, dt: number) => void;
  setHideShimmer: (hidden: boolean, time: number) => void;
  setHitFlash: (amount: number) => void;
  enterDissolve: () => void;
  updateDissolve: (progress: number, time: number) => void;
  resetMaterials: () => void;
}

export interface WitchRig3D {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  flipGroup: THREE.Group;
  cardMesh: THREE.Mesh;
  castHalo: THREE.Sprite;
  alertSprite: THREE.Sprite;
  hpBarBg: THREE.Mesh;
  hpBarFill: THREE.Mesh;
  setFacingFlip: (flipSign: number, dt: number) => void;
  setHitFlash: (amount: number) => void;
  enterDissolve: () => void;
  updateDissolve: (progress: number, time: number) => void;
}

export interface WardenRig3D {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  flipGroup: THREE.Group;
  cardMesh: THREE.Mesh;
  orbHalo: THREE.Sprite;
  orbLight: THREE.PointLight;
  setPose: (pose: WardenPose) => void;
  setFacingFlip: (flipSign: number, dt: number) => void;
  setHitFlash: (amount: number) => void;
  enterDissolve: () => void;
  updateDissolve: (progress: number, time: number) => void;
}

export interface ShadowCloneRig3D {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  flipGroup: THREE.Group;
  material: THREE.MeshStandardMaterial;
  setFacingFlip: (flipSign: number, dt: number) => void;
}

export interface SmokeSoulRig3D {
  root: THREE.Group;
  ghostGroup: THREE.Group;
  haloSprite: THREE.Sprite;
}

export interface CoffinChestRig3D {
  root: THREE.Group;
  closedMesh: THREE.Mesh;
  openMesh: THREE.Mesh;
  progressRing: THREE.Mesh;
  glowLight: THREE.PointLight;
  setOpened: (opened: boolean) => void;
}

const WITCH_VARIANT_HEX: Record<WitchVariant, { hex: number; css: string; texKey: string }> = {
  violet: { hex: 0xb84dff, css: '#c77dff', texKey: 'witch_violet' },
  yellow: { hex: 0xd9ff3b, css: '#e6ff66', texKey: 'witch_yellow' },
  teal: { hex: 0x2ce6d6, css: '#4ff2e4', texKey: 'witch_teal' },
};

function makeAlertTexture(symbol: '!' | '?', colorHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 96, 96);
  ctx.beginPath();
  ctx.arc(48, 48, 36, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(5,10,14,0.92)';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = colorHex;
  ctx.stroke();
  ctx.font = 'bold 54px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colorHex;
  ctx.fillText(symbol, 48, 52);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGroundedShadow(bank: TextureBank3D, w: number, d: number, opacity = 0.78): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(w, d);
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      map: bank.contactShadow,
      transparent: true,
      opacity,
      depthWrite: false,
    })
  );
  m.position.y = 0.03;
  return m;
}

/**
 * Builds the AAA HD-2.5D GREEN REAPER hero rig!
 * Uses our 4 studio 3D-rendered poses (idle, run, lunge, back) + selective HDR emissive masks
 * (blazing toxic emerald eyes & curved scythe) + exact silhouette directional shadow casting
 * + smooth Brawl-Stars squash/stretch/flip animation + feet-upward spectral smoke dissolve!
 */
export function buildGreenReaper3D(bank: TextureBank3D): ReaperRig3D {
  const root = new THREE.Group();
  root.add(createGroundedShadow(bank, 2.05, 1.45, 0.82));

  // Subtle ambient toxic emerald floor rim so hero readability is ALWAYS crystal clear!
  const groundAuraGeo = new THREE.PlaneGeometry(2.5, 2.1);
  groundAuraGeo.rotateX(-Math.PI / 2);
  const groundAura = new THREE.Mesh(
    groundAuraGeo,
    new THREE.MeshBasicMaterial({
      map: bank.glowHalo,
      color: 0x39ff88,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  groundAura.position.y = 0.038;
  root.add(groundAura);

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const flipGroup = new THREE.Group();
  bodyGroup.add(flipGroup);

  const poseHeights: Record<ReaperPose, number> = {
    idle: 2.65,
    run: 2.62,
    lunge: 2.68,
    back: 2.65,
  };

  const poseTextures: Record<ReaperPose, { map: THREE.Texture; emissive: THREE.Texture; aspect: number }> = {
    idle: { map: bank.get('reaper_idle'), emissive: bank.get('reaper_idle_e'), aspect: bank.aspect('reaper_idle') },
    run: { map: bank.get('reaper_run'), emissive: bank.get('reaper_run_e'), aspect: bank.aspect('reaper_run') },
    lunge: { map: bank.get('reaper_lunge'), emissive: bank.get('reaper_lunge_e'), aspect: bank.aspect('reaper_lunge') },
    back: { map: bank.get('reaper_back'), emissive: bank.get('reaper_back_e'), aspect: bank.aspect('reaper_back') },
  };

  // Normalized unit height plane scaled dynamically per pose aspect ratio!
  const cardGeo = new THREE.PlaneGeometry(1, 1);
  cardGeo.translate(0, 0.5, 0);

  const cardMat = new THREE.MeshStandardMaterial({
    map: poseTextures.idle.map,
    color: 0xffffff,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: poseTextures.idle.emissive,
    emissiveIntensity: 1.95,
    transparent: true,
    alphaTest: 0.05,
    side: THREE.DoubleSide,
    roughness: 0.56,
    metalness: 0.1,
  });

  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: poseTextures.idle.map,
    alphaTest: 0.42,
  });

  const cardMesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material> = new THREE.Mesh(cardGeo, cardMat);
  cardMesh.rotation.x = -0.36;
  cardMesh.castShadow = true;
  cardMesh.customDepthMaterial = depthMat;
  cardMesh.scale.set(poseHeights.idle * poseTextures.idle.aspect, poseHeights.idle, 1);
  flipGroup.add(cardMesh);

  // Standalone floating curved gothic scythe used during Death Dissolve (fades LAST!)
  const scytheCard = createLitCardMesh({
    map: bank.get('reaper_scythe'),
    emissiveMap: bank.get('reaper_scythe_e'),
    emissiveIntensity: 2.4,
    height: 2.3,
    tiltBackRad: 0.34,
    castShadow: false,
  });
  const deathScytheMesh = scytheCard.mesh;
  deathScytheMesh.position.set(0.35, 0.3, 0.18);
  deathScytheMesh.visible = false;
  bodyGroup.add(deathScytheMesh);

  // Real dynamic emerald-moonlight hero light positioned slightly forward so Reaper's skull, ribcage & chains ALWAYS shine crisply!
  const eyeLight = new THREE.PointLight(0x5effa8, 4.2, 8.8, 1.4);
  eyeLight.position.set(0, 1.95, 1.35);
  root.add(eyeLight);

  // Bush stealth floor ring
  const hideRing = new THREE.Mesh(
    new THREE.RingGeometry(0.62, 0.82, 28),
    new THREE.MeshBasicMaterial({
      color: 0x39ff88,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  hideRing.rotation.x = -Math.PI / 2;
  hideRing.position.y = 0.06;
  root.add(hideRing);

  // Rising Smoke Soul wisp for REF-3 Death Dissolve finale
  const risingSoulRig = buildSmokeSoul3D(bank);
  risingSoulRig.root.scale.setScalar(0.85);
  risingSoulRig.root.visible = false;
  root.add(risingSoulRig.root);

  const dissolveMaterial = createTexturedDissolveMaterial3D(poseTextures.idle.map, 0x39ff88);

  let currentPose: ReaperPose = 'idle';
  let currentFlip = 1;
  let isDissolving = false;

  const setPose = (pose: ReaperPose) => {
    if (pose === currentPose || isDissolving) return;
    currentPose = pose;
    const p = poseTextures[pose];
    const h = poseHeights[pose];
    cardMat.map = p.map;
    cardMat.emissiveMap = p.emissive;
    depthMat.map = p.map;
    cardMat.needsUpdate = true;
    cardMesh.scale.set(h * p.aspect, h, 1);
  };

  const setFacingFlip = (flipSign: number, dt: number) => {
    const target = flipSign < 0 ? -1 : 1;
    // Fast, crisp 3D swing flip without collapsing to zero width visually
    currentFlip += (target - currentFlip) * Math.min(1, dt * 22);
    const visualX = Math.abs(currentFlip) < 0.18 ? (target > 0 ? 0.18 : -0.18) : currentFlip;
    flipGroup.scale.x = visualX;
  };

  return {
    root,
    bodyGroup,
    flipGroup,
    cardMesh,
    deathScytheMesh,
    eyeLight,
    groundAura,
    hideRing,
    risingSoul: risingSoulRig.root,
    setPose,
    setFacingFlip,
    setHideShimmer(hidden: boolean, time: number) {
      if (isDissolving) return;
      cardMat.opacity = hidden ? 0.52 + Math.sin(time * 7) * 0.08 : 1.0;
      cardMat.color.setHex(hidden ? 0x92ffbe : 0xffffff);
      (hideRing.material as THREE.MeshBasicMaterial).opacity = hidden ? 0.65 + Math.sin(time * 6) * 0.2 : 0;
    },
    setHitFlash(amount: number) {
      if (isDissolving) return;
      if (amount > 0.05) {
        cardMat.emissive.setHex(0xffffff);
        cardMat.emissiveMap = null;
        cardMat.emissiveIntensity = amount * 1.35;
      } else {
        cardMat.emissive.setHex(0xffffff);
        cardMat.emissiveMap = poseTextures[currentPose].emissive;
        cardMat.emissiveIntensity = 2.15;
      }
    },
    enterDissolve() {
      isDissolving = true;
      dissolveMaterial.uniforms.uMap.value = poseTextures[currentPose].map;
      dissolveMaterial.uniforms.uProgress.value = 0;
      cardMesh.material = dissolveMaterial;
      cardMesh.castShadow = false;
      deathScytheMesh.visible = true;
      (deathScytheMesh.material as THREE.MeshStandardMaterial).opacity = 1;
    },
    updateDissolve(progress: number, time: number) {
      dissolveMaterial.uniforms.uProgress.value = progress;
      dissolveMaterial.uniforms.uTime.value = time;
      const scFade = progress < 0.55 ? 1 : Math.max(0, 1 - (progress - 0.55) / 0.45);
      (deathScytheMesh.material as THREE.MeshStandardMaterial).opacity = scFade;
      deathScytheMesh.position.y = 0.35 + progress * 0.85;
      deathScytheMesh.rotation.z = -0.18 + progress * 0.42;
      (groundAura.material as THREE.MeshBasicMaterial).opacity = 0.24 * (1 - progress);
    },
    resetMaterials() {
      isDissolving = false;
      cardMesh.material = cardMat;
      cardMesh.castShadow = true;
      cardMat.opacity = 1;
      cardMat.color.setHex(0xffffff);
      deathScytheMesh.visible = false;
      risingSoulRig.root.visible = false;
      (groundAura.material as THREE.MeshBasicMaterial).opacity = 0.24;
    },
  };
}

/**
 * Builds an AAA HD-2.5D Shadow Witch rig (3 distinct dark obsidian volumetric variants)
 * with glowing white eyes & crackling variant-colored arcane magic blooming via HDR emissive masks!
 */
export function buildWitch3D(variant: WitchVariant, bank: TextureBank3D): WitchRig3D {
  const meta = WITCH_VARIANT_HEX[variant];
  const root = new THREE.Group();
  root.add(createGroundedShadow(bank, 1.7, 1.15, 0.72));

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const flipGroup = new THREE.Group();
  bodyGroup.add(flipGroup);

  const diffTex = bank.get(meta.texKey);
  const emTex = bank.get(`${meta.texKey}_e`);

  const { mesh: rawCardMesh, material: cardMat } = createLitCardMesh({
    map: diffTex,
    emissiveMap: emTex,
    emissiveIntensity: 2.35,
    height: 2.62,
    tiltBackRad: 0.36,
    castShadow: true,
  });
  const cardMesh: THREE.Mesh = rawCardMesh;
  // Slight hover lift above ground shadow
  cardMesh.position.y = 0.14;
  flipGroup.add(cardMesh);

  // Additive arcane halo pulsing around her raised casting hand
  const castHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: bank.glowHalo,
      color: meta.hex,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  castHalo.position.set(0.56, 1.72, 0.22);
  castHalo.scale.set(1.15, 1.15, 1);
  flipGroup.add(castHalo);

  const alertSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: makeAlertTexture('!', meta.css), transparent: true, depthTest: false })
  );
  alertSprite.position.set(0, 3.15, 0);
  alertSprite.scale.set(0.68, 0.68, 1);
  alertSprite.visible = false;
  root.add(alertSprite);

  const hpBarBg = new THREE.Mesh(
    new THREE.PlaneGeometry(1.12, 0.13),
    new THREE.MeshBasicMaterial({ color: 0x050b10, transparent: true, opacity: 0.88, side: THREE.DoubleSide })
  );
  hpBarBg.position.set(0, 2.82, 0);
  hpBarBg.visible = false;
  const hpBarFill = new THREE.Mesh(
    new THREE.PlaneGeometry(1.06, 0.085),
    new THREE.MeshBasicMaterial({ color: meta.hex, side: THREE.DoubleSide })
  );
  hpBarFill.position.set(0, 2.82, 0.012);
  hpBarFill.visible = false;
  root.add(hpBarBg, hpBarFill);

  const dissolveMaterial = createTexturedDissolveMaterial3D(diffTex, meta.hex);
  let currentFlip = 1;
  let isDissolving = false;

  return {
    root,
    bodyGroup,
    flipGroup,
    cardMesh,
    castHalo,
    alertSprite,
    hpBarBg,
    hpBarFill,
    setFacingFlip(flipSign: number, dt: number) {
      const target = flipSign < 0 ? -1 : 1;
      currentFlip += (target - currentFlip) * Math.min(1, dt * 16);
      const vx = Math.abs(currentFlip) < 0.2 ? (target > 0 ? 0.2 : -0.2) : currentFlip;
      flipGroup.scale.x = vx;
    },
    setHitFlash(amount: number) {
      if (isDissolving) return;
      if (amount > 0.05) {
        cardMat.emissive.setHex(0xffffff);
        cardMat.emissiveMap = null;
        cardMat.emissiveIntensity = amount * 1.45;
      } else {
        cardMat.emissive.setHex(0xffffff);
        cardMat.emissiveMap = emTex;
        cardMat.emissiveIntensity = 2.35;
      }
    },
    enterDissolve() {
      isDissolving = true;
      dissolveMaterial.uniforms.uProgress.value = 0;
      cardMesh.material = dissolveMaterial;
      cardMesh.castShadow = false;
      castHalo.visible = false;
      alertSprite.visible = false;
      hpBarBg.visible = false;
      hpBarFill.visible = false;
    },
    updateDissolve(progress: number, time: number) {
      dissolveMaterial.uniforms.uProgress.value = progress;
      dissolveMaterial.uniforms.uTime.value = time;
    },
  };
}

/**
 * Builds the towering 1.85x-scale AAA HD-2.5D FACELESS WARDEN Boss rig!
 * Armored gothic pauldrons, curling floor smoke, STRICTLY EMPTY BLACK VOID HOOD,
 * gnarled staff with blazing HDR crimson-violet crystal + real dynamic crimson PointLight!
 */
export function buildFacelessWarden3D(bank: TextureBank3D): WardenRig3D {
  const root = new THREE.Group();
  root.add(createGroundedShadow(bank, 3.6, 2.5, 0.88));

  // Dread crimson-violet boss aura ring under his feet
  const bossAuraGeo = new THREE.PlaneGeometry(4.4, 3.4);
  bossAuraGeo.rotateX(-Math.PI / 2);
  const bossAura = new THREE.Mesh(
    bossAuraGeo,
    new THREE.MeshBasicMaterial({
      map: bank.glowHalo,
      color: 0xd9266d,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  bossAura.position.y = 0.036;
  root.add(bossAura);

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const flipGroup = new THREE.Group();
  bodyGroup.add(flipGroup);

  const poses: Record<WardenPose, { map: THREE.Texture; emissive: THREE.Texture; aspect: number; h: number }> = {
    front: { map: bank.get('warden_front'), emissive: bank.get('warden_front_e'), aspect: bank.aspect('warden_front'), h: 4.35 },
    side: { map: bank.get('warden_side'), emissive: bank.get('warden_side_e'), aspect: bank.aspect('warden_side'), h: 4.35 },
    back: { map: bank.get('warden_back'), emissive: bank.get('warden_back_e'), aspect: bank.aspect('warden_back'), h: 4.35 },
  };

  const cardGeo = new THREE.PlaneGeometry(1, 1);
  cardGeo.translate(0, 0.5, 0);

  const cardMat = new THREE.MeshStandardMaterial({
    map: poses.front.map,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: poses.front.emissive,
    emissiveIntensity: 2.5,
    transparent: true,
    alphaTest: 0.05,
    side: THREE.DoubleSide,
    roughness: 0.68,
    metalness: 0.18,
  });

  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: poses.front.map,
    alphaTest: 0.42,
  });

  const cardMesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material> = new THREE.Mesh(cardGeo, cardMat);
  cardMesh.rotation.x = -0.36;
  cardMesh.castShadow = true;
  cardMesh.customDepthMaterial = depthMat;
  cardMesh.scale.set(poses.front.h * poses.front.aspect, poses.front.h, 1);
  flipGroup.add(cardMesh);

  // Pulsing crimson-violet crystal halo over the staff finial
  const orbHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: bank.glowHalo,
      color: 0xff3b7d,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  orbHalo.position.set(-1.15, 3.25, 0.35);
  orbHalo.scale.set(2.1, 2.1, 1);
  flipGroup.add(orbHalo);

  // Real dynamic crimson-violet boss PointLight!
  const orbLight = new THREE.PointLight(0xff3377, 5.2, 12.5, 1.45);
  orbLight.position.set(0, 3.1, 0.75);
  root.add(orbLight);

  const dissolveMaterial = createTexturedDissolveMaterial3D(poses.front.map, 0xff3b6b);
  let currentPose: WardenPose = 'front';
  let currentFlip = 1;
  let isDissolving = false;

  const setPose = (pose: WardenPose) => {
    if (pose === currentPose || isDissolving) return;
    currentPose = pose;
    const p = poses[pose];
    cardMat.map = p.map;
    cardMat.emissiveMap = p.emissive;
    depthMat.map = p.map;
    cardMat.needsUpdate = true;
    cardMesh.scale.set(p.h * p.aspect, p.h, 1);

    // Keep crystal halo aligned cleanly to the staff tip in each view!
    if (pose === 'front') orbHalo.position.set(-1.18, 3.3, 0.35);
    else if (pose === 'side') orbHalo.position.set(1.22, 3.05, 0.35);
    else orbHalo.position.set(1.12, 3.25, 0.35);
  };

  return {
    root,
    bodyGroup,
    flipGroup,
    cardMesh,
    orbHalo,
    orbLight,
    setPose,
    setFacingFlip(flipSign: number, dt: number) {
      const target = flipSign < 0 ? -1 : 1;
      currentFlip += (target - currentFlip) * Math.min(1, dt * 12);
      const vx = Math.abs(currentFlip) < 0.2 ? (target > 0 ? 0.2 : -0.2) : currentFlip;
      flipGroup.scale.x = vx;
    },
    setHitFlash(amount: number) {
      if (isDissolving) return;
      if (amount > 0.05) {
        cardMat.emissive.setHex(0xffffff);
        cardMat.emissiveMap = null;
        cardMat.emissiveIntensity = amount * 1.4;
      } else {
        cardMat.emissive.setHex(0xffffff);
        cardMat.emissiveMap = poses[currentPose].emissive;
        cardMat.emissiveIntensity = 2.5;
      }
    },
    enterDissolve() {
      isDissolving = true;
      dissolveMaterial.uniforms.uMap.value = poses[currentPose].map;
      dissolveMaterial.uniforms.uProgress.value = 0;
      cardMesh.material = dissolveMaterial;
      cardMesh.castShadow = false;
      orbHalo.visible = false;
      orbLight.intensity = 0;
      (bossAura.material as THREE.MeshBasicMaterial).opacity = 0;
    },
    updateDissolve(progress: number, time: number) {
      dissolveMaterial.uniforms.uProgress.value = progress;
      dissolveMaterial.uniforms.uTime.value = time;
    },
  };
}

/**
 * Translucent smoky-violet Shadow Clone summoned by the Faceless Warden (1-hit kill, exact 10s lifetime!).
 */
export function buildShadowClone3D(bank: TextureBank3D): ShadowCloneRig3D {
  const root = new THREE.Group();
  root.add(createGroundedShadow(bank, 1.9, 1.3, 0.55));

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);
  const flipGroup = new THREE.Group();
  bodyGroup.add(flipGroup);

  const { mesh, material } = createLitCardMesh({
    map: bank.get('warden_side'),
    emissiveMap: bank.get('warden_side_e'),
    emissiveIntensity: 2.2,
    height: 2.85,
    tiltBackRad: 0.36,
    castShadow: false,
  });
  material.color.setHex(0x8844cc);
  material.opacity = 0.72;
  flipGroup.add(mesh);

  const aura = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: bank.glowHalo,
      color: 0xa83bff,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  aura.position.set(0, 1.4, -0.1);
  aura.scale.set(2.4, 2.6, 1);
  bodyGroup.add(aura);

  let currentFlip = 1;
  return {
    root,
    bodyGroup,
    flipGroup,
    material,
    setFacingFlip(flipSign: number, dt: number) {
      const target = flipSign < 0 ? -1 : 1;
      currentFlip += (target - currentFlip) * Math.min(1, dt * 18);
      flipGroup.scale.x = Math.abs(currentFlip) < 0.2 ? (target > 0 ? 0.2 : -0.2) : currentFlip;
    },
  };
}

/**
 * Glowing translucent Smoke Soul objective (10 to win!) using our ultra-HD painterly ghost sprite!
 */
export function buildSmokeSoul3D(bank: TextureBank3D): SmokeSoulRig3D {
  const root = new THREE.Group();
  const ghostGroup = new THREE.Group();
  root.add(ghostGroup);

  const tex = bank.get('smoke_soul');
  const h = 1.65;
  const w = h * bank.aspect('smoke_soul');
  const geo = new THREE.PlaneGeometry(w, h);
  geo.translate(0, h * 0.5, 0);

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0xd8ffee,
    transparent: true,
    opacity: 0.96,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -0.38;
  mesh.position.y = 0.24;
  ghostGroup.add(mesh);

  const haloSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: bank.glowHalo,
      color: 0x39ff88,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  haloSprite.position.y = 1.05;
  haloSprite.scale.set(2.15, 2.15, 1);
  ghostGroup.add(haloSprite);

  return { root, ghostGroup, haloSprite };
}

/**
 * High-res Gothic Iron-Bound Coffin Treasure Chest (closed -> overflowing golden open state!).
 */
export function buildCoffinChest3D(bank: TextureBank3D): CoffinChestRig3D {
  const root = new THREE.Group();
  root.add(createGroundedShadow(bank, 2.1, 1.4, 0.78));

  const closedCard = createLitCardMesh({
    map: bank.get('chest_closed'),
    height: 1.52,
    tiltBackRad: 0.4,
    castShadow: true,
  });
  const openCard = createLitCardMesh({
    map: bank.get('chest_open'),
    height: 1.62,
    tiltBackRad: 0.4,
    castShadow: true,
  });
  openCard.mesh.visible = false;
  root.add(closedCard.mesh, openCard.mesh);

  const progressRing = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 1.16, 28),
    new THREE.MeshBasicMaterial({
      color: 0xffcf40,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  progressRing.rotation.x = -Math.PI / 2;
  progressRing.position.y = 0.06;
  root.add(progressRing);

  const glowLight = new THREE.PointLight(0xffcb3b, 0.0, 6.2, 1.5);
  glowLight.position.set(0, 1.1, 0.35);
  root.add(glowLight);

  return {
    root,
    closedMesh: closedCard.mesh,
    openMesh: openCard.mesh,
    progressRing,
    glowLight,
    setOpened(opened: boolean) {
      closedCard.mesh.visible = !opened;
      openCard.mesh.visible = opened;
    },
  };
}
