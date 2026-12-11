import * as THREE from 'three';
import type { TextureBank3D } from './TextureBank3D';

interface Particle3D {
  active: boolean;
  sprite: THREE.Sprite;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  gravity: number;
  drag: number;
  baseAlpha: number;
}

interface SlashArc3D {
  active: boolean;
  mesh: THREE.Mesh;
  age: number;
  life: number;
  spinSign: number;
}

interface Afterimage3D {
  active: boolean;
  mesh: THREE.Mesh;
  age: number;
  life: number;
}

interface Shockwave3D {
  active: boolean;
  mesh: THREE.Mesh;
  age: number;
  life: number;
  maxScale: number;
}

export interface WavyRayState {
  active: boolean;
  originX: number;
  originZ: number;
  dirX: number;
  dirZ: number;
  length: number;
  progress: number;
  age: number;
  duration: number;
  amplitude: number;
  frequency: number;
  speed: number;
  damage: number;
  hitPlayerAlready: boolean;
}

/**
 * AAA Studio Pooled 3D VFX System:
 * - Textured Hades/Supercell Blazing Emerald Dash-Slash Crescents
 * - Real Green Reaper Silhouette Translucent Emerald Ghost Afterimages
 * - Boss WAVY RAY Undulating Telegraph & HDR Dual-Helix Crimson-Violet Plasma Beam
 * - Soft Billboarded Glow Sparks, Dark Smoke Plumes, Acid Bubbles & Shockwave Rings
 */
export class VfxSystem3D {
  public readonly group = new THREE.Group();

  private particles: Particle3D[] = [];
  private slashArcs: SlashArc3D[] = [];
  private afterimages: Afterimage3D[] = [];
  private shockwaves: Shockwave3D[] = [];
  private maxParticles = 280;
  private activeParticles = 0;

  // Boss Wavy Ray Telegraph & Active Undulating 3D Energy Beam
  private wavyTelegraphLine: THREE.Mesh;
  private wavyBeamPrimary: THREE.Mesh;
  private wavyBeamHelix: THREE.Mesh;
  private wavyBeamCore: THREE.Mesh;
  private readonly wavySegments = 52;
  public wavyRay: WavyRayState = {
    active: false,
    originX: 0,
    originZ: 0,
    dirX: 1,
    dirZ: 0,
    length: 10,
    progress: 0,
    age: 0,
    duration: 0.62,
    amplitude: 0.66,
    frequency: 1.55,
    speed: 22.0,
    damage: 1800,
    hitPlayerAlready: false,
  };

  constructor(private bank: TextureBank3D, poolSize = 280) {
    this.maxParticles = poolSize;

    // 1. Soft glowing / smoky billboarded particle pool (ZERO faceted spheres!)
    for (let i = 0; i < poolSize; i++) {
      const mat = new THREE.SpriteMaterial({
        map: bank.glowHalo,
        color: 0x39ff88,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);
      this.particles.push({
        active: false,
        sprite,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.5,
        startScale: 1,
        endScale: 0,
        gravity: 0,
        drag: 0.95,
        baseAlpha: 0.85,
      });
    }

    // 2. Hades-style Blazing 3D Scythe Slash Crescent Arcs
    const arcGeo = new THREE.PlaneGeometry(3.8, 3.8);
    arcGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: bank.slashCrescent,
        color: 0x52ffa0,
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(arcGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.slashArcs.push({ active: false, mesh, age: 0, life: 0.24, spinSign: 1 });
    }

    // 3. Real Green Reaper Silhouette Translucent Emerald Ghost Afterimages!
    const lungeTex = bank.get('reaper_lunge');
    const lungeH = 2.65;
    const lungeW = lungeH * bank.aspect('reaper_lunge');
    const ghostGeo = new THREE.PlaneGeometry(lungeW, lungeH);
    ghostGeo.translate(0, lungeH * 0.5, 0);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: lungeTex,
        color: 0x39ff88,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ghostGeo, mat);
      mesh.rotation.x = -0.36;
      mesh.visible = false;
      this.group.add(mesh);
      this.afterimages.push({ active: false, mesh, age: 0, life: 0.26 });
    }

