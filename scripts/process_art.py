"""
Green Reaper — Studio Art Matting & Optimization Pipeline
Converts high-res generated art into crisp transparent PNG sprites,
optimized Web/Mobile textures, Android launcher icons, and a QA contact sheet.
"""
import os
import shutil
from collections import deque
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

BRAIN = r"C:\Users\abhij\.gemini\antigravity\brain\7cfcf9a6-5def-4eb7-be82-499ced915e4a"
ROOT = r"c:\Users\abhij\OneDrive\Desktop\major project\game"
CONCEPTS_DIR = os.path.join(ROOT, "art", "concepts")
PROCESSED_DIR = os.path.join(ROOT, "art", "processed")
PUBLIC_ASSETS = os.path.join(ROOT, "public", "assets")

os.makedirs(CONCEPTS_DIR, exist_ok=True)
os.makedirs(PROCESSED_DIR, exist_ok=True)
os.makedirs(PUBLIC_ASSETS, exist_ok=True)


def load_rgb(filename: str) -> Image.Image:
    return Image.open(os.path.join(BRAIN, filename)).convert("RGB")


def flood_matte_bg(
    img: Image.Image,
    bg_tol: float = 28.0,
    soft_band: float = 22.0,
    erode_px: int = 0,
    preserve_glow: bool = False,
    seed_border_only: bool = True,
) -> Image.Image:
    """
    Remove a flat solid background cleanly using border-sampled color + flood-fill
    connected components + soft alpha ramp + background-color decontamination.
    """
    arr = np.asarray(img.convert("RGB"), dtype=np.float32)
    h, w, _ = arr.shape

    # Sample median background color from outer 6-pixel frame
    border = np.concatenate([
        arr[:6, :, :].reshape(-1, 3),
        arr[-6:, :, :].reshape(-1, 3),
        arr[:, :6, :].reshape(-1, 3),
        arr[:, -6:, :].reshape(-1, 3),
    ], axis=0)
    bg_rgb = np.median(border, axis=0)

    # Color distance in perceptual RGB
    diff = arr - bg_rgb[None, None, :]
    dist = np.sqrt(
        0.30 * diff[:, :, 0] ** 2 +
        0.59 * diff[:, :, 1] ** 2 +
        0.11 * diff[:, :, 2] ** 2
    ) * 1.732  # scale roughly to 0..441

    # Also compute unweighted Euclidean distance for chroma glows
    euclid = np.linalg.norm(diff, axis=2)
    metric = np.maximum(dist, euclid * 0.85)

    # Flood-fill background from image borders so interior dark/slate regions stay solid!
    bg_candidate = metric < (bg_tol + soft_band)
    if seed_border_only:
        seed = np.zeros((h, w), dtype=bool)
        seed[0, :] = bg_candidate[0, :]
        seed[-1, :] = bg_candidate[-1, :]
        seed[:, 0] = bg_candidate[:, 0]
        seed[:, -1] = bg_candidate[:, -1]
        bg_region = ndimage.binary_propagation(seed, mask=bg_candidate)
    else:
        bg_region = bg_candidate

    # Also check enclosed loops inside fences / tree branches / chains that strongly match bg
    strict_bg = metric < (bg_tol * 0.72)
    # Only punch interior holes that are clearly pure background color (small variance & exact bg match)
    hole_mask = strict_bg & (~bg_region)
    if np.any(hole_mask):
        # Keep interior holes larger than 18px that are super close to bg
        labeled, n_comp = ndimage.label(hole_mask)
        if n_comp > 0:
            sizes = ndimage.sum(hole_mask, labeled, range(1, n_comp + 1))
            for idx, sz in enumerate(sizes, start=1):
                if sz >= 16:
                    comp = labeled == idx
                    if np.mean(metric[comp]) < bg_tol * 0.52:
                        bg_region |= comp

    # Soft alpha ramp on pixels inside bg_region
    alpha = np.ones((h, w), dtype=np.float32)
    if preserve_glow:
        # For glowing smoke/magic (witches/warden), preserve luminous/saturated halos smoothly
        alpha[bg_region] = np.clip((metric[bg_region] - bg_tol * 0.55) / max(soft_band * 1.4, 1.0), 0.0, 1.0)
    else:
        alpha[bg_region] = np.clip((metric[bg_region] - bg_tol) / max(soft_band, 1.0), 0.0, 1.0)

    # Optional tiny erosion on opaque boundary to kill 1px JPEG fringe
    if erode_px > 0:
        alpha_u8 = (alpha * 255).astype(np.uint8)
        pil_a = Image.fromarray(alpha_u8).filter(ImageFilter.MinFilter(3))
        alpha = np.asarray(pil_a, dtype=np.float32) / 255.0

    # Smooth feather slightly on transition band only
    trans = (alpha > 0.02) & (alpha < 0.98)
    if np.any(trans):
        blurred_a = ndimage.gaussian_filter(alpha, sigma=0.65)
        alpha = np.where(trans, blurred_a, alpha)

    # Color decontamination: remove bg color bleed from semi-transparent edge pixels
    out_rgb = arr.copy()
    edge = (alpha > 0.02) & (alpha < 0.95)
    if np.any(edge):
        a_e = np.maximum(alpha[edge], 0.15)[:, None]
        out_rgb[edge] = np.clip((arr[edge] - bg_rgb[None, :] * (1.0 - a_e)) / a_e, 0, 255)

    rgba = np.dstack([out_rgb.astype(np.uint8), np.clip(alpha * 255.0, 0, 255).astype(np.uint8)])
    return Image.fromarray(rgba, "RGBA")


