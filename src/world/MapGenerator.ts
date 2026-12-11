import { BALANCE } from '../engine/balance';
import { SeededPRNG } from '../engine/SeededPRNG';
import type { WitchVariant } from '../types/balance';

export const enum TileType {
  Ground = 0,
  Path = 1,
  Acid = 2,
  BridgeStone = 3,
  BridgePlank = 4,
  Border = 5,
}

export type PropKind =
  | 'crypt'
  | 'tree1'
  | 'tree2'
  | 'cross'
  | 'tomb_arch'
  | 'tomb_twin'
  | 'fence';

export interface WorldObstacle {
  id: number;
  kind: PropKind;
  x: number;
  y: number;
  halfW: number;
  halfH: number;
  blocksVision: boolean;
  scale: number;
  flipX: boolean;
}

export interface BushSpot {
  id: number;
  x: number;
  y: number;
  radius: number;
  variant: 1 | 2;
  rustleTimer: number;
  rustleDir: number;
}

export interface WitchSpawn {
  x: number;
  y: number;
  variant: WitchVariant;
  patrolPoints: Array<{ x: number; y: number }>;
}

export interface SoulSpawn {
  id: number;
  x: number;
  y: number;
}

export interface ChestSpawn {
  id: number;
  x: number;
  y: number;
}

export interface GeneratedMap {
  seed: number;
  attempt: number;
  width: number;
  height: number;
  tileSize: number;
  worldWidth: number;
  worldHeight: number;
  tiles: Uint8Array;
  blocked: Uint8Array;
  obstacles: WorldObstacle[];
  bushes: BushSpot[];
  reaperSpawn: { x: number; y: number };
  wardenSpawn: { x: number; y: number; patrolPoints: Array<{ x: number; y: number }> };
  cryptCenter: { x: number; y: number };
  witches: WitchSpawn[];
  souls: SoulSpawn[];
  chests: ChestSpawn[];
}

function tileIdx(tx: number, ty: number, w: number): number {
  return ty * w + tx;
}

function tileCenter(tx: number, ty: number, tileSize: number): { x: number; y: number } {
  return { x: (tx + 0.5) * tileSize, y: (ty + 0.5) * tileSize };
}

function distTiles(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

/**
 * Generates a fully verified, guaranteed-playable haunted graveyard map from a seed.
 */
export function generateGraveyardMap(baseSeed: number): GeneratedMap {
  const maxAttempts = 24;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const map = tryGenerateOnce(baseSeed + attempt * 7919, baseSeed, attempt);
    if (map) return map;
  }
  // Fallback deterministic known-good seed
  const fallback = tryGenerateOnce(133742, baseSeed, maxAttempts);
  if (!fallback) {
    throw new Error('MapGenerator failed to produce a valid playable map');
  }
  return fallback;
}

