import * as THREE from 'three';
import type { OfflineAssetBank3D } from './OfflineLoader3D';

/**
 * 4-Layer Height-Blended PBR Graveyard Terrain (Wet Mud & Dead Leaves + Moonlit Cobblestones +
 * Damp Moss + Glossy Rain Puddles + Scorched Acid Shoreline) backed by real Poly Haven CC0 textures!
 * Extends MeshStandardMaterial via onBeforeCompile so it natively receives directional moon shadows,
 * real Night HDRI reflections off wet puddles, warm amber lantern PointLights, and Player Spotlight!
 */
export function createVerticalSliceTerrain(
  bank: OfflineAssetBank3D,
  acidCenter: THREE.Vector2,
  acidRx: number,
  acidRz: number,
  cryptCenter: THREE.Vector2
): { mesh: THREE.Mesh; getHeightAt: (x: number, z: number) => number } {
  const size = 56;
  const segs = 68;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  // Smooth procedural terrain elevation: sunken acid basin + raised crypt plaza + subtle graveyard mounds!
  const getHeightAt = (wx: number, wz: number): number => {
    const adx = (wx - acidCenter.x) / acidRx;
    const adz = (wz - acidCenter.y) / acidRz;
    const acidDist = Math.hypot(adx, adz);
    // Smooth depression for bubbling acid pool!
    const basin = acidDist < 1.35 ? -0.34 * Math.pow(Math.max(0, 1 - Math.max(0, acidDist - 0.65) / 0.70), 2.0) : 0;

    // Gentle raised crypt sanctuary terrace
    const cd = Math.hypot(wx - cryptCenter.x, wz - cryptCenter.y);
    const terrace = cd < 5.5 ? 0.14 * Math.max(0, 1 - cd / 5.5) : 0;

    // Subtle organic earth undulation outside playable center
    const roll =
      (Math.sin(wx * 0.24) * Math.cos(wz * 0.22) * 0.12 +
        Math.sin(wx * 0.55 + wz * 0.42) * 0.04) *
      Math.min(1, Math.max(0, (Math.hypot(wx, wz) - 2.5) / 6.0));

    return basin + terrace + roll;
  };

  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, getHeightAt(x, z));
  }
  geo.computeVertexNormals();

  const mudDiff = bank.getTexture('terrain_mud_diff');
  const mudNor = bank.getTexture('terrain_mud_nor');
  const mudArm = bank.getTexture('terrain_mud_arm');
  const cobDiff = bank.getTexture('terrain_cobble_diff');
  const cobNor = bank.getTexture('terrain_cobble_nor');
  const cobArm = bank.getTexture('terrain_cobble_arm');
  const mossDiff = bank.getTexture('terrain_moss_diff');

  const mat = new THREE.MeshStandardMaterial({
    map: mudDiff,
    normalMap: mudNor,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: mudArm,
    roughness: 1.0,
    metalness: 0.04,
    color: 0xffffff,
    envMapIntensity: 0.9,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMudDiff = { value: mudDiff };
    shader.uniforms.uMudArm = { value: mudArm };
    shader.uniforms.uCobDiff = { value: cobDiff };
    shader.uniforms.uCobNor = { value: cobNor };
    shader.uniforms.uCobArm = { value: cobArm };
    shader.uniforms.uMossDiff = { value: mossDiff };
    shader.uniforms.uAcidCenter = { value: acidCenter };
    shader.uniforms.uAcidRadii = { value: new THREE.Vector2(acidRx, acidRz) };
    shader.uniforms.uCryptCenter = { value: cryptCenter };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTerrainWp;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTerrainWp = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uMudDiff;
        uniform sampler2D uMudArm;
        uniform sampler2D uCobDiff;
        uniform sampler2D uCobNor;
        uniform sampler2D uCobArm;
        uniform sampler2D uMossDiff;
        uniform vec2 uAcidCenter;
        uniform vec2 uAcidRadii;
        uniform vec2 uCryptCenter;
        varying vec3 vTerrainWp;

        float trHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float trNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(trHash(i), trHash(i + vec2(1.0, 0.0)), u.x),
            mix(trHash(i + vec2(0.0, 1.0)), trHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }`
      )
      .replace(
        '#include <map_fragment>',
        `
        vec2 wp = vTerrainWp.xz;
        float nMacro = trNoise(wp * 0.18) * 0.65 + trNoise(wp * 0.48 + vec2(7.3, 2.9)) * 0.35;
        float nFine = trNoise(wp * 1.45);

        // 1. Damp cemetery mud & dead leaves (cool nocturnal slate-umber tone — NOT green!)
        vec2 uvMud = wp * 0.24;
        vec3 mudCol = texture2D(uMudDiff, uvMud).rgb * vec3(0.46, 0.50, 0.58);

        // 2. Weathered cracked moonlit cobblestones along central plaza & curving walkway
        vec2 uvCob = wp * 0.28;
        vec3 cobCol = texture2D(uCobDiff, uvCob).rgb * vec3(0.62, 0.70, 0.80);

        // Curved pathway from Crypt courtyard down through the center clearing & east to the stone bridge!
        float dCrypt = length(wp - uCryptCenter);
        float plazaMask = smoothstep(5.8, 3.2, dCrypt);
        float pathSpineX = sin(wp.y * 0.22) * 1.4;
        float pathMask = smoothstep(2.9, 1.35, abs(wp.x - pathSpineX)) * smoothstep(9.5, 4.5, abs(wp.y));
        float bridgeApproach = smoothstep(3.6, 1.6, length(wp - vec2(uAcidCenter.x, uAcidCenter.y - 0.5)));
        float cobWeight = clamp(max(plazaMask, max(pathMask, bridgeApproach * 0.85)) + (nMacro - 0.5) * 0.42, 0.0, 1.0);
        cobWeight = smoothstep(0.24, 0.68, cobWeight);

        // 3. Patchy dark moss tucked near rocks, tombstones & crevices
        vec3 mossCol = texture2D(uMossDiff, wp * 0.26).rgb * vec3(0.28, 0.38, 0.32);
        float mossWeight = smoothstep(0.64, 0.86, nMacro) * (1.0 - cobWeight * 0.72) * 0.58;

        vec3 albedo = mix(mudCol, cobCol, cobWeight);
        albedo = mix(albedo, mossCol, mossWeight);

        // 4. Glossy dark rain puddles in low patches!
        float puddleMask = smoothstep(0.62, 0.78, trNoise(wp * 0.26 + vec2(31.4, 17.2))) * (1.0 - plazaMask * 0.5);
        albedo *= mix(1.0, 0.52, puddleMask);

        // Scorched wet dark rock shoreline bordering the bubbling acid pool
        vec2 acidNormP = (wp - uAcidCenter) / uAcidRadii;
        float acidD = length(acidNormP);
        float shoreDark = smoothstep(1.48, 0.92, acidD);
        albedo = mix(albedo, albedo * vec3(0.32, 0.38, 0.26), shoreDark * 0.82);

        // Subtle macro light/dark soil moisture variation
        albedo *= (0.84 + nMacro * 0.28 + nFine * 0.08);
        diffuseColor.rgb = albedo;
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
        float roughnessFactor = roughness;
        vec2 rWp = vTerrainWp.xz;
        float rMud = texture2D(uMudArm, rWp * 0.24).g;
        float rCob = texture2D(uCobArm, rWp * 0.28).g;
        float rMacro = trNoise(rWp * 0.18) * 0.65 + trNoise(rWp * 0.48 + vec2(7.3, 2.9)) * 0.35;
        float rPlaza = smoothstep(5.8, 3.2, length(rWp - uCryptCenter));
        float rPath = smoothstep(2.9, 1.35, abs(rWp.x - sin(rWp.y * 0.22) * 1.4)) * smoothstep(9.5, 4.5, abs(rWp.y));
        float rCobW = smoothstep(0.24, 0.68, clamp(max(rPlaza, rPath) + (rMacro - 0.5) * 0.42, 0.0, 1.0));
        float rPuddle = smoothstep(0.62, 0.78, trNoise(rWp * 0.26 + vec2(31.4, 17.2))) * (1.0 - rPlaza * 0.5);

        // Wet stones & glossy mirror-like puddles catch moonlight & amber lantern highlights!
        roughnessFactor = mix(rMud * 0.92, rCob * 0.72, rCobW);
        roughnessFactor = mix(roughnessFactor, 0.14, rPuddle);
        `
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Subtle toxic yellow-green bounce light hugging the wet stones around the acid pool!
        float emAcidD = length((vTerrainWp.xz - uAcidCenter) / uAcidRadii);
        float acidRim = smoothstep(1.42, 0.92, emAcidD) * smoothstep(0.75, 1.02, emAcidD);
        totalEmissiveRadiance += vec3(0.24, 0.42, 0.04) * acidRim * 0.55;
        `
      );
  };

  mat.customProgramCacheKey = () => 'green-reaper-m1-pbr-terrain-v1';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return { mesh, getHeightAt };
}

