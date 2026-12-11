import * as THREE from 'three';
import type { OfflineAssetBank3D } from '../verticalslice/OfflineLoader3D';
import type { GraveyardWorldData } from './ProceduralGraveyard3D';

/**
 * Full-Map M2 4-Layer Height-Blended PBR Terrain (Poly Haven CC0 Mud/Leaves + Cracked Moonlit Cobblestones +
 * Moss + Glossy Rain Puddles + Scorched Acid River Shoreline) driven by a per-seed 128x128 DataTexture mask!
 * Plus a sinuous animated Flow-Map Yellow-Green Acid River ribbon snug inside the sunken river channel!
 */
export function buildProceduralTerrainAndRiver(
  bank: OfflineAssetBank3D,
  world: GraveyardWorldData
): { terrainMesh: THREE.Mesh; riverMesh: THREE.Mesh; updateRiver: (t: number) => void } {
  const spanX = world.halfW * 2 + 24; // 72m
  const spanZ = world.halfH * 2 + 24; // 60m

  // 1. Bake fast 128x128 procedural splat mask DataTexture (R=cobble path, G=acid shore darken, B=puddles)
  const maskW = 128;
  const maskH = 128;
  const maskData = new Uint8Array(maskW * maskH * 4);
  for (let iy = 0; iy < maskH; iy++) {
    const wz = (iy / (maskH - 1) - 0.5) * spanZ;
    for (let ix = 0; ix < maskW; ix++) {
      const wx = (ix / (maskW - 1) - 0.5) * spanX;
      const rd = world.riverSignedDist(wx, wz);

      // Cobblestone courtyard around Crypt + sweeping main walkways leading to all 3 bridges!
      const dCrypt = Math.hypot(wx - world.cryptPos.x, wz - world.cryptPos.z);
      let cob = Math.max(0, Math.min(1, (7.8 - dCrypt) / 3.4));
      const spine = Math.max(0, Math.min(1, (3.1 - Math.abs(wx - Math.sin(wz * 0.16) * 2.4)) / 1.8));
      cob = Math.max(cob, spine * (Math.abs(wz) < world.halfH ? 0.9 : 0));

      for (const br of world.bridges) {
        const db = Math.hypot(wx - br.x, wz - br.z);
        cob = Math.max(cob, Math.max(0, Math.min(1, (4.8 - db) / 2.2)));
      }

      // Scorched wet rock shoreline bordering the winding acid river!
      const shore = Math.max(0, Math.min(1, (1.85 - rd) / 1.4));

      // Glossy wet rain puddles across low flats (avoiding crypt steps)
      const pNoise =
        Math.sin(wx * 0.27 + 1.4) * Math.cos(wz * 0.29 - 0.7) * 0.5 +
        Math.sin(wx * 0.55 - wz * 0.42 + world.seed * 0.001) * 0.5;
      const puddle = Math.max(0, Math.min(1, (pNoise - 0.25) / 0.45)) * (dCrypt > 5.0 ? 1 : 0.25);

      const idx = (iy * maskW + ix) * 4;
      maskData[idx] = Math.round(cob * 255);
      maskData[idx + 1] = Math.round(shore * 255);
      maskData[idx + 2] = Math.round(puddle * 255);
      maskData[idx + 3] = 255;
    }
  }
  const worldMaskTex = new THREE.DataTexture(maskData, maskW, maskH, THREE.RGBAFormat);
  worldMaskTex.minFilter = THREE.LinearFilter;
  worldMaskTex.magFilter = THREE.LinearFilter;
  worldMaskTex.needsUpdate = true;

  // 2. Sculpted Elevation Terrain Geometry (96x80 = ~15k tris -> fast & crisp!)
  const geo = new THREE.PlaneGeometry(spanX, spanZ, 96, 80);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, world.getHeightAt(x, z));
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
    normalScale: new THREE.Vector2(1.3, 1.3),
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
    shader.uniforms.uWorldMask = { value: worldMaskTex };
    shader.uniforms.uWorldSpan = { value: new THREE.Vector2(spanX, spanZ) };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vTerrainWp;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvTerrainWp = (modelMatrix * vec4(transformed, 1.0)).xyz;`);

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
        uniform sampler2D uWorldMask;
        uniform vec2 uWorldSpan;
        varying vec3 vTerrainWp;

        float trHash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float trNoise2(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(trHash2(i), trHash2(i + vec2(1.0, 0.0)), u.x),
                     mix(trHash2(i + vec2(0.0, 1.0)), trHash2(i + vec2(1.0, 1.0)), u.x), u.y);
        }`
      )
      .replace(
        '#include <map_fragment>',
        `
        vec2 wp = vTerrainWp.xz;
        vec2 mUv = (wp / uWorldSpan) + 0.5;
        vec3 mSplat = texture2D(uWorldMask, clamp(mUv, 0.002, 0.998)).rgb;
        float nMacro = trNoise2(wp * 0.17) * 0.65 + trNoise2(wp * 0.45 + vec2(7.3, 2.9)) * 0.35;
        float nFine = trNoise2(wp * 1.4);

        vec3 mudCol = texture2D(uMudDiff, wp * 0.24).rgb * vec3(0.46, 0.50, 0.58);
        vec3 cobCol = texture2D(uCobDiff, wp * 0.28).rgb * vec3(0.64, 0.72, 0.82);
        vec3 mossCol = texture2D(uMossDiff, wp * 0.26).rgb * vec3(0.28, 0.38, 0.32);

        float cobW = smoothstep(0.22, 0.72, clamp(mSplat.r + (nMacro - 0.5) * 0.38, 0.0, 1.0));
        float mossW = smoothstep(0.62, 0.85, nMacro) * (1.0 - cobW * 0.72) * 0.56;
        float puddleM = smoothstep(0.32, 0.74, mSplat.b);

        vec3 albedo = mix(mudCol, cobCol, cobW);
        albedo = mix(albedo, mossCol, mossW);
        albedo *= mix(1.0, 0.52, puddleM);
        albedo = mix(albedo, albedo * vec3(0.32, 0.40, 0.24), mSplat.g * 0.82);
        albedo *= (0.85 + nMacro * 0.26 + nFine * 0.08);
        diffuseColor.rgb = albedo;
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
        float roughnessFactor = roughness;
        vec2 rWp = vTerrainWp.xz;
        vec3 rSplat = texture2D(uWorldMask, clamp((rWp / uWorldSpan) + 0.5, 0.002, 0.998)).rgb;
        float rMacro = trNoise2(rWp * 0.17) * 0.65 + trNoise2(rWp * 0.45 + vec2(7.3, 2.9)) * 0.35;
        float rCobW = smoothstep(0.22, 0.72, clamp(rSplat.r + (rMacro - 0.5) * 0.38, 0.0, 1.0));
        float rPuddle = smoothstep(0.32, 0.74, rSplat.b);
        float rMud = texture2D(uMudArm, rWp * 0.24).g;
        float rCob = texture2D(uCobArm, rWp * 0.28).g;
        float baseR = mix(clamp(rMud * 0.95, 0.42, 0.95), clamp(rCob * 0.82, 0.28, 0.84), rCobW);
        roughnessFactor = mix(baseR, 0.075, rPuddle);
        `
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
        vec2 nWp = vTerrainWp.xz;
        vec3 nSplat = texture2D(uWorldMask, clamp((nWp / uWorldSpan) + 0.5, 0.002, 0.998)).rgb;
        float nPuddle = smoothstep(0.32, 0.74, nSplat.b);
        vec3 mapN = mix(
          texture2D(normalMap, nWp * 0.24).xyz * 2.0 - 1.0,
          texture2D(uCobNor, nWp * 0.28).xyz * 2.0 - 1.0,
          smoothstep(0.22, 0.72, nSplat.r)
        );
        mapN.xy *= normalScale * (1.0 - nPuddle * 0.88);
        normal = normalize(tbn * mapN);
        `
      );
  };

  const terrainMesh = new THREE.Mesh(geo, mat);
  terrainMesh.receiveShadow = true;

  // 3. Winding Flow-Map Bubbling Yellow-Green Acid River Ribbon Mesh!
  const pts = world.riverPoints;
  const rPositions: number[] = [];
  const rUvs: number[] = [];
  const rIndices: number[] = [];

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;
    const w = p.halfWidth + 0.55;
    const vCoord = i / (pts.length - 1);

    // 3 vertices across river width (left bank, center, right bank) for smooth flow shading
    for (let k = 0; k <= 2; k++) {
      const s = k - 1; // -1, 0, +1
      rPositions.push(p.x + nx * w * s, -0.09, p.z + nz * w * s);
      rUvs.push(k * 0.5, vCoord * 9.0);
    }
    if (i < pts.length - 1) {
      const a = i * 3;
      const b = (i + 1) * 3;
      rIndices.push(a, a + 1, b, a + 1, b + 1, b);
      rIndices.push(a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
    }
  }

  const rGeo = new THREE.BufferGeometry();
  rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPositions, 3));
  rGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rUvs, 2));
  rGeo.setIndex(rIndices);
  rGeo.computeVertexNormals();

  const riverUniforms = { uTime: { value: 0 } };
  const riverMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: riverUniforms,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWp;
      uniform float uTime;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.y += sin(p.x * 1.4 + uTime * 2.6) * cos(p.z * 1.2 - uTime * 1.9) * 0.025;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWp = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWp;

      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x),
                   mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) {
        return vn(p) * 0.55 + vn(p * 2.1 + 3.1) * 0.30 + vn(p * 4.3 - 1.7) * 0.15;
      }
      void main() {
        float bankDist = abs(vUv.x - 0.5) * 2.0; // 0 = center, 1 = bank edge
        // World-space isotropic coordinates prevent ANY horizontal UV stretch along the winding river!
        vec2 wp = vWp.xz;
        vec2 flowA = wp * 0.42 + vec2(-uTime * 0.28, uTime * 0.14);
        vec2 flowB = wp * 0.78 + vec2(-uTime * 0.44, -uTime * 0.24);
        float w1 = fbm(flowA);
        float w2 = fbm(flowB + vec2(w1 * 0.95, -w1 * 0.75));
        float edgeN = fbm(wp * 0.95) * 0.26;
        float alpha = smoothstep(1.02, 0.56, bankDist + edgeN);
        if (alpha < 0.02) discard;

        // Rich high-contrast Toxic Chartreuse Yellow-Green Acid (deep dark toxic crevices + bright lime veins!)
        vec3 deepAcid = vec3(0.08, 0.24, 0.02);
        vec3 midAcid = vec3(0.46, 0.82, 0.08);
        vec3 hotLime = vec3(0.88, 1.00, 0.28);
        float swirl = clamp(w1 * 0.45 + w2 * 0.65, 0.0, 1.0);
        vec3 col = mix(deepAcid, midAcid, smoothstep(0.24, 0.68, swirl));
        col = mix(col, hotLime, smoothstep(0.70, 0.94, swirl));

        // Crisp bubbling lime caustic pockets & shoreline froth!
        float b1 = smoothstep(0.76, 0.85, vn(wp * 1.65 + vec2(-uTime * 0.55, uTime * 0.35)));
        float foam = smoothstep(0.62, 0.86, bankDist + edgeN * 0.65) * (0.45 + 0.55 * w2);
        col += vec3(0.92, 1.0, 0.48) * (b1 * 0.55 + foam * 0.45);

        gl_FragColor = vec4(col * 1.05, alpha * 0.94);
      }
    `,
  });

  const riverMesh = new THREE.Mesh(rGeo, riverMat);
  riverMesh.renderOrder = 1;

  return {
    terrainMesh,
    riverMesh,
    updateRiver: (t: number) => {
      riverUniforms.uTime.value = t;
    },
  };
}
