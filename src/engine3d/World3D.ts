import * as THREE from 'three';
import { BALANCE } from '../engine/balance';
import type { QualityLevel } from '../types/balance';
import { TileType, type BushSpot, type GeneratedMap, type WorldObstacle } from '../world/MapGenerator';
import {
  createAcidShaderMaterial,
  createLitCardMesh,
  createMultiLayerTerrainMaterial,
  SharedWorldMaterials,
  type AcidShaderHandle,
} from './Materials3D';
import type { TextureBank3D } from './TextureBank3D';
import type { VfxSystem3D } from './Vfx3D';

export const WORLD_UNIT = 1 / BALANCE.world.tileSize; // 1 logical tile = 1.0 unit in Three.js

interface BushVisual3D {
  spot: BushSpot;
  group: THREE.Group;
}

interface LanternVisual3D {
  light: THREE.PointLight | null;
  halo: THREE.Sprite;
  phase: number;
  baseIntensity: number;
}

interface MistPatch3D {
  mesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
  speedX: number;
  speedZ: number;
  phase: number;
  baseOpacity: number;
}

interface Crow3D {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  phase: number;
}

interface Firefly3D {
  sprite: THREE.Sprite;
  bx: number;
  by: number;
  bz: number;
  phase: number;
  speed: number;
}

function hash2D(x: number, y: number): number {
  return Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
}

export class World3D {
  public readonly root = new THREE.Group();
  public readonly materials: SharedWorldMaterials;

  private acidShader: AcidShaderHandle;
  private bushVisuals: BushVisual3D[] = [];
  private swayingTrees: Array<{ group: THREE.Group; phase: number }> = [];
  private lanterns: LanternVisual3D[] = [];
  private mistPatches: MistPatch3D[] = [];
  private moonShafts: THREE.Mesh[] = [];
  private crows: Crow3D[] = [];
  private fireflies: Firefly3D[] = [];
  private acidCenters: Array<{ x: number; z: number }> = [];
  private runeOuter: THREE.Mesh | null = null;
  private runeInner: THREE.Mesh | null = null;
  private bubbleAccum = 0;
  private worldW = 56;
  private worldH = 36;
  private quality: QualityLevel = 'high';

  // Shared geometries & decals for efficient rendering
  private contactShadowGeo = new THREE.PlaneGeometry(1, 1);
  private contactShadowMat: THREE.MeshBasicMaterial;
  private splatTex: THREE.DataTexture | null = null;

  constructor(private vfx: VfxSystem3D, private bank: TextureBank3D) {
    this.acidShader = createAcidShaderMaterial();
    this.materials = new SharedWorldMaterials(bank);
    this.contactShadowGeo.rotateX(-Math.PI / 2);
    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: bank.contactShadow,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
  }

  setQuality(q: QualityLevel): void {
    this.quality = q;
    const preset = BALANCE.quality[q];
    for (const c of this.crows) c.group.visible = preset.enableCrows;
    for (const f of this.fireflies) f.sprite.visible = preset.enableFireflies;
    for (let i = 0; i < this.mistPatches.length; i++) {
      this.mistPatches[i].mesh.visible = q === 'high' ? true : q === 'medium' ? i % 2 === 0 : false;
    }
    for (const shaft of this.moonShafts) {
      shaft.visible = q !== 'low';
    }
    for (const ln of this.lanterns) {
      if (ln.light) ln.light.visible = q !== 'low';
    }
  }

