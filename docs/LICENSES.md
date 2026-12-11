# Green Reaper — Third-Party & Original Asset Licenses

All game code, shaders, audio, Blender procedural/sculpted geometry, and rigged animations are original work created for **Green Reaper**. All external PBR textures, HDRIs, and anatomical base meshes are **100% CC0 1.0 Universal (Public Domain)** and verified for unrestricted commercial & offline distribution. Reference images in `/references` are NEVER shipped in `dist/` or Android builds.

---

## 1. CC0 1.0 Public Domain 3D Base Meshes
| Asset | Source | License | Usage |
|---|---|---|---|
| **Blender Studio Human Base Meshes Bundle (3.6)** (`human_base_meshes_bundle`) | Blender Studio — `https://download.blender.org/demo/bundles/bundles-3.6/` | **CC0 1.0 Universal (Public Domain)** | Realistic anatomical human skull & female humanoid proportions sculpted, draped, textured, and rigged in Blender 4.5 LTS for the Green Reaper and Shadow Witch. |
| **Poly Haven `dead_tree_trunk`** | Poly Haven — `https://polyhaven.com/a/dead_tree_trunk` | **CC0 1.0 Universal** | Photoscanned gnarled dead wood & graveyard tree trunks. |
| **Poly Haven `dead_quiver_branch_01`** | Poly Haven — `https://polyhaven.com/a/dead_quiver_branch_01` | **CC0 1.0 Universal** | Photoscanned gnarled dead tree branches. |
| **Poly Haven `rock_moss_set_01`** | Poly Haven — `https://polyhaven.com/a/rock_moss_set_01` | **CC0 1.0 Universal** | Photoscanned mossy cemetery boulders & acid shoreline rocks. |
| **Poly Haven `Lantern_01`** | Poly Haven — `https://polyhaven.com/a/Lantern_01` | **CC0 1.0 Universal** | Vintage metal lantern geometry integrated atop gothic iron cemetery lampposts. |
| **Poly Haven `fern_02`** | Poly Haven — `https://polyhaven.com/a/fern_02` | **CC0 1.0 Universal** | Ground foliage accents near hiding bushes & tombstones. |

## 2. CC0 1.0 Public Domain PBR Textures & HDRI (Poly Haven)
| Asset ID | Channels | Source | License |
|---|---|---|---|
| `dikhololo_night` (1K `.hdr`) | Equirectangular HDRI | `https://polyhaven.com/a/dikhololo_night` | **CC0 1.0** |
| `brown_mud_leaves_01` | Diffuse, NormalGL, ARM (AO/Rough/Metal) | `https://polyhaven.com/a/brown_mud_leaves_01` | **CC0 1.0** |
| `cobblestone_02` | Diffuse, NormalGL, ARM | `https://polyhaven.com/a/cobblestone_02` | **CC0 1.0** |
| `mossy_stone_wall` | Diffuse, NormalGL, ARM | `https://polyhaven.com/a/mossy_stone_wall` | **CC0 1.0** |
| `bark_willow_02` | Diffuse, NormalGL, ARM | `https://polyhaven.com/a/bark_willow_02` | **CC0 1.0** |
| `hessian_380` | Diffuse, NormalGL, ARM | `https://polyhaven.com/a/hessian_380` | **CC0 1.0** |
| `metal_plate_02` | Diffuse, NormalGL, ARM | `https://polyhaven.com/a/metal_plate_02` | **CC0 1.0** |
| `green_metal_rust` | Diffuse, NormalGL, ARM | `https://polyhaven.com/a/green_metal_rust` | **CC0 1.0** |
| `wood_planks_dirt` | Diffuse, NormalGL, ARM | `https://polyhaven.com/a/wood_planks_dirt` | **CC0 1.0** |

## 3. Original Project Assets & Open-Source Runtime Libraries
- **Original 3D Architecture, Sculpted Props, Weapons, Rigs & Animations**: Created programmatically via Blender 4.5 LTS (`scripts/build_3d_assets_blender.py`).
- **Original 22 Audio Files (`public/audio/*.wav`)**: Synthesized offline via DSP (`scripts/generate_audio.py`).
- **Three.js** (`MIT License`), **Vite** (`MIT License`), **Vitest** (`MIT License`), **AndroidX WebKit / AppCompat** (`Apache 2.0 License`).
