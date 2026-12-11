"""
Green Reaper — Headless Blender 4.5 LTS Real-3D Graveyard Props & PBR Asset Pipeline
Builds high-detail volumetric 3D PBR .glb props using Poly Haven CC0 textures & photoscanned meshes:
- prop_crypt.glb (Gothic stone mausoleum with buttresses, vaulted roof, iron gate & steps)
- prop_dead_tree_a.glb & prop_dead_tree_b.glb (Multi-order organic gnarled dead trees with roots)
- prop_tombstone_arch.glb & prop_tombstone_cross.glb (Chiseled beveled gothic monuments)
- prop_lantern_post.glb (Gothic stone base + wrought iron lamppost + Poly Haven Lantern_01 + amber flame)
- prop_iron_fence.glb (Stone piers + forged iron spear pickets)
- prop_bush.glb (Volumetric 3D hiding bush built from Poly Haven fern_02 fronds + branches)
- prop_stone_bridge.glb (Carved weathered stone crossing slab with curbs)
- prop_coffin_chest.glb (Hexagonal iron-bound wood coffin chest with hinged LidPivot & gold coins)
- prop_moss_rock_a.glb / prop_moss_rock_b.glb (Photoscanned Poly Haven CC0 mossy rocks)
Also prepares public/textures/pbr/ and public/textures/hdri/ for Three.js offline WebGL2 loading.
"""
import math
import os
import random
import shutil
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

ROOT = r"c:\Users\abhij\OneDrive\Desktop\major project\game"
CC0_DIR = os.path.join(ROOT, "assets", "cc0_polyhaven")
OUT_MODELS = os.path.join(ROOT, "public", "models")
OUT_TEX_PBR = os.path.join(ROOT, "public", "textures", "pbr")
OUT_HDRI = os.path.join(ROOT, "public", "textures", "hdri")

