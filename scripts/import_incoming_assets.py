"""
Green Reaper — Automated Drop-In 3D Asset Importer (Blender 4.5 LTS Headless)
Scans assets/incoming/*.glb|*.gltf|*.fbx, normalizes scale & ground pivot, fixes PBR materials,
builds LOD1 meshes for static props, exports to public/models/<name>.glb, and updates public/models/manifest.json.
"""
import json
import os
import subprocess
import sys

ROOT = r"c:\Users\abhij\OneDrive\Desktop\major project\game"
INCOMING = os.path.join(ROOT, "assets", "incoming")
OUT_MODELS = os.path.join(ROOT, "public", "models")
OUT_LOD = os.path.join(OUT_MODELS, "lod")
BLENDER_EXE = r"C:\Users\abhij\AppData\Local\Blender45\blender-4.5.10-windows-x64\blender.exe"

TARGET_SPECS = {
    "green_reaper": {"height": 2.05, "is_character": True},
    "witch_violet": {"height": 1.95, "is_character": True},
    "witch_amber": {"height": 1.95, "is_character": True},
    "witch_cyan": {"height": 1.95, "is_character": True},
    "faceless_warden": {"height": 3.50, "is_character": True},
    "prop_crypt": {"height": 4.80, "is_character": False},
    "prop_dead_tree_a": {"height": 4.70, "is_character": False},
    "prop_dead_tree_b": {"height": 4.30, "is_character": False},
    "prop_tombstone_arch": {"height": 1.85, "is_character": False},
    "prop_tombstone_cross": {"height": 2.05, "is_character": False},
    "prop_lantern_post": {"height": 3.30, "is_character": False},
    "prop_iron_fence": {"height": 1.85, "is_character": False},
    "prop_bush": {"height": 1.35, "is_character": False},
    "prop_stone_bridge": {"height": 0.45, "is_character": False},
    "prop_coffin_chest": {"height": 0.85, "is_character": False},
}

BLENDER_WORKER = r"""
import json, os, sys
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
src_path, dst_path, lod_path, target_h, is_char = argv[0], argv[1], argv[2], float(argv[3]), argv[4] == "1"

bpy.ops.wm.read_factory_settings(use_empty=True)
ext = os.path.splitext(src_path)[1].lower()
if ext in (".glb", ".gltf"):
    bpy.ops.import_scene.gltf(filepath=src_path)
elif ext == ".fbx":
    bpy.ops.import_scene.fbx(filepath=src_path)
else:
    raise RuntimeError(f"Unsupported format: {ext}")

meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
if not meshes:
    raise RuntimeError(f"No mesh geometry in {src_path}")

# Compute combined world bounding box
min_v = Vector((1e9, 1e9, 1e9))
max_v = Vector((-1e9, -1e9, -1e9))
for m in meshes:
    for corner in m.bound_box:
        wc = m.matrix_world @ Vector(corner)
        min_v.x = min(min_v.x, wc.x); min_v.y = min(min_v.y, wc.y); min_v.z = min(min_v.z, wc.z)
        max_v.x = max(max_v.x, wc.x); max_v.y = max(max_v.y, wc.y); max_v.z = max(max_v.z, wc.z)

cur_h = max(0.001, max_v.z - min_v.z)
scale_f = target_h / cur_h
cx = (min_v.x + max_v.x) * 0.5
cy = (min_v.y + max_v.y) * 0.5
cz = min_v.z

roots = [o for o in bpy.context.scene.objects if o.parent is None]
for r in roots:
    r.location = ((r.location.x - cx) * scale_f, (r.location.y - cy) * scale_f, (r.location.z - cz) * scale_f)
    r.scale = (r.scale.x * scale_f, r.scale.y * scale_f, r.scale.z * scale_f)

# Fix PBR material sanity (clamp missing roughness / enable smooth shading)
total_tris = 0
for m in meshes:
    total_tris += sum(max(1, len(p.vertices) - 2) for p in m.data.polygons)
    for p in m.data.polygons:
        p.use_smooth = True
    for slot in m.material_slots:
        mat = slot.material
        if mat and mat.use_nodes:
            bsdf = mat.node_tree.nodes.get("Principled BSDF")
            if bsdf and not bsdf.inputs["Roughness"].is_linked:
                if bsdf.inputs["Roughness"].default_value < 0.05:
                    bsdf.inputs["Roughness"].default_value = 0.65

os.makedirs(os.path.dirname(dst_path), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=dst_path,
    export_format="GLB",
    export_texcoords=True,
    export_normals=True,
    export_materials="EXPORT",
    export_image_format="JPEG",
    export_image_quality=85,
    export_yup=True,
    export_skins=True,
    export_animations=True,
)

# Generate LOD1 automatically for non-rigged static props over 2,000 tris!
if not is_char and total_tris > 2000:
    os.makedirs(os.path.dirname(lod_path), exist_ok=True)
    for m in meshes:
        mod = m.modifiers.new("LOD1", "DECIMATE")
        mod.ratio = 0.42
        bpy.context.view_layer.objects.active = m
        bpy.ops.object.modifier_apply(modifier="LOD1")
    bpy.ops.export_scene.gltf(
        filepath=lod_path,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=76,
        export_yup=True,
    )

print(f"IMPORT_OK|{total_tris}|{(max_v.x-min_v.x)*scale_f:.3f}|{(max_v.y-min_v.y)*scale_f:.3f}|{target_h:.3f}")
"""


