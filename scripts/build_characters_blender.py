"""
Green Reaper — Headless Blender 4.5 LTS AAA Rigged 3D Character Builder (v4 — V1 Concept Art Redesign!)
Faithfully translates the beloved v1 dark-fantasy concept art into 100% REAL volumetric, rigged 3D PBR meshes:
1. green_reaper.glb  — Heavy draped gothic cloak/scarf/hood, angry scowling Blender Studio skull with crisp emerald eyes,
                       wrapped cloth forearm & shin bandages, criss-crossing forged steel chains, alpha-cutout razor-jagged
                       shredded cape & loincloth with battle holes, and ornate hooked war-scythe with blazing emerald cutting edge!
2. witch_violet.glb / witch_yellow.glb / witch_cyan.glb — Pure velvet pitch-black shadow entities (ZERO grey mannequin look!),
                       3 distinct volumetric layered flame-ribbon hair crowns (radial burst / wind-swept gale / rising flames),
                       deeply shredded alpha-cutout tattered gowns + hovering bare shadow feet, TWO crisp glowing white eyes,
                       and gracefully raised outward clawed casting hand wreathed in sculpted arcane flame wisps!
3. prop_smoke_soul.glb — Real 3D organic swirling hooded ghost face with deep recessed hollow eye sockets & wailing mouth,
                         sinuous S-curved tapering body, and 8 helical 3D swirling smoke-ribbon tendrils!
"""
import math
import os
import random
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

ROOT = r"c:\Users\abhij\OneDrive\Desktop\major project\game"
STUDIO_BLEND = os.path.join(ROOT, "assets", "cc0_blender_studio", "human_base_meshes_bundle.blend")
CC0_DIR = os.path.join(ROOT, "assets", "cc0_polyhaven")
GEN_PBR = os.path.join(ROOT, "assets", "generated_pbr")
OUT_MODELS = os.path.join(ROOT, "public", "models")
os.makedirs(OUT_MODELS, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def apply_all_transforms(obj, location=True, rotation=True, scale=True):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=location, rotation=rotation, scale=scale)
    obj.select_set(False)


def load_image_cached(path: str, non_color: bool = False):
    img = bpy.data.images.load(path, check_existing=True)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


def make_custom_pbr_mat(
    name: str,
    diff_path=None,
    nor_path=None,
    tint=(1.0, 1.0, 1.0, 1.0),
    uv_scale=(1.0, 1.0),
    rough=0.85,
    metal=0.0,
    normal_strength=1.2,
    emit_rgb=None,
    emit_strength=0.0,
    alpha_clip=False,
    double_sided=False,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Base Color"].default_value = tint
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal

    if emit_rgb is not None and emit_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emit_rgb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emit_strength

    if diff_path or nor_path:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
        nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])

        if diff_path:
            td = nt.nodes.new("ShaderNodeTexImage")
            td.image = load_image_cached(diff_path, False)
            nt.links.new(mp.outputs["Vector"], td.inputs["Vector"])

            if tint != (1.0, 1.0, 1.0, 1.0):
                mix = nt.nodes.new("ShaderNodeMix")
                mix.data_type = "RGBA"
                mix.blend_type = "MULTIPLY"
                mix.inputs["Factor"].default_value = 1.0
                mix.inputs["B"].default_value = tint
                nt.links.new(td.outputs["Color"], mix.inputs["A"])
                nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
            else:
                nt.links.new(td.outputs["Color"], bsdf.inputs["Base Color"])

            if alpha_clip:
                nt.links.new(td.outputs["Alpha"], bsdf.inputs["Alpha"])
                if hasattr(mat, "blend_method"):
                    mat.blend_method = "CLIP"
                if hasattr(mat, "alpha_threshold"):
                    mat.alpha_threshold = 0.45

        if nor_path:
            tn = nt.nodes.new("ShaderNodeTexImage")
            tn.image = load_image_cached(nor_path, True)
            nt.links.new(mp.outputs["Vector"], tn.inputs["Vector"])
            nm = nt.nodes.new("ShaderNodeNormalMap")
            nm.inputs["Strength"].default_value = normal_strength
            nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
            nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def auto_box_uv(obj, scale=1.5):
    me = obj.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    uv_layer = me.uv_layers.active.data
    for poly in me.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                uv_layer[li].uv = (v.x * scale, v.y * scale)
            elif ax >= ay:
                uv_layer[li].uv = (v.y * scale, v.z * scale)
            else:
                uv_layer[li].uv = (v.x * scale, v.z * scale)


def smooth_mesh(obj):
    for p in obj.data.polygons:
        p.use_smooth = True


def append_studio_object(obj_name: str):
    with bpy.data.libraries.load(STUDIO_BLEND, link=False) as (df, dt):
        dt.objects = [obj_name]
    obj = dt.objects[0]
    bpy.context.collection.objects.link(obj)
    obj.modifiers.clear()
    obj.location = (0, 0, 0)
    obj.rotation_euler = (0, 0, 0)
    obj.scale = (1, 1, 1)
    return obj


def assign_rigid_weight(obj, bone_name: str):
    vg = obj.vertex_groups.get(bone_name) or obj.vertex_groups.new(name=bone_name)
    vg.add([v.index for v in obj.data.vertices], 1.0, "REPLACE")


def assign_vertical_gradient_weights(obj, z_low: float, z_high: float, bone_low: str, bone_high: str):
    vg_l = obj.vertex_groups.get(bone_low) or obj.vertex_groups.new(name=bone_low)
    vg_h = obj.vertex_groups.get(bone_high) or obj.vertex_groups.new(name=bone_high)
    span = max(0.001, z_high - z_low)
    for v in obj.data.vertices:
        w_h = max(0.0, min(1.0, (v.co.z - z_low) / span))
        if w_h > 0.001:
            vg_h.add([v.index], w_h, "REPLACE")
        if 1.0 - w_h > 0.001:
            vg_l.add([v.index], 1.0 - w_h, "REPLACE")


def make_smooth_curve_mesh(name, pts, radii, mat, bevel_res=2, res_u=4, uv_scale=2.0):
    cd = bpy.data.curves.new(name, type="CURVE")
    cd.dimensions = "3D"
    cd.bevel_depth = 1.0
    cd.bevel_resolution = bevel_res
    cd.resolution_u = res_u
    cd.use_fill_caps = True
    sp = cd.splines.new("NURBS")
    sp.points.add(len(pts) - 1)
    for i, (pt, r) in enumerate(zip(pts, radii)):
        sp.points[i].co = (pt[0], pt[1], pt[2], 1.0)
        sp.points[i].radius = r
    sp.use_endpoint_u = True
    sp.order_u = min(4, len(pts))
    o = bpy.data.objects.new(name, cd)
    bpy.context.collection.objects.link(o)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.convert(target="MESH")
    o = bpy.context.active_object
    auto_box_uv(o, scale=uv_scale)
    smooth_mesh(o)
    o.data.materials.append(mat)
    o.select_set(False)
    return o


def build_uv_garment(
    name: str,
    rings,  # (z, rx, ry, y_off, fold_amp, fold_freq, open_front_rad, jag_amp, v_coord)
    segs: int,
    mat,
    seed: int = 0,
    subsurf_levels: int = 1,
    thickness: float = 0.0,
    u_repeat: float = 1.0,
):
    """
    Parametric UV-mapped garment shell!
    Preserves EXACT (u, v) coordinates where v=0 is bottom hem & v=1 is top collar so alpha-cutout
    razor-jagged tears & battle holes align 100% accurately along every cloak, shawl, and tattered skirt!
    """
    bm = bmesh.new()
    uv_lay = bm.loops.layers.uv.new("UVMap")
    ring_verts = []
    ring_uvs = []
    is_closed = rings[0][6] <= 0

    for r_idx, ring in enumerate(rings):
        z, rx, ry, y_off, f_amp, f_freq, open_front, jag_amp, v_uv = ring
        row = []
        row_u = []
        col_count = segs + 1 if is_closed else segs
        for s in range(col_count):
            u_norm = s / max(1, col_count - 1)
            if open_front > 0:
                ang = open_front + u_norm * (math.tau - 2.0 * open_front)
            else:
                ang = u_norm * math.tau

            fold = (
                math.sin(ang * f_freq + seed + r_idx * 0.25) * f_amp
                + math.cos(ang * (f_freq * 1.5 + 1.0) - seed * 0.6) * (f_amp * 0.45)
            )
            rrx = max(0.012, rx + fold)
            rry = max(0.012, ry + fold * 0.85)
            x = math.sin(ang) * rrx
            y = -math.cos(ang) * rry + y_off

            dz = 0.0
            if jag_amp > 0:
                t_jag = math.sin(ang * 7.0 + seed) * 0.55 + math.cos(ang * 15.0 - seed * 1.2) * 0.45
                dz = t_jag * jag_amp
            # For closed loops, weld last column to first vertex only if we don't need seam UV split;
            # keeping col_count = segs+1 gives 100% seamless UV wrapping (u=0 -> u=1) with zero seam stretch!
            row.append(bm.verts.new((x, y, z + dz)))
            row_u.append((u_norm * u_repeat, v_uv))
        ring_verts.append(row)
        ring_uvs.append(row_u)

    col_count = len(ring_verts[0])
    for r_idx in range(len(rings) - 1):
        ra, rb = ring_verts[r_idx], ring_verts[r_idx + 1]
        ua, ub = ring_uvs[r_idx], ring_uvs[r_idx + 1]
        for s in range(col_count - 1):
            f = bm.faces.new([ra[s], ra[s + 1], rb[s + 1], rb[s]])
            f.loops[0][uv_lay].uv = ua[s]
            f.loops[1][uv_lay].uv = ua[s + 1]
            f.loops[2][uv_lay].uv = ub[s + 1]
            f.loops[3][uv_lay].uv = ub[s]

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()

    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    if subsurf_levels > 0:
        sub = obj.modifiers.new("Subsurf", "SUBSURF")
        sub.levels = subsurf_levels
        sub.render_levels = subsurf_levels
        bpy.ops.object.modifier_apply(modifier="Subsurf")

    if thickness > 0:
        sol = obj.modifiers.new("Solidify", "SOLIDIFY")
        sol.thickness = thickness
        sol.offset = 0.0
        bpy.ops.object.modifier_apply(modifier="Solidify")

    smooth_mesh(obj)
    obj.data.materials.append(mat)
    obj.select_set(False)
    return obj


