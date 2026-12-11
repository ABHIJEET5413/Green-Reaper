import { TileType, type BushSpot, type GeneratedMap, type WorldObstacle } from './MapGenerator';

export class CollisionWorld {
  constructor(public readonly map: GeneratedMap) {}

  getTileAtWorld(wx: number, wy: number): TileType {
    const tx = Math.floor(wx / this.map.tileSize);
    const ty = Math.floor(wy / this.map.tileSize);
    if (tx < 0 || tx >= this.map.width || ty < 0 || ty >= this.map.height) {
      return TileType.Border;
    }
    return this.map.tiles[ty * this.map.width + tx] as TileType;
  }

  isAcidAt(wx: number, wy: number): boolean {
    return this.getTileAtWorld(wx, wy) === TileType.Acid;
  }

  nearestAcidDistance(wx: number, wy: number, maxSearchTiles = 4): number {
    const ts = this.map.tileSize;
    const cx = Math.floor(wx / ts);
    const cy = Math.floor(wy / ts);
    let best = maxSearchTiles * ts + 1;
    for (let dy = -maxSearchTiles; dy <= maxSearchTiles; dy++) {
      for (let dx = -maxSearchTiles; dx <= maxSearchTiles; dx++) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (tx < 0 || tx >= this.map.width || ty < 0 || ty >= this.map.height) continue;
        if (this.map.tiles[ty * this.map.width + tx] === TileType.Acid) {
          const d = Math.hypot((tx + 0.5) * ts - wx, (ty + 0.5) * ts - wy);
          if (d < best) best = d;
        }
      }
    }
    return best;
  }

  getBushContaining(wx: number, wy: number): BushSpot | null {
    for (const b of this.map.bushes) {
      const dx = wx - b.x;
      const dy = wy - b.y;
      if (dx * dx + dy * dy <= b.radius * b.radius) {
        return b;
      }
    }
    return null;
  }

  /** Resolves circle vs world bounds and solid obstacles cleanly without corner-snagging. */
  resolveCircleMovement(
    x: number,
    y: number,
    radius: number,
    avoidAcid = false
  ): { x: number; y: number; collided: boolean } {
    const ts = this.map.tileSize;
    const minX = ts * 2 + radius;
    const maxX = this.map.worldWidth - ts * 2 - radius;
    const minY = ts * 2 + radius;
    const maxY = this.map.worldHeight - ts * 2 - radius;

    let rx = Math.max(minX, Math.min(maxX, x));
    let ry = Math.max(minY, Math.min(maxY, y));
    let collided = rx !== x || ry !== y;

    // Resolve against AABB obstacles (2 quick passes for tight corners)
    for (let pass = 0; pass < 2; pass++) {
      for (const obs of this.map.obstacles) {
        const push = resolveCircleAABB(rx, ry, radius, obs);
        if (push) {
          rx += push.px;
          ry += push.py;
          collided = true;
        }
      }
    }

    // Optional acid avoidance (for witches who refuse to step into acid!)
    if (avoidAcid) {
      const cx = Math.floor(rx / ts);
      const cy = Math.floor(ry / ts);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const tx = cx + dx;
          const ty = cy + dy;
          if (tx < 0 || tx >= this.map.width || ty < 0 || ty >= this.map.height) continue;
          if (this.map.tiles[ty * this.map.width + tx] !== TileType.Acid) continue;
          const fakeBox: WorldObstacle = {
            id: -1,
            kind: 'cross',
            x: (tx + 0.5) * ts,
            y: (ty + 0.5) * ts,
            halfW: ts * 0.5,
            halfH: ts * 0.5,
            blocksVision: false,
            scale: 1,
            flipX: false,
          };
          const push = resolveCircleAABB(rx, ry, radius + 4, fakeBox);
          if (push) {
            rx += push.px;
            ry += push.py;
            collided = true;
          }
        }
      }
    }

    rx = Math.max(minX, Math.min(maxX, rx));
    ry = Math.max(minY, Math.min(maxY, ry));
    return { x: rx, y: ry, collided };
  }

  /** True if line segment (ax,ay)->(bx,by) has unobstructed line of sight across vision-blocking props. */
  hasLineOfSight(ax: number, ay: number, bx: number, by: number): boolean {
    for (const obs of this.map.obstacles) {
      if (!obs.blocksVision) continue;
      if (segmentIntersectsAABB(ax, ay, bx, by, obs.x - obs.halfW, obs.y - obs.halfH, obs.x + obs.halfW, obs.y + obs.halfH)) {
        return false;
      }
    }
    return true;
  }

  /** True if a projectile circle collides with any solid obstacle or border. */
  hitsObstacle(x: number, y: number, radius: number): boolean {
    const ts = this.map.tileSize;
    if (x < ts * 2 || x > this.map.worldWidth - ts * 2 || y < ts * 2 || y > this.map.worldHeight - ts * 2) {
      return true;
    }
    for (const obs of this.map.obstacles) {
      if (resolveCircleAABB(x, y, radius, obs)) {
        return true;
      }
    }
    return false;
  }
}

function resolveCircleAABB(
  cx: number,
  cy: number,
  r: number,
  box: WorldObstacle
): { px: number; py: number } | null {
  const minX = box.x - box.halfW;
  const maxX = box.x + box.halfW;
  const minY = box.y - box.halfH;
  const maxY = box.y + box.halfH;

  const closestX = Math.max(minX, Math.min(cx, maxX));
  const closestY = Math.max(minY, Math.min(cy, maxY));
  const dx = cx - closestX;
  const dy = cy - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= r * r) return null;

  if (distSq > 0.0001) {
    const dist = Math.sqrt(distSq);
    const overlap = r - dist;
    return { px: (dx / dist) * overlap, py: (dy / dist) * overlap };
  }

  // Center is inside box — push out nearest axis
  const left = Math.abs(cx - minX);
  const right = Math.abs(maxX - cx);
  const top = Math.abs(cy - minY);
  const bottom = Math.abs(maxY - cy);
  const m = Math.min(left, right, top, bottom);
  if (m === left) return { px: -(left + r), py: 0 };
  if (m === right) return { px: right + r, py: 0 };
  if (m === top) return { px: 0, py: -(top + r) };
  return { px: 0, py: bottom + r };
}

function segmentIntersectsAABB(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;

  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-8) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  if (
    clip(-dx, x1 - minX) &&
    clip(dx, maxX - x1) &&
    clip(-dy, y1 - minY) &&
    clip(dy, maxY - y1)
  ) {
    return t0 <= t1;
  }
  return false;
}
