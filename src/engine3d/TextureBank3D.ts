import * as THREE from 'three';

/**
 * 100% Offline Texture Preloader for Green Reaper HD-2.5D / 3D Engine.
 * Uses native HTMLImageElement (works reliably over file:///android_asset/ with ZERO INTERNET permission!).
 */
export class TextureBank3D {
  private map = new Map<string, THREE.Texture>();
  private maxAniso = 4;

  // Procedural soft utility textures
  public contactShadow!: THREE.CanvasTexture;
  public glowHalo!: THREE.CanvasTexture;
  public mistSheet!: THREE.CanvasTexture;
  public slashCrescent!: THREE.CanvasTexture;
  public moonShaft!: THREE.CanvasTexture;
  public cryptRuneSeal!: THREE.CanvasTexture;

  private readonly manifest: Array<{ key: string; url: string; srgb: boolean; repeat?: boolean }> = [
    // Multi-layer 3D Terrain PBR textures (1024x1024 seamless + normal maps)
    { key: 'tile_soil', url: './assets/tile_soil.jpg', srgb: true, repeat: true },
    { key: 'tile_soil_n', url: './assets/tile_soil_n.jpg', srgb: false, repeat: true },
    { key: 'tile_ground', url: './assets/tile_ground.jpg', srgb: true, repeat: true },
    { key: 'tile_ground_n', url: './assets/tile_ground_n.jpg', srgb: false, repeat: true },
    { key: 'tex_bridge_stone', url: './assets/tex_bridge_stone.jpg', srgb: true, repeat: false },
    { key: 'tex_bridge_stone_n', url: './assets/tex_bridge_stone_n.jpg', srgb: false, repeat: false },
    { key: 'tex_bridge_wood', url: './assets/tex_bridge_wood.jpg', srgb: true, repeat: false },
    { key: 'tex_bridge_wood_n', url: './assets/tex_bridge_wood_n.jpg', srgb: false, repeat: false },

    // Green Reaper 4-Pose AAA 3D Renders + Selective HDR Emissive Masks
    { key: 'reaper_idle', url: './assets/reaper3d_idle.png', srgb: true },
    { key: 'reaper_idle_e', url: './assets/reaper3d_idle_e.jpg', srgb: true },
    { key: 'reaper_run', url: './assets/reaper3d_run.png', srgb: true },
    { key: 'reaper_run_e', url: './assets/reaper3d_run_e.jpg', srgb: true },
    { key: 'reaper_lunge', url: './assets/reaper3d_lunge.png', srgb: true },
    { key: 'reaper_lunge_e', url: './assets/reaper3d_lunge_e.jpg', srgb: true },
    { key: 'reaper_back', url: './assets/reaper3d_back.png', srgb: true },
    { key: 'reaper_back_e', url: './assets/reaper3d_back_e.jpg', srgb: true },
    { key: 'reaper_scythe', url: './assets/reaper_scythe.png', srgb: true },
    { key: 'reaper_scythe_e', url: './assets/reaper_scythe_e.jpg', srgb: true },

    // Shadow Witches 3 Variants + Selective HDR Emissive Masks
    { key: 'witch_violet', url: './assets/witch3d_violet.png', srgb: true },
    { key: 'witch_violet_e', url: './assets/witch3d_violet_e.jpg', srgb: true },
    { key: 'witch_yellow', url: './assets/witch3d_yellow.png', srgb: true },
    { key: 'witch_yellow_e', url: './assets/witch3d_yellow_e.jpg', srgb: true },
    { key: 'witch_teal', url: './assets/witch3d_teal.png', srgb: true },
    { key: 'witch_teal_e', url: './assets/witch3d_teal_e.jpg', srgb: true },

    // Faceless Warden Boss 3 Views + Crimson Crystal Emissive Masks
    { key: 'warden_front', url: './assets/warden3d_front.png', srgb: true },
    { key: 'warden_front_e', url: './assets/warden3d_front_e.jpg', srgb: true },
    { key: 'warden_side', url: './assets/warden3d_side.png', srgb: true },
    { key: 'warden_side_e', url: './assets/warden3d_side_e.jpg', srgb: true },
    { key: 'warden_back', url: './assets/warden3d_back.png', srgb: true },
    { key: 'warden_back_e', url: './assets/warden3d_back_e.jpg', srgb: true },

    // Objectives & Collectibles
    { key: 'smoke_soul', url: './assets/smoke_soul.png', srgb: true },
    { key: 'chest_closed', url: './assets/chest_closed.png', srgb: true },
    { key: 'chest_open', url: './assets/chest_open.png', srgb: true },

    // High-Res Gothic Graveyard Props & Architecture
    { key: 'crypt_mausoleum', url: './assets/crypt_mausoleum.png', srgb: true },
    { key: 'prop_tree_1', url: './assets/prop_tree_1.png', srgb: true },
    { key: 'prop_tree_2', url: './assets/prop_tree_2.png', srgb: true },
    { key: 'prop_bush_1', url: './assets/prop_bush_1.png', srgb: true },
    { key: 'prop_bush_2', url: './assets/prop_bush_2.png', srgb: true },
    { key: 'prop_cross', url: './assets/prop_cross.png', srgb: true },
    { key: 'prop_tomb_arch', url: './assets/prop_tomb_arch.png', srgb: true },
    { key: 'prop_tomb_twin', url: './assets/prop_tomb_twin.png', srgb: true },
    { key: 'prop_fence', url: './assets/prop_fence.png', srgb: true },
    { key: 'prop_lantern', url: './assets/prop_lantern.png', srgb: true },
    { key: 'prop_lantern_e', url: './assets/prop_lantern_e.jpg', srgb: true },
    { key: 'prop_pillar_urn', url: './assets/prop_pillar_urn.png', srgb: true },
  ];