def trim_and_resize(im: Image.Image, max_h: int, pad: int = 8) -> Image.Image:
    arr = np.asarray(im)
    ys, xs = np.where(arr[:, :, 3] > 14)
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


def matte_smoke_soul(img: Image.Image, target_h: int = 192) -> Image.Image:
    """
    Extract glowing translucent smoke soul from pure black (#000000) background,
    while keeping the hollow pitch-black eye/mouth sockets inside the head OPAQUE!
    """
    arr = np.asarray(img.convert("RGB"), dtype=np.float32)
    h, w, _ = arr.shape
    lum = np.max(arr, axis=2) / 255.0

    # Alpha driven smoothly by brightness of the smoke
    alpha = np.clip((lum - 0.03) / 0.65, 0.0, 1.0) ** 0.85

    # Detect enclosed dark hollow eyes/mouth inside the bright ghost head!
    non_bg = lum > 0.16
    filled = ndimage.binary_fill_holes(ndimage.binary_closing(non_bg, iterations=4))
    interior_dark = filled & (lum < 0.25)
    # Softly keep interior dark eyes opaque so they read darkly over bright acid
    interior_soft = ndimage.gaussian_filter(interior_dark.astype(np.float32), sigma=1.5)
    alpha = np.maximum(alpha, np.clip(interior_soft * 1.4, 0.0, 0.96))

    # Brighten/unpremultiply semi-transparent outer mist slightly so it stays vivid
    out_rgb = arr.copy()
    semi = (alpha > 0.04) & (~interior_dark)
    out_rgb[semi] = np.clip(arr[semi] / np.maximum(alpha[semi, None] ** 0.55, 0.25), 0, 255)

    rgba = np.dstack([out_rgb.astype(np.uint8), np.clip(alpha * 255.0, 0, 255).astype(np.uint8)])
    return trim_and_resize(Image.fromarray(rgba, "RGBA"), target_h, pad=10)


def matte_menu_portrait(img: Image.Image) -> Image.Image:
    """Make pure abyssal black background softly transparent on left/top so it layers over graveyard."""
    arr = np.asarray(img.convert("RGB"), dtype=np.float32)
    h, w, _ = arr.shape
    bg = np.array([4.0, 10.0, 13.0], dtype=np.float32)
    dist = np.linalg.norm(arr - bg[None, None, :], axis=2)
    # Border flood-fill for pure black backdrop
    cand = dist < 24.0
    seed = np.zeros((h, w), dtype=bool)
    seed[0, :] = cand[0, :]
    seed[:, 0] = cand[:, 0]
    seed[:, -1] = cand[:, -1]
    bg_reg = ndimage.binary_propagation(seed, mask=cand)

    alpha = np.ones((h, w), dtype=np.float32)
    alpha[bg_reg] = np.clip((dist[bg_reg] - 9.0) / 16.0, 0.0, 1.0)
    alpha = ndimage.gaussian_filter(alpha, sigma=0.8)

    rgba = np.dstack([arr.astype(np.uint8), np.clip(alpha * 255.0, 0, 255).astype(np.uint8)])
    out = Image.fromarray(rgba, "RGBA")
    if out.height > 960:
        ratio = 960 / out.height
        out = out.resize((int(out.width * ratio), 960), Image.Resampling.LANCZOS)
    return out


