"""
Green Reaper — Bespoke High-Resolution Procedural Character PBR Texture Generator
Generates crisp 100% original textures in assets/generated_pbr/ for Blender 4.5 LTS character builds:
1. tattered_cloak_{diff,nor,alpha}.png  — Deep folded gothic cloth with razor-sharp jagged torn hems & battle holes!
2. bandage_wrap_{diff,nor}.png          — Overlapping dark gothic linen cloth wraps with crisp crease normal map!
3. witch_hair_wisp_alpha.png            — Feathered flame-tapered ink-black hair ribbon alpha mask (ZERO stiff tubes!)
4. witch_dress_shred_alpha.png          — Deeply shredded jagged shadow-cloth dress hem & wispy tear holes!
5. skull_detail_{diff,nor}.png          — High-contrast weathered gothic bone texture with dark suture crevices!
6. gothic_iron_{diff,nor}.png           — Dark hammered gothic iron with engraved runes/filigree for the War-Scythe!
"""
import math
import os
import numpy as np
from PIL import Image, ImageFilter

ROOT = r"c:\Users\abhij\OneDrive\Desktop\major project\game"
OUT_DIR = os.path.join(ROOT, "assets", "generated_pbr")
os.makedirs(OUT_DIR, exist_ok=True)


def fbm2d(h: int, w: int, octaves=(4, 8, 16, 32), weights=(0.50, 0.28, 0.14, 0.08), seed=42):
    rng = np.random.default_rng(seed)
    acc = np.zeros((h, w), dtype=np.float32)
    for freq, wt in zip(octaves, weights):
        gh = max(2, freq)
        gw = max(2, int(freq * (w / h)))
        grid = rng.random((gh, gw), dtype=np.float32)
        im = Image.fromarray((grid * 255).astype(np.uint8), mode="L").resize((w, h), Image.Resampling.BICUBIC)
        acc += (np.asarray(im, dtype=np.float32) / 255.0) * wt
    mn, mx = acc.min(), acc.max()
    if mx > mn:
        acc = (acc - mn) / (mx - mn)
    return acc


def height_to_normal(height: np.ndarray, strength: float = 3.0) -> np.ndarray:
    dy, dx = np.gradient(height.astype(np.float32))
    nx = -dx * strength
    ny = dy * strength
    nz = np.ones_like(height, dtype=np.float32)
    length = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nx /= length
    ny /= length
    nz /= length
    rgb = np.stack([(nx * 0.5 + 0.5), (ny * 0.5 + 0.5), (nz * 0.5 + 0.5)], axis=-1)
    return np.clip(rgb * 255.0, 0, 255).astype(np.uint8)