def main():
    os.makedirs(INCOMING, exist_ok=True)
    os.makedirs(OUT_MODELS, exist_ok=True)
    os.makedirs(OUT_LOD, exist_ok=True)

    worker_script = os.path.join(ROOT, "scripts", "_blender_import_worker.py")
    with open(worker_script, "w", encoding="utf-8") as f:
        f.write(BLENDER_WORKER)

    manifest_path = os.path.join(OUT_MODELS, "manifest.json")
    manifest = {}
    if os.path.exists(manifest_path):
        with open(manifest_path, "r", encoding="utf-8") as f:
            manifest = json.load(f)

    # First index all existing built models in public/models/
    for fname in sorted(os.listdir(OUT_MODELS)):
        if fname.endswith(".glb"):
            stem = os.path.splitext(fname)[0]
            if stem not in manifest:
                manifest[stem] = {
                    "file": f"./models/{fname}",
                    "source": "blender_cc0_built",
                    "sizeKB": os.path.getsize(os.path.join(OUT_MODELS, fname)) // 1024,
                }

    # Process any user drop-ins inside assets/incoming/
    imported_count = 0
    for fname in sorted(os.listdir(INCOMING)):
        ext = os.path.splitext(fname)[1].lower()
        if ext not in (".glb", ".gltf", ".fbx"):
            continue
        stem = os.path.splitext(fname)[0]
        spec = TARGET_SPECS.get(stem, {"height": 2.0, "is_character": False})
        src = os.path.join(INCOMING, fname)
        dst = os.path.join(OUT_MODELS, f"{stem}.glb")
        lod = os.path.join(OUT_LOD, f"{stem}_lod1.glb")

        print(f"Auto-importing {fname} -> public/models/{stem}.glb (target_h={spec['height']}m)...")
        proc = subprocess.run(
            [
                BLENDER_EXE, "--background", "--python", worker_script, "--",
                src, dst, lod, str(spec["height"]), "1" if spec["is_character"] else "0",
            ],
            capture_output=True,
            text=True,
            check=True,
        )
        for line in proc.stdout.splitlines():
            if line.startswith("IMPORT_OK|"):
                _, tris, bw, bd, bh = line.split("|")
                manifest[stem] = {
                    "file": f"./models/{stem}.glb",
                    "lod1": f"./models/lod/{stem}_lod1.glb" if os.path.exists(lod) else None,
                    "source": f"incoming/{fname}",
                    "tris": int(tris),
                    "bounds": {"w": float(bw), "d": float(bd), "h": float(bh)},
                    "sizeKB": os.path.getsize(dst) // 1024,
                }
                imported_count += 1

    os.remove(worker_script)
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"Asset manifest updated ({len(manifest)} models indexed, {imported_count} incoming overrides applied) -> {manifest_path}")


if __name__ == "__main__":
    main()