os.makedirs(OUT_MODELS, exist_ok=True)
os.makedirs(OUT_TEX_PBR, exist_ok=True)
os.makedirs(OUT_HDRI, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def load_image_cached(path: str, non_color: bool = False):
    img = bpy.data.images.load(path, check_existing=True)
    if non_color:
        img.colorspace_settings.name = "Non-Color"
    return img


def make_pbr_material(
    name: str,
    tex_folder: str,
    tint=(1.0, 1.0, 1.0, 1.0),
    uv_scale: float = 1.0,
    rough_mult: float = 1.0,
    metal_override=None,
    normal_strength: float = 1.0,
):
    """Create a glTF 2.0-compliant Principled BSDF material backed by Poly Haven CC0 Diffuse + NormalGL + ARM."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (uv_scale, uv_scale, uv_scale)
    nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

    folder = os.path.join(CC0_DIR, "textures", tex_folder)
    diff_path = next((os.path.join(folder, f) for f in os.listdir(folder) if f.startswith("Diffuse.")), None)
    nor_path = next((os.path.join(folder, f) for f in os.listdir(folder) if f.startswith("nor_gl.")), None)
    arm_path = next((os.path.join(folder, f) for f in os.listdir(folder) if f.startswith("arm.")), None)

    if diff_path:
        t_diff = nt.nodes.new("ShaderNodeTexImage")
        t_diff.image = load_image_cached(diff_path, non_color=False)
        nt.links.new(mapping.outputs["Vector"], t_diff.inputs["Vector"])
        if tint != (1.0, 1.0, 1.0, 1.0):
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            mix.inputs["B"].default_value = tint
            nt.links.new(t_diff.outputs["Color"], mix.inputs["A"])
            nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
        else:
            nt.links.new(t_diff.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = tint

    if arm_path:
        t_arm = nt.nodes.new("ShaderNodeTexImage")
        t_arm.image = load_image_cached(arm_path, non_color=True)
        nt.links.new(mapping.outputs["Vector"], t_arm.inputs["Vector"])
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t_arm.outputs["Color"], sep.inputs["Color"])
        # G = Roughness, B = Metallic (R = AO handled by glTF exporter if routed or kept clean)
        if rough_mult != 1.0:
            rm = nt.nodes.new("ShaderNodeMath")
            rm.operation = "MULTIPLY"
            rm.use_clamp = True
            rm.inputs[1].default_value = rough_mult
            nt.links.new(sep.outputs["Green"], rm.inputs[0])
            nt.links.new(rm.outputs["Value"], bsdf.inputs["Roughness"])
        else:
            nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])

        if metal_override is not None:
            bsdf.inputs["Metallic"].default_value = metal_override
        else:
            nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

        # Connect AO via glTF Settings node so ORM packing stays intact!
        gltf_ao_group = bpy.data.node_groups.get("glTF Material Output")
        if gltf_ao_group is None:
            gltf_ao_group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
            gltf_ao_group.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
        ao_node = nt.nodes.new("ShaderNodeGroup")
        ao_node.node_tree = gltf_ao_group
        nt.links.new(sep.outputs["Red"], ao_node.inputs["Occlusion"])

    if nor_path:
        t_nor = nt.nodes.new("ShaderNodeTexImage")
        t_nor.image = load_image_cached(nor_path, non_color=True)
        nt.links.new(mapping.outputs["Vector"], t_nor.inputs["Vector"])
        n_map = nt.nodes.new("ShaderNodeNormalMap")
        n_map.inputs["Strength"].default_value = normal_strength
        nt.links.new(t_nor.outputs["Color"], n_map.inputs["Color"])
        nt.links.new(n_map.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def make_emissive_material(name: str, base_rgb, emit_rgb, strength=5.0, roughness=0.2, metallic=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Emission Color"].default_value = (*emit_rgb, 1.0)
    bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def auto_box_uv(obj, scale=0.6):
    """Fast reliable world-scale triplanar box UV projection for any solid stone/wood/iron mesh."""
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


def smooth_shade(obj, angle_deg=42.0):
    me = obj.data
    for p in me.polygons:
        p.use_smooth = True


def add_bevel(obj, width=0.025, segments=2):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def add_cube(name, size, loc, rot=(0, 0, 0), mat=None, bevel=0.02):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0:
        add_bevel(o, width=bevel, segments=2)
    auto_box_uv(o, scale=0.55)
    smooth_shade(o)
    if mat:
        o.data.materials.append(mat)
    return o


def add_cyl(name, rad1, rad2, depth, verts, loc, rot=(0, 0, 0), mat=None):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=rad1, radius2=rad2, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    auto_box_uv(o, scale=0.65)
    smooth_shade(o)
    if mat:
        o.data.materials.append(mat)
    return o


def join_scene_meshes(exclude_names=()):
    """Merge separate static parts into a single multi-material mesh -> cuts GPU draw calls by 20x!"""
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.name not in exclude_names]
    if len(meshes) <= 1:
        return
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()


def export_glb(filename: str, exclude_join=()):
    join_scene_meshes(exclude_names=exclude_join)
    out_path = os.path.join(OUT_MODELS, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=82,
        export_yup=True,
        export_apply=True,
    )
    print(f"EXPORTED {filename}: {os.path.getsize(out_path) // 1024} KB")


# ------------------------------------------------------------------------------
# 1. ORGANIC MULTI-ORDER GNARLED DEAD TREES (A & B)
# ------------------------------------------------------------------------------
def build_dead_tree(filename: str, seed: int, height: float = 4.6):
    clear_scene()
    rng = random.Random(seed)
    bark_mat = make_pbr_material(
        "DeadBarkMat", "bark_willow_02", tint=(0.62, 0.56, 0.52, 1.0), uv_scale=1.5, rough_mult=1.05, metal_override=0.0
    )

    curve_data = bpy.data.curves.new("DeadTreeCurves", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.bevel_depth = 1.0
    curve_data.bevel_resolution = 4
    curve_data.resolution_u = 6
    curve_data.use_fill_caps = True

    def add_branch_spline(pts, radii):
        sp = curve_data.splines.new("POLY")
        sp.points.add(len(pts) - 1)
        for i, (pt, r) in enumerate(zip(pts, radii)):
            sp.points[i].co = (pt.x, pt.y, pt.z, 1.0)
            sp.points[i].radius = r

    # Main gnarled twisting trunk
    trunk_pts = [Vector((0, 0, -0.15))]
    trunk_rads = [0.42]
    cur = Vector((0, 0, 0))
    lean_x = rng.uniform(-0.18, 0.18)
    lean_y = rng.uniform(-0.18, 0.18)
    segs = 8
    for i in range(1, segs + 1):
        t = i / segs
        cur = Vector((
            lean_x * t * height * 0.55 + math.sin(t * 5.2 + seed) * 0.22 * t,
            lean_y * t * height * 0.55 + math.cos(t * 4.6 + seed) * 0.20 * t,
            t * height * 0.58,
        ))
        trunk_pts.append(cur.copy())
        trunk_rads.append(0.36 * (1.0 - t * 0.58) + (0.08 if i == 1 else 0.0))
    add_branch_spline(trunk_pts, trunk_rads)

    # 6 surface-gripping gnarled flared roots!
    for r_idx in range(6):
        ang = (r_idx / 6.0) * math.tau + rng.uniform(-0.28, 0.28)
        reach = rng.uniform(1.05, 1.65)
        r_pts = [
            Vector((math.cos(ang) * 0.14, math.sin(ang) * 0.14, 0.62)),
            Vector((math.cos(ang) * reach * 0.42, math.sin(ang) * reach * 0.42, 0.24)),
            Vector((math.cos(ang + 0.18) * reach * 0.78, math.sin(ang + 0.18) * reach * 0.78, 0.06)),
            Vector((math.cos(ang + 0.30) * reach, math.sin(ang + 0.30) * reach, -0.08)),
        ]
        add_branch_spline(r_pts, [0.16, 0.11, 0.065, 0.02])

    # Recursive twisted gnarled boughs + crooked secondary & tertiary twigs!
    def grow_bough(origin: Vector, direction: Vector, length: float, rad: float, depth: int):
        pts = [origin.copy()]
        rads = [rad]
        p = origin.copy()
        d = direction.normalized()
        steps = 5 if depth == 0 else 4
        for s in range(1, steps + 1):
            t = s / steps
            # Organic upward curl + gothic gnarl twist
            wobble = Vector((rng.uniform(-0.28, 0.28), rng.uniform(-0.28, 0.28), rng.uniform(0.06, 0.32)))
            d = (d + wobble * 0.55).normalized()
            p = p + d * (length / steps)
            pts.append(p.copy())
            rads.append(rad * (1.0 - t * 0.72))

            if depth < 2 and s in (2, 3, steps - 1):
                sub_count = 2 if depth == 0 else 1
                for _ in range(sub_count):
                    yaw = rng.uniform(-1.15, 1.15)
                    pitch = rng.uniform(0.15, 0.65)
                    rot_m = Euler((pitch, rng.uniform(-0.4, 0.4), yaw)).to_matrix()
                    sub_dir = (rot_m @ d).normalized()
                    sub_dir.z = max(0.08, sub_dir.z + 0.25)
                    grow_bough(p, sub_dir, length * rng.uniform(0.54, 0.72), rads[-1] * 0.78, depth + 1)

        add_branch_spline(pts, rads)

    crown_base = trunk_pts[-1]
    bough_count = 5 if seed % 2 == 0 else 6
    for b in range(bough_count):
        ang = (b / bough_count) * math.tau + rng.uniform(-0.3, 0.3)
        start_pt = trunk_pts[-2] if b % 2 == 0 else crown_base
        b_dir = Vector((math.cos(ang) * 0.82, math.sin(ang) * 0.82, rng.uniform(0.55, 0.95))).normalized()
        grow_bough(start_pt, b_dir, rng.uniform(1.65, 2.35), rng.uniform(0.14, 0.18), depth=0)

    obj = bpy.data.objects.new("DeadTree", curve_data)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.active_object

    # Organic bark displacement roughness + clean decimate if needed
    auto_box_uv(obj, scale=0.85)
    smooth_shade(obj)
    obj.data.materials.append(bark_mat)

    dec = obj.modifiers.new("Decimate", "DECIMATE")
    dec.ratio = 0.17
    bpy.ops.object.modifier_apply(modifier="Decimate")

    export_glb(filename)


# ------------------------------------------------------------------------------
# 2. GOTHIC ARCHED TOMBSTONE & MOSSY STONE CROSS
# ------------------------------------------------------------------------------
def build_tombstone_arch():
    clear_scene()
    stone_mat = make_pbr_material(
        "GothicStoneMat", "mossy_stone_wall", tint=(0.76, 0.82, 0.88, 1.0), uv_scale=1.2, rough_mult=0.95, metal_override=0.04
    )
    dark_stone = make_pbr_material(
        "GothicStoneDark", "mossy_stone_wall", tint=(0.48, 0.54, 0.60, 1.0), uv_scale=1.4, rough_mult=1.0, metal_override=0.04
    )

    # Stepped weathered base plinth
    add_cube("PlinthLower", (1.16, 0.66, 0.22), (0, 0, 0.11), mat=dark_stone, bevel=0.03)
    add_cube("PlinthUpper", (0.98, 0.52, 0.14), (0, 0, 0.28), mat=stone_mat, bevel=0.025)

    # Sculpted pointed gothic arch headstone via bmesh extrusion!
    bm = bmesh.new()
    profile = [
        (-0.42, 0.0), (0.42, 0.0), (0.40, 0.92),
        (0.32, 1.18), (0.18, 1.38), (0.0, 1.52),
        (-0.18, 1.38), (-0.32, 1.18), (-0.40, 0.92),
    ]
    verts_f = [bm.verts.new((x, -0.14, z + 0.34)) for x, z in profile]
    verts_b = [bm.verts.new((x, 0.14, z + 0.34)) for x, z in profile]
    bm.faces.new(verts_f)
    bm.faces.new(list(reversed(verts_b)))
    n = len(profile)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([verts_f[i], verts_f[j], verts_b[j], verts_b[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("ArchSlab")
    bm.to_mesh(me)
    bm.free()
    slab = bpy.data.objects.new("ArchSlab", me)
    bpy.context.collection.objects.link(slab)
    add_bevel(slab, width=0.035, segments=2)
    # Slight ancient grave lean
    slab.rotation_euler = (math.radians(-4), math.radians(5), 0)
    bpy.context.view_layer.objects.active = slab
    bpy.ops.object.transform_apply(rotation=True)
    auto_box_uv(slab, scale=0.8)
    smooth_shade(slab)
    slab.data.materials.append(stone_mat)

    # Raised gothic inner trim molding & carved small relief cross on face
    add_cube("TrimCrossV", (0.08, 0.06, 0.44), (0, -0.15, 1.24), rot=(math.radians(-4), math.radians(5), 0), mat=dark_stone, bevel=0.012)
    add_cube("TrimCrossH", (0.28, 0.06, 0.08), (0, -0.15, 1.34), rot=(math.radians(-4), math.radians(5), 0), mat=dark_stone, bevel=0.012)

    export_glb("prop_tombstone_arch.glb")


def build_tombstone_cross():
    clear_scene()
    stone_mat = make_pbr_material(
        "CrossStoneMat", "mossy_stone_wall", tint=(0.78, 0.84, 0.90, 1.0), uv_scale=1.3, rough_mult=0.92, metal_override=0.04
    )
    dark_stone = make_pbr_material(
        "CrossStoneDark", "mossy_stone_wall", tint=(0.50, 0.56, 0.62, 1.0), uv_scale=1.4, rough_mult=1.0, metal_override=0.04
    )

    add_cube("Base1", (1.02, 0.86, 0.24), (0, 0, 0.12), mat=dark_stone, bevel=0.03)
    add_cube("Base2", (0.76, 0.64, 0.18), (0, 0, 0.31), mat=stone_mat, bevel=0.025)

    # Tilted weathered gothic stone cross with flared arm ends & Celtic center ring
    lean = (math.radians(3), math.radians(-6), 0)
    add_cube("CrossPost", (0.26, 0.22, 1.65), (0, 0, 1.15), rot=lean, mat=stone_mat, bevel=0.035)
    add_cube("CrossArm", (1.08, 0.21, 0.24), (-0.04, 0.02, 1.44), rot=lean, mat=stone_mat, bevel=0.035)
    # Celtic stone ring
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.31, minor_radius=0.055, major_segments=20, minor_segments=10,
        location=(-0.04, 0.02, 1.44), rotation=(math.radians(93), math.radians(-6), 0)
    )
    ring = bpy.context.active_object
    auto_box_uv(ring, scale=1.2)
    smooth_shade(ring)
    ring.data.materials.append(dark_stone)

    export_glb("prop_tombstone_cross.glb")


# ------------------------------------------------------------------------------
# 3. MONUMENTAL GOTHIC CRYPT MAUSOLEUM
# ------------------------------------------------------------------------------
def build_crypt():
    clear_scene()
    stone_main = make_pbr_material(
        "CryptStoneMain", "mossy_stone_wall", tint=(0.70, 0.78, 0.86, 1.0), uv_scale=1.1, rough_mult=0.92, metal_override=0.05
    )
    stone_trim = make_pbr_material(
        "CryptStoneTrim", "mossy_stone_wall", tint=(0.48, 0.56, 0.64, 1.0), uv_scale=1.3, rough_mult=0.96, metal_override=0.06
    )
    roof_mat = make_pbr_material(
        "CryptRoofSlate", "cobblestone_02", tint=(0.42, 0.52, 0.64, 1.0), uv_scale=1.6, rough_mult=0.82, metal_override=0.12
    )
    iron_mat = make_pbr_material(
        "CryptIronMat", "metal_plate_02", tint=(0.35, 0.39, 0.44, 1.0), uv_scale=2.0, rough_mult=0.75, metal_override=0.88
    )
    void_mat = make_emissive_material("CryptVoidBlack", (0.01, 0.015, 0.02), (0.0, 0.0, 0.0), strength=0.0, roughness=1.0)

    # Stepped granite foundation plinth
    add_cube("Plinth1", (3.6, 4.3, 0.32), (0, 0, 0.16), mat=stone_trim, bevel=0.04)
    add_cube("Plinth2", (3.25, 3.9, 0.22), (0, 0, 0.41), mat=stone_main, bevel=0.03)

    # Main masonry sanctuary walls
    add_cube("MainWalls", (2.85, 3.45, 2.25), (0, 0, 1.62), mat=stone_main, bevel=0.04)

    # 6 heavy gothic buttress pilasters along corners & sides
    for sx in (-1.45, 1.45):
        for sy in (-1.68, 0.0, 1.68):
            add_cube(f"Buttress_{sx}_{sy}", (0.44, 0.44, 2.48), (sx, sy, 1.68), mat=stone_trim, bevel=0.03)
            # Pointed gothic finial spire atop corner buttresses
            if sy != 0.0:
                add_cyl(f"Spire_{sx}_{sy}", 0.22, 0.02, 0.65, 4, (sx, sy, 3.22), rot=(0, 0, math.radians(45)), mat=stone_trim)

    # Vaulted steep pitched gothic roof prism (front-to-back along Y, ridge along Y)
    bm = bmesh.new()
    prof = [(-1.72, 2.70), (1.72, 2.70), (0.0, 4.28)]
    vf = [bm.verts.new((x, -1.96, z)) for x, z in prof]
    vb = [bm.verts.new((x, 1.96, z)) for x, z in prof]
    bm.faces.new(vf)
    bm.faces.new(list(reversed(vb)))
    for i in range(3):
        j = (i + 1) % 3
        bm.faces.new([vf[i], vf[j], vb[j], vb[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    rme = bpy.data.meshes.new("VaultedRoof")
    bm.to_mesh(rme)
    bm.free()
    roof = bpy.data.objects.new("VaultedRoof", rme)
    bpy.context.collection.objects.link(roof)
    add_bevel(roof, width=0.04, segments=2)
    auto_box_uv(roof, scale=0.65)
    smooth_shade(roof)
    roof.data.materials.append(roof_mat)

    # Carved gable coping beams & gothic rooftop stone cross finial (front facing -Y -> +Z in Three.js!)
    add_cube("RidgeBeam", (0.28, 4.02, 0.24), (0, 0, 4.24), mat=stone_trim, bevel=0.03)
    add_cube("RoofCrossV", (0.16, 0.16, 0.92), (0, -1.86, 4.65), mat=stone_main, bevel=0.02)
    add_cube("RoofCrossH", (0.56, 0.16, 0.16), (0, -1.86, 4.82), mat=stone_main, bevel=0.02)

    # Recessed pitch-black crypt entrance & forged wrought-iron portcullis bars facing -Y (+Z camera-facing!)
    add_cube("PortalFrameL", (0.28, 0.36, 1.95), (-0.72, -1.78, 1.46), mat=stone_trim, bevel=0.03)
    add_cube("PortalFrameR", (0.28, 0.36, 1.95), (0.72, -1.78, 1.46), mat=stone_trim, bevel=0.03)
    add_cube("PortalLintel", (1.88, 0.44, 0.32), (0, -1.78, 2.52), mat=stone_trim, bevel=0.03)
    add_cube("DoorVoid", (1.18, 0.18, 1.92), (0, -1.72, 1.44), mat=void_mat, bevel=0.0)

    for b in range(-2, 3):
        add_cyl(f"GateBar_{b}", 0.026, 0.026, 1.92, 8, (b * 0.22, -1.82, 1.44), mat=iron_mat)
    add_cube("GateCrossbar1", (1.18, 0.05, 0.07), (0, -1.82, 0.95), mat=iron_mat, bevel=0.008)
    add_cube("GateCrossbar2", (1.18, 0.05, 0.07), (0, -1.82, 1.85), mat=iron_mat, bevel=0.008)

    # Front stone stairs descending from portal
    add_cube("StepTop", (1.72, 0.56, 0.26), (0, -2.14, 0.26), mat=stone_main, bevel=0.025)
    add_cube("StepLow", (1.96, 0.52, 0.16), (0, -2.50, 0.08), mat=stone_trim, bevel=0.025)

    export_glb("prop_crypt.glb")


# ------------------------------------------------------------------------------
# 4. GOTHIC WROUGHT-IRON CEMETERY LAMPPOST (WITH POLY HAVEN CC0 LANTERN_01 + AMBER FLAME!)
# ------------------------------------------------------------------------------
def build_lantern_post():
    clear_scene()
    stone_mat = make_pbr_material(
        "LampStoneMat", "mossy_stone_wall", tint=(0.64, 0.72, 0.80, 1.0), uv_scale=1.5, rough_mult=0.92, metal_override=0.05
    )
    iron_mat = make_pbr_material(
        "LampIronMat", "metal_plate_02", tint=(0.24, 0.28, 0.34, 1.0), uv_scale=2.2, rough_mult=0.68, metal_override=0.90
    )
    flame_mat = make_emissive_material(
        "AmberFlameCore", (1.0, 0.82, 0.45), (1.0, 0.58, 0.16), strength=14.0, roughness=0.1
    )

    # Carved gothic stone base pedestal
    add_cube("PedBase", (0.64, 0.64, 0.22), (0, 0, 0.11), mat=stone_mat, bevel=0.03)
    add_cube("PedShaft", (0.46, 0.46, 0.62), (0, 0, 0.52), mat=stone_mat, bevel=0.025)
    add_cube("PedCap", (0.56, 0.56, 0.14), (0, 0, 0.88), mat=stone_mat, bevel=0.025)

    # Tall tapered fluted wrought-iron post + decorative iron collar rings
    add_cyl("IronPost", 0.085, 0.052, 2.28, 10, (0, 0, 2.04), mat=iron_mat)
    add_cyl("IronBaseCollar", 0.16, 0.09, 0.22, 10, (0, 0, 1.04), mat=iron_mat)
    add_cyl("IronMidRing", 0.09, 0.09, 0.10, 10, (0, 0, 2.25), mat=iron_mat)
    add_cyl("IronTopCap", 0.13, 0.04, 0.26, 8, (0, 0, 3.24), mat=iron_mat)

    # Ornate curved iron bracket arm extending toward -Y (+Z front)
    add_cube("ArmHoriz", (0.06, 0.68, 0.06), (0, -0.32, 3.06), mat=iron_mat, bevel=0.01)
    add_cube("ArmBrace", (0.045, 0.56, 0.045), (0, -0.22, 2.86), rot=(math.radians(38), 0, 0), mat=iron_mat, bevel=0.008)

    # Import Poly Haven CC0 Lantern_01 and hang cleanly from bracket!
    lantern_path = os.path.join(CC0_DIR, "models", "Lantern_01", "Lantern_01.gltf")
    bpy.ops.import_scene.gltf(filepath=lantern_path)
    imported = [o for o in bpy.context.scene.objects if "Lantern_01" in o.name and o.type == "MESH"]
    for obj in imported:
        obj.scale = (2.15, 2.15, 2.15)
        obj.location = (0, -0.58, 2.42)
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        dec = obj.modifiers.new("Decimate", "DECIMATE")
        dec.ratio = 0.055 if len(obj.data.polygons) > 6000 else 0.28
        bpy.ops.object.modifier_apply(modifier="Decimate")
        obj.select_set(False)
        if "glass" in obj.name.lower():
            # Warm translucent glowing lantern glass!
            glass_mat = make_emissive_material(
                "LanternWarmGlass", (1.0, 0.72, 0.34), (1.0, 0.56, 0.18), strength=3.6, roughness=0.18
            )
            obj.data.materials.clear()
            obj.data.materials.append(glass_mat)

    # Blazing warm amber flame bulb inside the glass cage
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.085, location=(0, -0.58, 2.66))
    bulb = bpy.context.active_object
    bulb.scale = (0.85, 0.85, 1.35)
    bulb.data.materials.append(flame_mat)

    export_glb("prop_lantern_post.glb")


# ------------------------------------------------------------------------------
# 5. WROUGHT-IRON CEMETERY FENCE (MODULAR 3m SPAN)
# ------------------------------------------------------------------------------
def build_iron_fence():
    clear_scene()
    stone_mat = make_pbr_material(
        "FenceStoneMat", "mossy_stone_wall", tint=(0.66, 0.74, 0.82, 1.0), uv_scale=1.3, rough_mult=0.94, metal_override=0.05
    )
    iron_mat = make_pbr_material(
        "FenceIronMat", "green_metal_rust", tint=(0.30, 0.36, 0.40, 1.0), uv_scale=2.0, rough_mult=0.72, metal_override=0.86
    )

    # Low stone curb wall + left & right masonry piers with pyramid caps
    add_cube("CurbWall", (3.0, 0.32, 0.28), (0, 0, 0.14), mat=stone_mat, bevel=0.025)
    for sx in (-1.45, 1.45):
        add_cube(f"Pier_{sx}", (0.46, 0.46, 1.56), (sx, 0, 0.78), mat=stone_mat, bevel=0.03)
        add_cube(f"PierCapBase_{sx}", (0.54, 0.54, 0.12), (sx, 0, 1.60), mat=stone_mat, bevel=0.02)
        add_cyl(f"PierPyr_{sx}", 0.28, 0.02, 0.24, 4, (sx, 0, 1.76), rot=(0, 0, math.radians(45)), mat=stone_mat)

    # Horizontal forged iron rails + 11 spear-tipped vertical pickets (some slightly bent!)
    for rz in (0.42, 1.32):
        add_cube(f"Rail_{rz}", (2.68, 0.06, 0.065), (0, 0, rz), mat=iron_mat, bevel=0.01)

    for i in range(11):
        px = -1.10 + i * 0.22
        bend = math.radians(3.5) if i == 3 else (math.radians(-4.0) if i == 8 else 0.0)
        add_cyl(f"Picket_{i}", 0.022, 0.022, 1.24, 6, (px, 0, 0.90), rot=(0, bend, 0), mat=iron_mat)
        add_cyl(f"Spear_{i}", 0.052, 0.004, 0.24, 4, (px, 0, 1.60), rot=(0, bend, math.radians(45)), mat=iron_mat)

    export_glb("prop_iron_fence.glb")


# ------------------------------------------------------------------------------
# 6. VOLUMETRIC 3D HAUNTED HIDING BUSH (POLY HAVEN CC0 FERN_02 FOLIAGE + BRANCHES!)
# ------------------------------------------------------------------------------
def build_bush():
    clear_scene()
    bark_mat = make_pbr_material(
        "BushStemMat", "bark_willow_02", tint=(0.40, 0.36, 0.32, 1.0), uv_scale=2.0, rough_mult=1.0, metal_override=0.0
    )

    # Import Poly Haven CC0 fern_02 lush fronds and build a dense volumetric multi-angle 3D dark-teal bush!
    fern_path = os.path.join(CC0_DIR, "models", "fern_02", "fern_02.gltf")
    bpy.ops.import_scene.gltf(filepath=fern_path)
    ferns = [o for o in bpy.context.scene.objects if o.type == "MESH"]

    # Decimate high-poly Poly Haven fern source cleanly for crisp 60 FPS mobile foliage!
    for f in ferns:
        if len(f.data.polygons) > 400:
            bpy.context.view_layer.objects.active = f
            f.select_set(True)
            dec = f.modifiers.new("Decimate", "DECIMATE")
            dec.ratio = 0.22
            bpy.ops.object.modifier_apply(modifier="Decimate")
            f.select_set(False)
        for slot in f.material_slots:
            mat = slot.material
            if mat and mat.use_nodes:
                bsdf = mat.node_tree.nodes.get("Principled BSDF")
                if bsdf:
                    bc = bsdf.inputs["Base Color"]
                    if bc.is_linked:
                        orig_sock = bc.links[0].from_socket
                        mix = mat.node_tree.nodes.new("ShaderNodeMix")
                        mix.data_type = "RGBA"
                        mix.blend_type = "MULTIPLY"
                        mix.inputs["Factor"].default_value = 1.0
                        mix.inputs["B"].default_value = (0.34, 0.56, 0.52, 1.0)
                        mat.node_tree.links.new(orig_sock, mix.inputs["A"])
                        mat.node_tree.links.new(mix.outputs["Result"], bc)
                    bsdf.inputs["Roughness"].default_value = 0.78

    # Arrange a lush layered hemisphere of 10 overlapping fern clusters!
    rng = random.Random(42)
    placements = [
        (0.0, 0.0, 0.02, 1.55, 0.0),
        (0.0, 0.0, 0.28, 1.25, 1.1),
        (0.48, 0.18, 0.0, 1.22, 0.5),
        (-0.46, 0.22, 0.0, 1.25, 2.2),
        (0.18, -0.48, 0.0, 1.28, 3.8),
        (-0.22, -0.44, 0.0, 1.20, 5.1),
        (0.32, 0.42, 0.08, 1.15, 1.6),
        (-0.36, 0.36, 0.06, 1.18, 4.4),
        (0.0, 0.0, 0.44, 0.96, 2.9),
    ]
    for idx, (px, py, pz, sc, rotz) in enumerate(placements):
        src = ferns[idx % len(ferns)]
        dup = src.copy()
        dup.data = src.data.copy()
        dup.location = (px, py, pz)
        dup.rotation_euler = (rng.uniform(-0.18, 0.18), rng.uniform(-0.18, 0.18), rotz)
        dup.scale = (sc, sc, sc * rng.uniform(1.15, 1.45))
        bpy.context.collection.objects.link(dup)

    # Remove original unplaced source objects
    for f in ferns:
        bpy.data.objects.remove(f, do_unlink=True)

    # Dark thorny wood core inside bush base for grounded 3D shadow volume
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.44, location=(0, 0, 0.32))
    core = bpy.context.active_object
    core.scale = (1.15, 1.15, 0.72)
    auto_box_uv(core, scale=1.5)
    core.data.materials.append(bark_mat)

    export_glb("prop_bush.glb")


# ------------------------------------------------------------------------------
# 7. CARVED STONE BRIDGE SLAB & COFFIN TREASURE CHEST & MOSSY ROCKS
# ------------------------------------------------------------------------------
def build_stone_bridge():
    clear_scene()
    stone_top = make_pbr_material(
        "BridgeStoneTop", "cobblestone_02", tint=(0.76, 0.84, 0.90, 1.0), uv_scale=1.1, rough_mult=0.88, metal_override=0.05
    )
    stone_side = make_pbr_material(
        "BridgeStoneSide", "mossy_stone_wall", tint=(0.54, 0.62, 0.68, 1.0), uv_scale=1.4, rough_mult=0.95, metal_override=0.04
    )

    add_cube("BridgeDeck", (2.1, 1.35, 0.24), (0, 0, 0.12), mat=stone_top, bevel=0.03)
    # Raised weathered stone parapet curbs on both edges
    for sy in (-0.60, 0.60):
        add_cube(f"Curb_{sy}", (2.12, 0.18, 0.20), (0, sy, 0.28), mat=stone_side, bevel=0.025)
    # Supporting stone arches underneath dipping into acid
    for sx in (-0.82, 0.82):
        add_cube(f"Pier_{sx}", (0.34, 1.24, 0.36), (sx, 0, -0.06), mat=stone_side, bevel=0.02)

    export_glb("prop_stone_bridge.glb")


def build_coffin_chest():
    clear_scene()
    wood_mat = make_pbr_material(
        "CoffinWoodMat", "wood_planks_dirt", tint=(0.56, 0.48, 0.42, 1.0), uv_scale=1.6, rough_mult=0.92, metal_override=0.04
    )
    iron_mat = make_pbr_material(
        "CoffinIronMat", "metal_plate_02", tint=(0.34, 0.38, 0.44, 1.0), uv_scale=2.2, rough_mult=0.58, metal_override=0.90
    )
    gold_mat = make_emissive_material(
        "CoffinGoldCoins", (1.0, 0.80, 0.22), (1.0, 0.72, 0.12), strength=1.4, roughness=0.22, metallic=0.94
    )

    # Coffin chest body
    add_cube("ChestBody", (1.28, 0.78, 0.56), (0, 0, 0.28), mat=wood_mat, bevel=0.03)
    for sx in (-0.48, 0.0, 0.48):
        add_cube(f"IronStrap_{sx}", (0.09, 0.82, 0.58), (sx, 0, 0.29), mat=iron_mat, bevel=0.01)

    # Overflowing gold coin mound inside
    for i in range(18):
        ang = i * 1.15
        r = (i % 4) * 0.09
        add_cyl(f"Coin_{i}", 0.075, 0.075, 0.025, 10, (math.cos(ang) * r * 1.5, math.sin(ang) * r * 0.7, 0.56 + (i % 3) * 0.02),
                rot=(math.radians((i * 19) % 25), math.radians((i * 29) % 25), 0), mat=gold_mat)

    # Separate hinged lid pivot at rear top edge!
    lid = add_cube("LidPivot", (1.32, 0.82, 0.16), (0, 0, 0.64), mat=wood_mat, bevel=0.035)
    # Shift pivot to back hinge (+Y edge)
    bpy.context.scene.cursor.location = (0, 0.40, 0.58)
    bpy.context.view_layer.objects.active = lid
    lid.select_set(True)
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")

    export_glb("prop_coffin_chest.glb", exclude_join=("LidPivot",))


def build_moss_rocks():
    rock_gltf = os.path.join(CC0_DIR, "models", "rock_moss_set_01", "rock_moss_set_01.gltf")
    for idx, fname in [(0, "prop_moss_rock_a.glb"), (2, "prop_moss_rock_b.glb")]:
        clear_scene()
        bpy.ops.import_scene.gltf(filepath=rock_gltf)
        meshes = sorted([o for o in bpy.context.scene.objects if o.type == "MESH"], key=lambda o: o.name)
        keep = meshes[idx % len(meshes)]
        for o in list(bpy.context.scene.objects):
            if o != keep:
                bpy.data.objects.remove(o, do_unlink=True)
        keep.location = (0, 0, 0)
        keep.scale = (0.58, 0.58, 0.58)
        bpy.context.view_layer.objects.active = keep
        keep.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        dec = keep.modifiers.new("Decimate", "DECIMATE")
        dec.ratio = 0.18
        bpy.ops.object.modifier_apply(modifier="Decimate")
        export_glb(fname)


# ------------------------------------------------------------------------------
# 8. EXPORT CLEAN TERRAIN PBR TEXTURES & NIGHT HDRI TO public/textures/
# ------------------------------------------------------------------------------
def publish_pbr_textures_and_hdri():
    # Night HDRI for Three.js RGBELoader + PMREMGenerator IBL!
    src_hdri = os.path.join(CC0_DIR, "hdri", "dikhololo_night_1k.hdr")
    shutil.copy2(src_hdri, os.path.join(OUT_HDRI, "dikhololo_night_1k.hdr"))

    # Copy Poly Haven CC0 terrain textures cleanly for multi-layer PBR ground shader
    mapping = {
        "brown_mud_leaves_01": "terrain_mud",
        "cobblestone_02": "terrain_cobble",
        "mossy_stone_wall": "terrain_moss",
    }
    for src_name, dst_prefix in mapping.items():
        folder = os.path.join(CC0_DIR, "textures", src_name)
        for ch, suffix in [("Diffuse", "diff"), ("nor_gl", "nor"), ("arm", "arm")]:
            src = next((os.path.join(folder, f) for f in os.listdir(folder) if f.startswith(f"{ch}.")), None)
            if src:
                ext = os.path.splitext(src)[1]
                shutil.copy2(src, os.path.join(OUT_TEX_PBR, f"{dst_prefix}_{suffix}{ext}"))
    print("Published CC0 HDRI + PBR terrain textures to public/textures/!")


if __name__ == "__main__":
    publish_pbr_textures_and_hdri()
    build_dead_tree("prop_dead_tree_a.glb", seed=101, height=4.7)
    build_dead_tree("prop_dead_tree_b.glb", seed=207, height=4.3)
    build_tombstone_arch()
    build_tombstone_cross()
    build_crypt()
    build_lantern_post()
    build_iron_fence()
    build_bush()
    build_stone_bridge()
    build_coffin_chest()
    build_moss_rocks()
    print("ALL 11 REAL-3D PBR GRAVEYARD PROPS EXPORTED CLEANLY!")