  /** Build a smooth blurred biome splat map (R=cobble path/plaza, G=acid bank glow, B=outer forest shade). */
  private buildBiomeSplatTexture(map: GeneratedMap): THREE.DataTexture {
    if (this.splatTex) this.splatTex.dispose();
    const scale = 2;
    const sw = map.width * scale;
    const sh = map.height * scale;
    const rawR = new Float32Array(sw * sh);
    const rawG = new Float32Array(sw * sh);
    const rawB = new Float32Array(sw * sh);

    const cryptX = map.cryptCenter.x * WORLD_UNIT;
    const cryptZ = map.cryptCenter.y * WORLD_UNIT;

    for (let sy = 0; sy < sh; sy++) {
      const ty = Math.min(map.height - 1, Math.floor(sy / scale));
      const wz = sy / scale + 0.25;
      for (let sx = 0; sx < sw; sx++) {
        const tx = Math.min(map.width - 1, Math.floor(sx / scale));
        const wx = sx / scale + 0.25;
        const t = map.tiles[ty * map.width + tx] as TileType;
        const idx = sy * sw + sx;

        // Cobblestones on Path tiles AND Central Crypt plaza
        const dCrypt = Math.hypot(wx - cryptX, wz - cryptZ);
        if (t === TileType.Path) rawR[idx] = 1.0;
        if (dCrypt < 6.8) {
          rawR[idx] = Math.max(rawR[idx], Math.min(1.0, (6.8 - dCrypt) / 2.2));
        }

        // Acid bank channel (Acid & Bridge crossings)
        if (t === TileType.Acid || t === TileType.BridgeStone || t === TileType.BridgePlank) {
          rawG[idx] = 1.0;
        }

        // Perimeter border shading
        const edgeDist = Math.min(wx, wz, map.width - wx, map.height - wz);
        if (edgeDist < 3.5) {
          rawB[idx] = Math.max(0, 1.0 - edgeDist / 3.5);
        }
      }
    }

    // Two-pass separable box blur for super organic biome transitions!
    const blur = (src: Float32Array, radius: number): Float32Array => {
      const tmp = new Float32Array(sw * sh);
      const dst = new Float32Array(sw * sh);
      for (let y = 0; y < sh; y++) {
        for (let x = 0; x < sw; x++) {
          let sum = 0;
          let cnt = 0;
          for (let dx = -radius; dx <= radius; dx++) {
            const nx = Math.max(0, Math.min(sw - 1, x + dx));
            sum += src[y * sw + nx];
            cnt++;
          }
          tmp[y * sw + x] = sum / cnt;
        }
      }
      for (let y = 0; y < sh; y++) {
        for (let x = 0; x < sw; x++) {
          let sum = 0;
          let cnt = 0;
          for (let dy = -radius; dy <= radius; dy++) {
            const ny = Math.max(0, Math.min(sh - 1, y + dy));
            sum += tmp[ny * sw + x];
            cnt++;
          }
          dst[y * sw + x] = sum / cnt;
        }
      }
      return dst;
    };

    const rBlur = blur(rawR, 3);
    const gBlur = blur(rawG, 2);
    const bBlur = blur(rawB, 3);

    const data = new Uint8Array(sw * sh * 4);
    for (let i = 0; i < sw * sh; i++) {
      data[i * 4] = Math.round(Math.min(1, rBlur[i]) * 255);
      data[i * 4 + 1] = Math.round(Math.min(1, gBlur[i] * 1.15) * 255);
      data[i * 4 + 2] = Math.round(Math.min(1, bBlur[i]) * 255);
      data[i * 4 + 3] = 255;
    }

    const tex = new THREE.DataTexture(data, sw, sh, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    this.splatTex = tex;
    return tex;
  }

  private addContactShadow(parent: THREE.Object3D, width: number, depth: number, opacity = 0.72): void {
    const m = new THREE.Mesh(
      this.contactShadowGeo,
      opacity === 0.72
        ? this.contactShadowMat
        : new THREE.MeshBasicMaterial({
            map: this.bank.contactShadow,
            transparent: true,
            opacity,
            depthWrite: false,
          })
    );
    m.position.y = 0.025;
    m.scale.set(width, 1, depth);
    parent.add(m);
  }

  buildMap(map: GeneratedMap): void {
    this.root.clear();
    this.bushVisuals = [];
    this.swayingTrees = [];
    this.lanterns = [];
    this.mistPatches = [];
    this.moonShafts = [];
    this.crows = [];
    this.fireflies = [];
    this.acidCenters = [];

    this.worldW = map.width;
    this.worldH = map.height;

    // 1. AAA MULTI-LAYER PBR GRAVEYARD TERRAIN (Soil/Moss/Roots + Cobblestone Plaza + Scorched Acid Banks)
    const splatTex = this.buildBiomeSplatTexture(map);
    const soilTex = this.bank.get('tile_soil');
    const soilNorm = this.bank.get('tile_soil_n');
    const cobbleTex = this.bank.get('tile_ground');
    const cobbleNorm = this.bank.get('tile_ground_n');

    const pad = 48;
    soilNorm.repeat.set((map.width + pad) * 0.16, (map.height + pad) * 0.16);
    const terrainMat = createMultiLayerTerrainMaterial(
      soilTex,
      soilNorm,
      cobbleTex,
      cobbleNorm,
      splatTex,
      map.width,
      map.height
    );
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(map.width + pad, map.height + pad), terrainMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(map.width * 0.5, 0, map.height * 0.5);
    ground.receiveShadow = true;
    this.root.add(ground);

    // 2. ORGANIC GLOWING 3D ACID RIVERS, DARK WET BANKS & TEXTURED 3D BRIDGES
    const isAcidLike = (tx: number, ty: number): boolean => {
      if (tx < 0 || tx >= map.width || ty < 0 || ty >= map.height) return false;
      const tt = map.tiles[ty * map.width + tx] as TileType;
      return tt === TileType.Acid || tt === TileType.BridgeStone || tt === TileType.BridgePlank;
    };

    const acidDiscGeo = new THREE.CircleGeometry(0.68, 16);
    acidDiscGeo.rotateX(-Math.PI / 2);
    const bankDiscGeo = new THREE.CylinderGeometry(0.79, 0.86, 0.055, 12);
    const bankMat = new THREE.MeshStandardMaterial({
      color: 0x071512,
      roughness: 0.94,
      metalness: 0.04,
    });

    const acidPositions: Array<{ x: number; z: number; s: number }> = [];
    const bridgeSpots: Array<{ x: number; z: number }> = [];

    for (let ty = 0; ty < map.height; ty++) {
      for (let tx = 0; tx < map.width; tx++) {
        const t = map.tiles[ty * map.width + tx] as TileType;
        const cx = tx + 0.5;
        const cz = ty + 0.5;
        const h = hash2D(tx, ty);

        if (t === TileType.Acid || t === TileType.BridgeStone || t === TileType.BridgePlank) {
          if (t === TileType.Acid) this.acidCenters.push({ x: cx, z: cz });
          acidPositions.push({ x: cx, z: cz, s: 1.02 + (h - 0.5) * 0.14 });
          if (isAcidLike(tx + 1, ty)) acidPositions.push({ x: cx + 0.5, z: cz, s: 0.96 });
          if (isAcidLike(tx, ty + 1)) acidPositions.push({ x: cx, z: cz + 0.5, s: 0.96 });
          if (isAcidLike(tx + 1, ty + 1)) acidPositions.push({ x: cx + 0.5, z: cz + 0.5, s: 0.84 });
          if (isAcidLike(tx - 1, ty + 1)) acidPositions.push({ x: cx - 0.5, z: cz + 0.5, s: 0.84 });

          if (t === TileType.BridgeStone || t === TileType.BridgePlank) {
            bridgeSpots.push({ x: cx, z: cz });
            // Orient bridge planks perpendicular to the river crossing direction
            const horizAcid = (isAcidLike(tx - 1, ty) ? 1 : 0) + (isAcidLike(tx + 1, ty) ? 1 : 0);
            const vertAcid = (isAcidLike(tx, ty - 1) ? 1 : 0) + (isAcidLike(tx, ty + 1) ? 1 : 0);
            const rotated = horizAcid > vertAcid;
            if (t === TileType.BridgeStone) {
              this.addStoneBridge3D(cx, cz, rotated);
            } else {
              this.addWoodPlankBridge3D(cx, cz, rotated);
            }
          }
        }
      }
    }

    const dummy = new THREE.Object3D();
    if (acidPositions.length > 0) {
      const bankInst = new THREE.InstancedMesh(bankDiscGeo, bankMat, acidPositions.length);
      bankInst.receiveShadow = true;
      const acidInst = new THREE.InstancedMesh(acidDiscGeo, this.acidShader.material, acidPositions.length);

      for (let i = 0; i < acidPositions.length; i++) {
        const p = acidPositions[i];
        dummy.position.set(p.x, -0.012, p.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(p.s * 1.06, 1, p.s * 1.06);
        dummy.updateMatrix();
        bankInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.x, 0.082, p.z);
        dummy.scale.set(p.s * 1.0, 1, p.s * 1.0);
        dummy.updateMatrix();
        acidInst.setMatrixAt(i, dummy.matrix);
      }
      bankInst.instanceMatrix.needsUpdate = true;
      acidInst.instanceMatrix.needsUpdate = true;
      this.root.add(bankInst, acidInst);
    }

    // 3. CENTRAL CRYPT ANCIENT WEATHERED GOTHIC RUNE SANCTUM SEAL
    const cxCrypt = map.cryptCenter.x * WORLD_UNIT;
    const czCrypt = map.cryptCenter.y * WORLD_UNIT;
    this.runeOuter = new THREE.Mesh(
      new THREE.PlaneGeometry(9.6, 9.6),
      new THREE.MeshBasicMaterial({
        map: this.bank.cryptRuneSeal,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.runeOuter.rotation.x = -Math.PI / 2;
    this.runeOuter.position.set(cxCrypt, 0.036, czCrypt + 0.35);
    this.runeInner = null;
    this.root.add(this.runeOuter);

    // 4. ULTRA-HD 3D-LIT GOTHIC OBSTACLES (Mausoleum, Gnarled Dead Trees, Crosses, Tombstones, Fences)
    for (const obs of map.obstacles) {
      this.buildObstacle3D(obs);
    }

    // 5. ORGANIC HAUNTED OUTER PERIMETER FOREST & ANCIENT PILLARS (ZERO EMPTY GRID OR VOID EDGE!)
    this.buildOuterHauntedForest(map);

    // 6. GLOWING CYAN SPECTRAL CEMETERY LAMPPOSTS (Crypt Plaza + Bridge Approaches!)
    this.placeGothicLanterns(map, cxCrypt, czCrypt, bridgeSpots);

    // 7. LUSH 3D-LIT HAUNTED HIDING BUSHES (Walkable Stealth Cover with Rustle Shake!)
    for (const bush of map.bushes) {
      const grp = this.buildBush3D(bush);
      this.root.add(grp);
      this.bushVisuals.push({ spot: bush, group: grp });
    }

    // 8. VOLUMETRIC DRIFTING 3D GRAVEYARD MIST LAYERS
    this.buildVolumetricMist(map);

    // 9. SUBTLE DIAGONAL MOONLIGHT GOD-RAYS
    this.buildMoonlightShafts(cxCrypt, czCrypt, map);

    // 10. BLOOMING FLOATING GRAVEYARD FIREFLIES
    for (let i = 0; i < 42; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.bank.glowHalo,
        color: i % 3 === 0 ? 0x4bff9c : i % 3 === 1 ? 0x76f8f0 : 0xc0ff8a,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      const bx = 2.5 + hash2D(i * 3.1, 7.2) * (map.width - 5);
      const bz = 2.5 + hash2D(i * 5.7, 13.4) * (map.height - 5);
      const by = 0.65 + hash2D(i * 1.9, 2.3) * 1.65;
      sp.position.set(bx, by, bz);
      const sc = 0.24 + hash2D(i, 9.1) * 0.22;
      sp.scale.set(sc, sc, 1);
      this.root.add(sp);
      this.fireflies.push({
        sprite: sp,
        bx,
        by,
        bz,
        phase: hash2D(i, 4.4) * Math.PI * 2,
        speed: 0.75 + hash2D(i, 6.6) * 0.95,
      });
    }

    // 11. OVERHEAD 3D FLYING GOTHIC RAVENS (Sleek tapered silhouette wings + fan tail!)
    const crowMat = new THREE.MeshBasicMaterial({ color: 0x050a0f, side: THREE.DoubleSide });
    const bodyGeo = new THREE.ConeGeometry(0.06, 0.36, 5);
    bodyGeo.rotateX(Math.PI / 2);

    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0.06);
    wingShape.quadraticCurveTo(0.24, 0.14, 0.56, -0.02);
    wingShape.quadraticCurveTo(0.38, -0.1, 0.18, -0.08);
    wingShape.lineTo(0, -0.1);
    wingShape.closePath();
    const wingGeo = new THREE.ShapeGeometry(wingShape);
    wingGeo.rotateX(-Math.PI / 2);

    const tailShape = new THREE.Shape();
    tailShape.moveTo(0, 0);
    tailShape.lineTo(-0.08, -0.18);
    tailShape.lineTo(0.08, -0.18);
    tailShape.closePath();
    const tailGeo = new THREE.ShapeGeometry(tailShape);
    tailGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < 6; i++) {
      const grp = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, crowMat);
      const tail = new THREE.Mesh(tailGeo, crowMat);
      tail.position.z = -0.12;
      const lw = new THREE.Mesh(wingGeo, crowMat);
      lw.scale.x = -1;
      const rw = new THREE.Mesh(wingGeo, crowMat);
      grp.add(body, tail, lw, rw);
      const x = hash2D(i, 19.3) * map.width;
      const z = hash2D(i, 31.7) * map.height;
      const y = 5.8 + hash2D(i, 43.1) * 2.0;
      grp.position.set(x, y, z);
      this.root.add(grp);
      this.crows.push({
        group: grp,
        leftWing: lw,
        rightWing: rw,
        x,
        y,
        z,
        vx: 1.85 + hash2D(i, 51.2) * 1.25,
        vz: -0.65 - hash2D(i, 61.9) * 0.7,
        phase: hash2D(i, 71.4) * Math.PI * 2,
      });
    }

    this.setQuality(this.quality);
  }

  private addStoneBridge3D(cx: number, cz: number, rotated: boolean): void {
    const grp = new THREE.Group();
    grp.position.set(cx, 0, cz);
    if (rotated) grp.rotation.y = Math.PI / 2;

    const mats = [
      this.materials.stoneBridgeSide,
      this.materials.stoneBridgeSide,
      this.materials.stoneBridgeTop,
      this.materials.stoneBridgeSide,
      this.materials.stoneBridgeSide,
      this.materials.stoneBridgeSide,
    ];
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.16, 1.02), mats);
    slab.position.y = 0.095;
    slab.receiveShadow = true;
    slab.castShadow = true;
    grp.add(slab);