def save_sprite(im: Image.Image, name: str):
    im.save(os.path.join(PROCESSED_DIR, name), optimize=True)
    im.save(os.path.join(PUBLIC_ASSETS, name), optimize=True)


def run_pipeline():
    # 1. Copy concept sheets to art/concepts/ (NOT public/assets!)
    concepts = {
        "reaper_concept_sheet_1796408971371.jpg": "reaper_concept_sheet.png",
        "witches_concept_sheet_v2_1796408990030.jpg": "witches_concept_sheet.png",
        "warden_concept_sheet_1796408976546.jpg": "warden_concept_sheet.png",
    }
    for src, dst in concepts.items():
        load_rgb(src).save(os.path.join(CONCEPTS_DIR, dst))

    qa_items = []

    # 2. GREEN REAPER (Front, Side, Back) from turnaround sheet
    reaper_sheet = load_rgb("reaper_concept_sheet_1796408971371.jpg")
    rw, rh = reaper_sheet.size
    reaper_slices = [
        ("reaper_front.png", (0, 0, int(rw * 0.37), rh)),
        ("reaper_side.png", (int(rw * 0.37), 0, int(rw * 0.64), rh)),
        ("reaper_back.png", (int(rw * 0.64), 0, rw, rh)),
    ]
    for name, box in reaper_slices:
        sub = reaper_sheet.crop(box)
        matted = flood_matte_bg(sub, bg_tol=24.0, soft_band=20.0, preserve_glow=True)
        final = trim_and_resize(matted, max_h=300, pad=8)
        save_sprite(final, name)
        qa_items.append((name, final))

    # 3. WITCHES (3 variants: Violet, Yellow, Teal)
    witch_sheet = load_rgb("witches_concept_sheet_v2_1796408990030.jpg")
    ww, wh = witch_sheet.size
    # Trim bottom 10% shadow ellipses cleanly by letting matting drop subtle floor shadow
    witch_slices = [
        ("witch_violet.png", (0, 0, int(ww * 0.34), int(wh * 0.90))),
        ("witch_yellow.png", (int(ww * 0.34), 0, int(ww * 0.67), int(wh * 0.90))),
        ("witch_teal.png", (int(ww * 0.66), 0, ww, int(wh * 0.90))),
    ]
    for name, box in witch_slices:
        sub = witch_sheet.crop(box)
        matted = flood_matte_bg(sub, bg_tol=24.0, soft_band=26.0, preserve_glow=True)
        final = trim_and_resize(matted, max_h=280, pad=8)
        save_sprite(final, name)
        qa_items.append((name, final))

    # 4. FACELESS WARDEN (Front, Side, Back)
    warden_sheet = load_rgb("warden_concept_sheet_1796408976546.jpg")
    dw, dh = warden_sheet.size
    warden_slices = [
        ("warden_front.png", (0, 0, int(dw * 0.375), int(dh * 0.90))),
        ("warden_side.png", (int(dw * 0.375), 0, int(dw * 0.65), int(dh * 0.90))),
        ("warden_back.png", (int(dw * 0.65), 0, dw, int(dh * 0.90))),
    ]
    for name, box in warden_slices:
        sub = warden_sheet.crop(box)
        matted = flood_matte_bg(sub, bg_tol=34.0, soft_band=24.0, preserve_glow=True)
        # Clean faint slate background mist at the very bottom while keeping dark black smoke wisps
        arr = np.asarray(matted, dtype=np.float32).copy()
        a = arr[:, :, 3] / 255.0
        # Pixels that are greyish-slate (close to bg) and low-alpha get cleaned smoothly
        lum = 0.3 * arr[:, :, 0] + 0.59 * arr[:, :, 1] + 0.11 * arr[:, :, 2]
        sat = np.max(arr[:, :, :3], axis=2) - np.min(arr[:, :, :3], axis=2)
        haze = (a < 0.72) & (lum > 42) & (sat < 26)
        arr[haze, 3] = np.clip((a[haze] - 0.35) / 0.37, 0.0, 1.0) * 255.0
        final = trim_and_resize(Image.fromarray(arr.astype(np.uint8), "RGBA"), max_h=420, pad=10)
        save_sprite(final, name)
        qa_items.append((name, final))

    # 5. SMOKE SOUL
    soul_raw = load_rgb("smoke_soul_sprite_1796409120425.jpg")
    soul_final = matte_smoke_soul(soul_raw, target_h=176)
    save_sprite(soul_final, "smoke_soul.png")
    qa_items.append(("smoke_soul.png", soul_final))

    # 6. COFFIN CHEST (Closed & Open) + STANDALONE CURVED SCYTHE
    cs_sheet = load_rgb("gothic_chest_and_scythe_sheet_1796409123755.jpg")
    cw, ch = cs_sheet.size
    cs_slices = [
        ("chest_closed.png", (0, 0, int(cw * 0.34), ch), 210),
        ("chest_open.png", (int(cw * 0.33), 0, int(cw * 0.69), ch), 210),
        ("reaper_scythe.png", (int(cw * 0.69), 0, cw, ch), 260),
    ]
    for name, box, mh in cs_slices:
        sub = cs_sheet.crop(box)
        matted = flood_matte_bg(sub, bg_tol=26.0, soft_band=20.0, preserve_glow=(name == "reaper_scythe.png"))
        final = trim_and_resize(matted, max_h=mh, pad=6)
        save_sprite(final, name)
        qa_items.append((name, final))

    # 7. CENTRAL CRYPT / MAUSOLEUM
    crypt_raw = load_rgb("gothic_crypt_mausoleum_1796409124552.jpg")
    crypt_matted = flood_matte_bg(crypt_raw, bg_tol=26.0, soft_band=18.0)
    crypt_final = trim_and_resize(crypt_matted, max_h=460, pad=8)
    save_sprite(crypt_final, "crypt_mausoleum.png")
    qa_items.append(("crypt_mausoleum.png", crypt_final))

    # 8. GRAVEYARD PROPS (matte full sheet & extract exact 8 connected components!)
    props_sheet = load_rgb("gothic_graveyard_props_sheet_1796409124512.jpg")
    props_matted = flood_matte_bg(props_sheet, bg_tol=26.0, soft_band=18.0)
    pm_arr = np.asarray(props_matted)
    fg_mask = ndimage.binary_dilation(pm_arr[:, :, 3] > 28, iterations=6)
    labeled, n_comp = ndimage.label(fg_mask)
    boxes = []
    for idx in range(1, n_comp + 1):
        ys, xs = np.where(labeled == idx)
        if len(xs) < 1500:
            continue
        boxes.append((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    # Sort into top row (y < mid) and bottom row (y >= mid), left-to-right
    mid_y = props_sheet.height * 0.50
    top_row = sorted([b for b in boxes if (b[1] + b[3]) * 0.5 < mid_y], key=lambda b: b[0])
    bot_row = sorted([b for b in boxes if (b[1] + b[3]) * 0.5 >= mid_y], key=lambda b: b[0])
    assert len(top_row) == 4 and len(bot_row) == 4, f"Expected 4+4 props, got {len(top_row)}+{len(bot_row)}"
    prop_specs = [
        ("prop_tree_1.png", top_row[0], 340),
        ("prop_tree_2.png", top_row[1], 320),
        ("prop_bush_1.png", top_row[2], 210),
        ("prop_bush_2.png", top_row[3], 210),
        ("prop_cross.png", bot_row[0], 210),
        ("prop_tomb_arch.png", bot_row[1], 210),
        ("prop_tomb_twin.png", bot_row[2], 190),
        ("prop_fence.png", bot_row[3], 200),
    ]
    for name, box, mh in prop_specs:
        sub = props_matted.crop(box)
        final = trim_and_resize(sub, max_h=mh, pad=6)
        save_sprite(final, name)
        qa_items.append((name, final))

    # 9. SEAMLESS GROUND TILE (optimized 512x512)
    ground_raw = load_rgb("graveyard_ground_tile_1796409163121.jpg")
    ground_512 = ground_raw.resize((512, 512), Image.Resampling.LANCZOS)
    ground_512.save(os.path.join(PUBLIC_ASSETS, "tile_ground.jpg"), quality=88, optimize=True)
    ground_512.save(os.path.join(PROCESSED_DIR, "tile_ground.jpg"), quality=88, optimize=True)

    # 10. MAIN MENU GRAVEYARD BACKDROP (1920x1080 optimized)
    bg_raw = load_rgb("gothic_graveyard_bg_1796409122910.jpg")
    bg_hd = bg_raw.resize((1920, 1080), Image.Resampling.LANCZOS)
    bg_hd.save(os.path.join(PUBLIC_ASSETS, "menu_graveyard_bg.jpg"), quality=88, optimize=True)

    # 11. MAIN MENU REAPER PORTRAIT (alpha blended on black)
    portrait_raw = load_rgb("menu_reaper_portrait_1796408974221.jpg")
    portrait_alpha = matte_menu_portrait(portrait_raw)
    save_sprite(portrait_alpha, "menu_reaper_portrait.png")

    # 12. UPDATE ANDROID LAUNCHER ICONS FROM REAL HERO PORTRAIT ART!
    pr_w, pr_h = portrait_raw.size
    # Tightly crop around the glowing skull hood & scythe crest
    cx = int(pr_w * 0.63)
    cy = int(pr_h * 0.42)
    side = int(min(pr_w, pr_h) * 0.68)
    icon_crop = portrait_raw.crop((
        max(0, cx - side // 2),
        max(0, cy - side // 2),
        min(pr_w, cx + side // 2),
        min(pr_h, cy + side // 2),
    ))
    android_res = os.path.join(ROOT, "android", "app", "src", "main", "res")
    # Remove xml adaptive icon so our rich painted launcher icon renders crisply everywhere!
    anydpi_xml = os.path.join(android_res, "mipmap-anydpi-v26", "ic_launcher.xml")
    if os.path.exists(anydpi_xml):
        os.remove(anydpi_xml)
    for folder, sz in [
        ("mipmap-mdpi", 48),
        ("mipmap-hdpi", 72),
        ("mipmap-xhdpi", 96),
        ("mipmap-xxhdpi", 144),
        ("mipmap-xxxhdpi", 192),
    ]:
        out_dir = os.path.join(android_res, folder)
        os.makedirs(out_dir, exist_ok=True)
        ico = icon_crop.resize((sz, sz), Image.Resampling.LANCZOS)
        # Subtle emerald inner border
        draw = ImageDraw.Draw(ico)
        draw.rectangle([0, 0, sz - 1, sz - 1], outline=(57, 255, 136), width=max(1, sz // 36))
        ico.save(os.path.join(out_dir, "ic_launcher.png"), optimize=True)

    # 13. GENERATE QA CONTACT SHEET OVER GRAVEYARD FLOOR + CHECKERBOARD
    cols = 5
    rows = (len(qa_items) + cols - 1) // cols
    cell_w, cell_h = 260, 260
    sheet = Image.new("RGBA", (cols * cell_w, rows * cell_h), (12, 24, 30, 255))
    draw = ImageDraw.Draw(sheet)
    for idx, (label, sp) in enumerate(qa_items):
        r, c = divmod(idx, cols)
        ox, oy = c * cell_w, r * cell_h
        # Draw subtle checkerboard in top half and graveyard dark tile tint in bottom half
        for yy in range(0, cell_h, 20):
            for xx in range(0, cell_w, 20):
                col = (24, 38, 46, 255) if ((xx // 20 + yy // 20) % 2 == 0) else (16, 28, 35, 255)
                draw.rectangle([ox + xx, oy + yy, ox + xx + 19, oy + yy + 19], fill=col)
        draw.rectangle([ox, oy, ox + cell_w - 1, oy + cell_h - 1], outline=(57, 255, 136, 90))
        # Fit sprite inside cell
        fit = sp.copy()
        fit.thumbnail((cell_w - 24, cell_h - 38), Image.Resampling.LANCZOS)
        px = ox + (cell_w - fit.width) // 2
        py = oy + (cell_h - 24 - fit.height) // 2
        sheet.alpha_composite(fit, (px, py))
        draw.text((ox + 8, oy + cell_h - 20), label, fill=(180, 255, 215, 255))

    qa_path = os.path.join(PROCESSED_DIR, "sprite_qa_sheet.png")
    sheet.save(qa_path)
    print(f"Processed {len(qa_items)} sprites cleanly! QA sheet -> {qa_path}")


if __name__ == "__main__":
    run_pipeline()
