# ☠️ GREEN REAPER — Real-3D Dark-Fantasy Action Survival

<div align="center">

[![Android APK](https://img.shields.io/badge/Android-Download_APK_(v2.0.0)-26f08a?style=for-the-badge&logo=android&logoColor=05120b)](./release/GreenReaper-release.apk)
![Offline](https://img.shields.io/badge/100%25_Offline-Zero_INTERNET_Permission-1e88e5?style=for-the-badge)
![Three.js PBR](https://img.shields.io/badge/Engine-Three.js_WebGL2_PBR-111820?style=for-the-badge&logo=threedotjs&logoColor=white)
![Target SDK 36](https://img.shields.io/badge/Android-API_24_to_36_(arm64)-34d058?style=for-the-badge)

**Harvest 10 swirling Smoke Souls across a procedurally generated moonlit graveyard, outmaneuver Shadow Witches through haunted bushes, survive toxic acid rivers, and defeat the Faceless Warden — 100% offline on Android and WebGL2.**

</div>

---

## 📱 Download & Test on Android

Want to test **Green Reaper** directly on your Android phone (`Android 7.0+` / `arm64-v8a`, `100% offline`, **zero** `INTERNET` permission, no ads or tracking)?

1. Download **[`release/GreenReaper-release.apk`](./release/GreenReaper-release.apk)** (`61.3 MB`, release-signed `v2.0.0`).
2. Tap the downloaded APK on your phone and allow **Install from this source** if prompted.
3. Launch **Green Reaper** in landscape mode and play completely offline!

---

## 📸 In-Game Screenshots

### Live 3D Main Menu & Offline Armory Shop
| Live 3D Sanctuary Title Screen (`20:9` Mobile) | Reaper Armory (Upgrades & Live 3D Aura Skins) |
| :---: | :---: |
| ![Live 3D Main Menu](./docs/screenshots/final_01_menu_20x9_phone.png) | ![Armory Shop](./docs/screenshots/final_03_armory_shop.png) |

### Rigged 3D Dark-Fantasy Characters (Blender 4.5 + PBR)
| Green Reaper & 3D Smoke Soul Close-Up | Shadow Witches (`Violet`, `Yellow`, `Cyan`) | The Faceless Warden Boss |
| :---: | :---: | :---: |
| ![Green Reaper 3D](./docs/screenshots/m1_03_reaper_closeup_3d.png) | ![Shadow Witches 3D](./docs/screenshots/m1_04_witch_closeup_3d.png) | ![Faceless Warden 3D](./docs/screenshots/final_04_boss_warden_closeup.png) |

### Combat, Stealth & Boss Mechanics
| Acid River & Carved Stone Bridge | Dash-Slash Combat (`-1300` Crit Arc) |
| :---: | :---: |
| ![Stone Bridge Over Acid River](./docs/screenshots/m2_02_acid_river_bridge.png) | ![Dash-Slash Combat](./docs/screenshots/m2_03_witch_combat_slash.png) |

| Faceless Warden's 3D Wavy-Ray Beam & Shadow Clones | Unlocked North Crypt Escape Portal |
| :---: | :---: |
| ![Faceless Warden Wavy-Ray Beam](./docs/screenshots/final_05_boss_wavy_ray_combat.png) | ![Crypt Escape Portal](./docs/screenshots/final_06_crypt_escape_portal.png) |

---

## ✨ Key Features

- **100% Real-3D WebGL2 PBR Pipeline**: Volumetric Blender-sculpted & rigged `.glb` characters and graveyard props, 4-layer height-blended terrain (mud & dead leaves, moonlit cobblestones, moss, glossy reflective rain puddles), real-time PCF shadows, HDRI night IBL, ACES Filmic tone mapping, and selective half-res bloom (`Ultra`, `High`, `Medium`, and `Low` quality tiers).
- **Tactile Brawl-Stars-Style 3/4 Action & Combat**:
  - Zoomed-in perspective camera (`36°–38°` FOV, `54°` pitch) with velocity look-ahead, automatic tree/crypt occlusion fade, screen shake, and hit-stop.
  - **Dash-Slash**: 2 charges with radial cooldown ring, `42%` hit cooldown refund, forward-cone auto-aim assist, and glowing crescent slash trail.
  - **Always-Visible Touch & Desktop Controls**: Fixed bottom-left virtual joystick (`WASD`/Arrows supported) + bottom-right **SLASH** button (`Space` or drag-to-aim).
- **Seeded Procedural Graveyard & Objectives**:
  - Every run builds a unique moonlit sanctuary with a **winding flow-map yellow-green acid river** (`350 DPS` + slow), **3 stone bridges**, **12 swirling 3D Smoke Souls** (`10` needed to unlock the North Crypt Escape Portal), **3 gold-filled Coffin Chests**, and **5 hiding bushes**.
- **Smart Enemy AI & 3 Witch Variants**:
  - **Violet Stalkers** (rapid shadow bolts), **Yellow Hexers** (3-bolt spreading hex fan), and **Cyan Banshees** (chilling frost-orbs & deadly close-range claw slashes) with vision cones, line-of-sight obstacle checks, `!`/`?` alert & search states, and bush stealth detection.
- **Boss Fight — The Faceless Warden (`14,000 HP`)**:
  - Unleashes a **3-layer undulating 3D sinusoidal Wavy-Ray Staff Beam** with a wavy ground telegraph ribbon, and summons **3 translucent Shadow Clones** while dropping a `+250 Gold` bounty on defeat.
- **100% Offline Meta-Progression & Original Spatial Audio**:
  - Bank gold locally to upgrade **Scythe Edge**, **Soul Vitality**, **Phantom Stride**, and **Reaper Greed**, unlock **Frost Wraith** & **Blood Harvester** 3D scythe/cloak aura skins, backed by 22 synthesized offline `.wav` music tracks and SFX.

---

## 🛠️ Tech Stack & Architecture

| Layer | Technology | Details |
|---|---|---|
| **3D Engine** | [Three.js](https://threejs.org/) (`r187`) + WebGL2 | Custom PBR terrain & acid shaders, `SkinnedMesh` skeletal animations, `SpringBoneSystem` cloth/hair physics, `EffectComposer` post-processing |
| **Language & Bundler** | TypeScript `5.8` + Vite `6` | Offline-safe IIFE build (`file://` compatible XHR asset loading) |
| **3D Asset Pipeline** | Blender `4.5.10 LTS` (`bpy`) + Python | Headless procedural sculpting, rigging, NLA animations, CC0 Poly Haven PBR & Blender Studio base meshes (see [`docs/LICENSES.md`](./docs/LICENSES.md)) |
| **Android Shell** | Kotlin + Android WebView | `minSdk 24` / `compileSdk 35` / `targetSdk 36`, `arm64-v8a`, `VIBRATE` only, zero `INTERNET` permission |
| **Verification** | Vitest + Headless Chrome CDP | Automated unit/mapgen tests & 16:9 + 20:9 mobile WebGL2 visual QA captures |

```text
├── src/
│   ├── game3d/           # Core M2-M4 3D engine: Controller, Boss & Wavy-Ray, Procedural World, River/Terrain Shader, HUD, Shop
│   ├── verticalslice/    # Offline XHR GLB/HDRI loader, PBR ground/acid shaders, SpringBone cloth/hair physics
│   ├── engine/           # Web Audio synthesizer player, InputManager, Haptics bridge, PRNG, balance loader
│   └── world/ & engine3d/# Legacy mapgen/collision modules covered by Vitest unit suite
├── public/
│   ├── models/           # 18 real-3D GLBs + manifest.json (Reaper, Boss Warden, 3 Witches, Smoke Soul, Graveyard Props)
│   ├── textures/         # Night HDRI + Poly Haven CC0 terrain PBR maps (Diffuse, NormalGL, ARM)
│   └── audio/            # 22 offline-bundled .wav music loops and combat SFX
├── scripts/              # Blender 4.5 build scripts, CC0 downloader, /assets/incoming/ auto-importer, WebGL2 QA scripts
├── android/              # Native offline Kotlin Android project (v2.0.0)
├── docs/                 # Implementation plan, visual style guide, asset prompts, licenses, showcase screenshots
└── release/              # Ready-to-install GreenReaper-release.apk (v2.0.0)
```

---

## 🚀 Build & Run Locally

### Prerequisites
- **Node.js** `18+` & `npm`
- **Android Studio / Android SDK** (optional, only for compiling APK/AAB locally; needs SDK `35` & Build-Tools `36`)
- **Blender 4.5 LTS + Python 3** (optional, only if modifying 3D models or using `/assets/incoming/` drop-in overrides)

### 1. Run Web / Desktop Build
```bash
npm install
npm run dev      # Starts Vite dev server at http://127.0.0.1:5173
```

### 2. Run Tests & Production Bundle
```bash
npm test         # Runs Vitest unit & 40-seed mapgen tests
npm run build    # Type-checks (tsc --noEmit) & bundles into dist/
```

### 3. Swap Any Custom 3D `.glb` Model (Drop-In Auto-Importer)
Drop custom `.glb` models named `green_reaper.glb`, `witch_violet.glb`, `boss_warden.glb`, etc. into `assets/incoming/`, then run:
```bash
npm run import:assets
```
See [`docs/ASSET_REQUESTS.md`](./docs/ASSET_REQUESTS.md) for compatible model filenames and AI-3D prompts.

### 4. Compile Offline Android APK
```bash
npm run build
npm run sync:android
cd android
./gradlew assembleDebug    # Debug APK (or assembleRelease with your own keystore)
```

---

## 📜 Licenses & Credits

All game code, custom GLSL shaders, procedural character cloth/armor PBR textures, audio tracks, and Blender rigs are original to **Green Reaper**. All external PBR textures, night HDRI, and base anatomical meshes are **100% CC0 1.0 Public Domain** (Poly Haven & Blender Studio Human Base Meshes). Full attribution and provenance are tracked in [`docs/LICENSES.md`](./docs/LICENSES.md).