    // Carved low stone parapet curbs along bridge edges
    for (const sz of [-0.46, 0.46]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.08, 0.1), this.materials.stoneBridgeSide);
      curb.position.set(0, 0.19, sz);
      curb.castShadow = true;
      curb.receiveShadow = true;
      grp.add(curb);
    }

    this.root.add(grp);
  }

  private addWoodPlankBridge3D(cx: number, cz: number, rotated: boolean): void {
    const grp = new THREE.Group();
    grp.position.set(cx, 0, cz);
    if (rotated) grp.rotation.y = Math.PI / 2;

    const mats = [
      this.materials.woodBridgeSide,
      this.materials.woodBridgeSide,
      this.materials.woodBridgeTop,
      this.materials.woodBridgeSide,
      this.materials.woodBridgeSide,
      this.materials.woodBridgeSide,
    ];
    const deck = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.13, 1.02), mats);
    deck.position.y = 0.11;
    deck.receiveShadow = true;
    deck.castShadow = true;
    grp.add(deck);

    // Timber cross-beams underneath
    for (const sz of [-0.36, 0.36]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.1, 0.11), this.materials.woodBridgeSide);
      beam.position.set(0, 0.05, sz);
      grp.add(beam);
    }

    this.root.add(grp);
  }

  private buildObstacle3D(obs: WorldObstacle): void {
    const x = obs.x * WORLD_UNIT;
    const z = obs.y * WORLD_UNIT;
    const h = hash2D(obs.id * 1.31, obs.x * 0.07);

    switch (obs.kind) {
      case 'crypt': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        this.addContactShadow(g, 5.2, 3.8, 0.82);

        const { mesh } = createLitCardMesh({
          map: this.bank.get('crypt_mausoleum'),
          height: 5.25,
          tiltBackRad: 0.42,
          castShadow: true,
        });
        mesh.position.set(0, -0.1, -0.35);
        g.add(mesh);

        // Subtle eerie turquoise glow leaking from inside the dark crypt archway!
        const archGlow = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.bank.glowHalo,
            color: 0x39ff88,
            transparent: true,
            opacity: 0.28,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        archGlow.position.set(-0.35, 1.15, 0.35);
        archGlow.scale.set(1.9, 1.9, 1);
        g.add(archGlow);

        this.root.add(g);
        break;
      }

      case 'tree1':
      case 'tree2': {
        const g = new THREE.Group();
        // Tiny organic visual jitter on border trees so they NEVER form a rigid unnatural straight grid line!
        const isBorder = x < 2.2 || x > this.worldW - 2.2 || z < 2.2 || z > this.worldH - 2.2;
        const jx = isBorder ? (h - 0.5) * 0.65 : (h - 0.5) * 0.22;
        const jz = isBorder ? (hash2D(obs.id, 9.7) - 0.5) * 0.65 : (hash2D(obs.id, 9.7) - 0.5) * 0.22;
        g.position.set(x + jx, 0, z + jz);

        const texKey = obs.kind === 'tree1' ? 'prop_tree_1' : 'prop_tree_2';
        const height = (obs.kind === 'tree1' ? 3.95 : 3.7) * obs.scale * (0.9 + h * 0.24);
        this.addContactShadow(g, height * 0.62, height * 0.4, 0.72);

        const { mesh } = createLitCardMesh({
          map: this.bank.get(texKey),
          height,
          tiltBackRad: 0.38,
          castShadow: true,
        });
        if (obs.flipX) mesh.scale.x = -1;
        g.add(mesh);

        this.root.add(g);
        this.swayingTrees.push({ group: g, phase: obs.id * 0.73 });
        break;
      }

      case 'cross': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        // Mix ~25% of crosses into mossy gothic urn pillars for rich architectural variety!
        const useUrn = h > 0.74;
        const texKey = useUrn ? 'prop_pillar_urn' : 'prop_cross';
        const height = (useUrn ? 2.45 : 2.15) * obs.scale;
        this.addContactShadow(g, 1.35 * obs.scale, 0.95 * obs.scale, 0.68);

        const { mesh } = createLitCardMesh({
          map: this.bank.get(texKey),
          height,
          tiltBackRad: 0.36,
          castShadow: true,
        });
        if (obs.flipX) mesh.scale.x = -1;
        g.add(mesh);
        this.root.add(g);
        break;
      }

      case 'tomb_arch': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        const height = 1.95 * obs.scale;
        this.addContactShadow(g, 1.45 * obs.scale, 0.95 * obs.scale, 0.68);
        const { mesh } = createLitCardMesh({
          map: this.bank.get('prop_tomb_arch'),
          height,
          tiltBackRad: 0.36,
          castShadow: true,
        });
        if (obs.flipX) mesh.scale.x = -1;
        g.add(mesh);
        this.root.add(g);
        break;
      }

      case 'tomb_twin': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        const height = 1.72 * obs.scale;
        this.addContactShadow(g, 1.65 * obs.scale, 1.0 * obs.scale, 0.68);
        const { mesh } = createLitCardMesh({
          map: this.bank.get('prop_tomb_twin'),
          height,
          tiltBackRad: 0.36,
          castShadow: true,
        });
        if (obs.flipX) mesh.scale.x = -1;
        g.add(mesh);
        this.root.add(g);
        break;
      }

      case 'fence': {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        const spanW = Math.max(2.2, obs.halfW * WORLD_UNIT * 2.08);
        this.addContactShadow(g, spanW * 1.02, 0.85, 0.62);
        const { mesh } = createLitCardMesh({
          map: this.bank.get('prop_fence'),
          width: spanW,
          height: 1.62,
          tiltBackRad: 0.36,
          castShadow: true,
        });
        g.add(mesh);
        this.root.add(g);
        break;
      }
    }
  }

  /**
   * Builds a deep, organic haunted dead forest + crumbling perimeter urn pillars & fences
   * extending 14 tiles past all four edges so the player NEVER sees a blank flat floor or void!
   */
  private buildOuterHauntedForest(map: GeneratedMap): void {
    const w = map.width;
    const h = map.height;

    const placeForestProp = (px: number, pz: number, seedIdx: number) => {
      const r1 = hash2D(px * 1.7 + seedIdx, pz * 2.3);
      const r2 = hash2D(px * 3.1, pz * 1.9 + seedIdx);
      const g = new THREE.Group();
      g.position.set(px, 0, pz);

      const isTree = r1 < 0.74;
      const isUrn = !isTree && r1 < 0.88;
      const key = isTree
        ? r2 < 0.52
          ? 'prop_tree_1'
          : 'prop_tree_2'
        : isUrn
        ? 'prop_pillar_urn'
        : r2 < 0.5
        ? 'prop_cross'
        : 'prop_tomb_arch';
      const height = isTree ? 3.5 + r2 * 2.35 : isUrn ? 2.1 + r2 * 0.65 : 1.75 + r2 * 0.5;
      this.addContactShadow(g, height * 0.55, height * 0.36, 0.65);

      const { mesh } = createLitCardMesh({
        map: this.bank.get(key),
        height,
        tiltBackRad: 0.38,
        castShadow: false, // Outer forest skips shadow map for mobile GPU speed!
      });
      if (r2 > 0.5) mesh.scale.x = -1;
      g.add(mesh);
      this.root.add(g);
    };

    // Left & Right dense deep forests (x in [-13..-1] and [w+1..w+13])
    for (let z = -10; z <= h + 12; z += 2.6) {
      for (const band of [-2.0, -5.2, -8.8, -12.4, w + 2.0, w + 5.2, w + 8.8, w + 12.4]) {
        const jx = (hash2D(band, z) - 0.5) * 2.3;
        const jz = (hash2D(z, band) - 0.5) * 2.1;
        placeForestProp(band + jx, z + jz, 17);
      }
    }

    // Top & Bottom dense forests (z in [-11..-1.5] and [h+1.5..h+11])
    for (let x = 0; x <= w; x += 2.8) {
      for (const band of [-2.2, -5.6, -9.2, h + 2.2, h + 5.8, h + 9.4]) {
        const jx = (hash2D(x, band) - 0.5) * 2.3;
        const jz = (hash2D(band, x) - 0.5) * 2.0;
        placeForestProp(x + jx, band + jz, 31);
      }
    }
  }

  /**
   * Places ornate glowing cyan gothic cemetery lampposts around the Central Crypt plaza
   * and near key bridge crossings — giving the graveyard iconic *Diablo / Hades* mood lighting!
   */
  private placeGothicLanterns(
    map: GeneratedMap,
    cxCrypt: number,
    czCrypt: number,
    bridgeSpots: Array<{ x: number; z: number }>
  ): void {
    const candidates: Array<{ x: number; z: number; withLight: boolean }> = [
      // 4 majestic lanterns framing the Central Crypt courtyard
      { x: cxCrypt - 4.4, z: czCrypt + 3.4, withLight: true },
      { x: cxCrypt + 4.4, z: czCrypt + 3.4, withLight: true },
      { x: cxCrypt - 4.6, z: czCrypt - 3.6, withLight: false },
      { x: cxCrypt + 4.6, z: czCrypt - 3.6, withLight: false },
      // 1 welcoming lantern near Reaper's starting clearing!
      { x: map.reaperSpawn.x * WORLD_UNIT + 3.2, z: map.reaperSpawn.y * WORLD_UNIT - 2.4, withLight: true },
    ];

    // Add up to 3 lanterns near well-spaced bridge approaches
    const pickedBridges: Array<{ x: number; z: number }> = [];
    for (const b of bridgeSpots) {
      if (pickedBridges.length >= 3) break;
      const farEnough = pickedBridges.every((p) => Math.hypot(p.x - b.x, p.z - b.z) > 10);
      if (farEnough && Math.hypot(b.x - cxCrypt, b.z - czCrypt) > 8) {
        pickedBridges.push(b);
        candidates.push({ x: b.x + 1.35, z: b.z - 1.35, withLight: pickedBridges.length === 1 });
      }
    }

    const isSafeGround = (wx: number, wz: number): boolean => {
      const tx = Math.floor(wx);
      const ty = Math.floor(wz);
      if (tx < 2 || tx >= map.width - 2 || ty < 2 || ty >= map.height - 2) return false;
      const t = map.tiles[ty * map.width + tx] as TileType;
      return t === TileType.Ground || t === TileType.Path;
    };

    for (let i = 0; i < candidates.length; i++) {
      let { x, z } = candidates[i];
      // Nudge slightly if candidate landed on acid
      if (!isSafeGround(x, z)) {
        let found = false;
        for (const [ox, oz] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5], [2, 2], [-2, -2]]) {
          if (isSafeGround(x + ox, z + oz)) {
            x += ox;
            z += oz;
            found = true;
            break;
          }
        }
        if (!found) continue;
      }

      const g = new THREE.Group();
      g.position.set(x, 0, z);
      this.addContactShadow(g, 1.25, 0.85, 0.72);

      const { mesh } = createLitCardMesh({
        map: this.bank.get('prop_lantern'),
        emissiveMap: this.bank.get('prop_lantern_e'),
        emissiveIntensity: 1.55,
        height: 2.85,
        tiltBackRad: 0.36,
        castShadow: true,
      });
      g.add(mesh);

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.bank.glowHalo,
          color: 0x4ef6ea,
          transparent: true,
          opacity: 0.26,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      halo.position.set(0, 2.05, 0.22);
      halo.scale.set(1.45, 1.45, 1);
      g.add(halo);

      // Soft cyan pool decal on cobblestones beneath lantern
      const pool = new THREE.Mesh(
        this.contactShadowGeo,
        new THREE.MeshBasicMaterial({
          map: this.bank.glowHalo,
          color: 0x4ef6eb,
          transparent: true,
          opacity: 0.22,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      pool.position.y = 0.032;
      pool.scale.set(4.6, 1, 4.6);
      g.add(pool);

      let light: THREE.PointLight | null = null;
      if (candidates[i].withLight) {
        light = new THREE.PointLight(0x5ff7ee, 3.8, 10.5, 1.45);
        light.position.set(0, 2.35, 0.3);
        g.add(light);
      }

      this.root.add(g);
      this.lanterns.push({
        light,
        halo,
        phase: i * 1.7 + 0.4,
        baseIntensity: 3.8,
      });
    }
  }

  private buildBush3D(bush: BushSpot): THREE.Group {
    const g = new THREE.Group();
    g.position.set(bush.x * WORLD_UNIT, 0, bush.y * WORLD_UNIT);
    this.addContactShadow(g, 2.4, 1.75, 0.68);

    const keyA = bush.id % 2 === 0 ? 'prop_bush_1' : 'prop_bush_2';
    const keyB = bush.id % 2 === 0 ? 'prop_bush_2' : 'prop_bush_1';

    // Layered dual-card depth bush cluster for lush 3D volume!
    const backCard = createLitCardMesh({
      map: this.bank.get(keyB),
      height: 1.55,
      tiltBackRad: 0.42,
      castShadow: true,
    });
    backCard.mesh.position.set(-0.22, -0.04, -0.25);
    backCard.mesh.scale.x = -1;
    g.add(backCard.mesh);

    const frontCard = createLitCardMesh({
      map: this.bank.get(keyA),
      height: 1.65,
      tiltBackRad: 0.42,
      castShadow: true,
    });
    frontCard.mesh.position.set(0.12, -0.04, 0.14);
    g.add(frontCard.mesh);

    // Subtle glowing emerald stealth perimeter ring on the soil
    const hintRing = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 0.98, 28),
      new THREE.MeshBasicMaterial({
        color: 0x39ff88,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    hintRing.rotation.x = -Math.PI / 2;
    hintRing.position.y = 0.04;
    g.add(hintRing);

    return g;
  }

  private buildVolumetricMist(map: GeneratedMap): void {
    const mistGeo = new THREE.PlaneGeometry(1, 1);
    mistGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < 16; i++) {
      const baseOpacity = 0.11 + hash2D(i, 81.1) * 0.12;
      const mat = new THREE.MeshBasicMaterial({
        map: this.bank.mistSheet,
        color: i % 3 === 0 ? 0x62f5bc : 0x72dce6,
        transparent: true,
        opacity: baseOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(mistGeo, mat);
      const bx = -4 + hash2D(i * 2.7, 3.1) * (map.width + 8);
      const bz = -4 + hash2D(i * 4.3, 11.7) * (map.height + 8);
      const scale = 8.5 + hash2D(i, 92.3) * 8.0;
      mesh.position.set(bx, 0.24 + (i % 4) * 0.12, bz);
      mesh.scale.set(scale, 1, scale * 0.72);
      mesh.rotation.y = hash2D(i, 15.5) * Math.PI * 2;
      this.root.add(mesh);
      this.mistPatches.push({
        mesh,
        baseX: bx,
        baseZ: bz,
        speedX: 0.22 + hash2D(i, 21.8) * 0.35,
        speedZ: (hash2D(i, 41.2) - 0.5) * 0.18,
        phase: hash2D(i, 63.4) * Math.PI * 2,
        baseOpacity,
      });
    }
  }

  private buildMoonlightShafts(cxCrypt: number, czCrypt: number, map: GeneratedMap): void {
    const spots = [
      { x: cxCrypt, z: czCrypt, w: 6.2, h: 14.5, op: 0.13 },
      { x: map.reaperSpawn.x * WORLD_UNIT + 2.5, z: map.reaperSpawn.y * WORLD_UNIT - 1.0, w: 4.8, h: 12.5, op: 0.1 },
      { x: map.width * 0.28, z: map.height * 0.32, w: 5.0, h: 13.0, op: 0.09 },
      { x: map.width * 0.74, z: map.height * 0.66, w: 5.2, h: 13.0, op: 0.09 },
    ];
    for (const s of spots) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.bank.moonShaft,
        color: 0xaaf8ff,
        transparent: true,
        opacity: s.op,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), mat);
      mesh.position.set(s.x + 1.8, s.h * 0.44, s.z - 0.8);
      mesh.rotation.z = -0.34;
      mesh.rotation.x = -0.22;
      this.root.add(mesh);
      this.moonShafts.push(mesh);
    }
  }

  update(dt: number, time: number, focusX: number, focusZ: number): void {
    this.acidShader.update(time);

    // Subtle crypt rune seal pulse & slow mystical drift
    if (this.runeOuter) {
      (this.runeOuter.material as THREE.MeshBasicMaterial).opacity = 0.66 + Math.sin(time * 1.9) * 0.14;
      this.runeOuter.rotation.z = time * 0.03;
    }

    // Gentle moonlight breeze sway on dead trees
    for (const tr of this.swayingTrees) {
      tr.group.rotation.z = Math.sin(time * 1.15 + tr.phase) * 0.018;
    }

    // Flickering spectral cyan cemetery lanterns
    for (const ln of this.lanterns) {
      const flicker = 0.92 + Math.sin(time * 7.2 + ln.phase) * 0.06 + Math.sin(time * 13.5 + ln.phase) * 0.03;
      if (ln.light) ln.light.intensity = ln.baseIntensity * flicker;
      const sc = 1.42 * flicker;
      ln.halo.scale.set(sc, sc, 1);
    }

    // Drifting volumetric graveyard mist
    for (const mp of this.mistPatches) {
      if (!mp.mesh.visible) continue;
      mp.mesh.position.x = mp.baseX + Math.sin(time * 0.16 + mp.phase) * 3.8 + ((time * mp.speedX) % 10) - 5;
      mp.mesh.position.z = mp.baseZ + Math.cos(time * 0.14 + mp.phase) * 2.2;
      (mp.mesh.material as THREE.MeshBasicMaterial).opacity =
        mp.baseOpacity * (0.78 + 0.22 * Math.sin(time * 0.85 + mp.phase));
    }

    // Bush rustle squash-and-wobble animation when entered
    for (const bv of this.bushVisuals) {
      if (bv.spot.rustleTimer > 0) {
        bv.spot.rustleTimer = Math.max(0, bv.spot.rustleTimer - dt);
        const w = Math.sin(bv.spot.rustleTimer * 36) * bv.spot.rustleTimer * 0.24;
        bv.group.rotation.z = w * bv.spot.rustleDir;
        bv.group.scale.set(1 + Math.abs(w) * 0.25, 1 - Math.abs(w) * 0.18, 1 + Math.abs(w) * 0.25);
      } else {
        bv.group.rotation.z = Math.sin(time * 1.6 + bv.spot.id) * 0.014;
        bv.group.scale.setScalar(1);
      }
    }

    // Rising glowing acid bubbles near player
    this.bubbleAccum += dt;
    if (this.bubbleAccum >= 0.13 && this.acidCenters.length > 0) {
      this.bubbleAccum = 0;
      const sample = this.acidCenters[Math.floor(Math.random() * this.acidCenters.length)];
      if (Math.hypot(sample.x - focusX, sample.z - focusZ) < 17) {
        this.vfx.spawnParticle({
          x: sample.x + (Math.random() - 0.5) * 0.72,
          y: 0.12,
          z: sample.z + (Math.random() - 0.5) * 0.72,
          vx: (Math.random() - 0.5) * 0.28,
          vy: 0.85 + Math.random() * 0.75,
          vz: (Math.random() - 0.5) * 0.28,
          life: 0.55 + Math.random() * 0.35,
          startScale: 0.28,
          endScale: 0.62,
          color: 0x6dff4d,
          additive: true,
          alpha: 0.78,
        });
      }
    }

    // Glowing fireflies bobbing in 3D space
    const preset = BALANCE.quality[this.quality];
    if (preset.enableFireflies) {
      for (const ff of this.fireflies) {
        ff.sprite.position.set(
          ff.bx + Math.sin(time * ff.speed + ff.phase) * 0.55,
          ff.by + Math.cos(time * ff.speed * 1.2 + ff.phase) * 0.3,
          ff.bz + Math.cos(time * ff.speed * 0.8 + ff.phase) * 0.55
        );
        (ff.sprite.material as THREE.SpriteMaterial).opacity =
          0.28 + 0.68 * (0.5 + 0.5 * Math.sin(time * 2.8 + ff.phase));
      }
    }

    // Flying 3D crows flapping overhead
    if (preset.enableCrows) {
      for (const c of this.crows) {
        c.x += c.vx * dt;
        c.z += c.vz * dt;
        c.phase += dt * 11;
        if (c.x > this.worldW + 6) c.x = -6;
        if (c.z < -6) c.z = this.worldH + 6;
        c.group.position.set(c.x, c.y + Math.sin(c.phase * 0.5) * 0.18, c.z);
        c.group.rotation.y = Math.atan2(c.vx, c.vz);
        const flap = Math.sin(c.phase) * 0.58;
        c.leftWing.rotation.z = -flap;
        c.rightWing.rotation.z = flap;
      }
    }
  }
}