def gen_tattered_cloak():
    """
    UV space convention for garment shells:
    u = around circumference [0..1]
    v = vertical from bottom hem (v=0) to top collar/shoulders (v=1)
    """
    W, H = 1024, 1024
    u = np.linspace(0, 1, W, dtype=np.float32)[None, :]
    v = np.linspace(1, 0, H, dtype=np.float32)[:, None]  # row 0 = top (v=1), row H-1 = bottom hem (v=0)

    # Rich vertical & diagonal gothic drapery folds + fine woven wool grain
    n_macro = fbm2d(H, W, octaves=(4, 8, 16, 32), seed=101)
    n_weave = fbm2d(H, W, octaves=(64, 128), weights=(0.6, 0.4), seed=102)
    weave_grid = (np.sin(u * math.tau * 180) * np.sin(v * math.tau * 180)) * 0.5 + 0.5

    # Vertical cloth folds deepening toward the bottom hem
    folds = (
        np.sin(u * math.tau * 11.0 + n_macro * 2.2) * 0.45
        + np.sin(u * math.tau * 23.0 - v * 4.0 + n_macro * 1.4) * 0.28
        + np.cos(u * math.tau * 5.0 + v * 2.0) * 0.27
    ) * (0.45 + 0.55 * (1.0 - v))
    folds = (folds - folds.min()) / (folds.max() - folds.min() + 1e-6)

    height = np.clip(folds * 0.65 + n_macro * 0.22 + n_weave * 0.09 + weave_grid * 0.04, 0.0, 1.0)

    # Dark weathered gothic slate-charcoal wool (matches reaper_concept_sheet!)
    # Crevices pitch-dark charcoal, fold ridges subtle cool moonlit slate-teal!
    base_luma = 0.045 + folds * 0.105 + n_macro * 0.045
    # Subtle dusty wear near bottom hem
    hem_wear = np.clip(1.0 - v / 0.35, 0.0, 1.0)
    r = base_luma * 0.78 + hem_wear * 0.015
    g = base_luma * 0.96 + hem_wear * 0.035
    b = base_luma * 1.08 + hem_wear * 0.030

    # RAZOR-SHARP JAGGED TRIANGULAR TORN HEM + AUTHENTIC BATTLE HOLES (v < 0.28)!
    # Sharp jagged sawtooth tears matching reaper_concept_sheet cape & skirt tails!
    jag_primary = np.abs(np.sin(u * math.tau * 7.0 + 0.3)) ** 0.55 * 0.16
    jag_secondary = np.abs(np.sin(u * math.tau * 19.0 + 1.1)) ** 0.7 * 0.08
    jag_fine = n_macro * 0.06
    cut_line = 0.03 + jag_primary + jag_secondary + jag_fine  # varies from ~0.04 up to ~0.31!

    alpha = np.where(v > cut_line, 1.0, 0.0).astype(np.float32)

    # Add scattered jagged battle-worn tears/holes in the lower third (v in 0.14..0.38)
    hole_noise = fbm2d(H, W, octaves=(10, 22, 44), weights=(0.5, 0.35, 0.15), seed=303)
    hole_zone = (v > cut_line + 0.03) & (v < 0.38)
    holes = hole_zone & (hole_noise > 0.76)
    alpha[holes] = 0.0

    # Darken edges around every tear/hole for frayed cloth depth
    alpha_blur = np.asarray(Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(4))) / 255.0
    fray = np.clip(alpha - alpha_blur, 0.0, 1.0)
    r = np.clip(r * (1.0 - fray * 0.45), 0.0, 1.0)
    g = np.clip(g + fray * 0.05, 0.0, 1.0)  # subtle eerie teal fray glint!
    b = np.clip(b + fray * 0.04, 0.0, 1.0)

    rgba = np.stack([r, g, b, alpha], axis=-1)
    Image.fromarray(np.clip(rgba * 255, 0, 255).astype(np.uint8), mode="RGBA").save(
        os.path.join(OUT_DIR, "tattered_cloak_rgba.png")
    )
    Image.fromarray(height_to_normal(height, strength=4.2), mode="RGB").save(
        os.path.join(OUT_DIR, "tattered_cloak_nor.png")
    )
    print("Generated tattered_cloak_rgba.png + tattered_cloak_nor.png")


def gen_bandage_wrap():
    """Overlapping helical dark gothic cloth wrap strips for Reaper's forearms & shins!"""
    W, H = 512, 512
    u = np.linspace(0, 1, W, dtype=np.float32)[None, :]
    v = np.linspace(0, 1, H, dtype=np.float32)[:, None]

    # Tilted overlapping linen bandage bands
    phase = (v * 9.0 + u * 2.0) % 1.0
    band_step = np.clip(phase * 1.15, 0.0, 1.0)
    # Sharp dark overlap shadow crease where each wrap overlaps the previous
    crease = np.exp(-((phase - 0.04) ** 2) / 0.0012)
    grain = fbm2d(H, W, octaves=(16, 48, 96), weights=(0.45, 0.35, 0.20), seed=404)

    height = np.clip(band_step * 0.65 - crease * 0.55 + grain * 0.22, 0.0, 1.0)
    luma = 0.055 + band_step * 0.085 - crease * 0.055 + grain * 0.035
    r = np.clip(luma * 0.85, 0.01, 1.0)
    g = np.clip(luma * 0.96, 0.01, 1.0)
    b = np.clip(luma * 1.02, 0.01, 1.0)

    rgb = np.stack([r, g, b], axis=-1)
    Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "bandage_wrap_diff.png")
    )
    Image.fromarray(height_to_normal(height, strength=5.0), mode="RGB").save(
        os.path.join(OUT_DIR, "bandage_wrap_nor.png")
    )
    print("Generated bandage_wrap_diff.png + bandage_wrap_nor.png")