  async preloadAll(renderer: THREE.WebGLRenderer, onProgress?: (fraction: number) => void): Promise<void> {
    this.maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.buildProceduralUtilities();

    let loaded = 0;
    const total = this.manifest.length;

    await Promise.all(
      this.manifest.map(
        (item) =>
          new Promise<void>((resolve) => {
            const img = new Image();
            img.onload = () => {
              const tex = new THREE.Texture(img);
              tex.colorSpace = item.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
              tex.anisotropy = this.maxAniso;
              tex.minFilter = THREE.LinearMipmapLinearFilter;
              tex.magFilter = THREE.LinearFilter;
              tex.generateMipmaps = true;
              if (item.repeat) {
                tex.wrapS = THREE.RepeatWrapping;
                tex.wrapT = THREE.RepeatWrapping;
              } else {
                tex.wrapS = THREE.ClampToEdgeWrapping;
                tex.wrapT = THREE.ClampToEdgeWrapping;
              }
              tex.userData.aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
              tex.userData.width = img.naturalWidth;
              tex.userData.height = img.naturalHeight;
              tex.needsUpdate = true;
              this.map.set(item.key, tex);
              loaded++;
              onProgress?.(loaded / total);
              resolve();
            };
            img.onerror = () => {
              // Fallback 4x4 blank texture so offline execution never hangs
              const fallback = new THREE.DataTexture(new Uint8Array(64), 4, 4);
              fallback.userData.aspect = 1;
              fallback.needsUpdate = true;
              this.map.set(item.key, fallback);
              loaded++;
              onProgress?.(loaded / total);
              resolve();
            };
            img.src = item.url;
          })
      )
    );
  }

  get(key: string): THREE.Texture {
    const t = this.map.get(key);
    if (!t) {
      const fb = new THREE.DataTexture(new Uint8Array(16), 2, 2);
      fb.userData.aspect = 1;
      fb.needsUpdate = true;
      return fb;
    }
    return t;
  }

  aspect(key: string): number {
    return (this.map.get(key)?.userData?.aspect as number) || 1;
  }

