# Green Reaper — Real-3D Verification & Release Test Report (v2.0.0)

## 1. Engine & Visual Architecture Summary
- **Engine**: Three.js (`r187`) WebGL2 PBR Engine (`src/game3d/`, `src/verticalslice/`)
- **Characters & Boss (`public/models/*.glb`)**: Built & rigged in **Blender 4.5.10 LTS** using **Blender Studio CC0 Human Base Meshes** (`Skull - Realistic`, `Hand - Realistic`, `GEO-body_female_realistic`) + bespoke gothic PBR textures (`assets/generated_pbr/`):
  - **Green Reaper (`green_reaper.glb`)**: Peaked gothic hood, sculpted scowling skull with cold-emerald eyes, alpha-cutout jagged torn cape & battle skirt, criss-crossing iron chains, bandage-wrapped forearms & shins, hooked war-scythe with blazing emerald edge, 5 NLA animations + live spring-bone cloth physics.
  - **Shadow Witches (`witch_violet.glb`, `witch_yellow.glb`, `witch_cyan.glb`)**: Living-shadow ink shader + thin variant Fresnel rim, 3 distinct flame-ribbon hair silhouettes & shredded alpha gowns, glowing white eyes, 4 NLA animations + spring-bone hair/skirt physics.
  - **Faceless Warden Boss (`boss_warden.glb`)**: Towering 2.95m overlord with abyssal black faceless hood, gothic shoulder pauldrons, crimson-violet staff crystal, 3-layer **3D Sinusoidal Wavy-Ray Staff Beam** + wavy ground telegraph + 3 translucent **Shadow Clones**.
  - **Swirling Smoke Soul (`prop_smoke_soul.glb`)**: Sculpted S-curved 3D ghost with hollow sockets & 9 helical smoke tendrils driven by an animated FBM ectoplasm shader.
- **Environment**: 4-layer height-blended Poly Haven CC0 PBR terrain with wet glossy rain puddles, winding bubbling yellow-green flow-map acid river (`TerrainRiver3D.ts`), 3 carved stone bridges, warm amber cemetery lanterns, North Crypt Escape Portal, automatic obstacle occlusion fade, and ACES Filmic + Half-Res Bloom post-processing.

## 2. Automated Tests (`npm test` / `npm run build`)
- **TypeScript (`tsc --noEmit`) & Vite Bundle (`vite build`)**: **PASS** (`0` errors).
- **Vitest (`vitest run`)**: `2 test files passed, 4/4 tests passed` (`tests/mapgen.test.ts` 40-seed BFS reachability + `tests/gameplay.test.ts` balance & stability).

## 3. Isolated Offline WebGL2 Visual QA (`qa_capture_m2.mjs` & `qa_capture_final.mjs`)
Executed directly against offline `file:///.../dist/index.html` in Headless Chrome WebGL2 across **20:9 Mobile (`915×412 @ 2x DPR`)** and **16:9 (`1280×720`)**:
- **Console / WebGL / GLSL Shader Errors**: `0` (`[]`).
- **20:9 Mobile Menu (`docs/screenshots/final_01_menu_20x9_phone.png`)**: Full unclipped 3D Green Reaper displayed cleanly on right; PLAY, ARMORY SHOP, SETTINGS & saved Gold accessible on left.
- **Armory Shop (`docs/screenshots/final_03_armory_shop.png`)**: Persistent upgrades and live 3D aura skins verified (`120 -> 60` Gold deducted cleanly after Scythe Edge rank up).
- **Core Gameplay (`docs/screenshots/m2_02_acid_river_bridge.png`, `m2_03_witch_combat_slash.png`)**: Safe stone bridge crossing over acid river (`inAcid: false`), Dash-Slash `-1300` hit & Witch kill verified, bush stealth & Coffin Chest gold verified, `13.3%–14.7%` mobile Reaper screen height framing.
- **Faceless Warden Boss & 3D Wavy Ray (`docs/screenshots/final_04_boss_warden_closeup.png`, `final_05_boss_wavy_ray_combat.png`, `final_06_crypt_escape_portal.png`)**: 3-layer undulating wavy ray firing + 3 active Shadow Clones + crimson Boss diamond minimap icon + unlocked Crypt Escape Portal verified.

## 4. Offline Android Packaging & Permission Audit (`v2.0.0`, `versionCode 2`)
- **Release APK**: `release/GreenReaper-release.apk` (`64,280,480` bytes / `61.3 MB`) — `minSdk 24`, `compileSdk 35`, `targetSdk 36`, `arm64-v8a`, R8 minified & release-signed (`apksigner verify` SHA-256 `2e2f4b...`).
- **Google Play Bundle**: `release/GreenReaper-release.aab` (local Play upload artifact, excluded from Git).
- **Offline Permission Audit (`aapt2 dump permissions`)**:
  - `android.permission.VIBRATE` ONLY — **ZERO `android.permission.INTERNET`**.
