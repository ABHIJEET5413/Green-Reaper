# Green Reaper — 3D Asset Requests & Drop-In Override Guide

This project ships with a **complete, real-3D rigged Blender 4.5 LTS + CC0 asset suite** out of the box so Milestone M1 runs immediately with zero placeholders.

If you want to upgrade any hero character or prop with external AI-generated 3D sculpts (Meshy, Tripo3D, Rodin Hyper3D, Hunyuan3D, Luma), simply:
1. Generate the model using the ready-to-paste prompt below and export as **`.glb`** (or **`.fbx`**).
2. Drop the file into **`assets/incoming/<target_filename>`** (for example: `assets/incoming/green_reaper.glb`).
3. Run **`npm run import:assets`** — our headless Blender 4.5 LTS auto-importer (`scripts/import_incoming_assets.py`) automatically cleans topology, normalizes scale/pivot (`feet at y=0`, facing `+Z`), validates/fixes PBR textures (albedo, normal, ORM, emissive), generates LODs, computes collision bounds, and publishes directly into `public/models/`.

---

## Asset Status Table

| # | Asset Name | Role | Current Status | Poly Budget (LOD0 / LOD1) | Texture Res | Rig Requirements | Drop-In Path (`assets/incoming/...`) |
|---|---|---|---|---|---|---|---|
| 1 | `green_reaper.glb` | Hero Player | **Built & Rigged (Blender 4.5 + CC0 Studio Skull)** *(Optional AI Upgrade)* | 25k–45k / 12k | 2K PBR (Albedo, Normal, ORM, Emissive) | Mixamo-compatible Humanoid + 6 Cloak Spring Bones + Scythe Weapon Bone | `assets/incoming/green_reaper.glb` |
| 2 | `witch_violet.glb` | Enemy Witch (Hex) | **Built & Rigged (Blender 4.5 + CC0 Studio Female)** *(Optional AI Upgrade)* | 18k–35k / 10k | 2K PBR + Hair Cards | Humanoid + 6 Hair Spring Bones + 6 Skirt Hem Bones | `assets/incoming/witch_violet.glb` |
| 3 | `witch_amber.glb` | Enemy Witch (Blight) | **Scheduled M2** *(Optional AI Upgrade)* | 18k–35k / 10k | 2K PBR + Hair Cards | Same as Witch #1 (distinct windswept hair & torn robes) | `assets/incoming/witch_amber.glb` |
| 4 | `witch_cyan.glb` | Enemy Witch (Frost) | **Scheduled M2** *(Optional AI Upgrade)* | 18k–35k / 10k | 2K PBR + Hair Cards | Same as Witch #1 (distinct upward crown hair & hooded mantle) | `assets/incoming/witch_cyan.glb` |
| 5 | `faceless_warden.glb` | Boss (1.8× Scale) | **Scheduled M3** *(Optional AI Upgrade)* | 40k–75k / 18k | 4K PBR | Humanoid + Heavy Robe Bones + Staff Socket (NO face geometry inside hood) | `assets/incoming/faceless_warden.glb` |
| 6 | `prop_crypt.glb` | Central Mausoleum | **Built (Blender 4.5 + Poly Haven CC0 Stone PBR)** | 6k–14k / 4k | 2K PBR | Static mesh + iron gate | `assets/incoming/prop_crypt.glb` |
| 7 | `prop_dead_tree_a.glb` | Gnarled Dead Tree A | **Built (Blender 4.5 + Poly Haven CC0 Bark PBR)** | 4k–10k / 2k | 2K PBR | Static mesh | `assets/incoming/prop_dead_tree_a.glb` |
| 8 | `prop_dead_tree_b.glb` | Gnarled Dead Tree B | **Built (Blender 4.5 + Poly Haven CC0 Bark PBR)** | 4k–10k / 2k | 2K PBR | Static mesh | `assets/incoming/prop_dead_tree_b.glb` |
| 9 | `prop_tombstone_arch.glb` | Gothic Arched Tombstone | **Built (Blender 4.5 + Poly Haven CC0 Stone PBR)** | 1k–3k | 1K PBR | Static mesh | `assets/incoming/prop_tombstone_arch.glb` |
| 10 | `prop_tombstone_cross.glb` | Mossy Stone Cross | **Built (Blender 4.5 + Poly Haven CC0 Stone PBR)** | 1k–3k | 1K PBR | Static mesh | `assets/incoming/prop_tombstone_cross.glb` |
| 11 | `prop_lantern_post.glb` | Gothic Iron Lamppost | **Built (Blender 4.5 + Poly Haven CC0 Iron PBR)** | 2k–5k | 1K PBR + Emissive | Static mesh | `assets/incoming/prop_lantern_post.glb` |
| 12 | `prop_iron_fence.glb` | Wrought-Iron Cemetery Fence | **Built (Blender 4.5 + Poly Haven CC0 Iron/Stone PBR)** | 1.5k–4k | 1K PBR | Static mesh (modular 3m span) | `assets/incoming/prop_iron_fence.glb` |
| 13 | `prop_bush.glb` | Haunted Hiding Bush | **Built (Blender 4.5 + Poly Haven CC0 Foliage)** | 1.5k–3.5k | 1K PBR | Static mesh (pivot at base) | `assets/incoming/prop_bush.glb` |
| 14 | `prop_stone_bridge.glb` | Cracked Stone Crossing | **Built (Blender 4.5 + Poly Haven CC0 Stone PBR)** | 800–2k | 1K PBR | Static mesh (1m × 1m modular deck) | `assets/incoming/prop_stone_bridge.glb` |
| 15 | `prop_coffin_chest.glb` | Iron-Bound Coffin Chest | **Built (Blender 4.5 + Poly Haven CC0 Wood/Iron)** | 2k–4k | 1K PBR | Hinged lid sub-mesh `LidPivot` | `assets/incoming/prop_coffin_chest.glb` |
| 16 | `Terrain PBR Textures` | Wet Soil, Cobble, Moss, Mud | **Downloaded (Poly Haven CC0 1K/2K Albedo+Normal+ARM)** | n/a | 1K–2K seamless | — | `public/textures/pbr/` |

