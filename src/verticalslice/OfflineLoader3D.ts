import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * 100% Offline Binary Asset Loader for WebGL2 + Android WebView (file:///android_asset/www/).
 * Uses XMLHttpRequest(arraybuffer) instead of fetch() so ZERO INTERNET permission is ever needed on Android!
 */
export function loadBinaryOffline(url: string): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.responseType = 'arraybuffer';
    xhr.onload = () => {
      if (xhr.status === 200 || xhr.status === 0) {
        if (xhr.response && (xhr.response as ArrayBuffer).byteLength > 0) {
          resolve(xhr.response as ArrayBuffer);
          return;
        }
      }
      reject(new Error(`Offline binary load failed (${xhr.status}) for ${url}`));
    };
    xhr.onerror = () => reject(new Error(`XHR error loading ${url}`));
    xhr.send();
  });
}

export function loadImageTextureOffline(
  url: string,
  opts: { srgb?: boolean; repeat?: boolean; anisotropy?: number } = {}
): Promise<THREE.Texture> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const tex = new THREE.Texture(img);
      tex.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      tex.anisotropy = opts.anisotropy ?? 8;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      if (opts.repeat) {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
      }
      tex.needsUpdate = true;
      resolve(tex);
    };
    img.onerror = () => {
      const fb = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
      fb.needsUpdate = true;
      resolve(fb);
    };
    img.src = url;
  });
}

export class OfflineAssetBank3D {
  private gltfLoader = new GLTFLoader();
  private rgbeLoader = new RGBELoader();
  private glbCache = new Map<string, GLTF>();
  private texCache = new Map<string, THREE.Texture>();
  public envMap: THREE.Texture | null = null;

  // Procedural tiny VFX sprite textures (strictly for sparks, mist, glow, leaves!)
  public glowHalo!: THREE.CanvasTexture;
  public mistPuff!: THREE.CanvasTexture;
  public moonShaftTex!: THREE.CanvasTexture;
  public slashArcTex!: THREE.CanvasTexture;
  public leafTex!: THREE.CanvasTexture;

  private maxAniso = 4;

