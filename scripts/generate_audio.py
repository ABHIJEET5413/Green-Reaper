"""
Green Reaper — 100% Original Procedural Studio Audio Synthesizer
Generates gothic ambient loops, adaptive music stems, and combat/UI SFX
using NumPy & SciPy DSP (reverb, resonant filters, FM/subtractive synthesis).
Outputs 22050Hz/32000Hz crisp PCM WAVs optimized for offline mobile bundle size.
"""
import os
import wave
import numpy as np
from scipy import signal

ROOT = r"c:\Users\abhij\OneDrive\Desktop\major project\game"
AUDIO_DIR = os.path.join(ROOT, "audio")
PUBLIC_AUDIO = os.path.join(ROOT, "public", "audio")
os.makedirs(AUDIO_DIR, exist_ok=True)
os.makedirs(PUBLIC_AUDIO, exist_ok=True)

SR = 24000  # Crisp, warm, compact offline bundle footprint (~1/2 size of 48kHz)
RNG = np.random.default_rng(4242)


def butter_filter(x: np.ndarray, cutoff, btype="low", order=3, sr=SR):
    nyq = 0.5 * sr
    if isinstance(cutoff, (tuple, list)):
        wn = [np.clip(c / nyq, 0.001, 0.99) for c in cutoff]
    else:
        wn = np.clip(cutoff / nyq, 0.001, 0.99)
    b, a = signal.butter(order, wn, btype=btype)
    return signal.lfilter(b, a, x)


def add_reverb(x: np.ndarray, decay: float = 0.45, room_sec: float = 0.9, wet: float = 0.35, sr=SR):
    """Lush dark cathedral Schroeder-style multi-tap diffuse reverb."""
    ir_len = int(room_sec * sr)
    t = np.linspace(0, room_sec, ir_len, endpoint=False)
    noise = RNG.standard_normal(ir_len)
    env = np.exp(-t / max(decay, 0.05))
    ir = butter_filter(noise * env, 2600, "low", order=2, sr=sr)
    ir = ir / (np.max(np.abs(ir)) + 1e-9)
    conv = signal.fftconvolve(x, ir, mode="full")[: len(x)]
    conv = conv / (np.max(np.abs(conv)) + 1e-9) * (np.max(np.abs(x)) + 1e-9)
    return (1.0 - wet) * x + wet * conv


def make_loopable(x: np.ndarray, fade_sec: float = 0.35, sr=SR) -> np.ndarray:
    """Overlap-add tail onto head for mathematically click-free seamless looping."""
    n = int(fade_sec * sr)
    if len(x) <= 2 * n:
        return x
    body = x[:-n].copy()
    tail = x[-n:]
    w = np.linspace(0.0, 1.0, n)
    body[:n] = body[:n] * w + tail * (1.0 - w)
    return body


