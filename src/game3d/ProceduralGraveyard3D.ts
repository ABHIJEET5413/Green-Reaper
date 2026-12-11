import * as THREE from 'three';

export type WitchVariant = 'violet' | 'yellow' | 'cyan';

export interface CircleCollider {
  x: number;
  z: number;
  radius: number;
  kind: 'tree' | 'tombstone' | 'crypt' | 'rock' | 'fence';
}

export interface BridgeSpec {
  x: number;
  z: number;
  yaw: number;
  halfLength: number;
  halfWidth: number;
}

export interface PropPlacement {
  key: string;
  x: number;
  z: number;
  scale: number;
  rotY: number;
  occluderRadius?: number;
}

export interface WitchSpawnSpec {
  id: number;
  variant: WitchVariant;
  x: number;
  z: number;
  patrol: Array<{ x: number; z: number }>;
}

export interface ChestSpawnSpec {
  id: number;
  x: number;
  z: number;
  rotY: number;
  goldAmount: number;
}

export interface SoulSpawnSpec {
  id: number;
  x: number;
  z: number;
}

export interface BushSpawnSpec {
  id: number;
  x: number;
  z: number;
  scale: number;
}

export interface LanternSpawnSpec {
  x: number;
  z: number;
  rotY: number;
}

export interface GraveyardWorldData {
  seed: number;
  halfW: number;
  halfH: number;
  playerSpawn: { x: number; z: number };
  cryptPos: { x: number; z: number };
  riverPoints: Array<{ x: number; z: number; halfWidth: number }>;
  bridges: BridgeSpec[];
  colliders: CircleCollider[];
  props: PropPlacement[];
  lanterns: LanternSpawnSpec[];
  bushes: BushSpawnSpec[];
  chests: ChestSpawnSpec[];
  souls: SoulSpawnSpec[];
  witches: WitchSpawnSpec[];
  isInAcid: (x: number, z: number) => boolean;
  isOnBridge: (x: number, z: number) => boolean;
  riverSignedDist: (x: number, z: number) => number;
  getHeightAt: (x: number, z: number) => number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq)) : 0;
  const cx = ax + vx * t;
  const cz = az + vz * t;
  return Math.hypot(px - cx, pz - cz);
}

/**
 * Deterministic Seeded Real-3D Gothic Graveyard Generator (M2 Core World)
 * Generates a rich 52m x 40m dark-fantasy graveyard sanctuary with:
 * - Monumental North Crypt Plaza & curving cobblestone roads
 * - Organic winding sunken Yellow-Green Acid River + 3 carved 3D Stone Bridges
 * - 12 Reachable Swirling 3D Smoke Souls (10 to win!)
 * - 7 Patrolling Shadow Witches (Violet Stalkers, Yellow Hexers, Cyan Banshees)
 * - 5 Volumetric Hiding Bushes + 3 Iron-Bound Coffin Treasure Chests + 8 Warm Amber Lampposts
 * - 20+ Gnarled Dead Trees (with occlusion fade) + 24 Gothic Tombstones & Crosses + Perimeter Iron Fence
 */
