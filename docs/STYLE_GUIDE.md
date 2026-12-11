# Green Reaper — Real-3D Visual Style Bible (Section 4 Visual Quality Bar)

## 1. Color Contrast Architecture (Eliminating Monochrome Green)
Every entity occupies a distinct hue, value, and temperature lane so silhouettes separate effortlessly on a 6-inch phone screen:

| Layer / Entity | Primary Albedo | Roughness / Metal | Emissive / Rim Accent | Temperature |
|---|---|---|---|---|
| **Night Sky & Fog** | Midnight slate-blue `#07121E` → `#0F2436` | — | Pale blue moonlight `#9CCBFF` | Cold Blue |
| **Graveyard Soil & Mud** | Damp charcoal-umber `#1B2026` & wet puddle dark `#0E1318` | `0.86` dry / `0.16` wet puddles | None (catches blue moon specular!) | Neutral-Cool Dark |
| **Weathered Cobblestones** | Slate granite `#323B46` with muted moss `#24382A` | `0.78` | None | Cool Slate |
| **Tombstones / Crypt / Crosses** | Chiseled pale weathered granite `#4A5663` + dark crevice AO | `0.82` | Crisp moonlight edge highlight | Cool Stone |
| **Dead Trees & Bark** | Charred umber bark `#2C231D` | `0.90` | Faint blue moon rim | Warm-Dark Wood |
| **Graveyard Lanterns** | Forged blackened iron `#1D2228` | `0.38`, `metal 0.85` | **Warm Amber Flame `#FF9A3C`** (casting warm pools on blue stone!) | **Warm Amber** |
| **Green Reaper (Hero)** | Near-black coarse weave cloak `#0D1116`, forged iron chains `#5C6973`, **Bone-White Skull, Ribcage & Scythe Edge `#E6E0D0`** | Cloak `0.88`, Bone `0.48`, Steel `0.26 / metal 0.88` | **Cold Emerald Eyes & Scythe Vein `#22F58A`** + subtle pale-blue rim highlight | **High-Contrast Black / Bone / Cold Emerald** |
| **Toxic Acid Pools & Streams** | Deep chartreuse `#1D3A08` → **Toxic Yellow-Green / Lime `#B6FF1E`** | Glossy fluid `0.12` | Bubbling yellow-lime `#CCFF33` glow (clearly distinct from Reaper's cold emerald!) | **Acid Yellow-Lime** |
| **Smoke Souls** | Translucent mist white-cyan `#D8FFF0` | — | Soft pale mint `#98FFD8` | Ethereal Pale |
| **Shadow Witches (3 Variants)** | Pitch shadow-black skin & torn cloth `#08090D` | `0.85` | Pure **White Glowing Eyes `#FFFFFF`** + Variant Magic Hand: Violet `#B44DFF`, Amber-Orange `#FF8C24`, Cold-Cyan `#2CE6FF` | **Void Black + Vivid Arcane Accent** |
| **Faceless Warden (Boss)** | Heavy charcoal-black robes `#101218` + **Pure Black Void Hood `#000000`** | `0.86`, iron pauldrons `0.34 / metal 0.85` | **Crimson / Deep Violet `#F02464` / `#9A2EFF`** staff crystal & embers | **Dread Crimson-Violet** |

---

## 2. Lighting & Atmosphere Rig
1. **Low Ambient Fill**: Subtle HemisphereLight (`sky #385E82`, `ground #0E1319`, intensity `0.38`) + real night HDRI (`dikhololo_night_1k.hdr` via PMREM, `envMapIntensity: 0.55`) — never flat or over-bright.
2. **Strong Moonlit Directional Key Light**: Pale blue-silver (`#A9D4FF`, intensity `2.8`), angled steeply from upper-right-rear casting **long, soft real-time PCF shadows** (`2048×2048` on Ultra/High, `1024×1024` on Medium) across cobblestones, tombstones, dead trees, witches, and the Reaper.
3. **Hero Readability Spotlight**: Dedicated soft narrow `SpotLight` (`#C8F2FF` / faint emerald tint, `penumbra: 0.72`, `angle: 0.42`) tracking directly above the Reaper to gently illuminate the wet ground around his boots and highlight his bone-white skull, ribcage, and scythe blade.
4. **Warm vs. Cool Accent Point Lights**:
   - **Warm Amber Graveyard Lampposts** (`#FF9E44`, real PointLights casting inviting warm pools across cold moonlit stone!).
   - **Acid Pool Under-Glow** (`#A8FF20`, low yellow-green bounce illuminating rocks and bridge undersides!).
   - **Witch Arcane Hand & Boss Crimson Crystal PointLights** illuminating nearby ground and props dynamically!
5. **Atmospheric Depth**:
   - Exponential distance fog (`#081420`) + custom low-altitude height-mist fog layer hugging the graveyard floor.
   - Subtle angled **volumetric-look moonlight god-rays** descending from the moon across the crypt & clearing.
   - Drifting translucent ground mist curls, sparse floating dust/fireflies, and slow falling dead leaves.
6. **Post-Processing Stack** (Ultra / High; lighter on Medium; direct render on Low):
   - **ACES Filmic Tone Mapping** (`exposure: 1.15`)
   - **Half-Res Selective HDR Bloom** (`threshold: 0.88, strength: 0.42, radius: 0.45`) — blooms ONLY bright emissives (eyes, flames, acid veins, scythe energy, arcane bolts)
   - **Custom Cinematic Grade Pass**: subtle color contrast lift, smooth dark-edge **vignette**, and mild **film grain** (`0.022`) for a console horror finish.

---

## 3. Camera & Framing Spec
- **Projection**: True `PerspectiveCamera` with narrow cinematic FOV **`35°`** (auto-adjusted to `38°` on ultra-wide 20:9 phones so vertical sightline stays crisp).
- **Elevation Pitch**: **`54°`** downward angle — classic Brawl-Stars / Diablo 3/4 isometric tactical view with unmistakable 3D vertical parallax across trees, lamps, crypt, and characters.
- **Hero Screen Height**: Tuned to **`14%–16%` of viewport height** (strictly within the required `12%–18%` band) so the Reaper's bone-white skull, glowing emerald eyes, ribcage, iron chains, billowing cloak, and curved scythe are immediately readable on a mobile phone.
- **Dynamic Feel**: Smooth exponential follow + subtle velocity look-ahead (`0.85u`) + punchy dynamic zoom pulse during Dash-Slash & heavy boss impacts.
- **Obstacle Occlusion Fade**: Trees, crypt walls, and tall monuments passing between the camera and the Reaper automatically fade/dither smoothly (`opacity → 0.30`) so the player is NEVER obscured.

---

## 4. Controls & HUD Clarity
- **Always-Visible Left Virtual Joystick**: Fixed translucent dark-emerald & bone-white base ring + tactile thumb knob permanently visible in the bottom-left safe area (configurable size & opacity in Settings). Touching anywhere on the left half smoothly grabs/re-centers the ring beneath the thumb, then gently returns to its home anchor on release so players immediately know where to touch.
- **Bottom-Right SLASH Button**: Large ergonomic emerald-rimmed tactile ring with radial cooldown sweep and 2 glowing charge pips.
- **Premium Dark-Slate & Bone-White HUD**: High-contrast bone-white typography (`#EEF4F0`), crisp thin dark-emerald borders, notch/cutout safe-area padding, compact top-right minimap, and optional Dev Performance Overlay (`FPS | Draw Calls | Triangles | Quality Tier`).