def save_wav(name: str, samples: np.ndarray, peak: float = 0.88, sr=SR):
    s = np.nan_to_num(samples)
    mx = np.max(np.abs(s))
    if mx > 1e-9:
        s = s / mx * peak
    pcm = np.clip(s * 32767.0, -32768, 32767).astype(np.int16)
    for out_dir in (AUDIO_DIR, PUBLIC_AUDIO):
        path = os.path.join(out_dir, name)
        with wave.open(path, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            wf.writeframes(pcm.tobytes())


def synth_note(freq: float, dur: float, sr=SR, timbre="cello"):
    t = np.linspace(0, dur, int(dur * sr), endpoint=False)
    if timbre == "cello":
        vib = 1.0 + 0.005 * np.sin(2 * np.pi * 5.2 * t)
        ph = 2 * np.pi * np.cumsum(freq * vib) / sr
        raw = 0.55 * signal.sawtooth(ph) + 0.35 * np.sin(ph) + 0.2 * np.sin(2 * ph)
        env = np.minimum(1.0, t / 0.12) * np.exp(-t * 1.1)
        return butter_filter(raw * env, 1100, "low", 2, sr)
    elif timbre == "bell":
        raw = (
            np.sin(2 * np.pi * freq * t)
            + 0.45 * np.sin(2 * np.pi * freq * 2.003 * t) * np.exp(-t * 2.5)
            + 0.25 * np.sin(2 * np.pi * freq * 3.01 * t) * np.exp(-t * 4.5)
            + 0.15 * np.sin(2 * np.pi * freq * 4.76 * t) * np.exp(-t * 6.5)
        )
        env = np.minimum(1.0, t / 0.008) * np.exp(-t * 2.8)
        return raw * env
    else:  # choir pad
        det = [-0.006, 0.0, 0.0065]
        raw = sum(np.sin(2 * np.pi * freq * (1 + d) * t) + 0.35 * np.sin(4 * np.pi * freq * (1 + d) * t) for d in det) / 3.0
        env = np.minimum(1.0, t / 0.45) * np.minimum(1.0, (dur - t) / 0.45)
        return butter_filter(raw * env, 950, "low", 2, sr)


def synth_crow_caw(sr=SR):
    dur = 0.42
    t = np.linspace(0, dur, int(dur * sr), endpoint=False)
    f = 780 - 260 * (t / dur) + 45 * np.sin(2 * np.pi * 34 * t)
    ph = 2 * np.pi * np.cumsum(f) / sr
    buzz = signal.sawtooth(ph) * 0.6 + RNG.standard_normal(len(t)) * 0.25
    caw = butter_filter(buzz, [620, 1850], "band", 3, sr)
    env = np.sin(np.pi * t / dur) ** 0.7
    return caw * env


def build_all():
    # 1. AMBIENT GRAVEYARD LOOP (12s seamless)
    dur = 12.4
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    wind_raw = RNG.standard_normal(len(t))
    wind_lo = butter_filter(wind_raw, [120, 480], "band", 2)
    wind_hi = butter_filter(wind_raw, [520, 1300], "band", 2)
    swell1 = 0.55 + 0.45 * np.sin(2 * np.pi * t / 4.2)
    swell2 = 0.5 + 0.5 * np.sin(2 * np.pi * t / 6.1 + 1.3)
    drone = 0.22 * np.sin(2 * np.pi * 55.0 * t) + 0.14 * np.sin(2 * np.pi * 82.41 * t)
    amb = wind_lo * swell1 * 0.65 + wind_hi * swell2 * 0.22 + drone * (0.7 + 0.3 * swell1)
    # Distant echoing crow caws at 3.2s and 3.75s
    caw = add_reverb(synth_crow_caw(), decay=0.6, room_sec=1.1, wet=0.65) * 0.28
    for pos in (3.1, 3.62, 8.8):
        i0 = int(pos * SR)
        if i0 + len(caw) < len(amb):
            amb[i0 : i0 + len(caw)] += caw
    amb = make_loopable(add_reverb(amb, 0.5, 0.8, 0.3), 0.4)
    save_wav("ambient_graveyard.wav", amb, peak=0.72)

    # 2. MENU MUSIC (12s gothic D-minor dark cathedral loop)
    dur = 12.4
    buf = np.zeros(int(dur * SR))
    # D minor dark progression: Dm -> Bb -> Gm -> A7
    chords = [
        (0.0, [73.42, 146.83, 174.61, 220.0]),
        (3.0, [58.27, 116.54, 146.83, 174.61]),
        (6.0, [98.00, 146.83, 196.00, 233.08]),
        (9.0, [55.00, 110.00, 138.59, 164.81]),
    ]
    for start, freqs in chords:
        i0 = int(start * SR)
        for idx, f in enumerate(freqs):
            pad = synth_note(f, 3.3, timbre="pad" if idx > 0 else "cello") * (0.35 if idx == 0 else 0.18)
            end = min(len(buf), i0 + len(pad))
            buf[i0:end] += pad[: end - i0]
    # Haunting gothic bell arpeggio
    arp = [293.66, 349.23, 440.0, 349.23, 293.66, 261.63, 293.66, 220.0,
           233.08, 293.66, 349.23, 293.66, 220.0, 277.18, 329.63, 220.0]
    for step, f in enumerate(arp):
        i0 = int(step * 0.75 * SR)
        bell = synth_note(f, 1.35, timbre="bell") * 0.16
        end = min(len(buf), i0 + len(bell))
        buf[i0:end] += bell[: end - i0]
    buf = make_loopable(add_reverb(buf, 0.75, 1.3, 0.45), 0.4)
    save_wav("music_menu.wav", buf, peak=0.80)

    # 3. ADAPTIVE TENSE CHASE LAYER (6.4s pounding 150 BPM horror chase loop)
    bpm = 150.0
    beat = 60.0 / bpm
    total_beats = 16
    dur = total_beats * beat + 0.35
    buf = np.zeros(int(dur * SR))
    ostinato = [146.83, 146.83, 174.61, 155.56, 146.83, 146.83, 220.0, 207.65]
    for b in range(total_beats):
        t0 = b * beat
        i0 = int(t0 * SR)
        # War drum / heartbeat thump
        kd = int(0.18 * SR)
        tk = np.linspace(0, 0.18, kd, endpoint=False)
        kick = np.sin(2 * np.pi * (95 * np.exp(-tk * 18) + 38) * tk) * np.exp(-tk * 14)
        if b % 2 == 0:
            buf[i0 : min(len(buf), i0 + kd)] += kick[: min(kd, len(buf) - i0)] * 0.85
        # Urgent staccato strings (eighth notes)
        for sub in (0, 0.5):
            idx = int((b * 2 + int(sub * 2)) % len(ostinato))
            st = synth_note(ostinato[idx], 0.19, timbre="cello") * (0.48 if sub == 0 else 0.30)
            s0 = int((t0 + sub * beat) * SR)
            end = min(len(buf), s0 + len(st))
            if s0 < len(buf):
                buf[s0:end] += st[: end - s0]
        # Metallic hi-hat ticking pulse
        hh_len = int(0.06 * SR)
        hh = butter_filter(RNG.standard_normal(hh_len), 3200, "high", 2) * np.exp(-np.linspace(0, 1, hh_len) * 18)
        s1 = int((t0 + 0.5 * beat) * SR)
        if s1 + hh_len < len(buf):
            buf[s1 : s1 + hh_len] += hh * 0.20
    buf = make_loopable(add_reverb(buf, 0.35, 0.55, 0.25), 0.35)
    save_wav("music_chase.wav", buf, peak=0.84)

    # 4. REAPER FOOTSTEP + CLOAK SWISH
    dur = 0.16
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    gravel = butter_filter(RNG.standard_normal(len(t)), [220, 1400], "band", 2) * np.exp(-t * 28)
    swish = butter_filter(RNG.standard_normal(len(t)), [700, 2400], "band", 2) * np.sin(np.pi * t / dur) * 0.35
    save_wav("reaper_footstep.wav", gravel * 0.7 + swish, peak=0.7)

    # 5. REAPER DASH-SLASH (Razor metallic scythe ring + spectral dash whoosh)
    dur = 0.38
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    whoosh = butter_filter(RNG.standard_normal(len(t)), [280, 2600], "band", 2) * np.sin(np.pi * (t / dur) ** 0.65)
    sweep_f = 1650 * np.exp(-t * 5.2) + 420
    ph = 2 * np.pi * np.cumsum(sweep_f) / SR
    blade = (np.sin(ph) * 0.5 + np.sin(ph * 2.41) * 0.35 + np.sin(ph * 3.87) * 0.2) * np.exp(-t * 8.5)
    sub = np.sin(2 * np.pi * (140 * np.exp(-t * 10) + 45) * t) * np.exp(-t * 11) * 0.7
    slash = add_reverb(whoosh * 0.65 + blade * 0.55 + sub * 0.6, 0.22, 0.4, 0.25)
    save_wav("reaper_dash_slash.wav", slash, peak=0.92)

    # 6. HIT IMPACT (Crunchy cleave + meaty bass thump)
    dur = 0.26
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    thud = np.sin(2 * np.pi * (160 * np.exp(-t * 24) + 42) * t) * np.exp(-t * 16)
    crunch = butter_filter(RNG.standard_normal(len(t)), [450, 3800], "band", 2) * np.exp(-t * 26)
    spark = np.sin(2 * np.pi * 1950 * t) * np.exp(-t * 32) * 0.3
    save_wav("hit_impact.wav", thud * 0.85 + crunch * 0.7 + spark, peak=0.92)

    # 7. REAPER HURT
    dur = 0.30
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    groan = signal.sawtooth(2 * np.pi * (150 - 65 * t / dur) * t)
    groan = butter_filter(groan, [120, 620], "band", 2) * np.exp(-t * 7.5)
    crack = butter_filter(RNG.standard_normal(len(t)), [800, 3500], "band", 2) * np.exp(-t * 35)
    save_wav("reaper_hurt.wav", groan * 0.7 + crack * 0.55, peak=0.88)

    # 8. WITCH ALERT (Eerie staccato cackle / shriek)
    dur = 0.46
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    # 3 quick rising-falling cackle bursts
    burst = np.maximum(0.0, np.sin(2 * np.pi * 7.5 * t)) ** 1.6 * np.exp(-t * 3.0)
    f = 680 + 380 * np.sin(2 * np.pi * 6.5 * t) + 120 * np.sin(2 * np.pi * 24 * t)
    ph = 2 * np.pi * np.cumsum(f) / SR
    voice = butter_filter(signal.sawtooth(ph) * 0.7 + RNG.standard_normal(len(t)) * 0.2, [600, 2600], "band", 3)
    save_wav("witch_alert.wav", add_reverb(voice * burst, 0.3, 0.5, 0.35), peak=0.88)

    # 9. WITCH CAST (Arcane bolt launch)
    dur = 0.34
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    f = 320 + 950 * (1 - np.exp(-t * 9)) * np.exp(-t * 2.5)
    ph = 2 * np.pi * np.cumsum(f) / SR
    zap = (np.sin(ph) + 0.5 * np.sin(ph * 2.02)) * np.exp(-t * 8)
    fizz = butter_filter(RNG.standard_normal(len(t)), [1400, 4600], "band", 2) * np.exp(-t * 14)
    save_wav("witch_cast.wav", add_reverb(zap * 0.7 + fizz * 0.45, 0.2, 0.35, 0.25), peak=0.86)

    # 10. WITCH CLAW SLASH (Vicious double talon rip)
    dur = 0.32
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    rip = butter_filter(RNG.standard_normal(len(t)), [900, 4800], "band", 2)
    env = np.exp(-((t - 0.06) / 0.045) ** 2) + 0.85 * np.exp(-((t - 0.16) / 0.05) ** 2)
    screech = np.sin(2 * np.pi * (1900 - 1100 * t / dur) * t) * env * 0.4
    punch = np.sin(2 * np.pi * 90 * t) * np.exp(-t * 15) * 0.55
    save_wav("witch_claw.wav", rip * env * 0.8 + screech + punch, peak=0.92)

    # 11. WARDEN HEAVY FOOTSTEP (Ground-shaking sub thump)
    dur = 0.42
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    stomp = np.sin(2 * np.pi * (78 * np.exp(-t * 11) + 28) * t) * np.exp(-t * 7.5)
    grumble = butter_filter(RNG.standard_normal(len(t)), 240, "low", 3) * np.exp(-t * 9)
    save_wav("warden_step.wav", add_reverb(stomp * 0.9 + grumble * 0.65, 0.3, 0.45, 0.25), peak=0.92)

    # 12. WARDEN STAFF CHARGE (0.45s eerie eldritch rising resonance)
    dur = 0.45
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    f = 180 + 780 * (t / dur) ** 1.8
    ph = 2 * np.pi * np.cumsum(f) / SR
    hum = (np.sin(ph) + 0.45 * np.sin(ph * 1.5) + 0.25 * signal.sawtooth(ph * 0.5)) * (t / dur) ** 0.7
    save_wav("warden_charge.wav", butter_filter(hum, 3000, "low", 2), peak=0.86)

    # 13. WARDEN STAFF BLAST (Devastating beam thunder)
    dur = 0.65
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    boom = np.sin(2 * np.pi * (145 * np.exp(-t * 9) + 32) * t) * np.exp(-t * 4.8)
    beam = butter_filter(signal.sawtooth(2 * np.pi * (320 - 180 * t / dur) * t), [180, 2400], "band", 2) * np.exp(-t * 5.2)
    crackle = butter_filter(RNG.standard_normal(len(t)), [600, 4200], "band", 2) * np.exp(-t * 7.0)
    save_wav("warden_blast.wav", add_reverb(boom * 0.9 + beam * 0.55 + crackle * 0.55, 0.4, 0.7, 0.3), peak=0.95)

    # 14. WARDEN SHADOW CLONE SUMMON (Terrifying spectral choir rift howl)
    dur = 1.05
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    f_list = [110, 116.54, 164.81, 233.08, 311.13]  # Dissonant tritone dark chord
    howl = sum(np.sin(2 * np.pi * f * (1 + 0.04 * np.sin(2 * np.pi * 4.5 * t)) * t) for f in f_list) / len(f_list)
    rift = butter_filter(RNG.standard_normal(len(t)), [200, 1800], "band", 2) * np.sin(np.pi * t / dur)
    env = np.minimum(1.0, t / 0.14) * np.exp(-t * 1.8)
    save_wav("warden_summon.wav", add_reverb((howl * 0.75 + rift * 0.45) * env, 0.65, 1.0, 0.5), peak=0.92)

    # 15. SOUL PICKUP CHIME (Ethereal luminous harmonic chime + misty lift)
    dur = 0.75
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    chime = np.zeros(len(t))
    for off, f, g in [(0.0, 587.33, 0.65), (0.07, 880.0, 0.65), (0.15, 1174.66, 0.55)]:
        i0 = int(off * SR)
        n = synth_note(f, dur - off, timbre="bell") * g
        end = min(len(chime), i0 + len(n))
        chime[i0:end] += n[: end - i0]
    shimmer = butter_filter(RNG.standard_normal(len(t)), [2200, 5200], "band", 2) * np.exp(-t * 6.5) * 0.18
    save_wav("soul_pickup.wav", add_reverb(chime + shimmer, 0.55, 0.9, 0.45), peak=0.90)

    # 16. CHEST OPEN (Iron creak + gold coin burst cascade)
    dur = 0.92
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    buf = np.zeros(len(t))
    # Iron hinge creak (0..0.32s)
    tc = t[: int(0.32 * SR)]
    creak = butter_filter(signal.sawtooth(2 * np.pi * (210 + 95 * tc / 0.32) * tc), [280, 1400], "band", 2) * np.sin(np.pi * tc / 0.32)
    buf[: len(tc)] += creak * 0.5
    # Coin cascade (0.24..0.85s)
    coin_freqs = [2637, 3136, 3520, 4186, 2960, 3729, 4435, 3322]
    for idx, cf in enumerate(coin_freqs):
        s0 = int((0.22 + idx * 0.055) * SR)
        cl = int(0.24 * SR)
        tk = np.linspace(0, 0.24, cl, endpoint=False)
        coin = (np.sin(2 * np.pi * cf * tk) + 0.5 * np.sin(2 * np.pi * cf * 1.48 * tk)) * np.exp(-tk * 16)
        end = min(len(buf), s0 + cl)
        buf[s0:end] += coin[: end - s0] * 0.35
    save_wav("chest_open.wav", add_reverb(buf, 0.3, 0.5, 0.25), peak=0.88)

    # 17. ACID BUBBLING LOOP (3.2s seamless)
    dur = 3.55
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    hiss = butter_filter(RNG.standard_normal(len(t)), [1600, 4800], "band", 2) * 0.18
    buf = hiss.copy()
    # Add 26 wet rising frequency bubble pops
    for _ in range(28):
        s0 = int(RNG.uniform(0.05, dur - 0.15) * SR)
        bl = int(RNG.uniform(0.045, 0.085) * SR)
        tb = np.linspace(0, bl / SR, bl, endpoint=False)
        f0 = RNG.uniform(190, 420)
        f1 = f0 * RNG.uniform(2.1, 3.2)
        ph = 2 * np.pi * np.cumsum(np.linspace(f0, f1, bl)) / SR
        pop = np.sin(ph) * np.sin(np.pi * tb / (bl / SR)) ** 1.4
        buf[s0 : s0 + bl] += pop * RNG.uniform(0.35, 0.75)
    save_wav("acid_bubble.wav", make_loopable(buf, 0.35), peak=0.72)

    # 18. DEATH-TO-SMOKE DISSOLVE (Haunting downward spectral dissipation + toll)
    dur = 1.45
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    wisp = butter_filter(RNG.standard_normal(len(t)), [300, 2600], "band", 2) * np.sin(np.pi * (t / dur) ** 0.7)
    sweep = np.sin(2 * np.pi * (380 * np.exp(-t * 2.2) + 52) * t) * np.exp(-t * 2.2) * 0.6
    toll = synth_note(146.83, dur, timbre="bell") * 0.45
    save_wav("death_smoke.wav", add_reverb(wisp * 0.55 + sweep + toll, 0.7, 1.2, 0.5), peak=0.90)

    # 19. BUSH RUSTLE
    dur = 0.28
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    leaves = butter_filter(RNG.standard_normal(len(t)), [1200, 4800], "band", 2)
    env = np.sin(np.pi * t / dur) * (0.65 + 0.35 * np.sin(2 * np.pi * 24 * t))
    save_wav("bush_rustle.wav", leaves * env, peak=0.68)

    # 20. UI CLICK (Gothic tactile click)
    dur = 0.11
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    click = np.sin(2 * np.pi * (620 * np.exp(-t * 36) + 180) * t) * np.exp(-t * 32)
    ping = np.sin(2 * np.pi * 1320 * t) * np.exp(-t * 40) * 0.35
    save_wav("ui_click.wav", click * 0.8 + ping, peak=0.80)

    # 21. VICTORY FANFARE (Dark emerald gothic triumphant chord)
    dur = 2.2
    buf = np.zeros(int(dur * SR))
    notes = [(0.0, 293.66), (0.14, 369.99), (0.28, 440.0), (0.44, 587.33), (0.58, 739.99)]
    for st, f in notes:
        i0 = int(st * SR)
        n = synth_note(f, dur - st, timbre="bell") * 0.45 + synth_note(f * 0.5, dur - st, timbre="pad") * 0.35
        end = min(len(buf), i0 + len(n))
        buf[i0:end] += n[: end - i0]
    save_wav("victory_fanfare.wav", add_reverb(buf, 0.85, 1.4, 0.5), peak=0.90)

    # 22. INTRO CINEMATIC SWELL (Shot 2 Reaper rising braaam)
    dur = 2.6
    t = np.linspace(0, dur, int(dur * SR), endpoint=False)
    swell_env = (np.minimum(1.0, t / 1.45) ** 1.5) * np.exp(-np.maximum(0.0, t - 1.5) * 2.4)
    braam = (
        signal.sawtooth(2 * np.pi * 55.0 * t) * 0.5
        + signal.sawtooth(2 * np.pi * 55.4 * t) * 0.5
        + np.sin(2 * np.pi * 110.0 * t) * 0.4
    )
    braam = butter_filter(braam, 420, "low", 3) * swell_env
    shimmer = butter_filter(RNG.standard_normal(len(t)), [900, 3200], "band", 2) * swell_env * 0.22
    save_wav("intro_swell.wav", add_reverb(braam + shimmer, 0.8, 1.3, 0.45), peak=0.92)

    print(f"Synthesized 22 original studio audio assets into {PUBLIC_AUDIO}")


if __name__ == "__main__":
    build_all()