function tryGenerateOnce(internalSeed: number, displaySeed: number, attempt: number): GeneratedMap | null {
  const rng = new SeededPRNG(internalSeed);
  const w = BALANCE.world.mapWidthTiles;
  const h = BALANCE.world.mapHeightTiles;
  const ts = BALANCE.world.tileSize;
  const tiles = new Uint8Array(w * h);
  const blocked = new Uint8Array(w * h);

  // 1. Border perimeter (2 tiles thick around edges)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x <= 1 || y <= 1 || x >= w - 2 || y >= h - 2) {
        tiles[tileIdx(x, y, w)] = TileType.Border;
        blocked[tileIdx(x, y, w)] = 1;
      } else {
        tiles[tileIdx(x, y, w)] = TileType.Ground;
      }
    }
  }

  // 2. Central Crypt Courtyard
  const cryptTx = Math.floor(w / 2) + rng.int(-2, 2);
  const cryptTy = Math.floor(h / 2) + rng.int(-2, 2);
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
      const tx = cryptTx + dx;
      const ty = cryptTy + dy;
      if (tx > 2 && tx < w - 3 && ty > 2 && ty < h - 3) {
        if (Math.hypot(dx / 5.2, dy / 4.2) <= 1.0) {
          tiles[tileIdx(tx, ty, w)] = TileType.Path;
        }
      }
    }
  }

  // 3. Winding Neon-Green Acid Rivers & Bubbling Pools
  const carveAcidTile = (tx: number, ty: number) => {
    if (tx <= 3 || tx >= w - 4 || ty <= 3 || ty >= h - 4) return;
    // Keep central crypt plaza dry
    if (distTiles(tx, ty, cryptTx, cryptTy) < 5.6) return;
    tiles[tileIdx(tx, ty, w)] = TileType.Acid;
  };

  // River A: meandering North-South stream offset left or right of crypt
  const riverASide = rng.chance(0.5) ? -1 : 1;
  let rx = cryptTx + riverASide * rng.int(9, 13);
  const phaseA = rng.range(0, Math.PI * 2);
  for (let ty = 3; ty < h - 3; ty++) {
    const cx = Math.round(rx + Math.sin(ty * 0.24 + phaseA) * 3.1);
    const halfSpan = ty % 5 === 0 ? 0 : 1; // Narrow 1-2 tile strips for dash-over!
    for (let ox = 0; ox <= halfSpan; ox++) {
      carveAcidTile(cx + ox, ty);
    }
  }

  // River B: meandering East-West stream across opposite half or lower band
  const riverBSide = rng.chance(0.5) ? -1 : 1;
  let ry = cryptTy + riverBSide * rng.int(7, 10);
  const phaseB = rng.range(0, Math.PI * 2);
  for (let tx = 4; tx < w - 4; tx++) {
    const cy = Math.round(ry + Math.sin(tx * 0.2 + phaseB) * 2.4);
    const halfSpan = tx % 6 === 0 ? 0 : 1;
    for (let oy = 0; oy <= halfSpan; oy++) {
      carveAcidTile(tx, cy + oy);
    }
  }

  // 2–3 bubbling organic acid pools in outer sectors
  const poolCount = rng.int(2, 3);
  for (let p = 0; p < poolCount; p++) {
    const px = rng.int(7, w - 8);
    const py = rng.int(6, h - 7);
    if (distTiles(px, py, cryptTx, cryptTy) < 8) continue;
    const radX = rng.range(1.6, 2.6);
    const radY = rng.range(1.4, 2.3);
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        if ((dx * dx) / (radX * radX) + (dy * dy) / (radY * radY) <= 1.0 + rng.range(-0.15, 0.15)) {
          carveAcidTile(px + dx, py + dy);
        }
      }
    }
  }

  // 4. Carve Narrow Stone Slab / Plank Crossings cleanly spanning only perpendicular river necks
  const placeCrossingAcrossVerticalRiver = (ty: number, style: TileType) => {
    let runStart = -1;
    for (let tx = 4; tx <= w - 4; tx++) {
      const isAcid = tx < w - 4 && tiles[tileIdx(tx, ty, w)] === TileType.Acid;
      if (isAcid && runStart < 0) runStart = tx;
      if (!isAcid && runStart >= 0) {
        const span = tx - runStart;
        // Only bridge narrow perpendicular river crossings (1..3 tiles wide), never lengthwise stretches!
        if (span >= 1 && span <= 3) {
          for (let bx = runStart; bx < tx; bx++) {
            tiles[tileIdx(bx, ty, w)] = style;
          }
        }
        runStart = -1;
      }
    }
  };

  const placeCrossingAcrossHorizontalRiver = (tx: number, style: TileType) => {
    let runStart = -1;
    for (let ty = 4; ty <= h - 4; ty++) {
      const isAcid = ty < h - 4 && tiles[tileIdx(tx, ty, w)] === TileType.Acid;
      if (isAcid && runStart < 0) runStart = ty;
      if (!isAcid && runStart >= 0) {
        const span = ty - runStart;
        if (span >= 1 && span <= 3) {
          for (let by = runStart; by < ty; by++) {
            tiles[tileIdx(tx, by, w)] = style;
          }
        }
        runStart = -1;
      }
    }
  };

  // Carve 3 clean narrow crossings across River A and 3 across River B
  placeCrossingAcrossVerticalRiver(rng.int(7, 10), TileType.BridgeStone);
  placeCrossingAcrossVerticalRiver(cryptTy + rng.int(-1, 1), TileType.BridgeStone);
  placeCrossingAcrossVerticalRiver(rng.int(h - 10, h - 7), TileType.BridgePlank);

  placeCrossingAcrossHorizontalRiver(rng.int(9, 14), TileType.BridgePlank);
  placeCrossingAcrossHorizontalRiver(cryptTx + rng.int(-1, 1), TileType.BridgeStone);
  placeCrossingAcrossHorizontalRiver(rng.int(w - 14, w - 9), TileType.BridgeStone);

  // Subtle dirt/cobble pathways radiating from crypt
  for (let dir = 0; dir < 4; dir++) {
    const dx = dir === 0 ? 1 : dir === 1 ? -1 : 0;
    const dy = dir === 2 ? 1 : dir === 3 ? -1 : 0;
    for (let step = 4; step < 14; step++) {
      const tx = cryptTx + dx * step;
      const ty = cryptTy + dy * step;
      if (tx <= 3 || tx >= w - 4 || ty <= 3 || ty >= h - 4) break;
      if (tiles[tileIdx(tx, ty, w)] === TileType.Ground) {
        tiles[tileIdx(tx, ty, w)] = TileType.Path;
      }
    }
  }

  // 5. Place Obstacles: Central Crypt + Perimeter Trees + Interior Tombstones, Crosses, Trees, Fences
  const obstacles: WorldObstacle[] = [];
  let nextObsId = 1;

  // Central Crypt landmark (3x2 blocked footprint centered at cryptTx, cryptTy)
  const cryptPos = tileCenter(cryptTx, cryptTy, ts);
  obstacles.push({
    id: nextObsId++,
    kind: 'crypt',
    x: cryptPos.x,
    y: cryptPos.y,
    halfW: ts * 1.38,
    halfH: ts * 1.05,
    blocksVision: true,
    scale: 1.0,
    flipX: false,
  });
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      blocked[tileIdx(cryptTx + dx, cryptTy + dy, w)] = 1;
    }
  }

  // Decorative perimeter wrought-iron fences & border dead trees
  for (let tx = 3; tx < w - 3; tx += 3) {
    obstacles.push({
      id: nextObsId++,
      kind: 'fence',
      x: (tx + 0.5) * ts,
      y: 1.7 * ts,
      halfW: ts * 1.35,
      halfH: ts * 0.35,
      blocksVision: true,
      scale: 0.92,
      flipX: false,
    });
    obstacles.push({
      id: nextObsId++,
      kind: 'fence',
      x: (tx + 0.5) * ts,
      y: (h - 1.55) * ts,
      halfW: ts * 1.35,
      halfH: ts * 0.35,
      blocksVision: true,
      scale: 0.92,
      flipX: false,
    });
  }

  for (let ty = 3; ty < h - 3; ty += 4) {
    obstacles.push({
      id: nextObsId++,
      kind: rng.chance(0.5) ? 'tree1' : 'tree2',
      x: 1.5 * ts,
      y: (ty + 0.5) * ts,
      halfW: ts * 0.5,
      halfH: ts * 0.38,
      blocksVision: true,
      scale: rng.range(0.88, 1.08),
      flipX: rng.chance(0.5),
    });
    obstacles.push({
      id: nextObsId++,
      kind: rng.chance(0.5) ? 'tree1' : 'tree2',
      x: (w - 1.5) * ts,
      y: (ty + 0.5) * ts,
      halfW: ts * 0.5,
      halfH: ts * 0.38,
      blocksVision: true,
      scale: rng.range(0.88, 1.08),
      flipX: rng.chance(0.5),
    });
  }

  // Helper: check if tile neighborhood is clean ground for an obstacle
  const canPlaceObstacle = (tx: number, ty: number, clearance = 2): boolean => {
    if (tx < 4 || tx >= w - 4 || ty < 4 || ty >= h - 4) return false;
    if (distTiles(tx, ty, cryptTx, cryptTy) < 5.5) return false;
    const t = tiles[tileIdx(tx, ty, w)];
    if (t !== TileType.Ground) return false;
    for (let dy = -clearance; dy <= clearance; dy++) {
      for (let dx = -clearance; dx <= clearance; dx++) {
        const nx = tx + dx;
        const ny = ty + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) return false;
        const nt = tiles[tileIdx(nx, ny, w)];
        if (nt === TileType.BridgeStone || nt === TileType.BridgePlank || nt === TileType.Path) {
          if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) return false;
        }
        if (blocked[tileIdx(nx, ny, w)] && Math.hypot(dx, dy) < clearance + 0.5) return false;
      }
    }
    return true;
  };

  // Scatter gothic interior props (twisted trees, crosses, tombstones, interior iron fences)
  const interiorTarget = 54;
  const kinds: PropKind[] = ['tree1', 'tree2', 'cross', 'tomb_arch', 'tomb_twin', 'tomb_arch', 'cross', 'fence'];
  for (let tries = 0; tries < 450 && obstacles.length < interiorTarget + 56; tries++) {
    const tx = rng.int(4, w - 5);
    const ty = rng.int(4, h - 5);
    const kind = rng.pick(kinds);
    if (!canPlaceObstacle(tx, ty, kind === 'fence' ? 3 : 2)) continue;

    const pos = tileCenter(tx, ty, ts);
    if (kind === 'fence') {
      if (tx + 1 >= w - 4 || tiles[tileIdx(tx + 1, ty, w)] !== TileType.Ground) continue;
      blocked[tileIdx(tx, ty, w)] = 1;
      blocked[tileIdx(tx + 1, ty, w)] = 1;
      obstacles.push({
        id: nextObsId++,
        kind,
        x: pos.x + ts * 0.5,
        y: pos.y,
        halfW: ts * 1.05,
        halfH: ts * 0.30,
        blocksVision: true,
        scale: 0.88,
        flipX: false,
      });
    } else {
      blocked[tileIdx(tx, ty, w)] = 1;
      const isTree = kind === 'tree1' || kind === 'tree2';
      obstacles.push({
        id: nextObsId++,
        kind,
        x: pos.x + rng.range(-6, 6),
        y: pos.y + rng.range(-6, 6),
        halfW: isTree ? ts * 0.42 : ts * 0.40,
        halfH: isTree ? ts * 0.30 : ts * 0.28,
        blocksVision: true,
        scale: isTree ? rng.range(0.85, 1.12) : rng.range(0.86, 1.05),
        flipX: rng.chance(0.5),
      });
    }
  }

  // 6. Pick Reaper Spawn on solid ground in a quiet outer corner clearing (>= 12 tiles from crypt!)
  const corners = rng.shuffle([
    { x0: 4, x1: 11, y0: 4, y1: 10 },
    { x0: w - 12, x1: w - 5, y0: 4, y1: 10 },
    { x0: 4, x1: 11, y0: h - 11, y1: h - 5 },
    { x0: w - 12, x1: w - 5, y0: h - 11, y1: h - 5 },
  ]);

  let spawnTile: { tx: number; ty: number } | null = null;
  for (const box of corners) {
    for (let tries = 0; tries < 40; tries++) {
      const tx = rng.int(box.x0, box.x1);
      const ty = rng.int(box.y0, box.y1);
      if (isCleanWalkableClearing(tx, ty, w, h, tiles, blocked) && distTiles(tx, ty, cryptTx, cryptTy) >= 14) {
        spawnTile = { tx, ty };
        break;
      }
    }
    if (spawnTile) break;
  }
  if (!spawnTile) return null;

  // 7. Compute Dry-Walkable BFS Reachability Map from Reaper Spawn
  const reachable = computeReachableMask(spawnTile.tx, spawnTile.ty, w, h, tiles, blocked);
  let reachableCount = 0;
  for (let i = 0; i < reachable.length; i++) reachableCount += reachable[i];
  if (reachableCount < w * h * 0.42) return null; // Reject fragmented maps!

  // Ensure central crypt plaza itself is reachable
  let cryptReachable = false;
  for (let dy = -3; dy <= 3 && !cryptReachable; dy++) {
    for (let dx = -3; dx <= 3 && !cryptReachable; dx++) {
      const idx = tileIdx(cryptTx + dx, cryptTy + dy, w);
      if (reachable[idx] === 1) cryptReachable = true;
    }
  }
  if (!cryptReachable) return null;

  const isDryReachable = (tx: number, ty: number): boolean => {
    if (tx < 3 || tx >= w - 3 || ty < 3 || ty >= h - 3) return false;
    const idx = tileIdx(tx, ty, w);
    if (!reachable[idx] || blocked[idx]) return false;
    const t = tiles[idx];
    return t === TileType.Ground || t === TileType.Path;
  };

  // 8. Place 3–5 Spread-Out Hiding Bushes (not blocking, well spaced)
  const bushCount = rng.int(BALANCE.world.bushCountMin, BALANCE.world.bushCountMax);
  const bushes: BushSpot[] = [];
  for (let tries = 0; tries < 300 && bushes.length < bushCount; tries++) {
    const tx = rng.int(5, w - 6);
    const ty = rng.int(5, h - 6);
    if (!isDryReachable(tx, ty)) continue;
    if (distTiles(tx, ty, spawnTile.tx, spawnTile.ty) < 5) continue;
    if (distTiles(tx, ty, cryptTx, cryptTy) < 5.5) continue;
    const p = tileCenter(tx, ty, ts);
    if (bushes.some((b) => Math.hypot(b.x - p.x, b.y - p.y) < ts * 9.0)) continue;
    bushes.push({
      id: bushes.length + 1,
      x: p.x,
      y: p.y,
      radius: ts * 0.78,
      variant: bushes.length % 2 === 0 ? 1 : 2,
      rustleTimer: 0,
      rustleDir: 1,
    });
  }
  if (bushes.length < BALANCE.world.bushCountMin) return null;

  // 9. Warden Spawn & Patrol Orbit around Central Crypt (>= 12 tiles from Reaper!)
  const wardenOrbitTiles: Array<{ tx: number; ty: number }> = [];
  const orbitAngles = [0.4, 1.9, 3.5, 5.1];
  for (const ang of orbitAngles) {
    const tx = Math.round(cryptTx + Math.cos(ang) * 3.8);
    const ty = Math.round(cryptTy + Math.sin(ang) * 3.1);
    if (isDryReachable(tx, ty)) {
      wardenOrbitTiles.push({ tx, ty });
    }
  }
  if (wardenOrbitTiles.length < 2) return null;
  const wardenStart = wardenOrbitTiles[0];
  if (distTiles(wardenStart.tx, wardenStart.ty, spawnTile.tx, spawnTile.ty) < BALANCE.world.minEnemySpawnDistanceTiles) {
    return null;
  }

  // 10. Place 5–8 Roaming Witches (3 variants, >= 12 tiles from Reaper spawn!)
  const witchCount = rng.int(BALANCE.world.witchCountMin, BALANCE.world.witchCountMax);
  const variants: WitchVariant[] = ['violet', 'yellow', 'teal'];
  const witches: WitchSpawn[] = [];
  for (let tries = 0; tries < 500 && witches.length < witchCount; tries++) {
    const tx = rng.int(4, w - 5);
    const ty = rng.int(4, h - 5);
    if (!isDryReachable(tx, ty)) continue;
    if (distTiles(tx, ty, spawnTile.tx, spawnTile.ty) < BALANCE.world.minEnemySpawnDistanceTiles) continue;
    if (distTiles(tx, ty, cryptTx, cryptTy) < 5.0) continue;
    const p = tileCenter(tx, ty, ts);
    if (witches.some((wt) => Math.hypot(wt.x - p.x, wt.y - p.y) < ts * 5.8)) continue;

    // Generate 3 dry reachable patrol points around this witch's territory
    const patrolPoints: Array<{ x: number; y: number }> = [p];
    for (let ptTries = 0; ptTries < 30 && patrolPoints.length < 4; ptTries++) {
      const ptx = tx + rng.int(-6, 6);
      const pty = ty + rng.int(-5, 5);
      if (!isDryReachable(ptx, pty)) continue;
      const wp = tileCenter(ptx, pty, ts);
      if (patrolPoints.every((e) => Math.hypot(e.x - wp.x, e.y - wp.y) >= ts * 3.0)) {
        patrolPoints.push(wp);
      }
    }

    witches.push({
      x: p.x,
      y: p.y,
      variant: variants[witches.length % variants.length],
      patrolPoints,
    });
  }
  if (witches.length < BALANCE.world.witchCountMin) return null;

  // 11. Place 12 Smoke Souls (all BFS-verified reachable! Mix near acid, near witches, and outer alcoves)
  const souls: SoulSpawn[] = [];
  const soulTarget = BALANCE.world.soulsSpawned;

  const isNearAcid = (tx: number, ty: number): boolean => {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = tx + dx;
        const ny = ty + dy;
        if (nx >= 0 && nx < w && ny >= 0 && ny < h && tiles[tileIdx(nx, ny, w)] === TileType.Acid) {
          return true;
        }
      }
    }
    return false;
  };

  const tryAddSoul = (tx: number, ty: number, minDist = 4.6): boolean => {
    if (!isDryReachable(tx, ty)) return false;
    if (distTiles(tx, ty, spawnTile!.tx, spawnTile!.ty) < 4.5) return false;
    const p = tileCenter(tx, ty, ts);
    if (souls.some((s) => Math.hypot(s.x - p.x, s.y - p.y) < ts * minDist)) return false;
    souls.push({ id: souls.length + 1, x: p.x, y: p.y });
    return true;
  };

  // Phase A: 4 souls daringly close to acid shorelines / bridges
  for (let tries = 0; tries < 300 && souls.length < 4; tries++) {
    const tx = rng.int(4, w - 5);
    const ty = rng.int(4, h - 5);
    if (isNearAcid(tx, ty)) tryAddSoul(tx, ty, 5.0);
  }
  // Phase B: 4 souls near witch patrol territories
  for (let tries = 0; tries < 300 && souls.length < 8; tries++) {
    const wt = rng.pick(witches);
    const tx = Math.floor(wt.x / ts) + rng.int(-4, 4);
    const ty = Math.floor(wt.y / ts) + rng.int(-4, 4);
    tryAddSoul(tx, ty, 4.8);
  }
  // Phase C: Remaining souls scattered cleanly across the graveyard
  for (let tries = 0; tries < 500 && souls.length < soulTarget; tries++) {
    const tx = rng.int(4, w - 5);
    const ty = rng.int(4, h - 5);
    tryAddSoul(tx, ty, 4.2);
  }
  if (souls.length < soulTarget) return null;

  // 12. Place 1–2 Iron-Bound Coffin Chests (all BFS-verified reachable!)
  const chestCount = rng.int(BALANCE.world.chestCountMin, BALANCE.world.chestCountMax);
  const chests: ChestSpawn[] = [];
  for (let tries = 0; tries < 300 && chests.length < chestCount; tries++) {
    const tx = rng.int(5, w - 6);
    const ty = rng.int(5, h - 6);
    if (!isDryReachable(tx, ty)) continue;
    if (distTiles(tx, ty, spawnTile.tx, spawnTile.ty) < 7) continue;
    if (distTiles(tx, ty, cryptTx, cryptTy) < 4.5) continue;
    const p = tileCenter(tx, ty, ts);
    if (chests.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < ts * 12)) continue;
    if (souls.some((s) => Math.hypot(s.x - p.x, s.y - p.y) < ts * 2.2)) continue;
    if (bushes.some((b) => Math.hypot(b.x - p.x, b.y - p.y) < ts * 2.5)) continue;
    chests.push({ id: chests.length + 1, x: p.x, y: p.y });
  }
  if (chests.length < BALANCE.world.chestCountMin) return null;

  // Final strict verification: every soul & chest tile MUST be marked reachable!
  for (const s of souls) {
    const tx = Math.floor(s.x / ts);
    const ty = Math.floor(s.y / ts);
    if (reachable[tileIdx(tx, ty, w)] !== 1) return null;
  }
  for (const c of chests) {
    const tx = Math.floor(c.x / ts);
    const ty = Math.floor(c.y / ts);
    if (reachable[tileIdx(tx, ty, w)] !== 1) return null;
  }

  return {
    seed: displaySeed,
    attempt,
    width: w,
    height: h,
    tileSize: ts,
    worldWidth: w * ts,
    worldHeight: h * ts,
    tiles,
    blocked,
    obstacles,
    bushes,
    reaperSpawn: tileCenter(spawnTile.tx, spawnTile.ty, ts),
    wardenSpawn: {
      ...tileCenter(wardenStart.tx, wardenStart.ty, ts),
      patrolPoints: wardenOrbitTiles.map((pt) => tileCenter(pt.tx, pt.ty, ts)),
    },
    cryptCenter: cryptPos,
    witches,
    souls,
    chests,
  };
}