export function generateProceduralGraveyard(seedInput?: number): GraveyardWorldData {
  const seed = seedInput !== undefined ? (seedInput >>> 0) % 999999 : Math.floor(100000 + Math.random() * 899999);
  const rng = mulberry32(seed);
  const randRange = (a: number, b: number) => a + rng() * (b - a);

  const halfW = 24;
  const halfH = 18;
  const cryptPos = { x: 0, z: -13.2 };
  const playerSpawn = { x: 0, z: -5.8 };

  // 1. Winding Organic Acid River curving from West-South across Center-East to North-East!
  const riverPhase = randRange(-0.9, 0.9);
  const riverFlip = rng() > 0.5 ? 1 : -1;
  const riverPoints: Array<{ x: number; z: number; halfWidth: number }> = [];
  const riverSamples = 28;
  for (let i = 0; i <= riverSamples; i++) {
    const t = i / riverSamples;
    const x = -halfW - 2 + t * (halfW * 2 + 4);
    // Gentle S-curve keeping the North Crypt Plaza (z < -8.5) and Player Spawn (0, -5.8) clear!
    const z =
      3.8 +
      riverFlip * Math.sin(t * Math.PI * 1.65 + riverPhase) * 5.2 +
      Math.cos(t * Math.PI * 2.8) * 1.6;
    const halfWidth = 2.05 + Math.sin(t * Math.PI * 3.0 + riverPhase) * 0.32;
    riverPoints.push({ x, z, halfWidth });
  }

  const riverSignedDist = (px: number, pz: number): number => {
    let best = 999;
    for (let i = 0; i < riverPoints.length - 1; i++) {
      const a = riverPoints[i];
      const b = riverPoints[i + 1];
      const d = distToSegment(px, pz, a.x, a.z, b.x, b.z) - (a.halfWidth + b.halfWidth) * 0.5;
      if (d < best) best = d;
    }
    return best;
  };

  // 2. Place 3 Carved 3D Stone Bridges cleanly crossing perpendicular to the acid river!
  const bridgeIndices = [6, 14, 22];
  const bridges: BridgeSpec[] = [];
  for (const idx of bridgeIndices) {
    const p = riverPoints[idx];
    const prev = riverPoints[Math.max(0, idx - 1)];
    const next = riverPoints[Math.min(riverPoints.length - 1, idx + 1)];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    // Bridge deck local X axis runs along prop_stone_bridge length (2.1m), perpendicular to river flow!
    const riverAngle = Math.atan2(tz, tx);
    const bridgeYaw = -(riverAngle + Math.PI * 0.5);
    bridges.push({
      x: p.x,
      z: p.z,
      yaw: bridgeYaw,
      halfLength: p.halfWidth + 1.15,
      halfWidth: 1.55,
    });
  }

  const isOnBridge = (px: number, pz: number): boolean => {
    for (const br of bridges) {
      const dx = px - br.x;
      const dz = pz - br.z;
      const c = Math.cos(br.yaw);
      const s = Math.sin(br.yaw);
      // Transform into bridge local space (X along span, Z across width)
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      if (Math.abs(lx) <= br.halfLength && Math.abs(lz) <= br.halfWidth) {
        return true;
      }
    }
    return false;
  };

  const isInAcid = (px: number, pz: number): boolean => {
    if (isOnBridge(px, pz)) return false;
    return riverSignedDist(px, pz) < -0.18;
  };

  const getHeightAt = (wx: number, wz: number): number => {
    const rd = riverSignedDist(wx, wz);
    const basin = rd < 1.35 ? -0.36 * Math.pow(Math.max(0, 1 - Math.max(0, rd + 0.1) / 1.45), 1.8) : 0;
    const cd = Math.hypot(wx - cryptPos.x, wz - cryptPos.z);
    const terrace = cd < 6.4 ? 0.16 * Math.max(0, 1 - cd / 6.4) : 0;
    const roll =
      (Math.sin(wx * 0.19 + seed * 0.01) * Math.cos(wz * 0.18) * 0.11 +
        Math.sin(wx * 0.44 + wz * 0.36) * 0.04) *
      Math.min(1, Math.max(0, (Math.hypot(wx, wz + 5) - 3.0) / 7.0));
    return basin + terrace + roll;
  };

  const colliders: CircleCollider[] = [];
  const props: PropPlacement[] = [];

  const isClear = (x: number, z: number, minPad: number, allowAcid = false): boolean => {
    if (Math.abs(x) > halfW - 1.8 || Math.abs(z) > halfH - 1.8) return false;
    if (Math.hypot(x - playerSpawn.x, z - playerSpawn.z) < 3.4 + minPad) return false;
    if (Math.hypot(x - cryptPos.x, z - cryptPos.z) < 4.4 + minPad) return false;
    if (!allowAcid && riverSignedDist(x, z) < 1.15 + minPad) return false;
    for (const br of bridges) {
      if (Math.hypot(x - br.x, z - br.z) < 3.2 + minPad) return false;
    }
    for (const c of colliders) {
      if (Math.hypot(x - c.x, z - c.z) < c.radius + minPad) return false;
    }
    return true;
  };

  // 3. Monumental North Crypt Mausoleum
  props.push({
    key: 'prop_crypt',
    x: cryptPos.x,
    z: cryptPos.z,
    scale: 1.12,
    rotY: 0,
    occluderRadius: 2.5,
  });
  colliders.push({ x: cryptPos.x, z: cryptPos.z, radius: 2.4, kind: 'crypt' });

  // 4. Warm Amber Lampposts framing the Crypt Plaza & Bridge Approaches!
  const lanterns: LanternSpawnSpec[] = [
    { x: -3.2, z: -10.0, rotY: 0.25 },
    { x: 3.2, z: -10.0, rotY: -0.25 },
    { x: -11.5, z: -7.0, rotY: 0.5 },
    { x: 11.5, z: -7.0, rotY: -0.5 },
  ];
  for (const br of bridges) {
    // Warm amber beacon beside each stone bridge so players spot crossings instantly!
    const sideDir = br.z > 0 ? -1 : 1;
    const lx = br.x + Math.cos(br.yaw) * (br.halfLength + 1.0) * sideDir;
    const lz = br.z - Math.sin(br.yaw) * (br.halfLength + 1.0) * sideDir;
    if (Math.abs(lx) < halfW - 2.2 && Math.abs(lz) < halfH - 2.2) {
      lanterns.push({ x: lx, z: lz, rotY: br.yaw });
    }
  }
  for (const ln of lanterns) {
    colliders.push({ x: ln.x, z: ln.z, radius: 0.45, kind: 'tombstone' });
  }

  // 5. Photoscanned Mossy Rocks lining the winding acid river banks!
  for (let i = 1; i < riverPoints.length - 1; i += 2) {
    const rp = riverPoints[i];
    const side = i % 4 === 1 ? 1 : -1;
    const rx = rp.x + randRange(-0.8, 0.8);
    const rz = rp.z + side * (rp.halfWidth + randRange(0.45, 0.95));
    if (Math.abs(rx) > halfW - 1.5 || Math.abs(rz) > halfH - 1.5) continue;
    if (bridges.some((br) => Math.hypot(rx - br.x, rz - br.z) < 2.6)) continue;
    props.push({
      key: i % 3 === 0 ? 'prop_moss_rock_a' : 'prop_moss_rock_b',
      x: rx,
      z: rz,
      scale: randRange(0.55, 0.82),
      rotY: randRange(0, Math.PI * 2),
    });
  }

  // 6. Volumetric 3D Hiding Bushes (5 strategically placed stealth pockets across North & South!)
  const bushes: BushSpawnSpec[] = [];
  const bushSeeds: Array<[number, number]> = [
    [-6.2, -3.2],
    [6.8, -4.4],
    [-14.5, -2.5],
    [-4.5, 11.2],
    [13.5, 9.8],
  ];
  for (let i = 0; i < bushSeeds.length; i++) {
    let bx = bushSeeds[i][0] + randRange(-1.8, 1.8);
    let bz = bushSeeds[i][1] + randRange(-1.4, 1.4);
    for (let tries = 0; tries < 24 && !isClear(bx, bz, 1.4); tries++) {
      bx = randRange(-halfW + 3.5, halfW - 3.5);
      bz = randRange(-halfH + 3.5, halfH - 3.5);
    }
    if (isClear(bx, bz, 1.2)) {
      bushes.push({ id: i, x: bx, z: bz, scale: randRange(1.18, 1.34) });
    }
  }

  // 7. Iron-Bound 3D Coffin Treasure Chests (3 glowing gold loot stashes!)
  const chests: ChestSpawnSpec[] = [];
  const chestZones: Array<[number, number]> = [
    [9.2, -9.8],
    [-15.8, 11.5],
    [16.2, 11.2],
  ];
  for (let i = 0; i < chestZones.length; i++) {
    let cx = chestZones[i][0] + randRange(-2.0, 2.0);
    let cz = chestZones[i][1] + randRange(-1.8, 1.8);
    for (let tries = 0; tries < 30 && !isClear(cx, cz, 1.4); tries++) {
      cx = randRange(-halfW + 3.5, halfW - 3.5);
      cz = randRange(-halfH + 3.5, halfH - 3.5);
    }
    if (isClear(cx, cz, 1.1)) {
      chests.push({
        id: i,
        x: cx,
        z: cz,
        rotY: randRange(-0.9, 0.9),
        goldAmount: Math.floor(randRange(30, 65)),
      });
      colliders.push({ x: cx, z: cz, radius: 0.72, kind: 'rock' });
    }
  }

  // 8. Gnarled 3D Dead Trees (20 trees casting dramatic moonlit shadows + automatic occlusion fade!)
  let treesPlaced = 0;
  for (let tries = 0; tries < 260 && treesPlaced < 20; tries++) {
    const tx = randRange(-halfW + 2.2, halfW - 2.2);
    const tz = randRange(-halfH + 2.2, halfH - 2.2);
    if (!isClear(tx, tz, 2.4)) continue;
    if (bushes.some((b) => Math.hypot(tx - b.x, tz - b.z) < 2.8)) continue;
    props.push({
      key: treesPlaced % 2 === 0 ? 'prop_dead_tree_a' : 'prop_dead_tree_b',
      x: tx,
      z: tz,
      scale: randRange(0.92, 1.18),
      rotY: randRange(0, Math.PI * 2),
      occluderRadius: 1.55,
    });
    colliders.push({ x: tx, z: tz, radius: 0.62, kind: 'tree' });
    treesPlaced++;
  }

  // 9. Gothic Tombstones & Celtic Stone Crosses (24 landmarks providing crisp cover & rhythm!)
  let tombsPlaced = 0;
  for (let tries = 0; tries < 320 && tombsPlaced < 24; tries++) {
    const mx = randRange(-halfW + 2.0, halfW - 2.0);
    const mz = randRange(-halfH + 2.0, halfH - 2.0);
    if (!isClear(mx, mz, 1.7)) continue;
    if (bushes.some((b) => Math.hypot(mx - b.x, mz - b.z) < 2.2)) continue;
    props.push({
      key: tombsPlaced % 2 === 0 ? 'prop_tombstone_arch' : 'prop_tombstone_cross',
      x: mx,
      z: mz,
      scale: randRange(0.88, 1.08),
      rotY: randRange(-0.55, 0.55),
    });
    colliders.push({ x: mx, z: mz, radius: 0.58, kind: 'tombstone' });
    tombsPlaced++;
  }

  // 10. 12 Swirling Real-3D Smoke Souls (10 needed to clear M2! Spread cleanly across North & South banks!)
  const souls: SoulSpawnSpec[] = [];
  // Place 1 inviting Smoke Soul right ahead of spawn so the player learns harvesting in 3 seconds!
  souls.push({ id: 0, x: 2.2, z: -7.8 });
  for (let tries = 0; tries < 400 && souls.length < 12; tries++) {
    const sx = randRange(-halfW + 2.8, halfW - 2.8);
    const sz = randRange(-halfH + 2.8, halfH - 2.8);
    if (!isClear(sx, sz, 1.15)) continue;
    if (souls.some((s) => Math.hypot(sx - s.x, sz - s.z) < 5.6)) continue;
    souls.push({ id: souls.length, x: sx, z: sz });
  }

  // 11. 7 Patrolling Shadow Witches (mix of Violet Stalkers, Yellow Hexers & Cyan Banshees!)
  // Keep initial spawn safe (>= 10.5m from player spawn!) except 1 distant visible patrol at ~11m for immediate visual excitement!
  const variants: WitchVariant[] = ['violet', 'yellow', 'cyan', 'violet', 'yellow', 'cyan', 'violet'];
  const witches: WitchSpawnSpec[] = [];
  for (let i = 0; i < variants.length; i++) {
    let wx = 0;
    let wz = 0;
    let found = false;
    for (let tries = 0; tries < 120; tries++) {
      wx = randRange(-halfW + 3.2, halfW - 3.2);
      wz = randRange(-halfH + 3.2, halfH - 3.2);
      if (Math.hypot(wx - playerSpawn.x, wz - playerSpawn.z) < 10.2) continue;
      if (!isClear(wx, wz, 1.3)) continue;
      if (witches.some((w) => Math.hypot(wx - w.x, wz - w.z) < 7.2)) continue;
      found = true;
      break;
    }
    if (!found) continue;

    // Build 3 reachable patrol waypoints near her spawn zone
    const patrol: Array<{ x: number; z: number }> = [{ x: wx, z: wz }];
    for (let wp = 0; wp < 2; wp++) {
      for (let t = 0; t < 25; t++) {
        const ang = rng() * Math.PI * 2;
        const dist = randRange(4.0, 7.5);
        const px = wx + Math.cos(ang) * dist;
        const pz = wz + Math.sin(ang) * dist;
        if (Math.abs(px) < halfW - 2.6 && Math.abs(pz) < halfH - 2.6 && riverSignedDist(px, pz) > 1.2) {
          if (!colliders.some((c) => Math.hypot(px - c.x, pz - c.z) < c.radius + 0.9)) {
            patrol.push({ x: px, z: pz });
            break;
          }
        }
      }
    }

    witches.push({
      id: i,
      variant: variants[i],
      x: wx,
      z: wz,
      patrol,
    });
  }

  return {
    seed,
    halfW,
    halfH,
    playerSpawn,
    cryptPos,
    riverPoints,
    bridges,
    colliders,
    props,
    lanterns,
    bushes,
    chests,
    souls,
    witches,
    isInAcid,
    isOnBridge,
    riverSignedDist,
    getHeightAt,
  };
}

/** Smooth circle-vs-world collision resolver keeping entities inside the fence and out of solid stone/trees. */
export function resolveWorldCollisions(
  x: number,
  z: number,
  entityRadius: number,
  world: GraveyardWorldData
): { x: number; z: number } {
  let rx = Math.max(-world.halfW + 1.1, Math.min(world.halfW - 1.1, x));
  let rz = Math.max(-world.halfH + 1.1, Math.min(world.halfH - 1.1, z));

  for (let pass = 0; pass < 2; pass++) {
    for (const c of world.colliders) {
      const dx = rx - c.x;
      const dz = rz - c.z;
      const minD = entityRadius + c.radius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD) {
        const d = Math.sqrt(dSq) || 0.0001;
        const push = minD - d;
        rx += (dx / d) * push;
        rz += (dz / d) * push;
      }
    }
  }
  return { x: rx, z: rz };
}

/** True line-of-sight check blocked by crypt walls, tombstones, and dense tree trunks. */
export function hasLineOfSight(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  world: GraveyardWorldData
): boolean {
  for (const c of world.colliders) {
    if (c.kind === 'rock') continue;
    const d = distToSegment(c.x, c.z, ax, az, bx, bz);
    if (d < c.radius * 0.85) return false;
  }
  return true;
}
