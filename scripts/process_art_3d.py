"""
Green Reaper — AAA HD-2.5D / 3D Studio Art & Emissive/Normal Pipeline
Extracts razor-sharp 512-680px alpha-matted sprites from our 3D-rendered sheets,
generates selective HDR emissive masks (so UnrealBloomPass blooms ONLY supernatural glows),
creates seamless 1024x1024 soil & flagstone diffuse + Sobel tangent-space normal maps,
and outputs a visual QA contact sheet.
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

BRAIN = r"C:\Users\abhij\.gemini\antigravity\brain\7cfcf9a6-5def-4eb7-be82-499ced915e4a"
ROOT = r"c:\Users\abhij\OneDrive\Desktop\major project\game"
PROCESSED_DIR = os.path.join(ROOT, "art", "processed")
PUBLIC_ASSETS = os.path.join(ROOT, "public", "assets")

os.makedirs(PROCESSED_DIR, exist_ok=True)
os.makedirs(PUBLIC_ASSETS, exist_ok=True)


def load_rgb(filename: str) -> Image.Image:
    return Image.open(os.path.join(BRAIN, filename)).convert("RGB")


def flood_matte_bg(
    img: Image.Image,
    bg_tol: float = 24.0,
    soft_band: float = 20.0,
    preserve_glow: bool = True,
    punch_holes: bool = True,
) -> Image.Image:
    """Clean border-seeded chroma matting with background color decontamination & glow preservation."""
    arr = np.asarray(img.convert("RGB"), dtype=np.float32)
    h, w, _ = arr.shape

    border = np.concatenate([
        arr[:8, :, :].reshape(-1, 3),
        arr[-8:, :, :].reshape(-1, 3),
        arr[:, :8, :].reshape(-1, 3),
        arr[:, -8:, :].reshape(-1, 3),
    ], axis=0)
    bg_rgb = np.median(border, axis=0)

    diff = arr - bg_rgb[None, None, :]
    dist = np.sqrt(
        0.30 * diff[:, :, 0] ** 2
        + 0.59 * diff[:, :, 1] ** 2
        + 0.11 * diff[:, :, 2] ** 2
    ) * 1.732
    euclid = np.linalg.norm(diff, axis=2)
    metric = np.maximum(dist, euclid * 0.88)

    bg_candidate = metric < (bg_tol + soft_band)
    seed = np.zeros((h, w), dtype=bool)
    seed[0, :] = bg_candidate[0, :]
    seed[-1, :] = bg_candidate[-1, :]
    seed[:, 0] = bg_candidate[:, 0]
    seed[:, -1] = bg_candidate[:, -1]
    bg_region = ndimage.binary_propagation(seed, mask=bg_candidate)

    if punch_holes:
        strict_bg = metric < (bg_tol * 0.78)
        hole_mask = strict_bg & (~bg_region)
        if np.any(hole_mask):
            labeled, n_comp = ndimage.label(hole_mask)
            if n_comp > 0:
                sizes = ndimage.sum(hole_mask, labeled, range(1, n_comp + 1))
                for idx, sz in enumerate(sizes, start=1):
                    if sz >= 14:
                        comp = labeled == idx
                        if np.mean(metric[comp]) < bg_tol * 0.56:
                            bg_region |= comp

    alpha = np.ones((h, w), dtype=np.float32)
    if preserve_glow:
        alpha[bg_region] = np.clip((metric[bg_region] - bg_tol * 0.52) / max(soft_band * 1.35, 1.0), 0.0, 1.0)
    else:
        alpha[bg_region] = np.clip((metric[bg_region] - bg_tol) / max(soft_band, 1.0), 0.0, 1.0)

    # Smooth transition edge slightly
    trans = (alpha > 0.02) & (alpha < 0.98)
    if np.any(trans):
        blurred = ndimage.gaussian_filter(alpha, sigma=0.6)
        alpha = np.where(trans, blurred, alpha)

    # Color decontamination so slate background never halos dark silhouettes
    out_rgb = arr.copy()
    edge = (alpha > 0.02) & (alpha < 0.96)
    if np.any(edge):
        a_e = np.maximum(alpha[edge], 0.14)[:, None]
        out_rgb[edge] = np.clip((arr[edge] - bg_rgb[None, :] * (1.0 - a_e)) / a_e, 0, 255)

    rgba = np.dstack([out_rgb.astype(np.uint8), np.clip(alpha * 255.0, 0, 255).astype(np.uint8)])
    return Image.fromarray(rgba, "RGBA")


def trim_and_resize(im: Image.Image, max_h: int, pad: int = 10) -> Image.Image:
    arr = np.asarray(im)
    ys, xs = np.where(arr[:, :, 3] > 16)
    if len(xs) == 0:
        return im
    x0 = max(0, int(xs.min()) - pad)
    y0 = max(0, int(ys.min()) - pad)
    x1 = min(im.width, int(xs.max()) + pad + 1)
    y1 = min(im.height, int(ys.max()) + pad + 1)
    cropped = im.crop((x0, y0, x1, y1))
    if cropped.height > max_h:
        ratio = max_h / cropped.height
        new_w = max(1, int(round(cropped.width * ratio)))
        cropped = cropped.resize((new_w, max_h), Image.Resampling.LANCZOS)
    return cropped


def extract_components_lr(matted: Image.Image, expected_count: int, dilate_iter: int = 5, min_px: int = 5000):
    """
    Segment a matted horizontal character sheet into exact isolated component images left-to-right.
    Masks out any neighboring sprite pixels that fall inside the rectangular bounding box!
    """
    arr = np.asarray(matted).copy()
    fg = ndimage.binary_dilation(arr[:, :, 3] > 28, iterations=dilate_iter)
    labeled, n_comp = ndimage.label(fg)
    comps = []
    for idx in range(1, n_comp + 1):
        ys, xs = np.where(labeled == idx)
        if len(xs) < min_px:
            continue
        x0, y0, x1, y1 = int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1
        sub = arr[y0:y1, x0:x1].copy()
        comp_mask = ndimage.binary_dilation(labeled[y0:y1, x0:x1] == idx, iterations=3)
        sub[~comp_mask, 3] = 0
        comps.append((x0, Image.fromarray(sub, "RGBA")))
    comps.sort(key=lambda item: item[0])
    assert len(comps) == expected_count, f"Expected {expected_count} components, found {len(comps)}"
    return [im for _, im in comps]


def keep_largest_component(matted: Image.Image, dilate_iter: int = 4) -> Image.Image:
    """Keep strictly the largest connected sprite component inside a crop (drops corner bleed from adjacent props)."""
    arr = np.asarray(matted).copy()
    fg = ndimage.binary_dilation(arr[:, :, 3] > 24, iterations=dilate_iter)
    labeled, n_comp = ndimage.label(fg)
    if n_comp <= 1:
        return matted
    sizes = ndimage.sum(fg, labeled, range(1, n_comp + 1))
    best_idx = int(np.argmax(sizes)) + 1
    keep = ndimage.binary_dilation(labeled == best_idx, iterations=3)
    arr[~keep, 3] = 0
    return Image.fromarray(arr, "RGBA")


def make_emissive_mask(rgba: Image.Image, mode: str) -> Image.Image:
    """
    Generate selective HDR emissive map (RGB black everywhere except supernatural glowing pixels)
    so Three.js UnrealBloomPass blooms ONLY eyes, scythe energy, arcane flames, crystals & lanterns!
    """
    arr = np.asarray(rgba.convert("RGBA"), dtype=np.float32)
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3] / 255.0
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    sat = (mx - mn) / np.maximum(mx, 1.0)

    if mode == "reaper_emerald":
        # Glowing toxic emerald eyes & scythe blade edge
        green_dom = (g - np.maximum(r * 0.92, b * 0.88)) / 255.0
        mask = np.clip((green_dom - 0.11) * 4.2, 0.0, 1.0) * np.clip((g - 102.0) / 85.0, 0.0, 1.0)
    elif mode == "witch_violet":
        # Blazing round white eyes + electric violet/magenta lightning hand
        white_eyes = np.clip((mn - 195.0) / 55.0, 0.0, 1.0)
        purple_glow = np.clip(((r + b) * 0.5 - g - 30.0) / 70.0, 0.0, 1.0) * np.clip((mx - 125.0) / 80.0, 0.0, 1.0)
        mask = np.maximum(white_eyes, purple_glow)
    elif mode == "witch_yellow":
        white_eyes = np.clip((mn - 195.0) / 55.0, 0.0, 1.0)
        yel_glow = np.clip(((r + g) * 0.5 - b - 42.0) / 85.0, 0.0, 1.0) * np.clip((mx - 120.0) / 85.0, 0.0, 1.0)
        mask = np.maximum(white_eyes, yel_glow)
    elif mode == "witch_teal":
        white_eyes = np.clip((mn - 195.0) / 55.0, 0.0, 1.0)
        teal_glow = np.clip(((g + b) * 0.5 - r - 35.0) / 75.0, 0.0, 1.0) * np.clip((mx - 118.0) / 85.0, 0.0, 1.0)
        mask = np.maximum(white_eyes, teal_glow)
    elif mode == "warden_crystal":
        # Blazing crimson / magenta / violet staff crystal
        crimson_violet = np.clip(((r * 0.65 + b * 0.55) - g - 28.0) / 68.0, 0.0, 1.0) * np.clip((mx - 115.0) / 80.0, 0.0, 1.0)
        hot_core = np.clip((mx - 220.0) / 35.0, 0.0, 1.0) * np.clip((sat - 0.12) * 3.0, 0.0, 1.0)
        mask = np.maximum(crimson_violet, hot_core)
    elif mode == "lantern_cyan":
        cyan_flame = np.clip(((g + b) * 0.5 - r - 22.0) / 65.0, 0.0, 1.0) * np.clip((mx - 115.0) / 85.0, 0.0, 1.0)
        bright_core = np.clip((mn - 185.0) / 60.0, 0.0, 1.0)
        mask = np.maximum(cyan_flame, bright_core)
    else:
        mask = np.zeros_like(a)

    mask = np.clip(mask * a, 0.0, 1.0)
    # Soft bloom halo spread slightly inside emissive texture
    mask = np.maximum(mask, ndimage.gaussian_filter(mask, sigma=1.4) * 0.72)
    em_rgb = np.clip(arr[:, :, :3] * mask[:, :, None] * 1.25, 0, 255).astype(np.uint8)
    return Image.fromarray(em_rgb, "RGB")


def make_seamless_tile(img: Image.Image, size: int = 1024, blend_frac: float = 0.14) -> Image.Image:
    """
    Create a 100% seamless toroidal tile using offset + cosine cross-fade along seam bands
    so there are zero grid lines across the graveyard floor.
    """
    base = img.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    a = np.asarray(base, dtype=np.float32)

    # Shifted copy by half tile
    half = size // 2
    shifted = np.roll(np.roll(a, half, axis=0), half, axis=1)

    # Smooth diamond/radial mask: 1 in center, 0 near borders (so borders come cleanly from shifted center!)
    y = np.linspace(-1.0, 1.0, size, dtype=np.float32)[:, None]
    x = np.linspace(-1.0, 1.0, size, dtype=np.float32)[None, :]
    d = np.maximum(np.abs(x), np.abs(y))
    edge_start = 1.0 - blend_frac * 2.0
    w = np.clip((1.0 - d) / max(1.0 - edge_start, 0.05), 0.0, 1.0)
    # Smoothstep
    w = w * w * (3.0 - 2.0 * w)
    out = a * w[:, :, None] + shifted * (1.0 - w[:, :, None])
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB")


def make_normal_map(img: Image.Image, strength: float = 2.6) -> Image.Image:
    """Generate crisp Sobel tangent-space normal map from luminance height field."""
    arr = np.asarray(img.convert("RGB"), dtype=np.float32) / 255.0
    h = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    # Gentle pre-smooth to kill JPEG block noise before Sobel derivative
    h = ndimage.gaussian_filter(h, sigma=0.9)
    dx = ndimage.sobel(h, axis=1, mode="wrap") * strength
    dy = ndimage.sobel(h, axis=0, mode="wrap") * strength
    dz = np.ones_like(h)
    norm = np.sqrt(dx * dx + dy * dy + dz * dz)
    nx = (-dx / norm) * 0.5 + 0.5
    ny = (-dy / norm) * 0.5 + 0.5
    nz = (dz / norm) * 0.5 + 0.5
    rgb = np.dstack([nx, ny, nz])
    return Image.fromarray(np.clip(rgb * 255.0, 0, 255).astype(np.uint8), "RGB")


def matte_smoke_soul(img: Image.Image, target_h: int = 300) -> Image.Image:
    arr = np.asarray(img.convert("RGB"), dtype=np.float32)
    lum = np.max(arr, axis=2) / 255.0
    alpha = np.clip((lum - 0.03) / 0.65, 0.0, 1.0) ** 0.85
    non_bg = lum > 0.16
    filled = ndimage.binary_fill_holes(ndimage.binary_closing(non_bg, iterations=4))
    interior_dark = filled & (lum < 0.25)
    interior_soft = ndimage.gaussian_filter(interior_dark.astype(np.float32), sigma=1.5)
    alpha = np.maximum(alpha, np.clip(interior_soft * 1.4, 0.0, 0.96))
    out_rgb = arr.copy()
    semi = (alpha > 0.04) & (~interior_dark)
    out_rgb[semi] = np.clip(arr[semi] / np.maximum(alpha[semi, None] ** 0.55, 0.25), 0, 255)
    rgba = np.dstack([out_rgb.astype(np.uint8), np.clip(alpha * 255.0, 0, 255).astype(np.uint8)])
    return trim_and_resize(Image.fromarray(rgba, "RGBA"), target_h, pad=12)


def rectify_quad_texture(img: Image.Image, quad_pts, out_size=(512, 256)) -> Image.Image:
    """
    Perspective-warp an isometric painted bridge surface (4 corners: TL, TR, BR, BL)
    into a razor-sharp flat PBR texture for true 3D bridge meshes!
    """
    ow, oh = out_size
    # Build perspective transform coefficients mapping dst -> src
    dst = [(0, 0), (ow, 0), (ow, oh), (0, oh)]
    matrix = []
    for (x, y), (u, v) in zip(dst, quad_pts):
        matrix.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        matrix.append([0, 0, 0, x, y, 1, -v * x, -v * y])
    A = np.array(matrix, dtype=np.float64)
    B = np.array([c for pt in quad_pts for c in pt], dtype=np.float64)
    coeffs = np.linalg.solve(A, B)
    return img.transform(out_size, Image.Transform.PERSPECTIVE, coeffs.tolist(), Image.Resampling.BICUBIC)


def save_png(im: Image.Image, name: str):
    im.save(os.path.join(PROCESSED_DIR, name), optimize=True)
    im.save(os.path.join(PUBLIC_ASSETS, name), optimize=True)


def save_jpg(im: Image.Image, name: str, quality: int = 90):
    im.save(os.path.join(PROCESSED_DIR, name), quality=quality, optimize=True)
    im.save(os.path.join(PUBLIC_ASSETS, name), quality=quality, optimize=True)


def run_pipeline():
    qa_items = []

    # ------------------------------------------------------------------
    # 1. BRAND-NEW AAA 3D GREEN REAPER (4 Poses + Selective Emissive!)
    # ------------------------------------------------------------------
    reaper_raw = load_rgb("green_reaper_sprite_sheet_v2_1796472550368.jpg")
    reaper_mat = flood_matte_bg(reaper_raw, bg_tol=22.0, soft_band=18.0, preserve_glow=True)
    reaper_imgs = extract_components_lr(reaper_mat, expected_count=4, dilate_iter=5, min_px=6000)
    reaper_names = ["reaper3d_idle", "reaper3d_run", "reaper3d_lunge", "reaper3d_back"]
    for name, comp_img in zip(reaper_names, reaper_imgs):
        sp = trim_and_resize(comp_img, max_h=560, pad=10)
        em = make_emissive_mask(sp, "reaper_emerald")
        save_png(sp, f"{name}.png")
        save_jpg(em, f"{name}_e.jpg", quality=86)
        qa_items.append((f"{name}.png", sp))
        qa_items.append((f"{name}_e", em.convert("RGBA")))

    # ------------------------------------------------------------------
    # 2. BRAND-NEW AAA 3D SHADOW WITCHES (3 Variants + Selective Emissive!)
    # ------------------------------------------------------------------
    witch_raw = load_rgb("shadow_witches_sheet_topdown3d_1796472561895.jpg")
    witch_mat = flood_matte_bg(witch_raw, bg_tol=22.0, soft_band=20.0, preserve_glow=True)
    witch_imgs = extract_components_lr(witch_mat, expected_count=3, dilate_iter=6, min_px=8000)
    witch_specs = [
        ("witch3d_violet", "witch_violet"),
        ("witch3d_yellow", "witch_yellow"),
        ("witch3d_teal", "witch_teal"),
    ]
    for (name, em_mode), comp_img in zip(witch_specs, witch_imgs):
        sp = trim_and_resize(comp_img, max_h=540, pad=12)
        em = make_emissive_mask(sp, em_mode)
        save_png(sp, f"{name}.png")
        save_jpg(em, f"{name}_e.jpg", quality=86)
        qa_items.append((f"{name}.png", sp))
        qa_items.append((f"{name}_e", em.convert("RGBA")))

    # ------------------------------------------------------------------
    # 3. BRAND-NEW AAA 3D FACELESS WARDEN BOSS (3 Views + Crystal Emissive!)
    # ------------------------------------------------------------------
    warden_raw = load_rgb("faceless_warden_turnaround_v3_1796472574287.jpg")
    warden_mat = flood_matte_bg(warden_raw, bg_tol=22.0, soft_band=18.0, preserve_glow=True)
    warden_imgs = extract_components_lr(warden_mat, expected_count=3, dilate_iter=6, min_px=12000)
    warden_names = ["warden3d_front", "warden3d_side", "warden3d_back"]
    for name, comp_img in zip(warden_names, warden_imgs):
        sp = trim_and_resize(comp_img, max_h=680, pad=12)
        em = make_emissive_mask(sp, "warden_crystal")
        save_png(sp, f"{name}.png")
        save_jpg(em, f"{name}_e.jpg", quality=86)
        qa_items.append((f"{name}.png", sp))
        qa_items.append((f"{name}_e", em.convert("RGBA")))

    # ------------------------------------------------------------------
    # 4. BRAND-NEW 3D GOTHIC PROPS (Lamppost, Urn Pillar, Rectified Bridges!)
    # ------------------------------------------------------------------
    props3d_raw = load_rgb("gothic_graveyard_props_sheet_3d_1796472543309.jpg")
    props3d_mat = flood_matte_bg(props3d_raw, bg_tol=22.0, soft_band=18.0, preserve_glow=True)

    # Top-left: Ornate glowing cyan gothic lamppost
    lantern_crop = keep_largest_component(props3d_mat.crop((0, 0, 410, 540)))
    lantern = trim_and_resize(lantern_crop, max_h=520, pad=10)
    lantern_e = make_emissive_mask(lantern, "lantern_cyan")
    save_png(lantern, "prop_lantern.png")
    save_jpg(lantern_e, "prop_lantern_e.jpg", quality=88)
    qa_items.append(("prop_lantern.png", lantern))
    qa_items.append(("prop_lantern_e", lantern_e.convert("RGBA")))

    # Bottom-right: Mossy gothic ivy urn pillar
    pillar_crop = keep_largest_component(props3d_mat.crop((620, 480, 1024, 1024)))
    pillar = trim_and_resize(pillar_crop, max_h=480, pad=10)
    save_png(pillar, "prop_pillar_urn.png")
    qa_items.append(("prop_pillar_urn.png", pillar))

    # Perspective-rectified PBR textures from the painted stone & wood bridges!
    # Stone bridge top surface inner 4 corners (approx from 1024x1024 inspection):
    # TL=(450, 290), TR=(792, 85), BR=(945, 168), BL=(602, 378)
    tex_stone_bridge = rectify_quad_texture(
        props3d_raw,
        quad_pts=[(455, 292), (792, 92), (938, 168), (602, 372)],
        out_size=(512, 256),
    )
    save_jpg(tex_stone_bridge, "tex_bridge_stone.jpg", quality=90)
    save_jpg(make_normal_map(tex_stone_bridge, strength=2.4), "tex_bridge_stone_n.jpg", quality=86)
    qa_items.append(("tex_bridge_stone", tex_stone_bridge.convert("RGBA")))

    # Wood plank bridge top surface inner 4 corners:
    # TL=(74, 770), TR=(420, 578), BR=(598, 668), BL=(254, 875)
    tex_wood_bridge = rectify_quad_texture(
        props3d_raw,
        quad_pts=[(78, 772), (420, 582), (594, 670), (254, 872)],
        out_size=(512, 256),
    )
    save_jpg(tex_wood_bridge, "tex_bridge_wood.jpg", quality=90)
    save_jpg(make_normal_map(tex_wood_bridge, strength=2.6), "tex_bridge_wood_n.jpg", quality=86)
    qa_items.append(("tex_bridge_wood", tex_wood_bridge.convert("RGBA")))

    # ------------------------------------------------------------------
    # 5. UPGRADE EXISTING HIGH-DETAIL GOTHIC PROPS TO ULTRA-HD (420-620px!)
    # ------------------------------------------------------------------
    crypt_raw = load_rgb("gothic_crypt_mausoleum_1796409124552.jpg")
    crypt_hd = trim_and_resize(flood_matte_bg(crypt_raw, bg_tol=24.0, soft_band=18.0, preserve_glow=False), max_h=620, pad=10)
    save_png(crypt_hd, "crypt_mausoleum.png")
    qa_items.append(("crypt_mausoleum.png", crypt_hd))

    props_sheet = load_rgb("gothic_graveyard_props_sheet_1796409124512.jpg")
    props_matted = flood_matte_bg(props_sheet, bg_tol=25.0, soft_band=18.0, preserve_glow=False)
    pm_arr = np.asarray(props_matted)
    fg_mask = ndimage.binary_dilation(pm_arr[:, :, 3] > 28, iterations=6)
    labeled, n_comp = ndimage.label(fg_mask)
    boxes = []
    for idx in range(1, n_comp + 1):
        ys, xs = np.where(labeled == idx)
        if len(xs) < 1500:
            continue
        boxes.append((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    mid_y = props_sheet.height * 0.50
    top_row = sorted([b for b in boxes if (b[1] + b[3]) * 0.5 < mid_y], key=lambda b: b[0])
    bot_row = sorted([b for b in boxes if (b[1] + b[3]) * 0.5 >= mid_y], key=lambda b: b[0])
    assert len(top_row) == 4 and len(bot_row) == 4, f"Expected 4+4 props, got {len(top_row)}+{len(bot_row)}"
    for name, box, mh in [
        ("prop_tree_1.png", top_row[0], 540),
        ("prop_tree_2.png", top_row[1], 520),
        ("prop_bush_1.png", top_row[2], 360),
        ("prop_bush_2.png", top_row[3], 360),
        ("prop_cross.png", bot_row[0], 380),
        ("prop_tomb_arch.png", bot_row[1], 380),
        ("prop_tomb_twin.png", bot_row[2], 350),
        ("prop_fence.png", bot_row[3], 360),
    ]:
        sp = trim_and_resize(props_matted.crop(box), max_h=mh, pad=8)
        save_png(sp, name)
        qa_items.append((name, sp))

    # Smoke soul & Coffin Chests & Scythe upgraded to Ultra-HD
    soul_hd = matte_smoke_soul(load_rgb("smoke_soul_sprite_1796409120425.jpg"), target_h=300)
    save_png(soul_hd, "smoke_soul.png")
    qa_items.append(("smoke_soul.png", soul_hd))

    cs_sheet = load_rgb("gothic_chest_and_scythe_sheet_1796409123755.jpg")
    cw, ch = cs_sheet.size
    for name, box, mh in [
        ("chest_closed.png", (0, 0, int(cw * 0.34), ch), 340),
        ("chest_open.png", (int(cw * 0.33), 0, int(cw * 0.69), ch), 340),
        ("reaper_scythe.png", (int(cw * 0.69), 0, cw, ch), 440),
    ]:
        sub = cs_sheet.crop(box)
        sp = trim_and_resize(flood_matte_bg(sub, bg_tol=25.0, soft_band=19.0, preserve_glow=(name == "reaper_scythe.png")), max_h=mh, pad=8)
        save_png(sp, name)
        if name == "reaper_scythe.png":
            save_jpg(make_emissive_mask(sp, "reaper_emerald"), "reaper_scythe_e.jpg", quality=88)

    # ------------------------------------------------------------------
    # 6. ULTRA-HD 1024x1024 SEAMLESS TERRAIN TEXTURES + SOBEL NORMAL MAPS!
    # ------------------------------------------------------------------
    soil_raw = load_rgb("graveyard_ground_texture_v2_1796472542309.jpg")
    soil_tile = make_seamless_tile(soil_raw, size=1024, blend_frac=0.14)
    soil_norm = make_normal_map(soil_tile, strength=2.8)
    save_jpg(soil_tile, "tile_soil.jpg", quality=89)
    save_jpg(soil_norm, "tile_soil_n.jpg", quality=84)

    cobble_raw = load_rgb("graveyard_ground_tile_1796409163121.jpg")
    cobble_tile = make_seamless_tile(cobble_raw, size=1024, blend_frac=0.12)
    cobble_norm = make_normal_map(cobble_tile, strength=2.6)
    save_jpg(cobble_tile, "tile_ground.jpg", quality=89)
    save_jpg(cobble_norm, "tile_ground_n.jpg", quality=84)

    # ------------------------------------------------------------------
    # 7. GENERATE VISUAL QA CONTACT SHEET!
    # ------------------------------------------------------------------
    cols = 6
    rows = (len(qa_items) + cols - 1) // cols
    cell_w, cell_h = 260, 260
    sheet = Image.new("RGBA", (cols * cell_w, rows * cell_h), (10, 18, 24, 255))
    draw = ImageDraw.Draw(sheet)
    for idx, (label, sp) in enumerate(qa_items):
        r, c = divmod(idx, cols)
        ox, oy = c * cell_w, r * cell_h
        for yy in range(0, cell_h, 20):
            for xx in range(0, cell_w, 20):
                col = (24, 38, 46, 255) if ((xx // 20 + yy // 20) % 2 == 0) else (14, 24, 30, 255)
                draw.rectangle([ox + xx, oy + yy, ox + xx + 19, oy + yy + 19], fill=col)
        draw.rectangle([ox, oy, ox + cell_w - 1, oy + cell_h - 1], outline=(57, 255, 136, 90))
        fit = sp.copy()
        fit.thumbnail((cell_w - 22, cell_h - 38), Image.Resampling.LANCZOS)
        px = ox + (cell_w - fit.width) // 2
        py = oy + (cell_h - 24 - fit.height) // 2
        sheet.alpha_composite(fit, (px, py))
        draw.text((ox + 8, oy + cell_h - 20), label, fill=(180, 255, 215, 255))

    qa_path = os.path.join(PROCESSED_DIR, "qa_3d_assets.png")
    sheet.save(qa_path)
    print(f"Processed {len(qa_items)} AAA 3D assets cleanly! QA sheet -> {qa_path}")


if __name__ == "__main__":
    run_pipeline()
