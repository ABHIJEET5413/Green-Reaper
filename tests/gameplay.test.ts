import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/engine/balance';
import { SaveManager } from '../src/engine/SaveManager';
import { CollisionWorld } from '../src/world/CollisionWorld';
import { generateGraveyardMap, TileType } from '../src/world/MapGenerator';

describe('Green Reaper — Core Systems & 10-Match Stability', () => {
  it('enforces all balance.json spec constraints', () => {
    expect(BALANCE.reaper.maxHp).toBe(3200);
    expect(BALANCE.reaper.dashSlashDamage).toBeGreaterThan(BALANCE.reaper.sweepDamage);
    expect(BALANCE.witch.maxHp).toBe(1800);
    // Melee claw MUST deal noticeably MORE damage than ranged bolt!
    expect(BALANCE.witch.meleeDamage).toBeGreaterThan(BALANCE.witch.rangedDamage);
    expect(BALANCE.warden.maxHp).toBe(14000);
    expect(BALANCE.warden.staffBlastDamage).toBe(1800);
    expect(BALANCE.warden.shadowCloneLifetimeSec).toBe(10.0);
    expect(BALANCE.warden.shadowCloneMaxUsesPerMatch).toBe(3);
    expect(BALANCE.warden.shadowCloneContactDamage).toBe(500);
    expect(BALANCE.acid.damagePerSecond).toBe(350);
    expect(BALANCE.acid.slowMultiplier).toBeCloseTo(0.65, 2);
    expect(BALANCE.world.soulsSpawned).toBe(12);
    expect(BALANCE.world.soulsToWin).toBe(10);
  });

  it('runs 10 consecutive match cycles with distinct seeds, collision & LOS checks, and zero crashes', () => {
    const seedsSeen = new Set<number>();
    const ts = BALANCE.world.tileSize;

    for (let match = 0; match < 10; match++) {
      const seed = 70000 + match * 1237;
      const map = generateGraveyardMap(seed);
      seedsSeen.add(map.seed);
      const world = new CollisionWorld(map);

      // Reaper spawns on dry solid ground, never inside acid
      expect(world.isAcidAt(map.reaperSpawn.x, map.reaperSpawn.y)).toBe(false);

      // Every bush detects containment accurately
      for (const b of map.bushes) {
        expect(world.getBushContaining(b.x, b.y)?.id).toBe(b.id);
      }

      // Moving into solid crypt obstacle resolves outside without NaN
      const res = world.resolveCircleMovement(
        map.cryptCenter.x,
        map.cryptCenter.y,
        BALANCE.reaper.collisionRadiusPx,
        false
      );
      expect(Number.isFinite(res.x)).toBe(true);
      expect(Number.isFinite(res.y)).toBe(true);
      expect(res.collided).toBe(true);

      // Line of sight is blocked directly across the central crypt
      const blockedLOS = world.hasLineOfSight(
        map.cryptCenter.x - ts * 3,
        map.cryptCenter.y,
        map.cryptCenter.x + ts * 3,
        map.cryptCenter.y
      );
      expect(blockedLOS).toBe(false);

      // Witches have valid non-acid patrol points and all 3 variants appear
      const variants = new Set(map.witches.map((w) => w.variant));
      expect(variants.size).toBe(3);
      for (const w of map.witches) {
        expect(world.getTileAtWorld(w.x, w.y)).not.toBe(TileType.Acid);
      }
    }

    expect(seedsSeen.size).toBe(10);
  });

  it('persists coins, settings, and career match stats locally via SaveManager', () => {
    const mgr = new SaveManager();
    const initial = mgr.getCoins();
    mgr.addCoins(45);
    expect(mgr.getCoins()).toBe(initial + 45);
    mgr.updateSettings({ quality: 'low', hapticsEnabled: false, fpsCap: 30 });
    expect(mgr.getSettings().quality).toBe('low');
    expect(mgr.getSettings().hapticsEnabled).toBe(false);
    expect(mgr.getSettings().fpsCap).toBe(30);
    mgr.recordMatchResult({
      won: true,
      elapsedSec: 64.5,
      soulsCollected: 10,
      witchesDefeated: 4,
      wardenDefeated: true,
    });
    expect(mgr.getData().stats.matchesWon).toBeGreaterThanOrEqual(1);
    expect(mgr.getData().stats.totalWardensDefeated).toBeGreaterThanOrEqual(1);
  });
});