def build_sweeping_tattered_cape(name: str, mat, seed: int = 23):
    """
    Wide dramatic sweeping gothic cloak cape (matching reaper_concept_sheet!)
    with deep vertical V-drapery folds & exact parametric (u, v) mapping so alpha-cutout
    razor-jagged bottom tails & battle holes appear crisply!
    """
    bm = bmesh.new()
    uv_lay = bm.loops.layers.uv.new("UVMap")
    rows = 13
    cols = 18
    grid = []
    uvs = []
    for r in range(rows):
        t = r / (rows - 1)  # 0 = top shoulder, 1 = bottom tattered hem
        v_uv = 1.0 - t      # v=1 top, v=0 tattered bottom hem!
        z = 1.54 - t * 1.44
        arc_span = 1.18 + t * 0.44
        rad_x = 0.36 + t * 0.34
        rad_y = 0.24 + t * 0.32
        y_center = 0.05 + (t * t) * 0.16
        row = []
        row_uv = []
        for c in range(cols):
            u_norm = c / (cols - 1)
            u_sym = u_norm * 2.0 - 1.0
            ang = math.pi + u_sym * arc_span
            # Deep organic gothic drapery folds widening toward the bottom!
            fold = (
                math.sin(u_sym * math.pi * 5.0 + seed) * (0.015 + 0.045 * t)
                + math.cos(u_sym * math.pi * 9.0 - seed * 0.7) * (0.010 + 0.024 * t)
            )
            x = math.sin(ang) * (rad_x + fold)
            y = -math.cos(ang) * (rad_y + fold) + y_center
            # Physical dramatic pointed corner tails flaring outward at the bottom
            tail_dip = -0.08 * (abs(u_sym) ** 1.6) * (t ** 2)
            row.append(bm.verts.new((x, y, z + tail_dip)))
            row_uv.append((u_norm, v_uv))
        grid.append(row)
        uvs.append(row_uv)

    for r in range(rows - 1):
        for c in range(cols - 1):
            f = bm.faces.new([grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]])
            f.loops[0][uv_lay].uv = uvs[r][c]
            f.loops[1][uv_lay].uv = uvs[r][c + 1]
            f.loops[2][uv_lay].uv = uvs[r + 1][c + 1]
            f.loops[3][uv_lay].uv = uvs[r + 1][c]

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()

    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    smooth_mesh(obj)
    obj.data.materials.append(mat)
    return obj


def build_ribbon_blade_strand(name: str, pts, widths, twists, mat, thickness=0.0):
    """
    Sculpts a dramatic tapered 3D twisted ribbon blade (used for Witch flame-hair blades,
    trailing shadow smoke streamers, and swirling Smoke Soul ethereal wisps!).
    Zero rigid pipes — razor-sharp tapered organic silhouette from every angle!
    """
    bm = bmesh.new()
    uv_lay = bm.loops.layers.uv.new("UVMap")
    n = len(pts)
    rows = []
    for i in range(n):
        p = Vector(pts[i])
        if i == 0:
            tan = (Vector(pts[1]) - p).normalized()
        elif i == n - 1:
            tan = (p - Vector(pts[i - 1])).normalized()
        else:
            tan = (Vector(pts[i + 1]) - Vector(pts[i - 1])).normalized()

        ref = Vector((0, 0, 1)) if abs(tan.z) < 0.92 else Vector((1, 0, 0))
        side = tan.cross(ref).normalized()
        up = side.cross(tan).normalized()
        tw = twists[i]
        b_dir = side * math.cos(tw) + up * math.sin(tw)
        n_dir = -side * math.sin(tw) + up * math.cos(tw)

        w = widths[i]
        # Slightly curved 3-vertex cross-section so each flame ribbon has subtle 3D camber (NEVER paper-flat!)
        v_l = bm.verts.new(p - b_dir * w)
        v_m = bm.verts.new(p + n_dir * (w * 0.24))
        v_r = bm.verts.new(p + b_dir * w)
        rows.append((v_l, v_m, v_r, i / max(1, n - 1)))

    for i in range(n - 1):
        a_l, a_m, a_r, va = rows[i]
        b_l, b_m, b_r, vb = rows[i + 1]
        for (p0, p1, p2, p3, u0, u1) in [
            (a_l, a_m, b_m, b_l, 0.0, 0.5),
            (a_m, a_r, b_r, b_m, 0.5, 1.0),
        ]:
            f = bm.faces.new([p0, p1, p2, p3])
            f.loops[0][uv_lay].uv = (u0, va)
            f.loops[1][uv_lay].uv = (u1, va)
            f.loops[2][uv_lay].uv = (u1, vb)
            f.loops[3][uv_lay].uv = (u0, vb)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()

    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    smooth_mesh(obj)
    obj.data.materials.append(mat)
    return obj


def add_bone(arm_data, name, head, tail, parent_name=None, connected=False, roll=0.0):
    b = arm_data.edit_bones.new(name)
    b.head = Vector(head)
    b.tail = Vector(tail)
    b.roll = roll
    if parent_name:
        b.parent = arm_data.edit_bones[parent_name]
        b.use_connect = connected
    return b


def join_rigged_meshes(meshes, name: str, arm_obj):
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = name
    joined.parent = arm_obj
    mod = joined.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    return joined


def push_action_to_nla(arm_obj, action_name: str, keyframes_fn, frame_end: int):
    if not arm_obj.animation_data:
        arm_obj.animation_data_create()
    act = bpy.data.actions.new(name=action_name)
    arm_obj.animation_data.action = act

    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.location = (0, 0, 0)
        pb.rotation_euler = (0, 0, 0)
        pb.scale = (1, 1, 1)

    def key_bone(bname: str, frame: int, rot_deg=(0, 0, 0), loc=None):
        pb = arm_obj.pose.bones.get(bname)
        if not pb:
            return
        pb.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        pb.keyframe_insert(data_path="rotation_euler", frame=frame)
        if loc is not None:
            pb.location = loc
            pb.keyframe_insert(data_path="location", frame=frame)

    keyframes_fn(key_bone, frame_end)

    track = arm_obj.animation_data.nla_tracks.new()
    track.name = action_name
    strip = track.strips.new(action_name, 1, act)
    strip.action_frame_start = 1
    strip.action_frame_end = frame_end
    arm_obj.animation_data.action = None


