"""
Green Reaper — Verified CC0 Asset Downloader (Poly Haven API)
Downloads 100% CC0 Public Domain:
- Night moonlit HDRI (.hdr 1k) for realistic PBR IBL reflections
- 2K/1K PBR texture sets (Diffuse + NormalGL + ARM [AO/Roughness/Metallic])
- Photoscanned CC0 3D models (.gltf/.glb + textures) for graveyard terrain & props
Writes an exact provenance manifest used by docs/LICENSES.md.
"""
import json
import os
import requests

ROOT = r"c:\Users\abhij\OneDrive\Desktop\major project\game"
CC0_DIR = os.path.join(ROOT, "assets", "cc0_polyhaven")
os.makedirs(CC0_DIR, exist_ok=True)
HEADERS = {"User-Agent": "GreenReaper3D-AssetPipeline/1.0"}

HDRIS = [
    ("dikhololo_night", "1k"),
]

TEXTURES = [
    ("brown_mud_leaves_01", "1k"),
    ("cobblestone_02", "1k"),
    ("mossy_stone_wall", "1k"),
    ("bark_willow_02", "1k"),
    ("hessian_380", "1k"),
    ("metal_plate_02", "1k"),
    ("green_metal_rust", "1k"),
    ("wood_planks_dirt", "1k"),
]

MODELS = [
    ("dead_tree_trunk", "1k"),
    ("dead_quiver_branch_01", "1k"),
    ("rock_moss_set_01", "1k"),
    ("Lantern_01", "1k"),
    ("fern_02", "1k"),
]


def download_file(url: str, dst: str):
    if os.path.exists(dst) and os.path.getsize(dst) > 100:
        return
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with requests.get(url, headers=HEADERS, stream=True, timeout=60) as r:
        r.raise_for_status()
        with open(dst, "wb") as f:
            for chunk in r.iter_content(chunk_size=262144):
                if chunk:
                    f.write(chunk)


def fetch_all():
    manifest = []

    # 1. Night HDRI
    for asset_id, res in HDRIS:
        meta = requests.get(f"https://api.polyhaven.com/files/{asset_id}", headers=HEADERS, timeout=15).json()
        url = meta["hdri"][res]["hdr"]["url"]
        dst = os.path.join(CC0_DIR, "hdri", f"{asset_id}_{res}.hdr")
        download_file(url, dst)
        print(f"HDRI OK: {asset_id} -> {os.path.getsize(dst)//1024} KB")
        manifest.append({
            "id": asset_id,
            "type": "hdri",
            "license": "CC0 1.0",
            "source": f"https://polyhaven.com/a/{asset_id}",
            "local": dst,
        })

    # 2. PBR Texture sets (Diffuse + NormalGL + ARM)
    for asset_id, res in TEXTURES:
        meta = requests.get(f"https://api.polyhaven.com/files/{asset_id}", headers=HEADERS, timeout=15).json()
        out_dir = os.path.join(CC0_DIR, "textures", asset_id)
        os.makedirs(out_dir, exist_ok=True)
        saved = {}
        for channel in ["Diffuse", "nor_gl", "arm"]:
            ch_node = meta.get(channel, {}).get(res, {})
            fmt = "jpg" if "jpg" in ch_node else ("png" if "png" in ch_node else None)
            if not fmt:
                continue
            url = ch_node[fmt]["url"]
            dst = os.path.join(out_dir, f"{channel}.{fmt}")
            download_file(url, dst)
            saved[channel] = dst
        print(f"TEX OK: {asset_id} -> {list(saved.keys())}")
        manifest.append({
            "id": asset_id,
            "type": "pbr_texture",
            "license": "CC0 1.0",
            "source": f"https://polyhaven.com/a/{asset_id}",
            "files": saved,
        })

    # 3. Photoscanned 3D Models (glTF + referenced bin & textures)
    for asset_id, res in MODELS:
        meta = requests.get(f"https://api.polyhaven.com/files/{asset_id}", headers=HEADERS, timeout=15).json()
        gltf_node = meta.get("gltf", {}).get(res, {}).get("gltf", {})
        if not gltf_node:
            print(f"MOD SKIP (no gltf): {asset_id}")
            continue
        out_dir = os.path.join(CC0_DIR, "models", asset_id)
        os.makedirs(out_dir, exist_ok=True)
        main_url = gltf_node["url"]
        main_dst = os.path.join(out_dir, f"{asset_id}.gltf")
        download_file(main_url, main_dst)
        for rel_path, inc_info in gltf_node.get("include", {}).items():
            inc_dst = os.path.join(out_dir, rel_path)
            download_file(inc_info["url"], inc_dst)
        print(f"MOD OK: {asset_id} (+{len(gltf_node.get('include', {}))} files)")
        manifest.append({
            "id": asset_id,
            "type": "3d_model",
            "license": "CC0 1.0",
            "source": f"https://polyhaven.com/a/{asset_id}",
            "local": main_dst,
        })

    with open(os.path.join(CC0_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"All {len(manifest)} Poly Haven CC0 assets fetched cleanly!")


if __name__ == "__main__":
    fetch_all()