/**
 * Flow-Map Bubbling Toxic Yellow-Green / Lime Acid Pool Shader!
 * Clearly distinct YELLOW-GREEN / LIME hue so it NEVER blends with the Reaper's cold emerald eyes & scythe!
 */
export function createAcidPoolShader(): { material: THREE.ShaderMaterial; update: (time: number) => void } {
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
      varying vec2 vUv;
      varying float vWave;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float wave = sin(wp.x * 2.4 + uTime * 2.6) * 0.018
                   + cos(wp.z * 2.8 - uTime * 2.1) * 0.015;
        wp.y += wave;
        vWorldXZ = wp.xz;
        vUv = uv;
        vWave = wave;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      varying vec2 vWorldXZ;
      varying vec2 vUv;
      varying float vWave;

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
          p = p * 2.04 + vec2(4.1, 2.3);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        // Organic irregular pool silhouette from radial UV + noise distortion!
        vec2 centered = (vUv - 0.5) * 2.0;
        float angleWarp = fbm(centered * 2.2 + vec2(1.4, 3.1)) * 0.34 - 0.14;
        float radial = length(centered) + angleWarp;
        float edgeMask = smoothstep(1.02, 0.78, radial);
        if (edgeMask < 0.01) discard;

        // Flow-map advection & boiling bubble cells
        vec2 wp = vWorldXZ * 0.95;
        vec2 flow = vec2(
          fbm(wp * 1.1 + vec2(uTime * 0.25, -uTime * 0.17)),
          fbm(wp * 1.1 + vec2(-uTime * 0.19, uTime * 0.24) + vec2(5.2, 1.7))
        );
        float swirl = fbm(wp * 1.85 + flow * 1.45 + vec2(uTime * 0.14, uTime * 0.09));
        float veins = pow(clamp(1.0 - abs(swirl * 2.0 - 1.0), 0.0, 1.0), 2.4);
        float boil = smoothstep(0.62, 0.88, fbm(wp * 3.4 - vec2(0.0, uTime * 0.55)));
        float shoreFoam = smoothstep(0.72, 0.92, radial) * smoothstep(0.35, 0.75, swirl);

        // Distinct YELLOW-GREEN / TOXIC LIME linear palette (clearly different from Reaper's cold emerald!)
        vec3 deepChartreuse = vec3(0.018, 0.055, 0.003);
        vec3 toxicYellowGreen = vec3(0.16, 0.36, 0.012);
        vec3 brightLime = vec3(0.42, 0.82, 0.032);
        vec3 boilingFoam = vec3(0.76, 1.05, 0.14);

        vec3 col = mix(deepChartreuse, toxicYellowGreen, smoothstep(0.14, 0.78, swirl));
        col = mix(col, brightLime, veins * 0.90);
        col += boilingFoam * (boil * 0.38 + shoreFoam * 0.44 + max(0.0, vWave * 3.5));

        // Subtle refractive specular sheen on wave crests
        col += vec3(0.22, 0.35, 0.06) * smoothstep(0.012, 0.026, vWave);

        gl_FragColor = vec4(col, edgeMask * 0.95);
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
 * Custom Post-Processing Cinematic Horror Color Grade + Smooth Vignette + Subtle Film Grain Pass!
 */
export const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: 0.42 },
    uGrain: { value: 0.024 },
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
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      // Run strictly AFTER OutputPass (tone-mapped 0..1 sRGB space) so HDR values NEVER invert!
      vec3 col = clamp(texel.rgb, 0.0, 1.0);

      // Subtle cool-shadow / neutral-crisp-highlight dark-fantasy split grade
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 coolShadows = vec3(0.92, 0.97, 1.07);
      vec3 warmHighs = vec3(1.03, 1.01, 0.98);
      col *= mix(coolShadows, warmHighs, smoothstep(0.14, 0.78, lum));

      // Safe S-curve contrast punch (clamped strictly 0..1!)
      vec3 sc = clamp(col, 0.0, 1.0);
      col = mix(col, sc * sc * (3.0 - 2.0 * sc), 0.14);

      // Smooth optical dark-edge vignette
      vec2 d = vUv - vec2(0.5);
      float vig = 1.0 - dot(d, d) * uVignette * 2.05;
      col *= clamp(vig, 0.34, 1.0);

      // Mild cinematic film grain
      float grain = (rand(vUv * 640.0 + fract(uTime * 17.3)) - 0.5) * uGrain;
      col += grain;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), texel.a);
    }
  `,
};
