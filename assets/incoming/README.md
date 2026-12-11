# Drop-In 3D Asset Auto-Import Folder (`assets/incoming/`)

Drop any `.glb`, `.gltf`, or `.fbx` generated from Meshy, Tripo3D, Rodin Hyper3D, Hunyuan3D, Luma, or custom Blender sculpts into this folder using the target name from `docs/ASSET_REQUESTS.md`:

- `green_reaper.glb` (or `.fbx`)
- `witch_violet.glb`, `witch_amber.glb`, `witch_cyan.glb`
- `faceless_warden.glb`
- `prop_crypt.glb`, `prop_dead_tree_a.glb`, `prop_dead_tree_b.glb`, `prop_tombstone_arch.glb`, `prop_tombstone_cross.glb`, `prop_lantern_post.glb`, `prop_iron_fence.glb`, `prop_bush.glb`, `prop_stone_bridge.glb`, `prop_coffin_chest.glb`

Then run:
```bash
npm run import:assets
```

Our headless Blender 4.5 LTS pipeline (`scripts/import_incoming_assets.py`) automatically:
1. Normalizes scale, facing (`+Z` forward in Three.js), and bottom-center ground pivot (`y = 0`).
2. Preserves skeletal armatures & animations (or auto-fixes PBR materials & normal maps).
3. Generates LOD1 decimated meshes into `public/models/lod/` for large props.
4. Writes collision bounds & asset metadata into `public/models/manifest.json`.
5. Replaces the live asset in `public/models/<name>.glb` immediately!