  private buildProceduralUtilities(): void {
    // 1. Soft dark ambient-occlusion contact shadow decal
    {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d')!;
      const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
      g.addColorStop(0, 'rgba(2, 6, 10, 0.88)');
      g.addColorStop(0.55, 'rgba(3, 8, 12, 0.52)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
      this.contactShadow = new THREE.CanvasTexture(c);
    }

    // 2. Crisp HDR glow halo sprite
    {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d')!;
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
      g.addColorStop(0.28, 'rgba(255, 255, 255, 0.65)');
      g.addColorStop(0.62, 'rgba(255, 255, 255, 0.16)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
      this.glowHalo = new THREE.CanvasTexture(c);
      this.glowHalo.colorSpace = THREE.SRGBColorSpace;
    }

    // 3. Soft layered billowing graveyard mist sheet
    {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, 256, 256);
      const puffs = [
        [128, 128, 110, 0.34],
        [82, 110, 82, 0.28],
        [172, 138, 86, 0.28],
        [120, 168, 76, 0.24],
        [146, 86, 72, 0.24],
      ];
      for (const [px, py, r, a] of puffs) {
        const g = ctx.createRadialGradient(px, py, 4, px, py, r);
        g.addColorStop(0, `rgba(128, 224, 218, ${a})`);
        g.addColorStop(0.55, `rgba(74, 152, 162, ${a * 0.42})`);
        g.addColorStop(1, 'rgba(20, 48, 56, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 256, 256);
      }
      this.mistSheet = new THREE.CanvasTexture(c);
      this.mistSheet.colorSpace = THREE.SRGBColorSpace;
    }

    // 4. Razor-sharp Hades/Supercell energy scythe slash crescent ribbon!
    {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, 256, 256);
      ctx.save();
      ctx.translate(128, 128);
      for (let layer = 0; layer < 3; layer++) {
        ctx.beginPath();
        const rOuter = 112 - layer * 5;
        const rInner = 64 + layer * 13;
        ctx.arc(0, 0, rOuter, -Math.PI * 0.68, Math.PI * 0.68, false);
        ctx.arc(0, 0, rInner, Math.PI * 0.64, -Math.PI * 0.64, true);
        ctx.closePath();
        const grad = ctx.createLinearGradient(-40, -110, 110, 110);
        if (layer === 0) {
          grad.addColorStop(0, 'rgba(57, 255, 136, 0.0)');
          grad.addColorStop(0.45, 'rgba(57, 255, 136, 0.55)');
          grad.addColorStop(0.85, 'rgba(130, 255, 180, 0.92)');
          grad.addColorStop(1, 'rgba(255, 255, 255, 0.98)');
        } else if (layer === 1) {
          grad.addColorStop(0, 'rgba(57, 255, 136, 0.0)');
          grad.addColorStop(0.55, 'rgba(120, 255, 185, 0.85)');
          grad.addColorStop(1, 'rgba(255, 255, 255, 1.0)');
        } else {
          grad.addColorStop(0, 'rgba(255, 255, 255, 0.0)');
          grad.addColorStop(0.65, 'rgba(220, 255, 238, 0.95)');
          grad.addColorStop(1, 'rgba(255, 255, 255, 1.0)');
        }
        ctx.fillStyle = grad;
        ctx.fill();
      }
      ctx.restore();
      this.slashCrescent = new THREE.CanvasTexture(c);
      this.slashCrescent.colorSpace = THREE.SRGBColorSpace;
    }

    // 5. Diagonal volumetric moonlight shaft gradient
    {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      const gH = ctx.createLinearGradient(0, 0, 128, 0);
      gH.addColorStop(0, 'rgba(165, 245, 255, 0)');
      gH.addColorStop(0.35, 'rgba(165, 245, 255, 0.35)');
      gH.addColorStop(0.5, 'rgba(200, 255, 250, 0.55)');
      gH.addColorStop(0.65, 'rgba(165, 245, 255, 0.35)');
      gH.addColorStop(1, 'rgba(165, 245, 255, 0)');
      ctx.fillStyle = gH;
      ctx.fillRect(0, 0, 128, 256);

      // Vertical fade at top & bottom
      ctx.globalCompositeOperation = 'destination-in';
      const gV = ctx.createLinearGradient(0, 0, 0, 256);
      gV.addColorStop(0, 'rgba(0,0,0,0)');
      gV.addColorStop(0.25, 'rgba(0,0,0,1)');
      gV.addColorStop(0.75, 'rgba(0,0,0,0.85)');
      gV.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gV;
      ctx.fillRect(0, 0, 128, 256);
      this.moonShaft = new THREE.CanvasTexture(c);
      this.moonShaft.colorSpace = THREE.SRGBColorSpace;
    }

    // 6. Ancient weathered gothic arcane summoning rune seal for Central Crypt sanctum
    {
      const s = 512;
      const c = document.createElement('canvas');
      c.width = s;
      c.height = s;
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, s, s);
      const cx = s / 2;
      const cy = s / 2;

      // Subtle misty violet-teal floor sheen
      const bg = ctx.createRadialGradient(cx, cy, 45, cx, cy, 245);
      bg.addColorStop(0, 'rgba(130, 40, 180, 0.14)');
      bg.addColorStop(0.65, 'rgba(42, 160, 170, 0.10)');
      bg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, s, s);

      // Broken weathered outer & inner carved rune rings
      const drawWeatheredRing = (r: number, lw: number, col: string, segs: number, dashSkip: number) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = lw;
        for (let i = 0; i < segs; i++) {
          if (i % dashSkip === 0) continue;
          const a0 = (i / segs) * Math.PI * 2 + 0.02;
          const a1 = ((i + 0.82) / segs) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(cx, cy, r, a0, a1);
          ctx.stroke();
        }
      };

