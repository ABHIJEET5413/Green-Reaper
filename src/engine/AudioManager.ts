export type SfxKey =
  | 'reaper_footstep'
  | 'reaper_dash_slash'
  | 'hit_impact'
  | 'reaper_hurt'
  | 'witch_alert'
  | 'witch_cast'
  | 'witch_claw'
  | 'warden_step'
  | 'warden_charge'
  | 'warden_blast'
  | 'warden_summon'
  | 'soul_pickup'
  | 'chest_open'
  | 'death_smoke'
  | 'bush_rustle'
  | 'ui_click'
  | 'victory_fanfare'
  | 'intro_swell';

type LoopKey = 'ambient_graveyard' | 'music_menu' | 'music_chase' | 'acid_bubble';

const ALL_FILES: Array<SfxKey | LoopKey> = [
  'ambient_graveyard',
  'music_menu',
  'music_chase',
  'acid_bubble',
  'reaper_footstep',
  'reaper_dash_slash',
  'hit_impact',
  'reaper_hurt',
  'witch_alert',
  'witch_cast',
  'witch_claw',
  'warden_step',
  'warden_charge',
  'warden_blast',
  'warden_summon',
  'soul_pickup',
  'chest_open',
  'death_smoke',
  'bush_rustle',
  'ui_click',
  'victory_fanfare',
  'intro_swell',
];

interface ActiveLoop {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class AudioManager {
  private ctx: AudioContext | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private loops = new Map<LoopKey, ActiveLoop>();
  private loadingPromise: Promise<void> | null = null;

  private musicVolume = 0.72;
  private sfxVolume = 0.88;
  private chaseIntensity = 0;
  private acidIntensity = 0;
  private mode: 'silent' | 'menu' | 'gameplay' = 'silent';

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.musicBus = this.ctx.createGain();
      this.sfxBus = this.ctx.createGain();
      this.musicBus.gain.value = this.musicVolume;
      this.sfxBus.gain.value = this.sfxVolume;
      this.musicBus.connect(this.ctx.destination);
      this.sfxBus.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.loadingPromise) {
      this.loadingPromise = this.preloadAll();
    }
  }

  private loadAudioBufferBytes(url: string): Promise<ArrayBuffer | null> {
    if (window.location.protocol === 'file:') {
      return new Promise((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.responseType = 'arraybuffer';
        xhr.onload = () => resolve(xhr.response instanceof ArrayBuffer ? xhr.response : null);
        xhr.onerror = () => resolve(null);
        xhr.send();
      });
    }
    return fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .catch(() => null);
  }

  private async preloadAll(): Promise<void> {
    if (!this.ctx) return;
    await Promise.all(
      ALL_FILES.map(async (key) => {
        try {
          const arr = await this.loadAudioBufferBytes(`./audio/${key}.wav`);
          if (!arr || !this.ctx) return;
          const decoded = await this.ctx.decodeAudioData(arr);
          this.buffers.set(key, decoded);
        } catch {
          // Graceful fallback if audio unavailable
        }
      })
    );
    this.syncLoops();
  }

  setVolumes(music: number, sfx: number): void {
    this.musicVolume = Math.max(0, Math.min(1, music));
    this.sfxVolume = Math.max(0, Math.min(1, sfx));
    if (this.ctx && this.musicBus && this.sfxBus) {
      const t = this.ctx.currentTime;
      this.musicBus.gain.setTargetAtTime(this.musicVolume, t, 0.05);
      this.sfxBus.gain.setTargetAtTime(this.sfxVolume, t, 0.05);
    }
  }

  setMode(mode: 'silent' | 'menu' | 'gameplay'): void {
    this.mode = mode;
    this.syncLoops();
  }

  private ensureLoop(key: LoopKey, bus: GainNode | null): ActiveLoop | null {
    if (!this.ctx || !bus) return null;
    const existing = this.loops.get(key);
    if (existing) return existing;
    const buf = this.buffers.get(key);
    if (!buf) return null;
    const source = this.ctx.createBufferSource();
    source.buffer = buf;
    source.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.0001;
    source.connect(gain);
    gain.connect(bus);
    source.start(0);
    const active = { source, gain };
    this.loops.set(key, active);
    return active;
  }

  private syncLoops(): void {
    if (!this.ctx || !this.musicBus || !this.sfxBus) return;
    const t = this.ctx.currentTime;

    const menuLoop = this.ensureLoop('music_menu', this.musicBus);
    const ambLoop = this.ensureLoop('ambient_graveyard', this.musicBus);
    const chaseLoop = this.ensureLoop('music_chase', this.musicBus);
    const acidLoop = this.ensureLoop('acid_bubble', this.sfxBus);

    if (menuLoop) {
      menuLoop.gain.gain.setTargetAtTime(this.mode === 'menu' ? 0.55 : 0.0001, t, 0.35);
    }
    if (ambLoop) {
      const ambTarget = this.mode === 'menu' ? 0.25 : this.mode === 'gameplay' ? 0.48 : 0.0001;
      ambLoop.gain.gain.setTargetAtTime(ambTarget, t, 0.35);
    }
    if (chaseLoop) {
      const chaseTarget = this.mode === 'gameplay' ? this.chaseIntensity * 0.58 : 0.0001;
      chaseLoop.gain.gain.setTargetAtTime(Math.max(0.0001, chaseTarget), t, 0.35);
    }
    if (acidLoop) {
      const acidTarget = this.mode === 'gameplay' ? this.acidIntensity * 0.32 : 0.0001;
      acidLoop.gain.gain.setTargetAtTime(Math.max(0.0001, acidTarget), t, 0.15);
    }
  }

  setDynamicLayers(chaseTarget: number, acidProximity: number): void {
    this.chaseIntensity = Math.max(0, Math.min(1, chaseTarget));
    this.acidIntensity = Math.max(0, Math.min(1, acidProximity));
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const chase = this.loops.get('music_chase');
    if (chase && this.mode === 'gameplay') {
      chase.gain.gain.setTargetAtTime(Math.max(0.0001, this.chaseIntensity * 0.58), t, 0.35);
    }
    const acid = this.loops.get('acid_bubble');
    if (acid && this.mode === 'gameplay') {
      acid.gain.gain.setTargetAtTime(Math.max(0.0001, this.acidIntensity * 0.32), t, 0.15);
    }
  }

  playSfx(key: SfxKey, volume = 1.0, pitchJitter = 0.06): void {
    if (!this.ctx || !this.sfxBus) return;
    if (this.ctx.state === 'suspended') return;
    const buf = this.buffers.get(key);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    if (pitchJitter > 0) {
      src.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitchJitter;
    }
    const g = this.ctx.createGain();
    g.gain.value = Math.max(0, Math.min(1.5, volume));
    src.connect(g);
    g.connect(this.sfxBus);
    src.start(0);
  }
}
