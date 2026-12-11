import type { GameSettings, SaveData } from '../types/balance';

const STORAGE_KEY = 'green_reaper_save_v1';

export const DEFAULT_SETTINGS: GameSettings = {
  musicVolume: 0.72,
  sfxVolume: 0.88,
  hapticsEnabled: true,
  quality: 'high',
  fpsCap: 60,
  joystickSize: 'medium',
  showMinimap: true,
  showDebugSeed: true,
};

export function createDefaultSave(): SaveData {
  return {
    schemaVersion: 1,
    coins: 0,
    unlockedSkins: ['classic_emerald'],
    selectedSkin: 'classic_emerald',
    upgrades: {},
    stats: {
      matchesPlayed: 0,
      matchesWon: 0,
      bestTimeSec: null,
      totalWitchesDefeated: 0,
      totalWardensDefeated: 0,
      totalSoulsCollected: 0,
    },
    settings: { ...DEFAULT_SETTINGS },
  };
}

export class SaveManager {
  private data: SaveData;

  constructor() {
    this.data = this.load();
  }

  private load(): SaveData {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      if (!raw) return createDefaultSave();
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      const def = createDefaultSave();
      return {
        ...def,
        ...parsed,
        stats: { ...def.stats, ...(parsed.stats ?? {}) },
        settings: { ...def.settings, ...(parsed.settings ?? {}) },
        upgrades: { ...(parsed.upgrades ?? {}) },
        unlockedSkins: Array.isArray(parsed.unlockedSkins) ? parsed.unlockedSkins : def.unlockedSkins,
      };
    } catch {
      return createDefaultSave();
    }
  }

  save(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      }
    } catch {
      // Ignore storage quota errors cleanly
    }
  }

  getData(): SaveData {
    return this.data;
  }

  getSettings(): GameSettings {
    return this.data.settings;
  }

  updateSettings(patch: Partial<GameSettings>): void {
    this.data.settings = { ...this.data.settings, ...patch };
    this.save();
  }

  getCoins(): number {
    return this.data.coins;
  }

  addCoins(amount: number): number {
    if (amount <= 0) return this.data.coins;
    this.data.coins += Math.floor(amount);
    this.save();
    return this.data.coins;
  }

  recordMatchResult(params: {
    won: boolean;
    elapsedSec: number;
    soulsCollected: number;
    witchesDefeated: number;
    wardenDefeated: boolean;
  }): void {
    this.data.stats.matchesPlayed += 1;
    this.data.stats.totalSoulsCollected += params.soulsCollected;
    this.data.stats.totalWitchesDefeated += params.witchesDefeated;
    if (params.wardenDefeated) {
      this.data.stats.totalWardensDefeated += 1;
    }
    if (params.won) {
      this.data.stats.matchesWon += 1;
      if (this.data.stats.bestTimeSec === null || params.elapsedSec < this.data.stats.bestTimeSec) {
        this.data.stats.bestTimeSec = Number(params.elapsedSec.toFixed(2));
      }
    }
    this.save();
  }
}