  async preloadVerticalSlice(
    renderer: THREE.WebGLRenderer,
    onProgress?: (fraction: number) => void
  ): Promise<void> {
    this.maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.buildTinyVfxTextures();

    const glbList: Array<[string, string]> = [
      ['green_reaper', './models/green_reaper.glb'],
      ['boss_warden', './models/boss_warden.glb'],
      ['witch_violet', './models/witch_violet.glb'],
      ['witch_yellow', './models/witch_yellow.glb'],
      ['witch_cyan', './models/witch_cyan.glb'],
      ['prop_smoke_soul', './models/prop_smoke_soul.glb'],
      ['prop_crypt', './models/prop_crypt.glb'],
      ['prop_dead_tree_a', './models/prop_dead_tree_a.glb'],
      ['prop_dead_tree_b', './models/prop_dead_tree_b.glb'],
      ['prop_tombstone_arch', './models/prop_tombstone_arch.glb'],
      ['prop_tombstone_cross', './models/prop_tombstone_cross.glb'],
      ['prop_lantern_post', './models/prop_lantern_post.glb'],
      ['prop_iron_fence', './models/prop_iron_fence.glb'],
      ['prop_bush', './models/prop_bush.glb'],
      ['prop_stone_bridge', './models/prop_stone_bridge.glb'],
      ['prop_coffin_chest', './models/prop_coffin_chest.glb'],
      ['prop_moss_rock_a', './models/prop_moss_rock_a.glb'],
      ['prop_moss_rock_b', './models/prop_moss_rock_b.glb'],
    ];

    const texList: Array<[string, string, boolean]> = [
      ['terrain_mud_diff', './textures/pbr/terrain_mud_diff.jpg', true],
      ['terrain_mud_nor', './textures/pbr/terrain_mud_nor.jpg', false],
      ['terrain_mud_arm', './textures/pbr/terrain_mud_arm.jpg', false],
      ['terrain_cobble_diff', './textures/pbr/terrain_cobble_diff.jpg', true],
      ['terrain_cobble_nor', './textures/pbr/terrain_cobble_nor.jpg', false],
      ['terrain_cobble_arm', './textures/pbr/terrain_cobble_arm.jpg', false],
      ['terrain_moss_diff', './textures/pbr/terrain_moss_diff.jpg', true],
      ['terrain_moss_nor', './textures/pbr/terrain_moss_nor.jpg', false],
      ['terrain_moss_arm', './textures/pbr/terrain_moss_arm.jpg', false],
    ];

    const total = glbList.length + texList.length + 1;
    let done = 0;
    const tick = () => {
      done++;
      onProgress?.(done / total);
    };

    // 1. Load Real CC0 Night Moonlit HDRI into PMREM Environment Map (IBL!)
    try {
      const hdrBuf = await loadBinaryOffline('./textures/hdri/dikhololo_night_1k.hdr');
      const hdrData = this.rgbeLoader.parse(hdrBuf);
      const dataTex = new THREE.DataTexture(
        hdrData.data,
        hdrData.width,
        hdrData.height,
        THREE.RGBAFormat,
        hdrData.type
      );
      dataTex.mapping = THREE.EquirectangularReflectionMapping;
      dataTex.colorSpace = THREE.LinearSRGBColorSpace;
      dataTex.magFilter = THREE.LinearFilter;
      dataTex.minFilter = THREE.LinearFilter;
      dataTex.needsUpdate = true;

      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      this.envMap = pmrem.fromEquirectangular(dataTex).texture;
      dataTex.dispose();
      pmrem.dispose();
    } catch (e) {
      console.warn('HDRI IBL fallback:', e);
    }
    tick();

    // 2. Load Poly Haven CC0 Terrain PBR Texture Maps
    await Promise.all(
      texList.map(async ([key, url, srgb]) => {
        const tex = await loadImageTextureOffline(url, { srgb, repeat: true, anisotropy: this.maxAniso });
        this.texCache.set(key, tex);
        tick();
      })
    );

    // 3. Load all Real 3D PBR & Rigged GLB Models offline
    for (const [key, url] of glbList) {
      const buf = await loadBinaryOffline(url);
      const gltf = await new Promise<GLTF>((resolve, reject) => {
        this.gltfLoader.parse(buf, './models/', resolve, reject);
      });
      this.prepareModelMaterials(
        gltf.scene,
        key.startsWith('green_') || key.startsWith('witch_') || key.startsWith('boss_')
      );
      this.glbCache.set(key, gltf);
      tick();
    }
  }

