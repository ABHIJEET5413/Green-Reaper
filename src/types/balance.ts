export interface WorldBalance {
  tileSize: number;
  mapWidthTiles: number;
  mapHeightTiles: number;
  cameraZoom: number;
  lookAheadPx: number;
  lookAheadLerp: number;
  cameraFollowLerp: number;
  minEnemySpawnDistanceTiles: number;
  bushCountMin: number;
  bushCountMax: number;
  witchCountMin: number;
  witchCountMax: number;
  soulsSpawned: number;
  soulsToWin: number;
  chestCountMin: number;
  chestCountMax: number;
}

export interface ReaperBalance {
  maxHp: number;
  baseSpeedTilesPerSec: number;
  collisionRadiusPx: number;
  sweepDamage: number;
  dashSlashDamage: number;
  sweepRangeTiles: number;
  dashDistanceTiles: number;
  dashDurationSec: number;
  dashAnticipationSec: number;
  dashFollowThroughSec: number;
  dashArcHalfAngleDeg: number;
  maxDashCharges: number;
  dashCooldownSec: number;
  dashChainWindowSec: number;
  dashHitCooldownRefundRatio: number;
  autoAimConeHalfAngleDeg: number;
  autoAimRangeTiles: number;
  autoAimAssistStrength: number;
  regenDelaySec: number;
  regenHpPerSec: number;
  bushSpeedMultiplier: number;
  bushAttackRevealSec: number;
  invulnAfterHitSec: number;
  deathSlowMoDurationSec: number;
  deathSlowMoScale: number;
  deathDissolveDurationSec: number;
}

export interface WitchBalance {
  maxHp: number;
  collisionRadiusPx: number;
  patrolSpeedMultiplier: number;
  chaseSpeedMultiplier: number;
  visionConeHalfAngleDeg: number;
  visionRangeTiles: number;
  hearingRadiusTiles: number;
  dashHearingRadiusTiles: number;
  bushProximityDetectTiles: number;
  alertReactionDelaySec: number;
  searchDurationSec: number;
  rangedDamage: number;
  rangedRangeTiles: number;
  rangedCooldownSec: number;
  rangedCastWindupSec: number;
  boltSpeedTilesPerSec: number;
  boltRadiusPx: number;
  boltAimLeadFactor: number;
  meleeDamage: number;
  meleeRangeTiles: number;
  meleeCooldownSec: number;
  meleeWindupSec: number;
  separationRadiusTiles: number;
  separationWeight: number;
  coinDropMin: number;
  coinDropMax: number;
  dissolveDurationSec: number;
}

export interface WardenBalance {
  maxHp: number;
  collisionRadiusPx: number;
  moveSpeedMultiplier: number;
  wakeupRangeTiles: number;
  patrolRadiusTiles: number;
  staffBlastDamage: number;
  staffBlastRangeTiles: number;
  staffBlastTelegraphSec: number;
  staffBlastCooldownSec: number;
  staffBlastSpeedTilesPerSec: number;
  staffBlastWidthPx: number;
  shadowCloneCount: number;
  shadowCloneMaxUsesPerMatch: number;
  shadowCloneCooldownSec: number;
  shadowCloneSummonAnimSec: number;
  shadowCloneLifetimeSec: number;
  shadowCloneSpeedMultiplier: number;
  shadowCloneContactDamage: number;
  shadowCloneRangeTiles: number;
  shadowCloneCollisionRadiusPx: number;
  footstepShakeIntervalSec: number;
  footstepShakeIntensity: number;
  coinDropReward: number;
  dissolveDurationSec: number;
}

export interface AcidBalance {
  slowMultiplier: number;
  damagePerSecond: number;
  tickVisualIntervalSec: number;
}

export interface ObjectivesBalance {
  soulPickupRadiusTiles: number;
  soulPullRadiusTiles: number;
  soulPullSpeedTilesPerSec: number;
  chestInteractRadiusTiles: number;
  chestOpenDurationSec: number;
  chestCoinsMin: number;
  chestCoinsMax: number;
}

export interface CinematicBalance {
  shot1DurationSec: number;
  shot2DurationSec: number;
  shot3DurationSec: number;
  victoryCinematicDurationSec: number;
}

export interface QualityPreset {
  resolutionScale: number;
  maxParticles: number;
  enableDynamicLighting: boolean;
  fogLayers: number;
  enablePostBloom: boolean;
  enableCrows: boolean;
  enableFireflies: boolean;
}

export interface BalanceData {
  version: string;
  world: WorldBalance;
  reaper: ReaperBalance;
  witch: WitchBalance;
  warden: WardenBalance;
  acid: AcidBalance;
  objectives: ObjectivesBalance;
  cinematic: CinematicBalance;
  quality: {
    high: QualityPreset;
    medium: QualityPreset;
    low: QualityPreset;
  };
}

export type QualityLevel = 'high' | 'medium' | 'low';
export type JoystickSize = 'small' | 'medium' | 'large';
export type WitchVariant = 'violet' | 'yellow' | 'teal';

export interface GameSettings {
  musicVolume: number;
  sfxVolume: number;
  hapticsEnabled: boolean;
  quality: QualityLevel;
  fpsCap: 30 | 60;
  joystickSize: JoystickSize;
  showMinimap: boolean;
  showDebugSeed: boolean;
}

export interface SaveData {
  schemaVersion: number;
  coins: number;
  unlockedSkins: string[];
  selectedSkin: string;
  upgrades: Record<string, number>;
  stats: {
    matchesPlayed: number;
    matchesWon: number;
    bestTimeSec: number | null;
    totalWitchesDefeated: number;
    totalWardensDefeated: number;
    totalSoulsCollected: number;
  };
  settings: GameSettings;
}
