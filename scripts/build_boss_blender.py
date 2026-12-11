"""
Green Reaper — Headless Blender 4.5 LTS Real Rigged 3D Boss Builder: THE FACELESS WARDEN (`boss_warden.glb`)
Faithfully matches warden_concept_sheet_1796408976546.jpg & ref-6-faceless-cloak.png / ref-8-staff-wizard.png:
- Towering 2.95m hovering gothic overlord
- Sharp angular peaked hood framing a PURE PITCH-BLACK FACELESS VOID (zero eyes, zero face!)
- Sculpted layered angular gothic shoulder pauldrons & pleated dark-slate cloak capelet
- Wide draped shredded wizard sleeves + Blender Studio CC0 clawed hands
- Full-length pleated gothic robe with alpha-cutout tattered hem dissolving into dark shadow smoke
- Twisting gnarled dark-wood wizard staff cradling a blazing faceted crimson-violet arcane crystal
  bound to StaffCrystal_Bone so the 3D Wavy-Ray Beam originates directly from the crystal core!
- 5 NLA clips: HoverIdle, FloatChase, ChargeBeam, SummonClones, StaggerHurt.
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector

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


def make_mat(
    name: str,
    diff_path=None,
    nor_path=None,
    tint=(1.0, 1.0, 1.0, 1.0),
    uv_scale=(1.0, 1.0),
    rough=0.88,
    metal=0.05,
    normal_strength=1.3,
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


def make_smooth_curve_mesh(name, pts, radii, mat, bevel_res=3, res_u=5, uv_scale=2.0):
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
    bm = bmesh.new()
    uv_lay = bm.loops.layers.uv.new("UVMap")
    ring_verts, ring_uvs = [], []
    is_closed = rings[0][6] <= 0

    for r_idx, ring in enumerate(rings):
        z, rx, ry, y_off, f_amp, f_freq, open_front, jag_amp, v_uv = ring
        row, row_u = [], []
        col_count = segs + 1 if is_closed else segs
        for s in range(col_count):
            u_norm = s / max(1, col_count - 1)
            ang = open_front + u_norm * (math.tau - 2.0 * open_front) if open_front > 0 else u_norm * math.tau
            fold = (
                math.sin(ang * f_freq + seed + r_idx * 0.22) * f_amp
                + math.cos(ang * (f_freq * 1.5 + 1.0) - seed * 0.6) * (f_amp * 0.45)
            )
            x = math.sin(ang) * max(0.015, rx + fold)
            y = -math.cos(ang) * max(0.015, ry + fold * 0.85) + y_off
            dz = (math.sin(ang * 8.0 + seed) * 0.55 + math.cos(ang * 15.0 - seed) * 0.45) * jag_amp if jag_amp > 0 else 0.0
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


def add_bone(arm_data, name, head, tail, parent_name=None, connected=False, roll=0.0):
    b = arm_data.edit_bones.new(name)
    b.head = Vector(head)
    b.tail = Vector(tail)
    b.roll = roll
    if parent_name:
        b.parent = arm_data.edit_bones[parent_name]
        b.use_connect = connected
    return b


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


def build_faceless_warden():
    clear_scene()
    bpy.context.scene.render.fps = 30

    # 1. Monumental Dark Gothic Robe, Armored Pauldron Trim, Abyssal Hood Void, Gnarled Staff & Crimson-Violet Crystal!
    robe_tattered_mat = make_mat(
        "WardenRobeTattered",
        diff_path=os.path.join(GEN_PBR, "tattered_cloak_rgba.png"),
        nor_path=os.path.join(GEN_PBR, "tattered_cloak_nor.png"),
        tint=(0.74, 0.72, 0.84, 1.0),  # obsidian slate with dark gothic shadow tone!
        rough=0.92,
        metal=0.06,
        normal_strength=1.55,
        alpha_clip=True,
        double_sided=True,
    )
    robe_solid_mat = make_mat(
        "WardenRobeSolid",
        diff_path=os.path.join(GEN_PBR, "tattered_cloak_rgba.png"),
        nor_path=os.path.join(GEN_PBR, "tattered_cloak_nor.png"),
        tint=(0.78, 0.76, 0.88, 1.0),
        rough=0.90,
        metal=0.08,
        normal_strength=1.45,
        alpha_clip=False,
        double_sided=True,
    )
    pauldron_mat = make_mat(
        "WardenGothicPauldron",
        diff_path=os.path.join(GEN_PBR, "gothic_iron_diff.png"),
        nor_path=os.path.join(GEN_PBR, "gothic_iron_nor.png"),
        tint=(0.56, 0.54, 0.68, 1.0),
        uv_scale=(1.8, 1.8),
        rough=0.46,
        metal=0.65,
        normal_strength=1.4,
    )
    # Pure pitch-black abyssal void inside the hood (ZERO face, ZERO eyes!)
    void_mat = make_mat("WardenFacelessVoid", None, None, tint=(0.001, 0.001, 0.002, 1.0), rough=1.0, metal=0.0)
    pale_hand_mat = make_mat(
        "WardenPaleHand",
        diff_path=os.path.join(GEN_PBR, "skull_detail_diff.png"),
        nor_path=os.path.join(GEN_PBR, "skull_detail_nor.png"),
        tint=(0.48, 0.46, 0.56, 1.0),
        rough=0.68,
        metal=0.04,
    )
    bark_folder = os.path.join(CC0_DIR, "textures", "bark_willow_02")
    bark_diff = next((os.path.join(bark_folder, f) for f in os.listdir(bark_folder) if f.startswith("Diffuse.")), None)
    bark_nor = next((os.path.join(bark_folder, f) for f in os.listdir(bark_folder) if f.startswith("nor_gl.")), None)
    staff_wood_mat = make_mat(
        "WardenGnarledStaff",
        diff_path=bark_diff,
        nor_path=bark_nor,
        tint=(0.24, 0.20, 0.26, 1.0),
        uv_scale=(2.2, 2.2),
        rough=0.86,
        metal=0.06,
        normal_strength=1.5,
    )
    # Blazing Faceted Crimson-Violet Crystal Core (exact warden_concept_sheet!)
    crystal_mat = make_mat(
        "WardenArcaneCrystal",
        None,
        None,
        tint=(1.0, 0.22, 0.68, 1.0),
        rough=0.08,
        metal=0.10,
        emit_rgb=(1.0, 0.16, 0.58),
        emit_strength=4.5,
    )

    meshes = []

    # 1. TOWERING SHARP PEAKED HOOD & PITCH-BLACK FACELESS VOID (~2.95m tall!)
    hood_rings = [
        (2.14, 0.38, 0.34, 0.02, 0.020, 6, 0.38, 0.0, 0.42),
        (2.30, 0.31, 0.32, 0.01, 0.018, 6, 0.46, 0.0, 0.58),
        (2.48, 0.28, 0.33, 0.01, 0.016, 6, 0.50, 0.0, 0.72),
        (2.66, 0.22, 0.32, 0.04, 0.012, 5, 0.28, 0.0, 0.85),
        (2.84, 0.12, 0.24, 0.12, 0.008, 4, 0.0, 0.0, 0.94),
        (2.96, 0.04, 0.12, 0.28, 0.004, 3, 0.0, 0.0, 0.98),
        (2.88, 0.01, 0.015, 0.44, 0.0, 2, 0.0, 0.0, 1.0),
    ]
    hood = build_uv_garment("Warden_Hood", hood_rings, segs=22, mat=robe_solid_mat, seed=11, subsurf_levels=1, thickness=0.024)
    assign_rigid_weight(hood, "Head")
    meshes.append(hood)

    # Pure abyssal pitch-black faceless shadow volume tucked deep inside the hood opening!
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.22, location=(0, -0.02, 2.44))
    void_head = bpy.context.active_object
    void_head.scale = (0.86, 0.92, 1.18)
    apply_all_transforms(void_head, location=False, rotation=False, scale=True)
    smooth_mesh(void_head)
    void_head.data.materials.append(void_mat)
    assign_rigid_weight(void_head, "Head")
    meshes.append(void_head)

    # 2. SCULPTED LAYERED ANGULAR GOTHIC SHOULDER PAULDRONS & MANTLE CAPELET (EXACT warden_concept_sheet!)
    for sx in (-1, 1):
        # Broad flared gothic armored-cloth shoulder wing pauldron!
        bm = bmesh.new()
        p_pts = [
            (sx * 0.22, -0.22, 2.24), (sx * 0.68, -0.18, 2.28), (sx * 0.78, 0.04, 2.22),
            (sx * 0.64, 0.24, 2.24), (sx * 0.22, 0.24, 2.22),
        ]
        b_pts = [
            (sx * 0.24, -0.26, 1.98), (sx * 0.62, -0.22, 1.96), (sx * 0.72, 0.04, 1.94),
            (sx * 0.58, 0.28, 1.96), (sx * 0.24, 0.28, 1.98),
        ]
        vt = [bm.verts.new(p) for p in p_pts]
        vb = [bm.verts.new(p) for p in b_pts]
        bm.faces.new(vt if sx > 0 else list(reversed(vt)))
        bm.faces.new(list(reversed(vb)) if sx > 0 else vb)
        for i in range(len(p_pts)):
            j = (i + 1) % len(p_pts)
            bm.faces.new([vt[i], vt[j], vb[j], vb[i]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        pme = bpy.data.meshes.new(f"Warden_Pauldron_{sx}")
        bm.to_mesh(pme)
        bm.free()
        p_obj = bpy.data.objects.new(f"Warden_Pauldron_{sx}", pme)
        bpy.context.collection.objects.link(p_obj)
        bpy.ops.object.select_all(action="DESELECT")
        p_obj.select_set(True)
        bpy.context.view_layer.objects.active = p_obj
        bev = p_obj.modifiers.new("Bevel", "BEVEL")
        bev.width = 0.032
        bev.segments = 2
        bpy.ops.object.modifier_apply(modifier="Bevel")
        p_obj.select_set(False)
        auto_box_uv(p_obj, scale=1.8)
        smooth_mesh(p_obj)
        p_obj.data.materials.append(pauldron_mat)
        assign_rigid_weight(p_obj, "Chest")
        meshes.append(p_obj)

    # Tiered heavy gothic capelet draping from shoulders across chest & back
    capelet_rings = [
        (2.22, 0.34, 0.28, 0.02, 0.015, 6, 0.0, 0.0, 0.96),
        (2.04, 0.62, 0.38, 0.03, 0.026, 8, 0.0, 0.0, 0.68),
        (1.74, 0.68, 0.44, 0.06, 0.036, 9, 0.0, 0.02, 0.34),
        (1.36, 0.72, 0.48, 0.10, 0.044, 10, 0.0, 0.07, 0.0),  # razor-jagged alpha hem!
    ]
    capelet = build_uv_garment("Warden_Capelet", capelet_rings, segs=24, mat=robe_tattered_mat, seed=29, subsurf_levels=1, thickness=0.0, u_repeat=1.5)
    assign_rigid_weight(capelet, "Chest")
    meshes.append(capelet)

    # 3. MONUMENTAL PLEATED FULL-LENGTH GOTHIC ROBE + WAIST SASH + SHREDDED FLOATING HEM!
    sash_rings = [
        (1.56, 0.36, 0.30, 0.01, 0.016, 8, 0.0, 0.0, 0.88),
        (1.42, 0.37, 0.31, 0.01, 0.018, 8, 0.0, 0.0, 0.74),
        (1.30, 0.36, 0.30, 0.01, 0.016, 8, 0.0, 0.0, 0.60),
    ]
    sash = build_uv_garment("Warden_WaistSash", sash_rings, segs=20, mat=pauldron_mat, seed=17, subsurf_levels=1, thickness=0.018)
    assign_rigid_weight(sash, "Hips")
    meshes.append(sash)

    robe_rings = [
        (2.14, 0.32, 0.27, 0.0, 0.014, 7, 0.0, 0.0, 0.98),
        (1.72, 0.35, 0.29, 0.01, 0.020, 8, 0.0, 0.0, 0.80),
        (1.36, 0.38, 0.32, 0.02, 0.026, 9, 0.0, 0.0, 0.62),
        (0.92, 0.54, 0.44, 0.04, 0.042, 10, 0.0, 0.02, 0.36),
        (0.48, 0.72, 0.58, 0.07, 0.056, 11, 0.0, 0.06, 0.14),
        (0.16, 0.84, 0.66, 0.10, 0.068, 12, 0.0, 0.10, 0.0),  # tattered levitating smoke hem!
    ]
    robe = build_uv_garment("Warden_FullRobe", robe_rings, segs=26, mat=robe_tattered_mat, seed=43, subsurf_levels=1, thickness=0.0, u_repeat=2.0)
    assign_vertical_gradient_weights(robe, 0.20, 1.48, "Robe_Hem", "Hips")
    meshes.append(robe)

    # 4. WIDE DRAPED SHREDDED WIZARD SLEEVES & PALE CLAWED HANDS
    for side, sx in [("L", 1), ("R", -1)]:
        # Billowing draped wizard sleeve hanging down dramatically from forearm!
        uarm = make_smooth_curve_mesh(
            f"Warden_UpperSleeve_{side}",
            [(sx * 0.42, 0.0, 2.04), (sx * 0.56, -0.04, 1.72), (sx * 0.62, -0.10, 1.48)],
            [0.18, 0.165, 0.22],
            robe_solid_mat,
            bevel_res=3,
            res_u=4,
        )
        assign_rigid_weight(uarm, f"UpperArm_{side}")
        meshes.append(uarm)

        farm = make_smooth_curve_mesh(
            f"Warden_ForeSleeve_{side}",
            [(sx * 0.62, -0.10, 1.52), (sx * 0.68, -0.20, 1.32), (sx * 0.70, -0.28, 1.18)],
            [0.21, 0.24, 0.29],
            robe_solid_mat,
            bevel_res=3,
            res_u=4,
        )
        assign_rigid_weight(farm, f"Forearm_{side}")
        meshes.append(farm)

        hand = append_studio_object("Hand  - Realistic")
        hand.scale = (1.32 * (-1 if sx < 0 else 1), 1.05, 1.28)
        hand.rotation_euler = (math.radians(-18), 0, math.radians(15 * sx))
        hand.location = (sx * 0.70, -0.32, 1.16)
        apply_all_transforms(hand)
        auto_box_uv(hand, scale=3.2)
        smooth_mesh(hand)
        hand.data.materials.clear()
        hand.data.materials.append(pale_hand_mat)
        assign_rigid_weight(hand, f"Forearm_{side}")
        meshes.append(hand)

    # 5. GNARLED TWISTING WIZARD STAFF CRADLING BLAZING FACETED CRIMSON-VIOLET CRYSTAL!
    stx, sty = 0.72, -0.36
    staff_pts = [
        (stx + 0.02, sty + 0.04, 0.12),
        (stx - 0.02, sty + 0.01, 0.78),
        (stx + 0.03, sty - 0.02, 1.42),
        (stx - 0.02, sty - 0.01, 2.04),
        (stx + 0.01, sty - 0.02, 2.54),
    ]
    staff = make_smooth_curve_mesh("Warden_StaffShaft", staff_pts, [0.032, 0.042, 0.048, 0.056, 0.072], staff_wood_mat, bevel_res=3, res_u=5)
    assign_rigid_weight(staff, "Staff_Bone")
    meshes.append(staff)

    # 4 Crooked gnarled branch claws curving around the levitating arcane crystal!
    crys_pos = Vector((stx + 0.01, sty - 0.02, 2.94))
    for i in range(4):
        ang = (i / 4.0) * math.tau + 0.4
        ca, sa = math.cos(ang), math.sin(ang)
        prong = make_smooth_curve_mesh(
            f"StaffProng_{i}",
            [
                (stx + ca * 0.04, sty - 0.02 + sa * 0.04, 2.48),
                (stx + ca * 0.24, sty - 0.02 + sa * 0.22, 2.74),
                (stx + ca * 0.28, sty - 0.02 + sa * 0.26, 3.04),
                (stx + ca * 0.14, sty - 0.02 + sa * 0.14, 3.28),
            ],
            [0.036, 0.028, 0.018, 0.005],
            staff_wood_mat,
            bevel_res=2,
            res_u=4,
        )
        assign_rigid_weight(prong, "Staff_Bone")
        meshes.append(prong)

    # Blazing faceted diamond arcane crystal floating inside the gnarled staff crown (bound to StaffCrystal_Bone!)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.145, location=crys_pos)
    crys = bpy.context.active_object
    crys.scale = (0.76, 0.76, 1.55)
    apply_all_transforms(crys, location=False, rotation=False, scale=True)
    # Keep sharp crystal facets (flat shade!)
    for p in crys.data.polygons:
        p.use_smooth = False
    crys.data.materials.append(crystal_mat)
    assign_rigid_weight(crys, "StaffCrystal_Bone")
    meshes.append(crys)

    # 6. MONUMENTAL RIGGED ARMATURE
    arm_data = bpy.data.armatures.new("WardenRig")
    arm_obj = bpy.data.objects.new("WardenArmature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    add_bone(arm_data, "Root", (0, 0, 0), (0, 0, 0.30))
    add_bone(arm_data, "Hips", (0, 0, 1.38), (0, 0, 1.62), "Root")
    add_bone(arm_data, "Spine", (0, 0, 1.62), (0, 0, 1.90), "Hips", True)
    add_bone(arm_data, "Chest", (0, 0, 1.90), (0, 0, 2.24), "Spine", True)
    add_bone(arm_data, "Head", (0, 0, 2.24), (0, 0, 2.86), "Chest", True)

    add_bone(arm_data, "UpperArm_L", (0.42, 0.0, 2.04), (0.62, -0.10, 1.50), "Chest", roll=0.0)
    add_bone(arm_data, "Forearm_L", (0.62, -0.10, 1.50), (0.70, -0.32, 1.16), "UpperArm_L", True, roll=0.0)
    add_bone(arm_data, "Staff_Bone", (stx, sty, 1.24), (stx, sty, 2.60), "Forearm_L", roll=0.0)
    add_bone(arm_data, "StaffCrystal_Bone", crys_pos, crys_pos + Vector((0, 0, 0.20)), "Staff_Bone", roll=0.0)

    add_bone(arm_data, "UpperArm_R", (-0.42, 0.0, 2.04), (-0.62, -0.10, 1.50), "Chest", roll=0.0)
    add_bone(arm_data, "Forearm_R", (-0.62, -0.10, 1.50), (-0.70, -0.32, 1.16), "UpperArm_R", True, roll=0.0)

    add_bone(arm_data, "Robe_Hem", (0, 0.16, 1.16), (0, 0.24, 0.24), "Hips", roll=0.0)

    bpy.ops.object.mode_set(mode="OBJECT")

    # Join all meshes into single SkinnedMesh for crisp draw-call budget!
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = "FacelessWarden_Skinned"
    joined.parent = arm_obj
    mod = joined.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj

    # 7. BAKE 5 IMPOSING BOSS NLA ANIMATIONS!
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")

    def anim_hover(k, end):
        for f, s in [(1, 0), (20, 1), (40, 0), (60, -1), (80, 0)]:
            k("Hips", f, (2 + s * 2, 0, s * 1.5), (0, 0, 0.08 + s * 0.09))
            k("Chest", f, (-2 - s * 1.5, 0, -s * 2))
            k("Head", f, (3, s * 3, -s * 3))
            k("UpperArm_L", f, (-14 + s * 3, 0, -8))
            k("Forearm_L", f, (-22, 0, 6))
            k("UpperArm_R", f, (-10 + s * 4, 0, 10))
            k("Forearm_R", f, (-16, 0, -6))
            k("StaffCrystal_Bone", f, (0, 0, (f / 80.0) * 360))
    push_action_to_nla(arm_obj, "HoverIdle", anim_hover, 80)

    def anim_chase(k, end):
        for f, s in [(1, 0), (16, 1), (32, 0)]:
            k("Hips", f, (10, 0, s * 3), (0, 0, 0.14 + s * 0.07))
            k("Chest", f, (6, 0, -s * 3))
            k("Head", f, (-10, 0, 0))
            k("UpperArm_L", f, (-24, 0, -10))
            k("UpperArm_R", f, (-20, 0, 14))
    push_action_to_nla(arm_obj, "FloatChase", anim_chase, 32)

    def anim_charge_beam(k, end):
        # Dramatic staff thrust forward to unleash the 3D Wavy-Ray Beam!
        k("Chest", 1, (-12, 0, 16))
        k("UpperArm_L", 1, (-48, 0, -24))
        k("Forearm_L", 1, (-26, 0, 12))
        k("Staff_Bone", 1, (22, 0, 0))

        k("Chest", 14, (14, 0, -14))
        k("UpperArm_L", 14, (-78, 0, -6))
        k("Forearm_L", 14, (-10, 0, 0))
        k("Staff_Bone", 14, (42, 0, 0))

        k("Chest", 30, (12, 0, -12))
        k("UpperArm_L", 30, (-74, 0, -6))
        k("Staff_Bone", 30, (38, 0, 0))

        k("Chest", 40, (-2, 0, 0))
        k("UpperArm_L", 40, (-14, 0, -8))
        k("Staff_Bone", 40, (0, 0, 0))
    push_action_to_nla(arm_obj, "ChargeBeam", anim_charge_beam, 40)

    def anim_summon(k, end):
        # Raises both wide tattered wizard sleeves skyward summoning 3 Shadow Clones!
        k("Hips", 1, (0, 0, 0), (0, 0, 0.1))
        k("Hips", 14, (-8, 0, 0), (0, 0, 0.34))
        k("Chest", 14, (-14, 0, 0))
        k("UpperArm_L", 14, (-82, 0, -34))
        k("UpperArm_R", 14, (-82, 0, 34))
        k("Hips", 30, (0, 0, 0), (0, 0, 0.1))
        k("Chest", 30, (0, 0, 0))
        k("UpperArm_L", 30, (-14, 0, -8))
        k("UpperArm_R", 30, (-10, 0, 10))
    push_action_to_nla(arm_obj, "SummonClones", anim_summon, 30)

    def anim_hurt(k, end):
        k("Chest", 1, (0, 0, 0))
        k("Chest", 5, (-16, 0, -10))
        k("Chest", 12, (0, 0, 0))
    push_action_to_nla(arm_obj, "StaggerHurt", anim_hurt, 12)

    bpy.ops.object.mode_set(mode="OBJECT")

    out_path = os.path.join(OUT_MODELS, "boss_warden.glb")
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
    print(f"EXPORTED BOSS boss_warden.glb: {os.path.getsize(out_path) // 1024} KB")


if __name__ == "__main__":
    build_faceless_warden()