function isCleanWalkableClearing(
  tx: number,
  ty: number,
  w: number,
  h: number,
  tiles: Uint8Array,
  blocked: Uint8Array
): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = tx + dx;
      const ny = ty + dy;
      if (nx <= 2 || nx >= w - 3 || ny <= 2 || ny >= h - 3) return false;
      const idx = tileIdx(nx, ny, w);
      if (blocked[idx]) return false;
      const t = tiles[idx];
      if (t !== TileType.Ground && t !== TileType.Path) return false;
    }
  }
  return true;
}

export function computeReachableMask(
  startTx: number,
  startTy: number,
  w: number,
  h: number,
  tiles: Uint8Array,
  blocked: Uint8Array
): Uint8Array {
  const visited = new Uint8Array(w * h);
  const startIdx = tileIdx(startTx, startTy, w);
  if (blocked[startIdx] || tiles[startIdx] === TileType.Acid || tiles[startIdx] === TileType.Border) {
    return visited;
  }

  const qx = new Int16Array(w * h);
  const qy = new Int16Array(w * h);
  let head = 0;
  let tail = 0;
  qx[tail] = startTx;
  qy[tail] = startTy;
  tail++;
  visited[startIdx] = 1;

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (head < tail) {
    const cx = qx[head];
    const cy = qy[head];
    head++;

    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx <= 1 || nx >= w - 2 || ny <= 1 || ny >= h - 2) continue;
      const nIdx = tileIdx(nx, ny, w);
      if (visited[nIdx] || blocked[nIdx]) continue;
      const t = tiles[nIdx];
      if (t === TileType.Acid || t === TileType.Border) continue;
      visited[nIdx] = 1;
      qx[tail] = nx;
      qy[tail] = ny;
      tail++;
    }
  }
  return visited;
}
