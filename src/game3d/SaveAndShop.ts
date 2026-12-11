export type AuraSkinId = 'emerald' | 'sapphire' | 'crimson';

export interface UpgradeLevels {
  scythe: number;    // +160 Dash-Slash dmg per level (max 5)
  vitality: number;  // +300 Max HP per level (max 5)
  stride: number;    // +6% Speed & -7% Dash Cooldown per level (max 5)
  greed: number;     // +22% Gold & wider Soul magnet per level (max 5)
}

export interface PersistentSaveData {
  gold: number;
  bestSouls: number;
  totalWitchesSlain: number;
  bossKills: number;
  runsCompleted: number;
  upgrades: UpgradeLevels;
  unlockedAuras: AuraSkinId[];
  equippedAura: AuraSkinId;
}

export interface UpgradeCatalogItem {
  key: keyof UpgradeLevels;
  title: string;
  desc: string;
  baseCost: number;
  stepCost: number;
  maxLevel: number;
}

export interface AuraCatalogItem {
  id: AuraSkinId;
  title: string;
  cost: number;
  rimHex: number;
  bladeHex: number;
  cssHex: string;
}

export const UPGRADE_CATALOG: UpgradeCatalogItem[] = [
  { key: 'scythe', title: 'SCYTHE EDGE', desc: '+160 Dash-Slash Damage per rank', baseCost: 60, stepCost: 55, maxLevel: 5 },
  { key: 'vitality', title: 'SOUL VITALITY', desc: '+300 Max Health per rank', baseCost: 55, stepCost: 50, maxLevel: 5 },
  { key: 'stride', title: 'PHANTOM STRIDE', desc: '+6% Move Speed & faster Slash recharge', baseCost: 70, stepCost: 60, maxLevel: 5 },
  { key: 'greed', title: 'REAPER GREED', desc: '+22% Gold Loot & wider Soul pull radius', baseCost: 50, stepCost: 45, maxLevel: 5 },
];

export const AURA_CATALOG: AuraCatalogItem[] = [
  { id: 'emerald', title: 'EMERALD REAPER', cost: 0, rimHex: 0x1ee880, bladeHex: 0x18ff7c, cssHex: '#26f08a' },
  { id: 'sapphire', title: 'FROST WRAITH', cost: 180, rimHex: 0x26c8ff, bladeHex: 0x30dcff, cssHex: '#38dcff' },
  { id: 'crimson', title: 'BLOOD HARVESTER', cost: 280, rimHex: 0xff3054, bladeHex: 0xff3b5c, cssHex: '#ff4664' },
];

const SAVE_KEY = 'green_reaper_3d_save_v1';

export function defaultSaveData(): PersistentSaveData {
  return {
    gold: 120, // Starter gold so player can try an upgrade early!
    bestSouls: 0,
    totalWitchesSlain: 0,
    bossKills: 0,
    runsCompleted: 0,
    upgrades: { scythe: 0, vitality: 0, stride: 0, greed: 0 },
    unlockedAuras: ['emerald'],
    equippedAura: 'emerald',
  };
}

export function loadSaveData(): PersistentSaveData {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultSaveData();
    const parsed = JSON.parse(raw) as Partial<PersistentSaveData>;
    const def = defaultSaveData();
    return {
      ...def,
      ...parsed,
      upgrades: { ...def.upgrades, ...(parsed.upgrades ?? {}) },
      unlockedAuras: Array.isArray(parsed.unlockedAuras) && parsed.unlockedAuras.length > 0 ? parsed.unlockedAuras : ['emerald'],
    };
  } catch {
    return defaultSaveData();
  }
}

export function persistSaveData(data: PersistentSaveData): void {
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch {
    // Graceful no-op in restricted storage environments
  }
}

export function getUpgradeCost(item: UpgradeCatalogItem, level: number): number {
  return item.baseCost + level * item.stepCost;
}

export function computePlayerStats(save: PersistentSaveData) {
  const u = save.upgrades;
  const aura = AURA_CATALOG.find((a) => a.id === save.equippedAura) ?? AURA_CATALOG[0];
  return {
    maxHp: 3200 + u.vitality * 300,
    dashDamage: 1300 + u.scythe * 160,
    moveSpeed: 5.8 * (1 + u.stride * 0.06),
    dashCooldownSec: 1.35 * Math.pow(0.93, u.stride),
    goldMult: 1 + u.greed * 0.22,
    soulPullRadius: 2.65 + u.greed * 0.45,
    aura,
  };
}