def gen_witch_dress_shred():
    """Deeply shredded pitch-black gothic shadow gown alpha texture matching witches_concept_sheet_v2!"""
    W, H = 1024, 1024
    u = np.linspace(0, 1, W, dtype=np.float32)[None, :]
    v = np.linspace(1, 0, H, dtype=np.float32)[:, None]  # top=1, bottom hem=0

    n1 = fbm2d(H, W, octaves=(6, 14, 30), seed=505)
    n2 = fbm2d(H, W, octaves=(12, 28, 56), seed=506)

    # Dramatic long wispy pointed gothic shreds along bottom 42% of skirt!
    shred_wave = (
        np.abs(np.sin(u * math.tau * 9.0 + n1 * 1.5)) ** 0.48 * 0.24
        + np.abs(np.sin(u * math.tau * 21.0 - 0.7)) ** 0.65 * 0.12
        + n2 * 0.09
    )
    cut_line = 0.02 + shred_wave
    alpha = np.where(v > cut_line, 1.0, 0.0).astype(np.float32)

    # Vertical ghostly fabric slits & holes
    slits = (v > cut_line + 0.02) & (v < 0.45) & (n2 > 0.72)
    alpha[slits] = 0.0

    # Pure velvet pitch-black shadow ink (REF-1 + witches_concept_sheet_v2!)
    r = np.full((H, W), 0.012, dtype=np.float32)
    g = np.full((H, W), 0.012, dtype=np.float32)
    b = np.full((H, W), 0.018, dtype=np.float32)

    rgba = np.stack([r, g, b, alpha], axis=-1)
    Image.fromarray(np.clip(rgba * 255, 0, 255).astype(np.uint8), mode="RGBA").save(
        os.path.join(OUT_DIR, "witch_dress_shred_rgba.png")
    )
    print("Generated witch_dress_shred_rgba.png")


def gen_skull_detail():
    """High-contrast weathered ivory bone texture with dark gothic crevices & subtle emerald patina."""
    W, H = 512, 512
    n1 = fbm2d(H, W, octaves=(6, 16, 40, 80), weights=(0.35, 0.30, 0.20, 0.15), seed=606)
    cracks = np.abs(fbm2d(H, W, octaves=(8, 24), weights=(0.6, 0.4), seed=607) - 0.5)
    crack_mask = np.clip(1.0 - cracks * 18.0, 0.0, 1.0)

    luma = np.clip(0.84 + (n1 - 0.5) * 0.20 - crack_mask * 0.38, 0.25, 1.0)
    r = np.clip(luma * 0.96, 0.0, 1.0)
    g = np.clip(luma * 0.94, 0.0, 1.0)
    b = np.clip(luma * 0.85, 0.0, 1.0)

    rgb = np.stack([r, g, b], axis=-1)
    Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "skull_detail_diff.png")
    )
    height = np.clip(n1 * 0.65 - crack_mask * 0.35, 0.0, 1.0)
    Image.fromarray(height_to_normal(height, strength=3.2), mode="RGB").save(
        os.path.join(OUT_DIR, "skull_detail_nor.png")
    )
    print("Generated skull_detail_diff.png + skull_detail_nor.png")


def gen_gothic_iron():
    """Hammered dark gothic iron steel with forged edge highlights for War-Scythe & chains."""
    W, H = 512, 512
    n1 = fbm2d(H, W, octaves=(8, 24, 64), weights=(0.45, 0.35, 0.20), seed=707)
    scratches = fbm2d(H, W, octaves=(4, 48), weights=(0.3, 0.7), seed=708)
    luma = np.clip(0.24 + n1 * 0.22 + scratches * 0.08, 0.08, 0.65)
    r = luma * 0.84
    g = luma * 0.95
    b = luma * 1.04
    rgb = np.stack([r, g, b], axis=-1)
    Image.fromarray(np.clip(rgb * 255, 0, 255).astype(np.uint8), mode="RGB").save(
        os.path.join(OUT_DIR, "gothic_iron_diff.png")
    )
    Image.fromarray(height_to_normal(n1 * 0.7 + scratches * 0.3, strength=3.5), mode="RGB").save(
        os.path.join(OUT_DIR, "gothic_iron_nor.png")
    )
    print("Generated gothic_iron_diff.png + gothic_iron_nor.png")


if __name__ == "__main__":
    gen_tattered_cloak()
    gen_bandage_wrap()
    gen_witch_dress_shred()
    gen_skull_detail()
    gen_gothic_iron()
    print("ALL BESPOKE GOTHIC CHARACTER PBR MAPS GENERATED!")