      drawWeatheredRing(232, 3.5, 'rgba(72, 224, 214, 0.42)', 24, 7);
      drawWeatheredRing(218, 2.0, 'rgba(72, 224, 214, 0.25)', 36, 5);
      drawWeatheredRing(162, 3.0, 'rgba(182, 74, 242, 0.40)', 20, 6);
      drawWeatheredRing(148, 1.8, 'rgba(182, 74, 242, 0.24)', 28, 7);

      // 16 carved gothic elder glyphs between outer & inner rings
      ctx.save();
      ctx.strokeStyle = 'rgba(128, 244, 232, 0.36)';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        ctx.save();
        ctx.translate(cx + Math.cos(ang) * 190, cy + Math.sin(ang) * 190);
        ctx.rotate(ang + Math.PI / 2);
        // Distinct angular elder rune stroke pattern per index
        ctx.beginPath();
        ctx.moveTo(0, -13);
        ctx.lineTo(0, 13);
        if (i % 3 === 0) {
          ctx.moveTo(-8, -7);
          ctx.lineTo(0, -13);
          ctx.lineTo(8, -7);
          ctx.moveTo(-6, 4);
          ctx.lineTo(7, -2);
        } else if (i % 3 === 1) {
          ctx.moveTo(-7, -10);
          ctx.lineTo(7, 2);
          ctx.lineTo(-6, 10);
        } else {
          ctx.moveTo(-8, -3);
          ctx.lineTo(8, -3);
          ctx.moveTo(0, -13);
          ctx.lineTo(8, 6);
        }
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // 8 faint compass cardinal wedges pointing toward crypt
      ctx.fillStyle = 'rgba(176, 86, 255, 0.26)';
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        ctx.save();
        ctx.translate(cx + Math.cos(ang) * 238, cy + Math.sin(ang) * 238);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(8, 0);
        ctx.lineTo(-6, -5);
        ctx.lineTo(-6, 5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      this.cryptRuneSeal = new THREE.CanvasTexture(c);
      this.cryptRuneSeal.colorSpace = THREE.SRGBColorSpace;
    }
  }
}