  private prepareModelMaterials(root: THREE.Object3D, isCharacter: boolean): void {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        // Only disable frustum culling on rigged SkinnedMesh characters; let static graveyard props cull cleanly!
        mesh.frustumCulled = !isCharacter;

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial;
          if (!std || !std.isMeshStandardMaterial) continue;
          if (std.map) std.map.anisotropy = this.maxAniso;
          if (std.normalMap) std.normalMap.anisotropy = this.maxAniso;

          // Ensure alpha-cutout tattered cloth & shredded gowns stay razor-crisp and cast ragged shadows!
          if (std.alphaTest > 0 || std.name.includes('Tattered') || std.name.includes('Shredded')) {
            std.alphaTest = 0.45;
            std.transparent = false;
            std.side = THREE.DoubleSide;
            std.depthWrite = true;
          }

          // Pure velvet pitch-black living-shadow materials for Shadow Witches (ZERO grey/plastic specular!)
          if (std.name.includes('WitchShadowInk') || std.name.includes('WitchShreddedDress')) {
            std.color.setHex(0x030306);
            std.roughness = 1.0;
            std.metalness = 0.0;
            std.envMapIntensity = 0.0;
          } else {
            std.envMapIntensity = isCharacter ? 0.72 : 0.65;
          }
        }
      }
    });
  }

  getTexture(key: string): THREE.Texture {
    return this.texCache.get(key)!;
  }

  getGLTF(key: string): GLTF {
    return this.glbCache.get(key)!;
  }

  cloneProp(key: string): THREE.Object3D {
    const gltf = this.glbCache.get(key);
    if (!gltf) return new THREE.Group();
    const cloned = gltf.scene.clone(true);
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    return cloned;
  }

  cloneRiggedCharacter(key: string): { scene: THREE.Object3D; animations: THREE.AnimationClip[] } {
    const gltf = this.glbCache.get(key)!;
    const cloned = SkeletonUtils.clone(gltf.scene);
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
      }
    });
    return { scene: cloned, animations: gltf.animations };
  }

  /** Subtle stylized Fresnel rim accent shader so dark silhouettes separate cleanly on mobile screens. */
  applySubtleRimHighlight(
    root: THREE.Object3D,
    rimColorHex: number,
    rimStrength = 0.55,
    opts: { rimPower?: number; shadowInkOnly?: boolean } = {}
  ): void {
    const rimCol = new THREE.Color(rimColorHex);
    const rimPower = opts.rimPower ?? 2.9;
    const patched = new Set<THREE.Material>();
    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const clonedMats: THREE.Material[] = [];
      let didClone = false;

      for (const mat of mats) {
        if (!mat) {
          clonedMats.push(mat);
          continue;
        }
        // Clone character material per instance so Violet/Yellow/Cyan Witches keep independent rim colors!
        const workMat = mat.clone();
        clonedMats.push(workMat);
        didClone = true;

        if (patched.has(workMat)) continue;
        patched.add(workMat);
        const std = workMat as THREE.MeshStandardMaterial;
        if (!std.isMeshStandardMaterial) continue;
        // Skip strongly glowing emissive eyes/blades/flames so they stay pure!
        if (std.emissiveIntensity > 1.2) continue;

        if (opts.shadowInkOnly) {
          // Living-shadow Witch: crush direct diffuse wash into pure pitch-black velvet ink + sharp spectral edge rim!
          std.color.setHex(0x020205);
          std.roughness = 1.0;
          std.metalness = 0.0;
          std.envMapIntensity = 0.0;
          const origCompile = std.onBeforeCompile;
          std.onBeforeCompile = (shader, renderer) => {
            origCompile?.(shader, renderer);
            shader.uniforms.uRimColor = { value: rimCol };
            shader.uniforms.uRimStrength = { value: rimStrength };
            shader.fragmentShader = shader.fragmentShader
              .replace(
                '#include <common>',
                `#include <common>
                uniform vec3 uRimColor;
                uniform float uRimStrength;`
              )
              .replace(
                '#include <dithering_fragment>',
                `float sFres = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), ${rimPower.toFixed(2)});
                // Pure pitch-black shadow core (0.008) with razor-thin glowing variant silhouette edge!
                gl_FragColor.rgb = vec3(0.006, 0.006, 0.011) + uRimColor * sFres * uRimStrength;
                #include <dithering_fragment>`
              );
          };
          std.customProgramCacheKey = () => `shadow-ink-${rimColorHex}-${rimStrength}-${rimPower}`;
          std.needsUpdate = true;
        } else {
          const origCompile = std.onBeforeCompile;
          std.onBeforeCompile = (shader, renderer) => {
            origCompile?.(shader, renderer);
            shader.uniforms.uRimColor = { value: rimCol };
            shader.uniforms.uRimStrength = { value: rimStrength };
            shader.fragmentShader = shader.fragmentShader
              .replace(
                '#include <common>',
                `#include <common>
                uniform vec3 uRimColor;
                uniform float uRimStrength;`
              )
              .replace(
                '#include <emissivemap_fragment>',
                `#include <emissivemap_fragment>
                float fresnelRim = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), ${rimPower.toFixed(2)});
                totalEmissiveRadiance += uRimColor * fresnelRim * uRimStrength;`
              );
          };
          std.customProgramCacheKey = () => `rim-${rimColorHex}-${rimStrength}-${rimPower}`;
          std.needsUpdate = true;
        }
      }
      if (didClone) {
        mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
      }
    });
  }

  /**
   * Instantiates the real sculpted 3D Swirling Smoke Soul (`prop_smoke_soul.glb`) with a live animated
   * scrolling FBM ethereal ectoplasm smoke shader + pitch-black recessed hollow eyes & wailing mouth!
   */
  createSwirlingSmokeSoul(): { group: THREE.Group; update: (t: number) => void } {
    const group = new THREE.Group();
    const model = this.cloneProp('prop_smoke_soul');
    const timeUniform = { value: 0 };

    const makeSmokeMat = (isWisp: boolean) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: isWisp ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: {
          uTime: timeUniform,
          uCoreCol: { value: new THREE.Color(isWisp ? 0x38ff98 : 0xb2ffe0) },
          uEdgeCol: { value: new THREE.Color(isWisp ? 0x0ed474 : 0x1ce882) },
          uBaseAlpha: { value: isWisp ? 0.44 : 0.84 },
        },
        vertexShader: /* glsl */ `
          uniform float uTime;
          varying vec3 vNorm;
          varying vec3 vView;
          varying vec3 vLocal;
          void main() {
            vec3 p = position;
            // Subtle organic rising ghostly smoke undulation!
            float tailW = smoothstep(0.28, -0.65, p.y);
            p.x += sin(p.y * 5.2 - uTime * 3.1) * 0.055 * tailW;
            p.z += cos(p.y * 4.7 - uTime * 2.6) * 0.045 * tailW;
            vLocal = p;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            vNorm = normalize(normalMatrix * normal);
            vView = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          precision highp float;
          uniform float uTime;
          uniform vec3 uCoreCol;
          uniform vec3 uEdgeCol;
          uniform float uBaseAlpha;
          varying vec3 vNorm;
          varying vec3 vView;
          varying vec3 vLocal;

          float h21(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          float sn(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x),
                       mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
          }
          void main() {
            float ndv = clamp(abs(dot(normalize(vNorm), normalize(vView))), 0.0, 1.0);
            float rim = pow(1.0 - ndv, 1.55);
            vec2 uvFlow = vec2(atan(vLocal.z, vLocal.x) * 1.4, vLocal.y * 3.8 - uTime * 1.35);
            float smoke = sn(uvFlow) * 0.65 + sn(uvFlow * 2.2 + vec2(3.1, -uTime * 1.9)) * 0.35;
            float tailFade = smoothstep(-0.72, -0.10, vLocal.y);
            vec3 col = mix(uCoreCol, uEdgeCol, rim * 0.78 + (1.0 - smoke) * 0.35);
            col *= (0.72 + rim * 0.62 + smoke * 0.26);
            float alpha = clamp((uBaseAlpha * (0.45 + smoke * 0.65) + rim * 0.32) * (0.25 + 0.75 * tailFade), 0.0, 0.94);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });

    const bodyMat = makeSmokeMat(false);
    const wispMat = makeSmokeMat(true);
    const voidMat = new THREE.MeshBasicMaterial({ color: 0x020504 });

    let wispsObj: THREE.Object3D | null = null;
    model.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const m = obj as THREE.Mesh;
      m.castShadow = false;
      m.receiveShadow = false;
      if (m.name.includes('FaceVoid') || m.name.includes('Sphere')) {
        m.material = voidMat;
        m.renderOrder = 2;
      } else if (m.name.includes('Wisp')) {
        m.material = wispMat;
        m.renderOrder = 3;
        wispsObj = m;
      } else {
        m.material = bodyMat;
        m.renderOrder = 1;
      }
    });

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowHalo,
        color: 0x32f090,
        transparent: true,
        opacity: 0.20,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    halo.scale.set(1.45, 1.85, 1);
    halo.position.y = 0.08;

    group.add(model, halo);
    return {
      group,
      update: (t: number) => {
        timeUniform.value = t;
        if (wispsObj) wispsObj.rotation.y = Math.sin(t * 1.1) * 0.25;
      },
    };
  }

  private buildTinyVfxTextures(): void {
    // 1. Soft radial glow halo (sparks, fireflies, spell cores)
    {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d')!;
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.28, 'rgba(255,255,255,0.62)');
      g.addColorStop(0.65, 'rgba(255,255,255,0.14)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
      this.glowHalo = new THREE.CanvasTexture(c);
      this.glowHalo.colorSpace = THREE.SRGBColorSpace;
    }

    // 2. Soft drifting graveyard ground mist puff
    {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      const puffs = [
        [128, 128, 112, 0.32],
        [82, 112, 82, 0.24],
        [174, 140, 86, 0.24],
        [124, 170, 74, 0.20],
        [146, 86, 72, 0.20],
      ];
      for (const [px, py, r, a] of puffs) {
        const g = ctx.createRadialGradient(px, py, 6, px, py, r);
        g.addColorStop(0, `rgba(170, 212, 245, ${a})`);
        g.addColorStop(0.55, `rgba(92, 138, 178, ${a * 0.42})`);
        g.addColorStop(1, 'rgba(20, 36, 56, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 256, 256);
      }
      this.mistPuff = new THREE.CanvasTexture(c);
      this.mistPuff.colorSpace = THREE.SRGBColorSpace;
    }

    // 3. Diagonal volumetric pale-blue moonlight shaft
    {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      const gh = ctx.createLinearGradient(0, 0, 128, 0);
      gh.addColorStop(0, 'rgba(155,205,255,0)');
      gh.addColorStop(0.35, 'rgba(155,205,255,0.34)');
      gh.addColorStop(0.5, 'rgba(205,232,255,0.58)');
      gh.addColorStop(0.65, 'rgba(155,205,255,0.34)');
      gh.addColorStop(1, 'rgba(155,205,255,0)');
      ctx.fillStyle = gh;
      ctx.fillRect(0, 0, 128, 256);
      ctx.globalCompositeOperation = 'destination-in';
      const gv = ctx.createLinearGradient(0, 0, 0, 256);
      gv.addColorStop(0, 'rgba(0,0,0,0)');
      gv.addColorStop(0.22, 'rgba(0,0,0,1)');
      gv.addColorStop(0.76, 'rgba(0,0,0,0.82)');
      gv.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gv;
      ctx.fillRect(0, 0, 128, 256);
      this.moonShaftTex = new THREE.CanvasTexture(c);
      this.moonShaftTex.colorSpace = THREE.SRGBColorSpace;
    }

    // 4. Cold-emerald crescent scythe slash VFX trail
    {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      ctx.save();
      ctx.translate(128, 128);
      for (let layer = 0; layer < 3; layer++) {
        ctx.beginPath();
        ctx.arc(0, 0, 112 - layer * 6, -Math.PI * 0.66, Math.PI * 0.66, false);
        ctx.arc(0, 0, 68 + layer * 12, Math.PI * 0.62, -Math.PI * 0.62, true);
        ctx.closePath();
        const grad = ctx.createLinearGradient(-40, -110, 110, 110);
        grad.addColorStop(0, 'rgba(34, 245, 138, 0.0)');
        grad.addColorStop(0.45, layer === 2 ? 'rgba(220, 255, 240, 0.88)' : 'rgba(34, 245, 138, 0.72)');
        grad.addColorStop(1, 'rgba(255, 255, 255, 1.0)');
        ctx.fillStyle = grad;
        ctx.fill();
      }
      ctx.restore();
      this.slashArcTex = new THREE.CanvasTexture(c);
      this.slashArcTex.colorSpace = THREE.SRGBColorSpace;
    }

    // 5. Tiny falling dead autumn/graveyard leaf VFX
    {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#4f3c2d';
      ctx.beginPath();
      ctx.moveTo(32, 8);
      ctx.quadraticCurveTo(50, 24, 38, 52);
      ctx.lineTo(32, 58);
      ctx.lineTo(26, 52);
      ctx.quadraticCurveTo(14, 24, 32, 8);
      ctx.fill();
      this.leafTex = new THREE.CanvasTexture(c);
      this.leafTex.colorSpace = THREE.SRGBColorSpace;
    }
  }
}