    // 4. 3D Expanding Ground Shockwave Rings
    const ringGeo = new THREE.RingGeometry(0.76, 1.0, 32);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x39ff88,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.shockwaves.push({ active: false, mesh, age: 0, life: 0.35, maxScale: 1.5 });
    }

    // 5. Boss WAVY RAY 3D Dual-Helix Plasma Beam Ribbons (HDR bloom ready!)
    this.wavyTelegraphLine = this.createRibbonMesh(0xff3b6b, 0.52);
    this.wavyBeamPrimary = this.createRibbonMesh(0xff2b70, 0.98);
    this.wavyBeamHelix = this.createRibbonMesh(0xb444ff, 0.85);
    this.wavyBeamCore = this.createRibbonMesh(0xfff0f8, 1.0);
    this.group.add(this.wavyTelegraphLine, this.wavyBeamPrimary, this.wavyBeamHelix, this.wavyBeamCore);
  }

  private createRibbonMesh(color: number, opacity: number): THREE.Mesh {
    const count = (this.wavySegments + 1) * 2;
    const positions = new Float32Array(count * 3);
    const indices: number[] = [];
    for (let i = 0; i < this.wavySegments; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    return mesh;
  }

  private writeWaveRibbon(
    mesh: THREE.Mesh,
    ox: number,
    oy: number,
    oz: number,
    dirX: number,
    dirZ: number,
    length: number,
    halfWidth: number,
    amp: number,
    freq: number,
    phase: number,
    verticalWave = 0
  ): void {
    const perpX = -dirZ;
    const perpZ = dirX;
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;

    for (let i = 0; i <= this.wavySegments; i++) {
      const t = i / this.wavySegments;
      const dist = t * length;
      const env = Math.min(1, dist * 1.15);
      const lateral = Math.sin(dist * freq - phase) * amp * env;
      const liftY = verticalWave !== 0 ? Math.cos(dist * freq * 1.15 - phase) * verticalWave * env : 0;
      const cx = ox + dirX * dist + perpX * lateral;
      const cz = oz + dirZ * dist + perpZ * lateral;
      const cy = oy + liftY;
      const hw = halfWidth * (1.0 - t * 0.22);

      const idx = i * 2;
      pos.setXYZ(idx, cx - perpX * hw, cy, cz - perpZ * hw);
      pos.setXYZ(idx + 1, cx + perpX * hw, cy, cz + perpZ * hw);
    }
    pos.needsUpdate = true;
  }

  setMaxParticles(limit: number): void {
    this.maxParticles = Math.max(40, Math.min(this.particles.length, limit));
  }

  clear(): void {
    for (const p of this.particles) {
      p.active = false;
      p.sprite.visible = false;
    }
    for (const a of this.slashArcs) {
      a.active = false;
      a.mesh.visible = false;
    }
    for (const g of this.afterimages) {
      g.active = false;
      g.mesh.visible = false;
    }
    for (const s of this.shockwaves) {
      s.active = false;
      s.mesh.visible = false;
    }
    this.wavyRay.active = false;
    this.wavyTelegraphLine.visible = false;
    this.wavyBeamPrimary.visible = false;
    this.wavyBeamHelix.visible = false;
    this.wavyBeamCore.visible = false;
    this.activeParticles = 0;
  }

  showWavyTelegraph(
    ox: number,
    oz: number,
    dirX: number,
    dirZ: number,
    length: number,
    progress: number,
    time: number
  ): void {
    this.wavyTelegraphLine.visible = true;
    const mat = this.wavyTelegraphLine.material as THREE.MeshBasicMaterial;
    mat.opacity = (0.35 + progress * 0.52) * (0.75 + 0.25 * Math.sin(time * 36));
    this.writeWaveRibbon(
      this.wavyTelegraphLine,
      ox,
      0.12,
      oz,
      dirX,
      dirZ,
      length,
      0.38 - progress * 0.14,
      this.wavyRay.amplitude,
      this.wavyRay.frequency,
      time * 14.5
    );
  }

  hideWavyTelegraph(): void {
    this.wavyTelegraphLine.visible = false;
  }

  fireWavyRay(ox: number, oz: number, dirX: number, dirZ: number, length: number, damage: number): void {
    this.wavyTelegraphLine.visible = false;
    this.wavyRay = {
      active: true,
      originX: ox,
      originZ: oz,
      dirX,
      dirZ,
      length,
      progress: 0,
      age: 0,
      duration: 0.65,
      amplitude: 0.66,
      frequency: 1.55,
      speed: 22.0,
      damage,
      hitPlayerAlready: false,
    };
    this.wavyBeamPrimary.visible = true;
    this.wavyBeamHelix.visible = true;
    this.wavyBeamCore.visible = true;
  }

  testWavyRayHit(px: number, pz: number, pr: number): boolean {
    const r = this.wavyRay;
    if (!r.active || r.hitPlayerAlready || r.age > r.duration * 0.72) return false;
    const curLen = Math.min(1, r.age / 0.16) * r.length;
    const dx = px - r.originX;
    const dz = pz - r.originZ;
    const along = dx * r.dirX + dz * r.dirZ;
    if (along < -0.3 || along > curLen + pr) return false;

    const perpX = -r.dirZ;
    const perpZ = r.dirX;
    const perpDist = dx * perpX + dz * perpZ;

    const env = Math.min(1, Math.max(0, along) * 1.15);
    const phase = r.age * r.speed;
    const waveCenter = Math.sin(along * r.frequency - phase) * r.amplitude * env;
    return Math.abs(perpDist - waveCenter) <= 0.44 + pr;
  }

  spawnParticle(opts: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    startScale: number;
    endScale: number;
    color: number;
    additive?: boolean;
    alpha?: number;
    gravity?: number;
    drag?: number;
  }): void {
    if (this.activeParticles >= this.maxParticles) return;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        this.activeParticles++;
        p.age = 0;
        p.life = Math.max(0.05, opts.life);
        p.vx = opts.vx;
        p.vy = opts.vy;
        p.vz = opts.vz;
        p.startScale = opts.startScale * 0.85;
        p.endScale = opts.endScale * 0.85;
        p.gravity = opts.gravity ?? 0;
        p.drag = opts.drag ?? 0.95;
        p.baseAlpha = opts.alpha ?? 0.85;

        const mat = p.sprite.material as THREE.SpriteMaterial;
        mat.map = opts.additive ? this.bank.glowHalo : this.bank.mistSheet;
        mat.color.setHex(opts.color);
        mat.opacity = p.baseAlpha;
        mat.blending = opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
        p.sprite.position.set(opts.x, opts.y, opts.z);
        p.sprite.scale.set(p.startScale, p.startScale, 1);
        p.sprite.visible = true;
        return;
      }
    }
  }

  spawnSlashArc(x: number, z: number, yawAngle: number, radius: number, color = 0x39ff88): void {
    const slot = this.slashArcs.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.life = 0.24;
    slot.spinSign = Math.random() < 0.5 ? 1 : -1;
    const mat = slot.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(color);
    mat.opacity = 0.96;
    slot.mesh.position.set(x, 0.95, z);
    slot.mesh.rotation.y = yawAngle - Math.PI * 0.5;
    slot.mesh.scale.setScalar(radius * 0.58);
    slot.mesh.visible = true;
  }

  spawnAfterimage(x: number, z: number, flipSign: number, color = 0x39ff88): void {
    const slot = this.afterimages.find((a) => !a.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.life = 0.26;
    const mat = slot.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(color);
    mat.opacity = 0.56;
    slot.mesh.position.set(x, 0.04, z);
    slot.mesh.scale.set(flipSign < 0 ? -1 : 1, 1, 1);
    slot.mesh.visible = true;
  }

  spawnShockwave(x: number, z: number, maxRadius: number, color: number, life = 0.36): void {
    const slot = this.shockwaves.find((s) => !s.active);
    if (!slot) return;
    slot.active = true;
    slot.age = 0;
    slot.life = life;
    slot.maxScale = maxRadius;
    const mat = slot.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(color);
    mat.opacity = 0.88;
    slot.mesh.position.set(x, 0.09, z);
    slot.mesh.scale.setScalar(0.2);
    slot.mesh.visible = true;
  }

  spawnHitBurst(x: number, y: number, z: number, color: number, count = 12): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.2 + Math.random() * 4.4;
      this.spawnParticle({
        x,
        y,
        z,
        vx: Math.cos(a) * spd,
        vy: 1.5 + Math.random() * 3.0,
        vz: Math.sin(a) * spd,
        life: 0.26 + Math.random() * 0.22,
        startScale: 0.45 + Math.random() * 0.35,
        endScale: 0.05,
        color,
        additive: true,
        gravity: -6.5,
        drag: 0.91,
      });
    }
  }

  spawnDeathSmokePlume(x: number, z: number, accentColor: number, intensity = 1): void {
    const darkCount = Math.round(9 * intensity);
    for (let i = 0; i < darkCount; i++) {
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 0.95,
        y: 0.25 + Math.random() * 1.4,
        z: z + (Math.random() - 0.5) * 0.95,
        vx: (Math.random() - 0.5) * 1.4,
        vy: 1.45 + Math.random() * 2.2,
        vz: (Math.random() - 0.5) * 1.4,
        life: 0.78 + Math.random() * 0.58,
        startScale: 1.25 + Math.random() * 0.9,
        endScale: 3.1 + Math.random() * 1.2,
        color: 0x0b141a,
        additive: false,
        alpha: 0.68,
        gravity: 0.4,
        drag: 0.97,
      });
    }
    const glowCount = Math.round(6 * intensity);
    for (let i = 0; i < glowCount; i++) {
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 0.75,
        y: 0.35 + Math.random() * 1.2,
        z: z + (Math.random() - 0.5) * 0.75,
        vx: (Math.random() - 0.5) * 1.8,
        vy: 2.0 + Math.random() * 2.4,
        vz: (Math.random() - 0.5) * 1.8,
        life: 0.55 + Math.random() * 0.4,
        startScale: 0.55,
        endScale: 0.06,
        color: accentColor,
        additive: true,
        alpha: 0.92,
        drag: 0.96,
      });
    }
  }

  spawnBushRustle(x: number, z: number): void {
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 0.85,
        y: 0.65 + Math.random() * 0.4,
        z: z + (Math.random() - 0.5) * 0.85,
        vx: Math.cos(a) * (1.2 + Math.random() * 1.8),
        vy: 1.6 + Math.random() * 1.6,
        vz: Math.sin(a) * (1.2 + Math.random() * 1.8),
        life: 0.5 + Math.random() * 0.3,
        startScale: 0.38,
        endScale: 0.1,
        color: i % 2 === 0 ? 0x2a7a78 : 0x39ff88,
        additive: i % 2 !== 0,
        gravity: -4.8,
        drag: 0.93,
      });
    }
  }

  update(dt: number): void {
    const dragPow = dt * 60;

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.sprite.visible = false;
        this.activeParticles = Math.max(0, this.activeParticles - 1);
        continue;
      }
      const t = p.age / p.life;
      const damp = Math.pow(p.drag, dragPow);
      p.vx *= damp;
      p.vz *= damp;
      p.vy = p.vy * damp + p.gravity * dt;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y = Math.max(0.06, p.sprite.position.y + p.vy * dt);
      p.sprite.position.z += p.vz * dt;
      const sc = p.startScale + (p.endScale - p.startScale) * t;
      p.sprite.scale.set(sc, sc, 1);
      (p.sprite.material as THREE.SpriteMaterial).opacity = p.baseAlpha * (1 - t);
    }

    for (const a of this.slashArcs) {
      if (!a.active) continue;
      a.age += dt;
      if (a.age >= a.life) {
        a.active = false;
        a.mesh.visible = false;
        continue;
      }
      const t = a.age / a.life;
      a.mesh.rotation.y += dt * 4.8 * a.spinSign;
      a.mesh.scale.multiplyScalar(1 + dt * 1.55);
      (a.mesh.material as THREE.MeshBasicMaterial).opacity = 0.96 * (1 - t) * (1 - t);
    }

    for (const g of this.afterimages) {
      if (!g.active) continue;
      g.age += dt;
      if (g.age >= g.life) {
        g.active = false;
        g.mesh.visible = false;
        continue;
      }
      const t = g.age / g.life;
      g.mesh.position.y += dt * 0.35;
      (g.mesh.material as THREE.MeshBasicMaterial).opacity = 0.56 * (1 - t);
    }

    for (const s of this.shockwaves) {
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const t = s.age / s.life;
      s.mesh.scale.setScalar(0.2 + s.maxScale * t);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = 0.88 * (1 - t);
    }

    // Update Active Boss 3D WAVY RAY!
    if (this.wavyRay.active) {
      const r = this.wavyRay;
      r.age += dt;
      if (r.age >= r.duration) {
        r.active = false;
        this.wavyBeamPrimary.visible = false;
        this.wavyBeamHelix.visible = false;
        this.wavyBeamCore.visible = false;
      } else {
        const grow = Math.min(1, r.age / 0.16);
        const fade = r.age > r.duration * 0.55 ? Math.max(0, 1 - (r.age - r.duration * 0.55) / (r.duration * 0.45)) : 1;
        const curLen = r.length * grow;
        const phase = r.age * r.speed;

        this.writeWaveRibbon(
          this.wavyBeamPrimary,
          r.originX,
          1.45,
          r.originZ,
          r.dirX,
          r.dirZ,
          curLen,
          0.38 * fade + 0.08,
          r.amplitude,
          r.frequency,
          phase,
          0.2
        );
        this.writeWaveRibbon(
          this.wavyBeamHelix,
          r.originX,
          1.45,
          r.originZ,
          r.dirX,
          r.dirZ,
          curLen,
          0.25 * fade + 0.06,
          r.amplitude * 1.25,
          r.frequency * 1.12,
          phase + Math.PI,
          -0.24
        );
        this.writeWaveRibbon(
          this.wavyBeamCore,
          r.originX,
          1.48,
          r.originZ,
          r.dirX,
          r.dirZ,
          curLen,
          0.14 * fade + 0.03,
          r.amplitude,
          r.frequency,
          phase,
          0.14
        );

        (this.wavyBeamPrimary.material as THREE.MeshBasicMaterial).opacity = 0.96 * fade;
        (this.wavyBeamHelix.material as THREE.MeshBasicMaterial).opacity = 0.8 * fade;
        (this.wavyBeamCore.material as THREE.MeshBasicMaterial).opacity = 1.0 * fade;

        if (fade > 0.35 && Math.random() < 0.78) {
          const sd = Math.random() * curLen;
          const perpX = -r.dirZ;
          const perpZ = r.dirX;
          const lat = Math.sin(sd * r.frequency - phase) * r.amplitude;
          this.spawnParticle({
            x: r.originX + r.dirX * sd + perpX * lat,
            y: 1.35 + (Math.random() - 0.5) * 0.45,
            z: r.originZ + r.dirZ * sd + perpZ * lat,
            vx: (Math.random() - 0.5) * 3.2,
            vy: 0.9 + Math.random() * 1.6,
            vz: (Math.random() - 0.5) * 3.2,
            life: 0.25,
            startScale: 0.42,
            endScale: 0.04,
            color: Math.random() < 0.5 ? 0xff3b6b : 0xb84dff,
            additive: true,
          });
        }
      }
    }
  }
}
