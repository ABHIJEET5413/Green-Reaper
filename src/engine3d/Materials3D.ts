import * as THREE from 'three';
import type { TextureBank3D } from './TextureBank3D';

/**
 * AAA HD-2.5D / 3D Materials & Custom GLSL Shaders for Green Reaper:
 * - Multi-layer PBR Graveyard Terrain (Soil/Moss/Roots + Moonlit Cobblestones + Scorched Acid Banks + Real Shadows/Lights!)
 * - HDR Swirling Toxic Acid River Shader
 * - Textured Feet-Upward Spectral Smoke Dissolve Shader (REF-3!)
 * - 3D-Lit Studio Character/Prop Cards with Real Silhouette Shadow Casters
 */

export interface AcidShaderHandle {
  material: THREE.ShaderMaterial;
  update: (time: number) => void;
}

export function createAcidShaderMaterial(): AcidShaderHandle {
  const uniforms = {
    uTime: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vWorldXZ;
      varying vec2 vLocalUv;
      varying float vWaveH;
      void main() {
        vec4 localPos = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
        #endif
        vec4 worldPos = modelMatrix * localPos;
        float wave = sin(worldPos.x * 2.1 + uTime * 2.8) * 0.016
                   + cos(worldPos.z * 2.4 - uTime * 2.2) * 0.014;
        worldPos.y += wave;
        vWorldXZ = worldPos.xz;
        vLocalUv = uv;
        vWaveH = wave;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      varying vec2 vWorldXZ;
      varying vec2 vLocalUv;
      varying float vWaveH;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.04 + vec2(3.7, 1.9);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 wp = vWorldXZ * 0.85;
        vec2 warp = vec2(
          fbm(wp * 1.18 + vec2(uTime * 0.28, -uTime * 0.18)),
          fbm(wp * 1.18 + vec2(-uTime * 0.22, uTime * 0.24) + vec2(5.2, 1.3))
        );
        float flow = fbm(wp * 1.72 + warp * 1.45 + vec2(uTime * 0.14, uTime * 0.09));
        float veins = pow(clamp(1.0 - abs(flow * 2.0 - 1.0), 0.0, 1.0), 2.5);
        float hot = smoothstep(0.58, 0.85, fbm(wp * 2.8 - vec2(0.0, uTime * 0.46)));

        // True LINEAR-space saturated toxic emerald/jade palette (vivid radioactive green, zero pastel wash!)
        vec3 deepGreen = vec3(0.002, 0.045, 0.016);
        vec3 toxicJade = vec3(0.008, 0.26, 0.085);
        vec3 neonEmerald = vec3(0.025, 0.68, 0.22);
        vec3 limeCore = vec3(0.16, 0.96, 0.20);

        vec3 col = mix(deepGreen, toxicJade, smoothstep(0.14, 0.78, flow));
        col = mix(col, neonEmerald, veins * 0.88);
        col += limeCore * (hot * 0.38 + max(0.0, vWaveH * 3.2));

        // Soft organic shoreline feather on disc outer rim
        float radial = length(vLocalUv - vec2(0.5)) * 2.0;
        float shoreAlpha = smoothstep(1.0, 0.72, radial);
        // Subtle darker rim right at shoreline for recessed fluid depth
        col *= mix(0.45, 1.05, smoothstep(0.96, 0.50, radial));

        gl_FragColor = vec4(col, shoreAlpha * 0.96);
      }
    `,
  });

  return {
    material,
    update: (t: number) => {
      uniforms.uTime.value = t;
    },
  };
}

/**
 * Multi-layer PBR Graveyard Terrain Material (Soil/Moss/Roots + Cracked Moonlit Cobblestones + Scorched Acid Banks).
 * Extends MeshStandardMaterial via onBeforeCompile so it natively receives directional shadows,
 * dynamic cyan/emerald/crimson point lights, ACES tone mapping, and atmospheric FogExp2!
 */
export function createMultiLayerTerrainMaterial(
  soilTex: THREE.Texture,
  soilNorm: THREE.Texture,
  cobbleTex: THREE.Texture,
  cobbleNorm: THREE.Texture,
  splatTex: THREE.DataTexture,
  mapW: number,
  mapH: number
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: soilTex,
    normalMap: soilNorm,
    normalScale: new THREE.Vector2(1.15, 1.15),
    color: 0xd0e8ee,
    roughness: 0.84,
    metalness: 0.06,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSoilTex = { value: soilTex };
    shader.uniforms.uCobbleTex = { value: cobbleTex };
    shader.uniforms.uCobbleNorm = { value: cobbleNorm };
    shader.uniforms.uSplatTex = { value: splatTex };
    shader.uniforms.uMapSize = { value: new THREE.Vector2(mapW, mapH) };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTerrainWorldPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 terrainWp = modelMatrix * vec4(transformed, 1.0);
        vTerrainWorldPos = terrainWp.xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uSoilTex;
        uniform sampler2D uCobbleTex;
        uniform sampler2D uCobbleNorm;
        uniform sampler2D uSplatTex;
        uniform vec2 uMapSize;
        varying vec3 vTerrainWorldPos;

        float tHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float tNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(tHash(i), tHash(i + vec2(1.0, 0.0)), u.x),
            mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }`
      )
      .replace(
        '#include <map_fragment>',
        `
        vec2 wpXZ = vTerrainWorldPos.xz;
        vec2 splatUv = clamp(wpXZ / uMapSize, vec2(0.002), vec2(0.998));
        vec4 splat = texture2D(uSplatTex, splatUv);

        // Multi-scale world-space noise breaks up ANY tile repetition completely!
        float macroN = tNoise(wpXZ * 0.14) * 0.65 + tNoise(wpXZ * 0.36 + vec2(11.3, 4.7)) * 0.35;
        float fineN = tNoise(wpXZ * 1.15);

        // Sample soil at rotated second scale for extra organic detail
        vec2 soilUv1 = wpXZ * 0.16;
        vec2 soilUv2 = vec2(wpXZ.x * 0.11 - wpXZ.y * 0.06, wpXZ.x * 0.06 + wpXZ.y * 0.11);
        vec3 soilCol = mix(
          texture2D(uSoilTex, soilUv1).rgb,
          texture2D(uSoilTex, soilUv2).rgb,
          0.35
        );

        vec2 cobUv = wpXZ * 0.22;
        vec3 cobCol = texture2D(uCobbleTex, cobUv).rgb;

        // Blend mossy cobblestone paths & crypt plaza organically over wet dark soil
        float cobWeight = smoothstep(0.16, 0.72, splat.r + (macroN - 0.48) * 0.36);
        vec3 groundAlbedo = mix(soilCol * 1.24, cobCol * 1.12, cobWeight);

        // Rich moonlight / damp earth macro color modulation
        vec3 moonlightTint = mix(vec3(0.76, 0.88, 0.94), vec3(1.12, 1.18, 1.16), macroN);
        groundAlbedo *= moonlightTint;

        // Darken wet scorched rock embankment around acid rivers (splat.g)
        float acidBank = smoothstep(0.08, 0.75, splat.g);
        groundAlbedo = mix(groundAlbedo, groundAlbedo * vec3(0.32, 0.56, 0.42), acidBank * 0.82);

        // Subtle outer border forest shade (splat.b) so perimeter melts softly into haunted woods!
        float borderShade = smoothstep(0.05, 0.95, splat.b);
        groundAlbedo *= mix(1.0, 0.52, borderShade);

        // Extra fine pebble grit contrast
        groundAlbedo *= (0.92 + fineN * 0.16);

        diffuseColor.rgb *= groundAlbedo;
        `
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Subtle toxic emerald bounce-light glowing onto wet stones bordering acid rivers!
        vec2 emSplatUv = clamp(vTerrainWorldPos.xz / uMapSize, vec2(0.002), vec2(0.998));
        float acidRimGlow = texture2D(uSplatTex, emSplatUv).g;
        totalEmissiveRadiance += vec3(0.06, 0.42, 0.22) * smoothstep(0.18, 0.92, acidRimGlow) * 0.55;
        `
      );
  };

  mat.customProgramCacheKey = () => 'green-reaper-multilayer-terrain-v1';
  return mat;
}

/**
 * Textured 3D Feet-Upward Spectral Smoke Dissolve Shader (REF-3 faithful!).
 * Samples the actual high-res studio character sprite and dissolves cleanly from feet (vUv.y=0)
 * upward to the hood (vUv.y=1) with billowing noise distortion and HDR glowing burn rim!
 */
export function createTexturedDissolveMaterial3D(
  diffuseTex: THREE.Texture,
  edgeColorHex: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: diffuseTex },
      uProgress: { value: 0 },
      uTime: { value: 0 },
      uEdgeColor: { value: new THREE.Color(edgeColorHex) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uMap;
      uniform float uProgress;
      uniform float uTime;
      uniform vec3 uEdgeColor;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 3; i++) {
          v += a * noise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        // Gentle rising smoke UV warp near dissolve frontier
        float n = fbm(vec2(vUv.x * 6.0, vUv.y * 5.0 - uTime * 1.9));
        vec2 sampleUv = vUv;
        float dissolveVal = vUv.y * 0.78 + n * 0.36;
        float thresh = uProgress * 1.30 - 0.14;

        float nearEdge = 1.0 - smoothstep(thresh, thresh + 0.22, dissolveVal);
        sampleUv.x += (n - 0.5) * 0.08 * nearEdge * uProgress;

        vec4 tex = texture2D(uMap, clamp(sampleUv, 0.0, 1.0));
        if (tex.a < 0.08) discard;
        if (dissolveVal < thresh) discard;

        float burn = 1.0 - smoothstep(thresh, thresh + 0.14, dissolveVal);
        float alpha = tex.a * smoothstep(thresh, thresh + 0.055, dissolveVal);

        // Darken lower torso slightly into charcoal smoke while igniting crisp HDR edge glow!
        vec3 smokeCol = mix(tex.rgb * 0.72, vec3(0.04, 0.07, 0.09), burn * 0.65);
        vec3 col = mix(smokeCol, uEdgeColor * 2.2, pow(burn, 1.4));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Helper to create a razor-sharp 3D-lit studio card (character or gothic prop)
 * with exact silhouette directional shadow casting (`customDepthMaterial`) and optional HDR emissive bloom!
 */
export function createLitCardMesh(opts: {
  map: THREE.Texture;
  emissiveMap?: THREE.Texture;
  emissiveIntensity?: number;
  height: number;
  width?: number;
  tiltBackRad?: number;
  castShadow?: boolean;
  alphaTest?: number;
}): { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial } {
  const aspect = (opts.map.userData?.aspect as number) || 1;
  const h = opts.height;
  const w = opts.width ?? h * aspect;

  // Pivot cleanly at bottom-center (y = 0) so characters & props stand firmly on the ground!
  const geo = new THREE.PlaneGeometry(w, h);
  geo.translate(0, h * 0.5, 0);

  const material = new THREE.MeshStandardMaterial({
    map: opts.map,
    emissive: opts.emissiveMap ? new THREE.Color(0xffffff) : new THREE.Color(0x000000),
    emissiveMap: opts.emissiveMap ?? null,
    emissiveIntensity: opts.emissiveMap ? (opts.emissiveIntensity ?? 1.95) : 0,
    transparent: true,
    alphaTest: opts.alphaTest ?? 0.06,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.08,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.rotation.x = -(opts.tiltBackRad ?? 0.38);
  mesh.receiveShadow = false;

  if (opts.castShadow !== false) {
    mesh.castShadow = true;
    mesh.customDepthMaterial = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: opts.map,
      alphaTest: 0.42,
    });
  }

  return { mesh, material };
}

/** Shared reusable PBR materials for 3D bridges, crypt trim, and spinning gold coins. */
export class SharedWorldMaterials {
  public readonly stoneBridgeTop: THREE.MeshStandardMaterial;
  public readonly stoneBridgeSide: THREE.MeshStandardMaterial;
  public readonly woodBridgeTop: THREE.MeshStandardMaterial;
  public readonly woodBridgeSide: THREE.MeshStandardMaterial;
  public readonly goldCoin: THREE.MeshStandardMaterial;

  constructor(bank: TextureBank3D) {
    this.stoneBridgeTop = new THREE.MeshStandardMaterial({
      map: bank.get('tex_bridge_stone'),
      normalMap: bank.get('tex_bridge_stone_n'),
      normalScale: new THREE.Vector2(1.2, 1.2),
      color: 0xd0e6ec,
      roughness: 0.78,
      metalness: 0.08,
    });
    this.stoneBridgeSide = new THREE.MeshStandardMaterial({
      color: 0x334c56,
      roughness: 0.85,
      metalness: 0.06,
    });
    this.woodBridgeTop = new THREE.MeshStandardMaterial({
      map: bank.get('tex_bridge_wood'),
      normalMap: bank.get('tex_bridge_wood_n'),
      normalScale: new THREE.Vector2(1.4, 1.4),
      color: 0xd8c8b6,
      roughness: 0.84,
      metalness: 0.1,
    });
    this.woodBridgeSide = new THREE.MeshStandardMaterial({
      color: 0x3e2d22,
      roughness: 0.9,
      metalness: 0.06,
    });
    this.goldCoin = new THREE.MeshStandardMaterial({
      color: 0xffd24c,
      roughness: 0.22,
      metalness: 0.88,
      emissive: 0xd68500,
      emissiveIntensity: 0.55,
    });
  }
}
