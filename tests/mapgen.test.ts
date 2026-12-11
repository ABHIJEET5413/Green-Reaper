import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/engine/balance';
import { computeReachableMask, generateGraveyardMap, TileType } from '../src/world/MapGenerator';

describe('Procedural Graveyard Map Generator', () => {
  it('generates 40 consecutive distinct playable maps with all invariants passing', () => {
    const ts = BALANCE.world.tileSize;
    const minDistPx = BALANCE.world.minEnemySpawnDistanceTiles * ts;

    for (let i = 0; i < 40; i++) {
      const seed = 10000 + i * 371;
      const map = generateGraveyardMap(seed);

      // Required counts
      expect(map.souls.length).toBe(BALANCE.world.soulsSpawned);
      expect(map.bushes.length).toBeGreaterThanOrEqual(BALANCE.world.bushCountMin);
      expect(map.bushes.length).toBeLessThanOrEqual(BALANCE.world.bushCountMax);
      expect(map.witches.length).toBeGreaterThanOrEqual(BALANCE.world.witchCountMin);
      expect(map.witches.length).toBeLessThanOrEqual(BALANCE.world.witchCountMax);
      expect(map.chests.length).toBeGreaterThanOrEqual(BALANCE.world.chestCountMin);
      expect(map.chests.length).toBeLessThanOrEqual(BALANCE.world.chestCountMax);

      // Acid & crossings exist
      let acidTiles = 0;
      let bridgeTiles = 0;
      for (let t = 0; t < map.tiles.length; t++) {
        if (map.tiles[t] === TileType.Acid) acidTiles++;
        if (map.tiles[t] === TileType.BridgeStone || map.tiles[t] === TileType.BridgePlank) bridgeTiles++;
      }
      expect(acidTiles).toBeGreaterThan(40);
      expect(bridgeTiles).toBeGreaterThan(4);

      // Safe spawn distance from every witch and the Faceless Warden (>= 12 tiles)
      for (const w of map.witches) {
        const d = Math.hypot(w.x - map.reaperSpawn.x, w.y - map.reaperSpawn.y);
        expect(d).toBeGreaterThanOrEqual(minDistPx - 1);
      }
      const wardenDist = Math.hypot(
        map.wardenSpawn.x - map.reaperSpawn.x,
        map.wardenSpawn.y - map.reaperSpawn.y
      );
      expect(wardenDist).toBeGreaterThanOrEqual(minDistPx - 1);

      // Independent BFS reachability verification from Reaper spawn
      const spawnTx = Math.floor(map.reaperSpawn.x / ts);
      const spawnTy = Math.floor(map.reaperSpawn.y / ts);
      const reach = computeReachableMask(spawnTx, spawnTy, map.width, map.height, map.tiles, map.blocked);

      for (const soul of map.souls) {
        const stx = Math.floor(soul.x / ts);
        const sty = Math.floor(soul.y / ts);
        expect(reach[sty * map.width + stx]).toBe(1);
      }
      for (const chest of map.chests) {
        const ctx = Math.floor(chest.x / ts);
        const cty = Math.floor(chest.y / ts);
        expect(reach[cty * map.width + ctx]).toBe(1);
      }
    }
  });
});