---

## Ready-to-Paste AI 3D Generation Prompts (Meshy / Tripo3D / Rodin Hyper3D / Hunyuan3D)

### 1. Green Reaper (`assets/incoming/green_reaper.glb`)
> **Prompt**: `Dark-fantasy realistic 3D game character, tall hooded skeletal grim reaper in A-pose, full body, front 3/4 view, neutral flat grey background. Detailed realistic bone-white human skull inside a deep torn charcoal-black woven wool hood, deep empty eye sockets with subtle glowing emerald green pinpoint eyes, exposed bone-white ribcage and spine visible through tattered layered dark cloth robes, articulated skeletal hands wrapped in heavy forged iron chains, worn dark leather boots. Holding a long gnarled dark-wood gothic scythe with iron chains wrapped around the collar and a curved bone-white edge-worn forged steel blade with subtle cold emerald energy engravings. PBR realistic materials, cloth fabric weave, scratched metal, weathered bone, AAA console dark-fantasy style (Diablo IV / Dark Souls quality), symmetrical clean topology ready for rigging, no ground base.`

### 2. Shadow Witch — Variant A Hex (`assets/incoming/witch_violet.glb`)
> **Prompt**: `Dark-fantasy realistic 3D game character, gaunt terrifying shadow witch in A-pose, full body, front 3/4 view, neutral flat grey background. Slender dark obsidian charcoal-black matte skin and featureless shadow face with ONLY two bright glowing round white eyes, wild tangled spiky dark flowing hair, torn layered long gothic black ragged dress tapering into floating tattered cloth ribbons at the hem, long slender dark fingers with sharp dark clawed fingernails. Subtle faint violet arcane energy wisps around the right palm only. Realistic PBR cloth weave and skin roughness, AAA dark-fantasy horror style, clean game-ready topology, no ground pedestal.`

### 3. Shadow Witch — Variant B Blight (`assets/incoming/witch_amber.glb`)
> **Prompt**: `Dark-fantasy realistic 3D game character, gaunt terrifying shadow witch in A-pose, full body, front 3/4 view, neutral flat grey background. Slender pitch-dark obsidian skin with ONLY two bright glowing round white eyes, long windswept disheveled dark hair streaming back, ragged layered torn gothic charcoal gown with frayed ribbons, clawed dark hands with faint glowing amber-orange spark aura on the casting hand. Realistic PBR cloth and hair textures, AAA dark-fantasy style, clean topology, no base.`

### 4. Shadow Witch — Variant C Frost (`assets/incoming/witch_cyan.glb`)
> **Prompt**: `Dark-fantasy realistic 3D game character, gaunt spectral shadow witch in A-pose, full body, front 3/4 view, neutral flat grey background. Slender charcoal-black shadow body with ONLY two bright glowing round white eyes, eerie levitating upward crown-like wild dark hair tendrils, tattered hooded gothic mantle over ragged floating dark robes, long clawed nails with subtle cold-cyan frost glow around the hand. Realistic PBR fabric weave, AAA horror style, no base.`

### 5. Faceless Warden Boss (`assets/incoming/faceless_warden.glb`)
> **Prompt**: `Dark-fantasy realistic 3D boss character, towering massive faceless dark guardian in A-pose, full body, front 3/4 view, neutral flat grey background. Heavy layered gothic charcoal-black hooded robes and battered dark iron shoulder pauldrons, deep oversized hood containing a STRICTLY EMPTY PITCH-BLACK VOID with zero face, zero eyes, and zero mouth. Tattered ragged lower robe hem with dark smoke tendrils. Holding a tall original gnarled twisted dark-wood staff topped by jagged obsidian branches cradling a glowing faceted crimson-violet crystal orb. Heavy realistic PBR forged iron, weathered wool cloth, ancient bark, AAA Dark Souls / Diablo boss style, clean topology, no pedestal.`

### 6. Gothic Crypt Mausoleum (`assets/incoming/prop_crypt.glb`)
> **Prompt**: `Dark-fantasy realistic 3D gothic cemetery stone mausoleum crypt, isolated full building, 3/4 view, neutral grey background. Weathered cracked dark granite masonry blocks, damp green moss in crevices, vaulted pitched roof with a carved weathered stone cross finial, stepped stone entrance plinth, recessed pointed stone archway with rusted wrought-iron vertical bars. Game-ready PBR textures (albedo, normal, roughness, AO), realistic dark-fantasy horror environment style.`