# ==============================================================================
# CHARACTER 1: GREEN REAPER (v4 — MATCHING reaper_concept_sheet & menu_reaper_portrait!)
# ==============================================================================
def build_green_reaper():
    clear_scene()
    bpy.context.scene.render.fps = 30

    # 1. Bespoke Gothic Materials matching reaper_concept_sheet & menu_reaper_portrait!
    cloak_tattered_mat = make_custom_pbr_mat(
        "ReaperCloakTattered",
        diff_path=os.path.join(GEN_PBR, "tattered_cloak_rgba.png"),
        nor_path=os.path.join(GEN_PBR, "tattered_cloak_nor.png"),
        tint=(1.0, 1.0, 1.0, 1.0),
        rough=0.92,
        metal=0.04,
        normal_strength=1.55,
        alpha_clip=True,
        double_sided=True,
    )
    cloak_solid_mat = make_custom_pbr_mat(
        "ReaperCloakSolid",
        diff_path=os.path.join(GEN_PBR, "tattered_cloak_rgba.png"),
        nor_path=os.path.join(GEN_PBR, "tattered_cloak_nor.png"),
        tint=(0.88, 0.94, 0.96, 1.0),
        rough=0.94,
        metal=0.04,
        normal_strength=1.45,
        alpha_clip=False,
        double_sided=True,
    )
    cloak_shadow_mat = make_custom_pbr_mat(
        "ReaperInnerVoid", None, None, tint=(0.014, 0.018, 0.024, 1.0), rough=0.98, metal=0.0, double_sided=True
    )
    bandage_mat = make_custom_pbr_mat(
        "ReaperBandageWrap",
        diff_path=os.path.join(GEN_PBR, "bandage_wrap_diff.png"),
        nor_path=os.path.join(GEN_PBR, "bandage_wrap_nor.png"),
        tint=(1.0, 1.0, 1.0, 1.0),
        uv_scale=(1.6, 2.2),
        rough=0.92,
        metal=0.02,
        normal_strength=1.6,
    )
    bone_mat = make_custom_pbr_mat(
        "ReaperWeatheredBone",
        diff_path=os.path.join(GEN_PBR, "skull_detail_diff.png"),
        nor_path=os.path.join(GEN_PBR, "skull_detail_nor.png"),
        tint=(0.94, 0.96, 0.90, 1.0),
        rough=0.52,
        metal=0.03,
        normal_strength=0.95,
    )
    iron_mat = make_custom_pbr_mat(
        "ReaperGothicIron",
        diff_path=os.path.join(GEN_PBR, "gothic_iron_diff.png"),
        nor_path=os.path.join(GEN_PBR, "gothic_iron_nor.png"),
        tint=(0.72, 0.80, 0.86, 1.0),
        uv_scale=(2.0, 2.0),
        rough=0.34,
        metal=0.90,
        normal_strength=1.2,
    )
    # Blazing signature cold-emerald eyes & glowing crescent scythe cutting edge!
    emerald_eye_mat = make_custom_pbr_mat(
        "ReaperEmeraldEyes", None, None, tint=(0.18, 1.0, 0.56, 1.0), rough=0.08, emit_rgb=(0.10, 1.0, 0.50), emit_strength=4.0
    )
    scythe_emerald_mat = make_custom_pbr_mat(
        "ScytheEmeraldEdge", None, None, tint=(0.10, 1.0, 0.48, 1.0), rough=0.14, metal=0.15, emit_rgb=(0.06, 0.96, 0.42), emit_strength=2.2
    )
    void_black_mat = make_custom_pbr_mat("OrbitalVoidBlack", None, None, tint=(0.003, 0.005, 0.006, 1.0), rough=1.0)

    meshes = []

    # 1. FIERCE SCOWLING ANATOMICAL SKULL (Blender Studio CC0 + Sculpted Angry Brow Glare!)
    skull = append_studio_object("Skull - Realistic")
    skull.name = "Reaper_Skull"
    bpy.ops.object.select_all(action="DESELECT")
    skull.select_set(True)
    bpy.context.view_layer.objects.active = skull
    dec = skull.modifiers.new("Decimate", "DECIMATE")
    dec.ratio = 0.25
    bpy.ops.object.modifier_apply(modifier="Decimate")
    skull.scale = (1.34, 1.34, 1.34)
    skull.location = (0.0, -0.020, 1.725)
    apply_all_transforms(skull)

    # Sculpt menacing angry V-scowl directly onto the supraorbital brow ridge (like menu_reaper_portrait!)
    for v in skull.data.vertices:
        if v.co.y < -0.055 and 1.755 < v.co.z < 1.815 and abs(v.co.x) < 0.075:
            center_f = max(0.0, 1.0 - abs(v.co.x) / 0.075)
            v.co.z -= 0.017 * (center_f ** 1.3)
            v.co.y -= 0.014 * (center_f ** 1.1)

    auto_box_uv(skull, scale=3.2)
    smooth_mesh(skull)
    skull.data.materials.clear()
    skull.data.materials.append(bone_mat)
    assign_rigid_weight(skull, "Head")
    meshes.append(skull)

    # Deep black eye sockets + razor-crisp glowing emerald eye pinpoints!
    for sx in (-1, 1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.033, location=(sx * 0.043, -0.074, 1.744))
        vsp = bpy.context.active_object
        vsp.data.materials.append(void_black_mat)
        assign_rigid_weight(vsp, "Head")
        meshes.append(vsp)

        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.0125, location=(sx * 0.043, -0.102, 1.744))
        eye = bpy.context.active_object
        eye.data.materials.append(emerald_eye_mat)
        assign_rigid_weight(eye, "Head")
        meshes.append(eye)

    # 2. SHARP ANGULAR PEAKED GOTHIC HOOD (NOT a round bell helmet — sharp iconic pointed silhouette!)
    hood_rings = [
        (1.50, 0.29, 0.26, 0.02, 0.018, 6, 0.36, 0.0, 0.45),
        (1.62, 0.22, 0.22, 0.01, 0.015, 6, 0.44, 0.0, 0.60),
        (1.75, 0.20, 0.23, 0.01, 0.014, 6, 0.48, 0.0, 0.74),
        (1.88, 0.17, 0.24, 0.03, 0.012, 5, 0.28, 0.0, 0.86),
        (2.01, 0.095, 0.19, 0.09, 0.008, 4, 0.0, 0.0, 0.94),
        (2.11, 0.035, 0.095, 0.21, 0.004, 3, 0.0, 0.0, 0.98),
        (2.05, 0.008, 0.014, 0.35, 0.0, 2, 0.0, 0.0, 1.0),
    ]
    hood = build_uv_garment("Reaper_GothicHood", hood_rings, segs=22, mat=cloak_solid_mat, seed=7, subsurf_levels=1, thickness=0.016)
    assign_rigid_weight(hood, "Head")
    meshes.append(hood)

    # 3. HEAVY BUNDLED GOTHIC SCARF-COWL + LAYERED SHREDDED SHOULDER PONCHO/MANTLE (NO NAKED SKELETON TORSO!)
    # Thick layered cloth cowl wrapped tightly under his jaw & across shoulders (exact menu_reaper_portrait look!)
    scarf_rings = [
        (1.60, 0.16, 0.16, 0.01, 0.014, 7, 0.0, 0.0, 0.95),
        (1.52, 0.27, 0.22, 0.01, 0.020, 8, 0.0, 0.0, 0.80),
        (1.42, 0.34, 0.25, 0.02, 0.022, 9, 0.0, 0.0, 0.65),
        (1.32, 0.28, 0.22, 0.02, 0.020, 8, 0.26, 0.02, 0.50),
    ]
    scarf = build_uv_garment("Reaper_DrapedScarf", scarf_rings, segs=22, mat=cloak_solid_mat, seed=11, subsurf_levels=1, thickness=0.016)
    assign_rigid_weight(scarf, "Chest")
    meshes.append(scarf)

    # Broad dramatic shredded shoulder poncho/mantle with REAL alpha-cutout jagged bottom tatters!
    mantle_rings = [
        (1.56, 0.24, 0.20, 0.02, 0.014, 6, 0.32, 0.0, 0.96),
        (1.48, 0.45, 0.29, 0.03, 0.024, 8, 0.42, 0.0, 0.72),
        (1.34, 0.50, 0.33, 0.05, 0.030, 9, 0.52, 0.0, 0.42),
        (1.06, 0.52, 0.35, 0.08, 0.038, 10, 0.62, 0.04, 0.0),  # v=0 -> razor-jagged alpha torn edge!!
    ]
    mantle = build_uv_garment("Reaper_ShreddedMantle", mantle_rings, segs=24, mat=cloak_tattered_mat, seed=19, subsurf_levels=1, thickness=0.0)
    assign_rigid_weight(mantle, "Chest")
    meshes.append(mantle)

    # Dark shadowy draped under-tunic + subtle recessed upper ribs peeking through tattered chest opening!
    tunic_rings = [
        (1.48, 0.21, 0.17, 0.01, 0.010, 6, 0.0, 0.0, 0.95),
        (1.26, 0.19, 0.16, 0.01, 0.012, 7, 0.0, 0.0, 0.75),
        (1.02, 0.18, 0.16, 0.01, 0.012, 7, 0.0, 0.0, 0.55),
    ]
    tunic = build_uv_garment("Reaper_DarkTunic", tunic_rings, segs=18, mat=cloak_shadow_mat, seed=5, subsurf_levels=1, thickness=0.0)
    assign_vertical_gradient_weights(tunic, 1.02, 1.46, "Hips", "Chest")
    meshes.append(tunic)

    # Recessed upper sculpted ribcage peeking darkly inside the torn scarf-mantle opening (just like reaper_concept_sheet!)
    sternum = make_smooth_curve_mesh(
        "Bone_Sternum", [(0, -0.155, 1.36), (0, -0.165, 1.24), (0, -0.155, 1.12)], [0.022, 0.020, 0.015], bone_mat, bevel_res=2, res_u=3
    )
    assign_rigid_weight(sternum, "Chest")
    meshes.append(sternum)

    for r_i in range(4):
        rz = 1.35 - r_i * 0.052
        rw = 0.175 - r_i * 0.010
        for sx in (-1, 1):
            rib = make_smooth_curve_mesh(
                f"Rib_{r_i}_{sx}",
                [(sx * 0.02, -0.162, rz), (sx * rw * 0.72, -0.148, rz - 0.01), (sx * rw, -0.02, rz - 0.018), (sx * rw * 0.6, 0.10, rz)],
                [0.012, 0.013, 0.013, 0.010],
                bone_mat,
                bevel_res=2,
                res_u=3,
            )
            assign_rigid_weight(rib, "Chest" if r_i < 3 else "Spine")
            meshes.append(rib)

    # 4. THICK BUNDLED WAIST SASH + LAYERED JAGGED SHREDDED GOTHIC SKIRT + WIDE SWEEPING BACK CAPE!
    sash_rings = [
        (1.10, 0.24, 0.20, 0.01, 0.016, 8, 0.0, 0.0, 0.88),
        (1.02, 0.25, 0.21, 0.01, 0.018, 9, 0.0, 0.0, 0.72),
        (0.95, 0.24, 0.20, 0.01, 0.016, 8, 0.0, 0.0, 0.60),
    ]
    sash = build_uv_garment("Reaper_WaistSash", sash_rings, segs=20, mat=cloak_solid_mat, seed=17, subsurf_levels=1, thickness=0.014)
    assign_rigid_weight(sash, "Hips")
    meshes.append(sash)

    # Full dramatic alpha-cutout shredded gothic battle-skirt / tattered loincloth (matching reaper_concept_sheet!)
    skirt_rings = [
        (1.02, 0.24, 0.20, 0.01, 0.016, 7, 0.0, 0.0, 0.94),
        (0.80, 0.30, 0.24, 0.02, 0.024, 8, 0.0, 0.0, 0.66),
        (0.52, 0.37, 0.29, 0.04, 0.032, 9, 0.0, 0.02, 0.32),
        (0.18, 0.44, 0.34, 0.06, 0.042, 10, 0.0, 0.05, 0.0),  # v=0 -> sharp jagged alpha shreds + holes!
    ]
    skirt = build_uv_garment("Reaper_ShreddedSkirt", skirt_rings, segs=24, mat=cloak_tattered_mat, seed=31, subsurf_levels=1, thickness=0.0, u_repeat=1.5)
    assign_vertical_gradient_weights(skirt, 0.22, 0.98, "Cloak_Tail", "Hips")
    meshes.append(skirt)

    # HUGE sweeping shredded gothic back cape with battle holes & jagged triangular tails!
    back_cape = build_sweeping_tattered_cape("Reaper_BackCape", cloak_tattered_mat, seed=41)
    assign_vertical_gradient_weights(back_cape, 0.16, 1.42, "Cloak_Back", "Chest")
    meshes.append(back_cape)

    # 5. CRISS-CROSSING HEAVY FORGED IRON CHAINS (snugly draped across shawl & waist!)
    chain_paths = [
        [(-0.30 + (i / 11.0) * 0.60, -0.19 - math.sin((i / 11.0) * math.pi) * 0.03, 1.46 - (i / 11.0) * 0.34) for i in range(12)],
        [(0.28 - (i / 10.0) * 0.56, -0.185 - math.sin((i / 10.0) * math.pi) * 0.035, 1.44 - (i / 10.0) * 0.26) for i in range(11)],
        [(-0.22 + (i / 9.0) * 0.44, -0.20 - math.sin((i / 9.0) * math.pi) * 0.025, 1.01 - math.sin((i / 9.0) * math.pi) * 0.09) for i in range(10)],
    ]
    for p_idx, pts in enumerate(chain_paths):
        for i, (cx, cy, cz) in enumerate(pts):
            bpy.ops.mesh.primitive_torus_add(
                major_radius=0.032, minor_radius=0.0085, major_segments=9, minor_segments=5,
                location=(cx, cy, cz),
                rotation=(math.radians(30 + p_idx * 15), math.radians(55 if i % 2 == 0 else -35), math.radians(18)),
            )
            lnk = bpy.context.active_object
            smooth_mesh(lnk)
            lnk.data.materials.append(iron_mat)
            assign_rigid_weight(lnk, "Hips" if p_idx == 2 else "Chest")
            meshes.append(lnk)

    # 6. DRAPED GOTHIC SLEEVES, WRAPPED LINEN FOREARM BANDAGES & BONY REAPER HANDS!
    for side, sx in [("L", 1), ("R", -1)]:
        # Wide shredded upper sleeve draping past elbow
        uarm = make_smooth_curve_mesh(
            f"Sleeve_{side}",
            [(sx * 0.25, 0.0, 1.46), (sx * 0.33, -0.02, 1.24), (sx * 0.36, -0.05, 1.08)],
            [0.115, 0.105, 0.128],
            cloak_solid_mat,
            bevel_res=3,
            res_u=4,
        )
        assign_rigid_weight(uarm, f"UpperArm_{side}")
        meshes.append(uarm)

        # Tightly wrapped gothic dark cloth bandage forearm (replaces skinny bone twigs!)
        wrap = make_smooth_curve_mesh(
            f"BandageForearm_{side}",
            [(sx * 0.36, -0.05, 1.12), (sx * 0.37, -0.08, 0.98), (sx * 0.38, -0.11, 0.84)],
            [0.064, 0.054, 0.044],
            bandage_mat,
            bevel_res=3,
            res_u=4,
            uv_scale=3.0,
        )
        assign_rigid_weight(wrap, f"Forearm_{side}")
        meshes.append(wrap)

        hand = append_studio_object("Hand  - Realistic")
        hand.scale = (0.98 * (-1 if sx < 0 else 1), 0.80, 0.96)
        hand.rotation_euler = (math.radians(-12), 0, math.radians(14 * sx))
        hand.location = (sx * 0.38, -0.12, 0.82)
        apply_all_transforms(hand)
        auto_box_uv(hand, scale=4.0)
        smooth_mesh(hand)
        hand.data.materials.clear()
        hand.data.materials.append(bone_mat)
        assign_rigid_weight(hand, f"Hand_{side}")
        meshes.append(hand)

    # 7. BANDAGE-WRAPPED SHINS, BONE KNEE-CAPS & DARK WRAPPED GOTHIC FOOTWRAPS (EXACT reaper_concept_sheet!)
    for side, sx in [("L", 1), ("R", -1)]:
        thigh = make_smooth_curve_mesh(
            f"ThighDark_{side}",
            [(sx * 0.13, 0.0, 0.96), (sx * 0.14, -0.02, 0.52)],
            [0.085, 0.068],
            cloak_shadow_mat,
            bevel_res=3,
            res_u=3,
        )
        assign_rigid_weight(thigh, f"Thigh_{side}")
        meshes.append(thigh)

        # Sculpted bone kneecap glinting under the shredded skirt hem
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.052, location=(sx * 0.14, -0.055, 0.53))
        knee = bpy.context.active_object
        knee.scale = (0.88, 0.68, 1.05)
        apply_all_transforms(knee, location=False, rotation=False, scale=True)
        smooth_mesh(knee)
        knee.data.materials.append(bone_mat)
        assign_rigid_weight(knee, f"Shin_{side}")
        meshes.append(knee)

        # Helical bandage-wrapped dark gothic shins!
        shin = make_smooth_curve_mesh(
            f"BandageShin_{side}",
            [(sx * 0.14, -0.02, 0.52), (sx * 0.14, 0.0, 0.30), (sx * 0.14, 0.01, 0.09)],
            [0.072, 0.062, 0.054],
            bandage_mat,
            bevel_res=3,
            res_u=4,
            uv_scale=3.0,
        )
        assign_rigid_weight(shin, f"Shin_{side}")
        meshes.append(shin)

        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx * 0.14, -0.06, 0.065))
        boot = bpy.context.active_object
        boot.scale = (0.115, 0.25, 0.11)
        apply_all_transforms(boot, location=False, rotation=False, scale=True)
        bpy.ops.object.select_all(action="DESELECT")
        boot.select_set(True)
        bpy.context.view_layer.objects.active = boot
        mb = boot.modifiers.new("Bevel", "BEVEL")
        mb.width = 0.024
        mb.segments = 2
        bpy.ops.object.modifier_apply(modifier="Bevel")
        boot.select_set(False)
        auto_box_uv(boot, scale=2.8)
        smooth_mesh(boot)
        boot.data.materials.append(bandage_mat)
        assign_rigid_weight(boot, f"Foot_{side}")
        meshes.append(boot)

    # 8. ICONIC ORNATE WAR-SCYTHE (DARK HAMMERED IRON + HOOKED BACK-AXE SPIKE + BLAZING EMERALD CUTTING EDGE!)
    sx0, sy0, sz0 = -0.38, -0.14, 0.80
    shaft = make_smooth_curve_mesh(
        "Scythe_Shaft",
        [(sx0, sy0 + 0.16, sz0 - 0.72), (sx0, sy0 + 0.06, sz0 - 0.20), (sx0, sy0, sz0 + 0.24), (sx0 - 0.03, sy0 - 0.06, sz0 + 0.78), (sx0 - 0.05, sy0 - 0.10, sz0 + 1.28)],
        [0.022, 0.026, 0.029, 0.031, 0.038],
        iron_mat,
        bevel_res=3,
        res_u=4,
    )
    assign_rigid_weight(shaft, "Scythe_Bone")
    meshes.append(shaft)

    # Pointed forged iron bottom pommel spike
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.044, radius2=0.004, depth=0.28, location=(sx0, sy0 + 0.19, sz0 - 0.85), rotation=(math.radians(172), 0, 0))
    butt = bpy.context.active_object
    butt.data.materials.append(iron_mat)
    assign_rigid_weight(butt, "Scythe_Bone")
    meshes.append(butt)

    # Ornate gothic blade collar + fierce hooked back-axe spike (exact menu_reaper_portrait silhouette!)
    col_pos = (sx0 - 0.05, sy0 - 0.10, sz0 + 1.26)
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.068, depth=0.28, location=col_pos)
    collar = bpy.context.active_object
    collar.data.materials.append(iron_mat)
    assign_rigid_weight(collar, "Scythe_Bone")
    meshes.append(collar)

    # Curved gothic back-axe hook opposing the main crescent blade!
    back_hook = make_smooth_curve_mesh(
        "Scythe_BackHook",
        [
            (col_pos[0], col_pos[1], col_pos[2] + 0.08),
            (col_pos[0] - 0.18, col_pos[1] + 0.04, col_pos[2] + 0.12),
            (col_pos[0] - 0.30, col_pos[1] + 0.06, col_pos[2] - 0.02),
            (col_pos[0] - 0.26, col_pos[1] + 0.05, col_pos[2] - 0.16),
        ],
        [0.048, 0.036, 0.022, 0.004],
        iron_mat,
        bevel_res=2,
        res_u=4,
    )
    assign_rigid_weight(back_hook, "Scythe_Bone")
    meshes.append(back_hook)

    # Dangling scythe collar chain!
    for ci in range(5):
        bpy.ops.mesh.primitive_torus_add(
            major_radius=0.028, minor_radius=0.008, major_segments=9, minor_segments=5,
            location=(col_pos[0] + 0.05, col_pos[1] - 0.02, col_pos[2] - 0.14 - ci * 0.048),
            rotation=(math.radians(85), math.radians(45 if ci % 2 == 0 else -45), 0),
        )
        sc = bpy.context.active_object
        sc.data.materials.append(iron_mat)
        assign_rigid_weight(sc, "Scythe_Bone")
        meshes.append(sc)

    # Massive crescent war-scythe blade: dark gothic iron spine + BLAZING EMERALD-GREEN INNER EDGE!
    bm = bmesh.new()
    blade_steps = 18
    spine_pts, mid_pts, edge_pts = [], [], []
    for i in range(blade_steps):
        t = i / (blade_steps - 1)
        bx = col_pos[0] + t * 1.32
        by = col_pos[1] - math.sin(t * math.pi * 0.85) * 0.38
        bz = col_pos[2] + 0.08 + math.sin(t * math.pi * 0.74) * 0.28 - (t ** 2.35) * 0.68
        chord = 0.28 * (1.0 - t * 0.85) + 0.015
        sp = Vector((bx, by, bz))
        ed = Vector((bx - 0.05 * t, by - 0.02, bz - chord))
        spine_pts.append(sp)
        mid_pts.append(sp.lerp(ed, 0.52))
        edge_pts.append(ed)

    # 6-vertex cross section: top half dark hammered gothic iron, lower bevel BLAZING EMERALD GREEN!
    rings_b = []
    for i in range(blade_steps):
        sp, md, ed = spine_pts[i], mid_pts[i], edge_pts[i]
        thick = 0.026 * (1.0 - (i / blade_steps) * 0.78)
        rings_b.append((
            bm.verts.new(sp),
            bm.verts.new(md + Vector((0, thick, 0))),
            bm.verts.new(ed),
            bm.verts.new(md - Vector((0, thick, 0))),
        ))
    for i in range(blade_steps - 1):
        a, b = rings_b[i], rings_b[i + 1]
        for k in range(4):
            kn = (k + 1) % 4
            f = bm.faces.new([a[k], b[k], b[kn], a[kn]])
            # Faces bordering the inner razor cutting edge (k=1 and k=2) glow blazing emerald green!
            f.material_index = 1 if k in (1, 2) else 0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bme = bpy.data.meshes.new("Scythe_Blade")
    bm.to_mesh(bme)
    bm.free()
    blade = bpy.data.objects.new("Scythe_Blade", bme)
    bpy.context.collection.objects.link(blade)
    auto_box_uv(blade, scale=2.2)
    smooth_mesh(blade)
    blade.data.materials.append(iron_mat)
    blade.data.materials.append(scythe_emerald_mat)
    assign_rigid_weight(blade, "Scythe_Bone")
    meshes.append(blade)

    # 9. HUMANOID + CONTINUOUS CLOAK + SCYTHE ARMATURE
    arm_data = bpy.data.armatures.new("ReaperRig")
    arm_obj = bpy.data.objects.new("ReaperArmature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    add_bone(arm_data, "Root", (0, 0, 0), (0, 0, 0.25))
    add_bone(arm_data, "Hips", (0, 0, 0.96), (0, 0, 1.12), "Root")
    add_bone(arm_data, "Spine", (0, 0, 1.12), (0, 0, 1.32), "Hips", True)
    add_bone(arm_data, "Chest", (0, 0, 1.32), (0, 0, 1.54), "Spine", True)
    add_bone(arm_data, "Neck", (0, 0, 1.54), (0, 0, 1.64), "Chest", True)
    add_bone(arm_data, "Head", (0, 0, 1.64), (0, 0, 1.98), "Neck", True)

    for side, sx in [("L", 1), ("R", -1)]:
        add_bone(arm_data, f"UpperArm_{side}", (sx * 0.25, 0, 1.46), (sx * 0.36, -0.05, 1.12), "Chest")
        add_bone(arm_data, f"Forearm_{side}", (sx * 0.36, -0.05, 1.12), (sx * 0.38, -0.12, 0.82), f"UpperArm_{side}", True)
        add_bone(arm_data, f"Hand_{side}", (sx * 0.38, -0.12, 0.82), (sx * 0.38, -0.18, 0.66), f"Forearm_{side}", True)

        add_bone(arm_data, f"Thigh_{side}", (sx * 0.13, 0, 0.94), (sx * 0.14, -0.02, 0.52), "Hips")
        add_bone(arm_data, f"Shin_{side}", (sx * 0.14, -0.02, 0.52), (sx * 0.14, 0.02, 0.12), f"Thigh_{side}", True)
        add_bone(arm_data, f"Foot_{side}", (sx * 0.14, 0.02, 0.12), (sx * 0.14, -0.16, 0.04), f"Shin_{side}", True)

    add_bone(arm_data, "Scythe_Bone", (-0.38, -0.14, 0.80), (-0.42, -0.22, 1.60), "Hand_R")
    add_bone(arm_data, "Cloak_Tail", (0, 0.16, 0.92), (0, 0.24, 0.22), "Hips", roll=0.0)
    add_bone(arm_data, "Cloak_Back", (0, 0.24, 1.38), (0, 0.34, 0.24), "Chest", roll=0.0)

    bpy.ops.object.mode_set(mode="OBJECT")
    join_rigged_meshes(meshes, "GreenReaper_Skinned", arm_obj)

    # 10. BAKE 5 FLUID SKELETAL ANIMATION CLIPS!
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")

    def anim_idle(k, end):
        for f, b in [(1, 0), (15, 1), (30, 0), (45, -1), (60, 0)]:
            k("Hips", f, (0, 0, 0), (0, 0, b * 0.015))
            k("Chest", f, (b * 2.5, 0, b * 1.5))
            k("Head", f, (-4.0 - b * 2.0, 0, b * 3.5))
            k("UpperArm_L", f, (8 + b * 2, 0, -4))
            k("Forearm_L", f, (-22, 0, 6))
            k("UpperArm_R", f, (-18 + b * 2, 0, 6))
            k("Forearm_R", f, (-32 - b * 2, 0, -10))
            k("Scythe_Bone", f, (10 + b * 2, 16, -20))
    push_action_to_nla(arm_obj, "Idle", anim_idle, 60)

    def anim_run(k, end):
        for f, s in [(1, 0.0), (6, 1.0), (11, 0.0), (16, -1.0), (20, 0.0)]:
            hop = abs(s) * 0.085
            k("Hips", f, (12, 0, s * 9), (0, 0, hop))
            k("Spine", f, (8, 0, -s * 7))
            k("Chest", f, (7, 0, -s * 10))
            k("Head", f, (-18, 0, s * 6))
            k("Thigh_L", f, (-s * 40, 0, 0))
            k("Shin_L", f, (max(0, s * 46) + 10, 0, 0))
            k("Thigh_R", f, (s * 40, 0, 0))
            k("Shin_R", f, (max(0, -s * 46) + 10, 0, 0))
            k("UpperArm_L", f, (s * 36 + 10, 0, -8))
            k("Forearm_L", f, (-34, 0, 8))
            k("UpperArm_R", f, (-s * 18 - 14, 0, 12))
            k("Forearm_R", f, (-28, 0, -12))
            k("Scythe_Bone", f, (22, 20, -24 + s * 6))
    push_action_to_nla(arm_obj, "Run", anim_run, 20)

    def anim_dash(k, end):
        k("Hips", 1, (20, 0, -32), (0, 0, -0.12))
        k("Chest", 1, (14, 0, -32))
        k("UpperArm_R", 1, (-38, 0, 44))
        k("Forearm_R", 1, (-20, 0, 16))
        k("Scythe_Bone", 1, (64, 18, -42))
        k("UpperArm_L", 1, (-24, 0, -22))

        k("Hips", 8, (24, 0, 35), (0, -0.10, 0.06))
        k("Chest", 8, (16, 0, 48))
        k("Head", 8, (-20, 0, -22))
        k("UpperArm_R", 8, (-70, 0, -45))
        k("Forearm_R", 8, (-16, 0, -34))
        k("Scythe_Bone", 8, (82, -22, 58))
        k("UpperArm_L", 8, (40, 0, -26))
        k("Thigh_L", 8, (-38, 0, 0))
        k("Thigh_R", 8, (38, 0, 0))

        k("Hips", 16, (4, 0, 6), (0, 0, 0))
        k("Chest", 16, (3, 0, 8))
        k("Head", 16, (-4, 0, 0))
        k("UpperArm_R", 16, (-18, 0, 6))
        k("Forearm_R", 16, (-32, 0, -10))
        k("Scythe_Bone", 16, (10, 16, -20))
        k("UpperArm_L", 16, (8, 0, -4))
        k("Thigh_L", 16, (0, 0, 0))
        k("Thigh_R", 16, (0, 0, 0))
    push_action_to_nla(arm_obj, "DashSlash", anim_dash, 16)

    def anim_crouch(k, end):
        for f, b in [(1, 0), (20, 1), (40, 0)]:
            k("Hips", f, (22, 0, 0), (0, 0, -0.24 + b * 0.02))
            k("Chest", f, (16 + b * 3, 0, 0))
            k("Head", f, (-28, 0, b * 5))
            k("Thigh_L", f, (-38, 0, 0))
            k("Shin_L", f, (62, 0, 0))
            k("Thigh_R", f, (-34, 0, 0))
            k("Shin_R", f, (58, 0, 0))
            k("UpperArm_R", f, (-14, 0, 14))
            k("Scythe_Bone", f, (28, 22, -30))
    push_action_to_nla(arm_obj, "HideCrouch", anim_crouch, 40)

    def anim_hurt(k, end):
        k("Hips", 1, (0, 0, 0))
        k("Chest", 4, (-20, 0, -12))
        k("Head", 4, (-16, 0, 14))
        k("Chest", 10, (0, 0, 0))
        k("Head", 10, (0, 0, 0))
    push_action_to_nla(arm_obj, "Hurt", anim_hurt, 10)

    bpy.ops.object.mode_set(mode="OBJECT")

    out_path = os.path.join(OUT_MODELS, "green_reaper.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",  # PRESERVES PNG ALPHA CHANNELS FOR RAZOR-JAGGED TATTERED CLOTH!
        export_yup=True,
        export_skins=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
    )
    print(f"EXPORTED v4 GREEN REAPER green_reaper.glb: {os.path.getsize(out_path) // 1024} KB")


# ==============================================================================
# CHARACTER 2: 3 DISTINCT SHADOW WITCHES (v4 — MATCHING witches_concept_sheet_v2!)
# ==============================================================================
def build_shadow_witch(filename="witch_violet.glb", variant="violet", accent_rgb=(0.68, 0.24, 1.0)):
    clear_scene()
    bpy.context.scene.render.fps = 30

    # PURE VELVET PITCH-BLACK SHADOW-INK MATERIALS (ZERO shiny grey plastic look!)
    shadow_ink_mat = make_custom_pbr_mat(
        "WitchShadowInk", None, None, tint=(0.004, 0.004, 0.007, 1.0), rough=1.0, metal=0.0, double_sided=True
    )
    dress_shred_mat = make_custom_pbr_mat(
        "WitchShreddedDress",
        diff_path=os.path.join(GEN_PBR, "witch_dress_shred_rgba.png"),
        tint=(1.0, 1.0, 1.0, 1.0),
        rough=1.0,
        metal=0.0,
        alpha_clip=True,
        double_sided=True,
    )
    # TWO crisp pure-white glowing oval eyes floating in pitch-black shadow void!
    white_eye_mat = make_custom_pbr_mat(
        "WitchWhiteEyes", None, None, tint=(1.0, 1.0, 1.0, 1.0), rough=0.05, emit_rgb=(1.0, 1.0, 1.0), emit_strength=3.2
    )
    # Swirling sculpted glowing arcane hand flame tendrils (balanced emit=2.2 so every flame curl reads crisply!)
    flame_wisp_mat = make_custom_pbr_mat(
        "WitchArcaneFlames", None, None, tint=(*accent_rgb, 1.0), rough=0.18, emit_rgb=accent_rgb, emit_strength=2.2, double_sided=True
    )

    meshes = []

    # 1. REAL BLENDER STUDIO CC0 SLENDER LEVITATING FEMALE BODY (hovering bare shadow ankles!)
    body = append_studio_object("GEO-body_female_realistic")
    body.name = "Witch_Body"
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    dec = body.modifiers.new("Decimate", "DECIMATE")
    dec.ratio = 0.28
    bpy.ops.object.modifier_apply(modifier="Decimate")

    # Slender haunting proportions hovering 28cm above ground so bare shadow feet levitate under tatters!
    body.scale = (0.94, 0.94, 1.12)
    body.location = (0.0, 0.0, 0.28)
    apply_all_transforms(body)
    auto_box_uv(body, scale=2.0)
    smooth_mesh(body)
    body.data.materials.clear()
    body.data.materials.append(shadow_ink_mat)

    vs = [v.co for v in body.data.vertices]
    r_ext = sorted(vs, key=lambda v: v.x)[:16]
    l_ext = sorted(vs, key=lambda v: -v.x)[:16]
    r_hand_v = Vector((sum(v.x for v in r_ext) / 16, sum(v.y for v in r_ext) / 16, sum(v.z for v in r_ext) / 16))
    l_hand_v = Vector((sum(v.x for v in l_ext) / 16, sum(v.y for v in l_ext) / 16, sum(v.z for v in l_ext) / 16))
    head_band = [v for v in vs if 1.92 < v.z < 2.00]
    face_front_y = min(v.y for v in head_band) if head_band else -0.15
    eye_z = 1.962

    def add_w(v_idx, bname, weight):
        if weight <= 0.001:
            return
        vg = body.vertex_groups.get(bname) or body.vertex_groups.new(name=bname)
        vg.add([v_idx], weight, "ADD")

    for v in body.data.vertices:
        x, y, z = v.co.x, v.co.y, v.co.z
        if z > 1.86:
            add_w(v.index, "Head", 1.0)
        elif z > 1.77:
            t = (z - 1.77) / 0.09
            add_w(v.index, "Head", t)
            add_w(v.index, "Neck", 1.0 - t)
        elif abs(x) > 0.14 and 0.94 < z < 1.76:
            side = "L" if x > 0 else "R"
            w_arm = max(0.0, min(1.0, (abs(x) - 0.14) / 0.07))
            w_fore = max(0.0, min(1.0, (1.46 - z) / 0.14))
            add_w(v.index, "Chest", 1.0 - w_arm)
            add_w(v.index, f"UpperArm_{side}", w_arm * (1.0 - w_fore))
            add_w(v.index, f"Forearm_{side}", w_arm * w_fore)
        elif z > 1.48:
            add_w(v.index, "Chest", 1.0)
        elif z > 1.22:
            t = (z - 1.22) / 0.26
            add_w(v.index, "Chest", t)
            add_w(v.index, "Spine", 1.0 - t)
        else:
            add_w(v.index, "Hips", 1.0)
    meshes.append(body)

    # 2. TWO RAZOR-CRISP PURE-WHITE GLOWING OVAL EYES floating in her pitch-black void face!
    for sx in (-1, 1):
        bpy.ops.mesh.primitive_uv_sphere_add(
            segments=12, ring_count=10, radius=0.022, location=(sx * 0.041, face_front_y + 0.008, eye_z)
        )
        eye = bpy.context.active_object
        eye.scale = (1.12, 0.55, 0.92)
        apply_all_transforms(eye, location=False, rotation=False, scale=True)
        eye.data.materials.append(white_eye_mat)
        assign_rigid_weight(eye, "Head")
        meshes.append(eye)

    # 3. LONG SPLAYED RAZOR CLAWS ON BOTH HANDS + SWIRLING SCULPTED ARCANE FLAME WISPS AROUND CASTING HAND!
    for side, hv, sx in [("L", l_hand_v, 1), ("R", r_hand_v, -1)]:
        for f_i in range(4):
            spread = (f_i - 1.5) * 0.022
            p0 = (hv.x - sx * 0.01, hv.y + spread * 0.6, hv.z + 0.01)
            p1 = (hv.x + sx * 0.04, hv.y + spread - 0.025, hv.z - 0.055)
            p2 = (hv.x + sx * 0.065, hv.y + spread * 1.3 - 0.06, hv.z - 0.13)
            claw = make_smooth_curve_mesh(
                f"Claw_{side}_{f_i}", [p0, p1, p2], [0.008, 0.005, 0.0014], shadow_ink_mat, bevel_res=2, res_u=3
            )
            assign_rigid_weight(claw, f"Forearm_{side}")
            meshes.append(claw)

    # Sculpted licking arcane flame tongues spiraling around her raised casting hand (L hand = viewer's right, matching concept sheet!)
    cast_anchor = Vector((l_hand_v.x + 0.05, l_hand_v.y - 0.03, l_hand_v.z - 0.04))
    for w_i in range(6):
        ang0 = (w_i / 6.0) * math.tau
        pts = []
        wds = []
        tws = []
        for s in range(6):
            t = s / 5.0
            a = ang0 + t * 2.2
            rad = 0.055 * (1.0 - t * 0.35) + math.sin(t * math.pi) * 0.03
            px = cast_anchor.x + math.cos(a) * rad + t * 0.06
            py = cast_anchor.y + math.sin(a) * rad - 0.02
            pz = cast_anchor.z - 0.08 + t * 0.34
            pts.append((px, py, pz))
            wds.append(0.026 * (1.0 - t * 0.85) * math.sin(max(0.15, t) * math.pi * 0.85))
            tws.append(a + t * 1.4)
        fl = build_ribbon_blade_strand(f"HandFlame_{w_i}", pts, wds, tws, flame_wisp_mat)
        assign_rigid_weight(fl, "SpellOrb_Bone")
        meshes.append(fl)

    # 4. SLENDER FORM-FITTING SHREDDED ALPHA-CUTOUT SHADOW GOWN + VARIANT TRAILING SMOKE RIBBONS!
    dress_rings = [
        (1.66, 0.145, 0.118, -0.015, 0.006, 6, 0.0, 0.0, 0.96),
        (1.48, 0.148, 0.120, -0.015, 0.010, 7, 0.0, 0.0, 0.80),
        (1.30, 0.122, 0.105, -0.01, 0.010, 7, 0.0, 0.0, 0.65),
        (1.04, 0.205, 0.185, 0.01, 0.020, 8, 0.0, 0.0, 0.44),
        (0.70, 0.310, 0.270, 0.03, 0.032, 9, 0.0, 0.03, 0.22),
        (0.32, 0.420, 0.350, 0.05, 0.044, 10, 0.0, 0.08, 0.0),   # v=0 -> razor-shredded alpha hem exposing hovering feet!
    ]
    dress = build_uv_garment("Witch_ShreddedGown", dress_rings, segs=22, mat=dress_shred_mat, seed=55, subsurf_levels=1, thickness=0.0, u_repeat=1.5)
    assign_vertical_gradient_weights(dress, 0.32, 1.32, "Skirt_Back", "Chest")
    meshes.append(dress)

    # Variant-specific dramatic trailing cloth/smoke ribbons matching witches_concept_sheet_v2!
    rng_v = random.Random({"violet": 101, "yellow": 202, "cyan": 303}[variant])
    if variant == "violet":
        # Twin sinuous S-curved wispy smoke-cloth sashes curling gracefully beside her shredded skirt!
        for sx in (-1, 1):
            for k in range(2):
                pts = [
                    (sx * (0.14 + k * 0.03), 0.04, 1.04),
                    (sx * (0.28 + k * 0.06), 0.10, 0.78),
                    (sx * (0.46 + k * 0.08), 0.16 + k * 0.04, 0.50),
                    (sx * (0.38 + k * 0.07), 0.22, 0.28),
                    (sx * (0.56 + k * 0.06), 0.24, 0.14),
                ]
                sash = build_ribbon_blade_strand(f"VioletSash_{sx}_{k}", pts, [0.038, 0.052, 0.044, 0.026, 0.004], [0.2, 0.9, 1.6, 2.3, 3.0], shadow_ink_mat)
                assign_rigid_weight(sash, "Skirt_Back")
                meshes.append(sash)
    elif variant == "yellow":
        # Spiraling curling tendril tatters whipping dramatically around her skirt hem!
        for i in range(6):
            ang = (i / 6.0) * math.tau
            pts = [
                (math.cos(ang) * 0.22, math.sin(ang) * 0.20, 0.88),
                (math.cos(ang + 0.25) * 0.42, math.sin(ang + 0.25) * 0.34 + 0.06, 0.56),
                (math.cos(ang + 0.65) * 0.64, math.sin(ang + 0.65) * 0.44 + 0.12, 0.30),
                (math.cos(ang + 1.15) * 0.56, math.sin(ang + 1.15) * 0.40 + 0.14, 0.44),
            ]
            tr = build_ribbon_blade_strand(f"YellowTendril_{i}", pts, [0.07, 0.08, 0.05, 0.008], [0.1, 0.8, 1.5, 2.2], shadow_ink_mat)
            assign_rigid_weight(tr, "Skirt_Back")
            meshes.append(tr)
    else:
        # Cyan Banshee: ragged tattered spectral shadow cape-wings draping from her shoulders!
        cape_rings = [
            (1.68, 0.18, 0.12, 0.02, 0.012, 6, 0.35, 0.0, 0.96),
            (1.38, 0.38, 0.20, 0.06, 0.024, 8, 0.55, 0.0, 0.62),
            (0.92, 0.64, 0.26, 0.12, 0.036, 9, 0.72, 0.04, 0.28),
            (0.46, 0.82, 0.30, 0.18, 0.048, 10, 0.82, 0.08, 0.0),
        ]
        cape = build_uv_garment("CyanSpectralCape", cape_rings, segs=20, mat=dress_shred_mat, seed=91, subsurf_levels=1, thickness=0.0)
        assign_vertical_gradient_weights(cape, 0.46, 1.56, "Skirt_Back", "Chest")
        meshes.append(cape)

    # 5. VOLUMETRIC LAYERED FLAME-RIBBON HAIR CROWN (ZERO BALD HEAD, ZERO STIFF SPIDER TUBES!)
    # Sculpted jagged dark hair cowl closely enveloping scalp & hairline so ZERO bald egg head ever shows!
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.116, location=(0, -0.015, 2.025))
    hcap = bpy.context.active_object
    hcap.scale = (1.02, 1.08, 0.98)
    apply_all_transforms(hcap, location=False, rotation=False, scale=True)
    smooth_mesh(hcap)
    hcap.data.materials.append(shadow_ink_mat)
    assign_rigid_weight(hcap, "Head")
    meshes.append(hcap)

    # 46 Wide-Base Razor-Tapered Curving Flame-Blade Hair Strands customized per variant (EXACT witches_concept_sheet_v2!)
    strand_count = 46
    for i in range(strand_count):
        # Full lush 360° halo framing temples, crown, sides, and nape (strictly keeping eyes clear!)
        ang = (i / strand_count) * math.tau + rng_v.uniform(-0.06, 0.06)
        sx = math.sin(ang)
        sy_raw = -math.cos(ang)  # -1 = front face, +1 = back
        # Keep strands framing temples & top crown, sweeping cleanly away from front eyes!
        if sy_raw < -0.55:
            elev_base = rng_v.uniform(0.65, 1.0)
            sy_dir = 0.05
        else:
            elev_base = rng_v.uniform(-0.25, 0.95)
            sy_dir = max(0.02, sy_raw * 0.72 + 0.28)

        p0 = Vector((sx * 0.09, sy_raw * 0.055 + 0.01, 2.00 + elev_base * 0.08))
        pts = [p0]
        wds = [rng_v.uniform(0.055, 0.078)]
        tws = [rng_v.uniform(-0.6, 0.6)]

        if variant == "violet":
            # Wild radial 360° star-burst spiky flame hair!
            reach = rng_v.uniform(0.28, 0.52)
            dir_v = Vector((sx * 1.05, sy_dir * 0.55, (elev_base - 0.10) * 0.95)).normalized()
            curl_dir = Vector((rng_v.uniform(-0.4, 0.4), 0.25, rng_v.uniform(-0.35, 0.45)))
            for s in range(1, 5):
                t = s / 4.0
                p = p0 + dir_v * (reach * t) + curl_dir * (reach * 0.35 * (t * t))
                pts.append(p)
                wds.append(wds[0] * ((1.0 - t) ** 1.15) + 0.002)
                tws.append(tws[0] + t * 1.1)
        elif variant == "yellow":
            # Dramatic long wind-swept gale hair streaming wildly sideways (+X) & billowing!
            reach = rng_v.uniform(0.45, 0.85)
            gale = Vector((1.0, 0.22, rng_v.uniform(0.15, 0.55))).normalized()
            local_out = Vector((sx * 0.45, sy_dir * 0.45, elev_base * 0.55))
            for s in range(1, 5):
                t = s / 4.0
                wave = math.sin(t * math.pi * 1.8 + i) * 0.08 * t
                p = p0 + (local_out * (1.0 - t * 0.6) + gale * (t * 1.2)) * (reach * t) + Vector((0, 0, wave))
                pts.append(p)
                wds.append(wds[0] * 1.15 * ((1.0 - t) ** 1.1) + 0.002)
                tws.append(tws[0] + t * 1.4)
        else:
            # Cyan Banshee: tall rising upward-leaping spectral flame hair crown!
            reach = rng_v.uniform(0.38, 0.68)
            for s in range(1, 5):
                t = s / 4.0
                flare = math.sin(t * math.pi * 1.4 + i * 0.7) * 0.12 * t
                p = p0 + Vector((
                    sx * (0.14 + 0.24 * math.sin(t * math.pi)) + flare,
                    sy_dir * 0.18 * t,
                    reach * (t ** 0.92),
                ))
                pts.append(p)
                wds.append(wds[0] * 1.05 * ((1.0 - t) ** 1.15) + 0.002)
                tws.append(tws[0] + t * 1.3)

        strand = build_ribbon_blade_strand(f"HairFlame_{i}", pts, wds, tws, shadow_ink_mat)
        if elev_base > 0.45:
            hbone = "Hair_Top_L" if sx >= 0 else "Hair_Top_R"
        elif sy_raw > 0.25:
            hbone = "Hair_Back_L" if sx >= 0 else "Hair_Back_R"
        else:
            hbone = "Hair_Side_L" if sx >= 0 else "Hair_Side_R"
        assign_rigid_weight(strand, hbone)
        meshes.append(strand)

    # 6. EXACT ANATOMICAL ARMATURE + SPELLORB_BONE ON RAISED LEFT CASTING HAND!
    arm_data = bpy.data.armatures.new("WitchRig")
    arm_obj = bpy.data.objects.new("WitchArmature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    add_bone(arm_data, "Root", (0, 0, 0), (0, 0, 0.24))
    add_bone(arm_data, "Hips", (0, 0, 1.12), (0, 0, 1.30), "Root")
    add_bone(arm_data, "Spine", (0, 0, 1.30), (0, 0, 1.50), "Hips", True)
    add_bone(arm_data, "Chest", (0, 0, 1.50), (0, 0, 1.76), "Spine", True)
    add_bone(arm_data, "Neck", (0, 0, 1.76), (0, 0, 1.86), "Chest", True)
    add_bone(arm_data, "Head", (0, 0, 1.86), (0, 0, 2.14), "Neck", True)

    add_bone(arm_data, "UpperArm_L", (0.165, -0.01, 1.70), (0.285, -0.03, 1.40), "Chest", roll=0.0)
    add_bone(arm_data, "Forearm_L", (0.285, -0.03, 1.40), (l_hand_v.x, l_hand_v.y, l_hand_v.z), "UpperArm_L", True, roll=0.0)
    add_bone(arm_data, "SpellOrb_Bone", cast_anchor, cast_anchor + Vector((0, 0, 0.14)), "Forearm_L", roll=0.0)

    add_bone(arm_data, "UpperArm_R", (-0.165, -0.01, 1.70), (-0.285, -0.03, 1.40), "Chest", roll=0.0)
    add_bone(arm_data, "Forearm_R", (-0.285, -0.03, 1.40), (r_hand_v.x, r_hand_v.y, r_hand_v.z), "UpperArm_R", True, roll=0.0)

    for hb, hx, hy, hz in [
        ("Hair_Top_L", 0.07, 0.02, 2.08), ("Hair_Top_R", -0.07, 0.02, 2.08),
        ("Hair_Side_L", 0.13, 0.02, 1.98), ("Hair_Side_R", -0.13, 0.02, 1.98),
        ("Hair_Back_L", 0.07, 0.10, 1.98), ("Hair_Back_R", -0.07, 0.10, 1.98),
    ]:
        add_bone(arm_data, hb, (hx, hy, hz), (hx * 1.9, hy + 0.16, hz - 0.02), "Head", roll=0.0)

    add_bone(arm_data, "Skirt_Back", (0, 0.16, 0.96), (0, 0.26, 0.30), "Hips", roll=0.0)

    bpy.ops.object.mode_set(mode="OBJECT")
    join_rigged_meshes(meshes, "ShadowWitch_Skinned", arm_obj)

    # 7. BAKE 4 ICONIC WITCH ANIMATIONS (EXACT witches_concept_sheet_v2 silhouette: casting hand raised UP-OUTWARD!)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")

    def anim_hover(k, end):
        for f, s in [(1, 0), (18, 1), (36, 0), (54, -1), (72, 0)]:
            k("Hips", f, (3 + s * 2.5, 0, s * 2), (0, 0, s * 0.09))
            k("Chest", f, (-2 - s * 2, 0, -s * 2))
            k("Head", f, (2, s * 4, -s * 3))
            # Left arm raised gracefully UPWARD-OUTWARD displaying glowing swirling arcane flame claws (EXACT concept pose!)
            k("UpperArm_L", f, (-18 + s * 4, 0, -34))
            k("Forearm_L", f, (-56 + s * 5, 0, -36))
            # Right arm draped gracefully outward-downward with razor claws splayed!
            k("UpperArm_R", f, (-8 + s * 3, 0, 14))
            k("Forearm_R", f, (-14, 0, 8))
    push_action_to_nla(arm_obj, "HoverIdle", anim_hover, 72)

    def anim_chase(k, end):
        for f, s in [(1, 0), (14, 1), (28, 0)]:
            k("Hips", f, (12, 0, s * 4), (0, 0, 0.06 + s * 0.06))
            k("Chest", f, (6, 0, -s * 3))
            k("Head", f, (-14, 0, 0))
            k("UpperArm_L", f, (-28, 0, -32))
            k("Forearm_L", f, (-52, 0, -30))
            k("UpperArm_R", f, (-20, 0, 16))
    push_action_to_nla(arm_obj, "ChaseFloat", anim_chase, 28)

    def anim_cast(k, end):
        k("Chest", 1, (-8, 0, 12))
        k("UpperArm_L", 1, (-22, 0, -44))
        k("Forearm_L", 1, (-66, 0, -38))
        k("Chest", 9, (12, 0, -14))
        k("UpperArm_L", 9, (-68, 0, -14))
        k("Forearm_L", 9, (-18, 0, -8))
        k("Chest", 20, (-2, 0, 0))
        k("UpperArm_L", 20, (-18, 0, -34))
        k("Forearm_L", 20, (-56, 0, -36))
    push_action_to_nla(arm_obj, "CastBolt", anim_cast, 20)

    def anim_claw(k, end):
        k("Chest", 1, (-8, 0, -18))
        k("UpperArm_L", 1, (-34, 0, -28))
        k("UpperArm_R", 1, (-34, 0, 28))
        k("Chest", 7, (16, 0, 20))
        k("UpperArm_L", 7, (-58, 0, 8))
        k("UpperArm_R", 7, (-58, 0, -8))
        k("Chest", 15, (0, 0, 0))
        k("UpperArm_L", 15, (-18, 0, -34))
        k("UpperArm_R", 15, (-8, 0, 14))
    push_action_to_nla(arm_obj, "ClawSlash", anim_claw, 15)

    # Verify exact posed casting hand coordinate!
    arm_obj.animation_data.action = bpy.data.actions["HoverIdle"]
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    orb_w = arm_obj.matrix_world @ arm_obj.pose.bones["SpellOrb_Bone"].head
    print(f"WITCH [{variant}] VERIFIED CAST HAND POS: {tuple(round(c,3) for c in orb_w)}")
    arm_obj.animation_data.action = None

    bpy.ops.object.mode_set(mode="OBJECT")

    out_path = os.path.join(OUT_MODELS, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_yup=True,
        export_skins=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
    )
    print(f"EXPORTED v4 WITCH {filename}: {os.path.getsize(out_path) // 1024} KB")


# ==============================================================================
# CHARACTER 3: REAL 3D SWIRLING SMOKE SOUL (`prop_smoke_soul.glb` — MATCHING smoke_soul_sprite!)
# ==============================================================================
def build_smoke_soul():
    clear_scene()

    soul_body_mat = make_custom_pbr_mat(
        "SoulSmokeBody", None, None, tint=(0.76, 1.0, 0.90, 1.0), rough=0.25, emit_rgb=(0.24, 1.0, 0.66), emit_strength=1.8, double_sided=True
    )
    soul_wisp_mat = make_custom_pbr_mat(
        "SoulSmokeWisps", None, None, tint=(0.45, 1.0, 0.78, 1.0), rough=0.30, emit_rgb=(0.16, 1.0, 0.58), emit_strength=2.2, double_sided=True
    )
    soul_void_mat = make_custom_pbr_mat(
        "SoulHollowVoid", None, None, tint=(0.002, 0.005, 0.004, 1.0), rough=1.0
    )

    body_parts = []
    wisp_parts = []
    void_parts = []

    # 1. SINUOUS S-CURVED SCULPTED GHOST BODY & TAPERING FLAME TAIL (NO ICE-CREAM CONE!)
    # Sculpted organic variable-radius S-curve from head crown down to curled wispy tip!
    s_pts = [
        (0.0, 0.0, 0.42),    # flowing head hood crest
        (0.0, 0.0, 0.30),    # head center
        (0.0, 0.01, 0.14),   # slender neck/throat
        (-0.04, 0.02, -0.04),  # chest/torso drift
        (0.06, 0.0, -0.26),    # graceful S-curve right
        (-0.08, -0.02, -0.48), # graceful S-curve left
        (0.03, 0.01, -0.68),   # curling fine smoke tail tip!
    ]
    s_rads = [0.16, 0.24, 0.17, 0.21, 0.15, 0.075, 0.008]
    core_body = make_smooth_curve_mesh("SoulCoreBody", s_pts, s_rads, soul_body_mat, bevel_res=4, res_u=6)
    # Gently sculpt facial brow overhang & soft organic billow ripple into core body
    for v in core_body.data.vertices:
        ang = math.atan2(v.co.y, v.co.x)
        v.co.x += math.sin(v.co.z * 9.0 + ang * 2.0) * 0.018
        v.co.y += math.cos(v.co.z * 8.0 - ang * 3.0) * 0.014
        # Slightly flatten front face area for dramatic hollow sockets
        if 0.16 < v.co.z < 0.38 and v.co.y < -0.14:
            v.co.y = v.co.y * 0.90
    core_body.data.update()
    smooth_mesh(core_body)
    body_parts.append(core_body)

    # 2. HAUNTING HOLLOW BLACK EYE SOCKETS & OPEN WAILING MOUTH (recessed dark teardrop voids like smoke_soul_sprite!)
    for sx in (-1, 1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=10, radius=0.048, location=(sx * 0.072, -0.205, 0.305))
        es = bpy.context.active_object
        es.scale = (0.78, 0.45, 1.25)
        es.rotation_euler = (0, math.radians(-10 * sx), math.radians(12 * sx))
        apply_all_transforms(es, location=False, rotation=True, scale=True)
        smooth_mesh(es)
        es.data.materials.append(soul_void_mat)
        void_parts.append(es)

    # Open mournful wailing oval mouth!
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=10, radius=0.044, location=(0.0, -0.202, 0.195))
    mouth = bpy.context.active_object
    mouth.scale = (0.68, 0.42, 1.38)
    apply_all_transforms(mouth, location=False, rotation=False, scale=True)
    smooth_mesh(mouth)
    mouth.data.materials.append(soul_void_mat)
    void_parts.append(mouth)

    # 3. 9 SWIRLING 3D HELICAL SMOKE-RIBBON TENDRILS (FRAMING COWL, FLARING SHOULDERS & CURLING S-TAIL!)
    # Top swirling cowl crest wisps (matching smoke_soul_sprite's curled flame-crest!)
    for i in range(4):
        ang0 = -0.7 + i * 1.55
        pts, wds, tws = [], [], []
        for s in range(7):
            t = s / 6.0
            a = ang0 + t * 2.4
            rad = 0.22 + math.sin(t * math.pi) * 0.16 + t * 0.08
            px = math.cos(a) * rad + math.sin(t * 5.0 + i) * 0.05
            py = math.sin(a) * rad * 0.72 + 0.04
            pz = 0.24 + t * 0.34 - (t ** 2) * 0.08
            pts.append((px, py, pz))
            wds.append(0.085 * math.sin(max(0.12, t) * math.pi * 0.90) * (1.0 - t * 0.55) + 0.005)
            tws.append(a + t * 1.8)
        wisp_parts.append(build_ribbon_blade_strand(f"SoulCrestWisp_{i}", pts, wds, tws, soul_wisp_mat))

    # 5 long swirling helical smoke ribbons spiraling from shoulders down into twisting S-tail flames!
    for i in range(5):
        ang0 = (i / 5.0) * math.tau + 0.4
        pts, wds, tws = [], [], []
        for s in range(9):
            t = s / 8.0
            a = ang0 + t * 3.8
            rad = (0.28 * (1.0 - t * 0.68)) + math.sin(t * math.pi) * 0.14
            sway_x = math.sin(t * math.pi * 2.0) * 0.09
            px = math.cos(a) * rad + sway_x
            py = math.sin(a) * rad * 0.85
            pz = 0.26 - t * 0.98
            pts.append((px, py, pz))
            wds.append(0.105 * (1.0 - t * 0.78) * (0.45 + 0.55 * math.sin(t * math.pi)) + 0.004)
            tws.append(a * 0.7 + t * 2.4)
        wisp_parts.append(build_ribbon_blade_strand(f"SoulSpiralWisp_{i}", pts, wds, tws, soul_wisp_mat))

    # Keep 3 clean named meshes (`SoulBody`, `SoulWisps`, `SoulFaceVoid`) so Three.js applies the animated smoke shader cleanly!
    def join_group(objs, gname):
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        res = bpy.context.active_object
        res.name = gname
        return res

    join_group(body_parts, "SoulBody")
    join_group(wisp_parts, "SoulWisps")
    join_group(void_parts, "SoulFaceVoid")

    out_path = os.path.join(OUT_MODELS, "prop_smoke_soul.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_yup=True,
    )
    print(f"EXPORTED v4 REAL-3D SWIRLING SMOKE SOUL prop_smoke_soul.glb: {os.path.getsize(out_path) // 1024} KB")


if __name__ == "__main__":
    build_green_reaper()
    build_shadow_witch("witch_violet.glb", variant="violet", accent_rgb=(0.68, 0.24, 1.0))
    build_shadow_witch("witch_yellow.glb", variant="yellow", accent_rgb=(0.92, 1.0, 0.16))
    build_shadow_witch("witch_cyan.glb", variant="cyan", accent_rgb=(0.14, 0.94, 1.0))
    build_smoke_soul()
    print("ALL v4 AAA CHARACTERS & 3D SMOKE SOUL EXPORTED!")
