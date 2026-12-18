"""Export high-fidelity lunar agricultural station, 449x449 terrain, multi-scale maps, and binary rock instances."""
import json
import math
import struct
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

REPO = Path(__file__).resolve().parent.parent
OUT_RAW = REPO / "assets" / "raw" / "zones" / "lunar.glb"
OUT_PACKED = REPO / "assets" / "zones" / "lunar.glb"
OUT_ROCKS_BIN = REPO / "assets" / "earth" / "lunar_rocks.bin"
TEMP_DIR = REPO / "scratch" / "lunar_export"


def setup_gpu(scene):
    scene.render.engine = "CYCLES"
    pref = bpy.context.preferences.addons["cycles"].preferences
    for api in ("OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            pref.compute_device_type = api
            pref.refresh_devices()
            if any(d.type == api for d in pref.devices):
                for d in pref.devices:
                    d.use = d.type == api
                scene.cycles.device = "GPU"
                print("Cycles bake device:", api, flush=True)
                return
        except (TypeError, RuntimeError):
            continue
    scene.cycles.device = "CPU"
    print("Cycles bake device: CPU", flush=True)


def blender_to_three(v):
    return [round(float(v[0]), 4), round(float(v[2]), 4), round(float(-v[1]), 4)]


def extract_earth_and_regolith_maps():
    TEMP_DIR.mkdir(parents=True, exist_ok=True)
    # 1. Night map (2048x1024)
    im = bpy.data.images.get("8k_earth_nightmap.jpg")
    if im is None:
        raise RuntimeError("8k_earth_nightmap.jpg not found in blend file")
    copy_im = im.copy()
    copy_im.scale(2048, 1024)
    tmp = TEMP_DIR / "night_2k.png"
    copy_im.filepath_raw = str(tmp)
    copy_im.file_format = "PNG"
    copy_im.save()
    bpy.data.images.remove(copy_im)

    # 2. Tiled monochrome gravelly_sand diffuse (1024x1024), matching terrain.py line 244 ramp
    gravel = bpy.data.images.get("gravelly_sand_diff_2k.jpg")
    if gravel is not None:
        g = gravel.copy()
        g.scale(1024, 1024)
        px = np.empty(1024 * 1024 * 4, dtype=np.float32)
        g.pixels.foreach_get(px)
        rgba = px.reshape(-1, 4)
        bw = 0.2126 * rgba[:, 0] + 0.7152 * rgba[:, 1] + 0.0722 * rgba[:, 2]
        # Ramp: (0.075 -> 0.48, 0.32 -> 1.0) in shader sRGB/linear
        t = np.clip((bw - 0.075) / (0.32 - 0.075), 0.0, 1.0)
        val = 0.50 + 0.50 * t
        rgba[:, 0] = val
        rgba[:, 1] = val
        rgba[:, 2] = val
        g.pixels.foreach_set(px)
        g.filepath_raw = str(TEMP_DIR / "lunar_gravel_diff.png")
        g.file_format = "PNG"
        g.save()
        bpy.data.images.remove(g)

    # 3. Tiled scanned moon_02 normal map (1024x1024)
    moon02 = bpy.data.images.get("moon_02_nor_gl_2k.jpg")
    if moon02 is not None:
        m = moon02.copy()
        m.scale(1024, 1024)
        m.filepath_raw = str(TEMP_DIR / "lunar_moon02_nor.png")
        m.file_format = "PNG"
        m.save()
        bpy.data.images.remove(m)

    # 4. Tiled micrometeorite secondary pit normal map derived from moon_meteor_02_disp_2k.exr
    meteor = bpy.data.images.get("moon_meteor_02_disp_2k.exr")
    if meteor is not None:
        mt = meteor.copy()
        mt.scale(1024, 1024)
        px = np.empty(1024 * 1024 * 4, dtype=np.float32)
        mt.pixels.foreach_get(px)
        h = px.reshape(1024, 1024, 4)[:, :, 0]
        # Central finite differences matching 13.7m tile scale & b3 bump relief
        dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 4.2
        dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 4.2
        nx, ny, nz = -dx, -dy, np.ones_like(h)
        inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
        n_img = bpy.data.images.new("TmpMeteorNor", width=1024, height=1024, alpha=False, float_buffer=False)
        n_img.colorspace_settings.name = "Non-Color"
        out_px = np.empty((1024, 1024, 4), dtype=np.float32)
        out_px[:, :, 0] = np.clip(nx * inv * 0.5 + 0.5, 0.0, 1.0)
        out_px[:, :, 1] = np.clip(ny * inv * 0.5 + 0.5, 0.0, 1.0)
        out_px[:, :, 2] = np.clip(nz * inv * 0.5 + 0.5, 0.0, 1.0)
        out_px[:, :, 3] = 1.0
        n_img.pixels.foreach_set(out_px.ravel())
        n_img.filepath_raw = str(TEMP_DIR / "lunar_meteor_nor.png")
        n_img.file_format = "PNG"
        n_img.save()
        bpy.data.images.remove(n_img)
        bpy.data.images.remove(mt)

    print("Extracted regolith maps + earth night PNG to", TEMP_DIR, flush=True)


def sample_terrain_surface(bvh, x, y, fallback_z=0.0):
    origin = Vector((float(x), float(y), 120.0))
    hit, normal, _, _ = bvh.ray_cast(origin, Vector((0.0, 0.0, -1.0)), 260.0)
    if hit is not None:
        return hit.copy(), normal.copy()
    return Vector((float(x), float(y), fallback_z)), Vector((0.0, 0.0, 1.0))


def build_lunar_path_samples(bvh):
    ctrl_xy = [
        (24.0, -70.0),
        (17.5, -50.0),
        (8.0, -34.0),
        (-3.5, -22.5),
        (-15.5, -14.5),
        (-24.8, -8.3),
    ]
    dense = []
    pts = [Vector(ctrl_xy[0])] + [Vector(p) for p in ctrl_xy] + [Vector(ctrl_xy[-1])]
    segs = len(ctrl_xy) - 1
    steps_per_seg = 24
    for i in range(segs):
        p0, p1, p2, p3 = pts[i], pts[i + 1], pts[i + 2], pts[i + 3]
        for s in range(steps_per_seg):
            t = s / steps_per_seg
            t2, t3 = t * t, t * t * t
            p = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            dense.append((float(p.x), float(p.y)))
    dense.append(ctrl_xy[-1])
    path_3d = []
    for x, y in dense:
        hit, nrm = sample_terrain_surface(bvh, x, y)
        path_3d.append((hit, nrm))
    return path_3d


def dist_to_path_2d(xy_grid, path_xy):
    P = path_xy[:-1]
    Q = path_xy[1:]
    D = Q - P
    len2 = np.sum(D * D, axis=1) + 1e-12
    N = xy_grid.shape[0]
    min_d2 = np.full(N, 1e12, dtype=np.float32)
    min_s = np.zeros(N, dtype=np.float32)
    signed_d = np.zeros(N, dtype=np.float32)
    seg_len = np.sqrt(len2)
    cum_len = np.concatenate(([0.0], np.cumsum(seg_len))).astype(np.float32)
    for start in range(0, N, 4096):
        pts = xy_grid[start : start + 4096]
        diff = pts[:, None, :] - P[None, :, :]
        t = np.clip(np.sum(diff * D[None, :, :], axis=2) / len2[None, :], 0.0, 1.0)
        proj = P[None, :, :] + t[:, :, None] * D[None, :, :]
        delta = pts[:, None, :] - proj
        d2 = np.sum(delta * delta, axis=2)
        best = np.argmin(d2, axis=1)
        idx = np.arange(len(pts))
        md2 = d2[idx, best]
        min_d2[start : start + len(pts)] = md2
        min_s[start : start + len(pts)] = cum_len[best] + t[idx, best] * seg_len[best]
        tan = D[best] / (seg_len[best][:, None] + 1e-9)
        dl = delta[idx, best]
        cross = tan[:, 0] * dl[:, 1] - tan[:, 1] * dl[:, 0]
        signed_d[start : start + len(pts)] = np.sqrt(md2) * np.where(cross >= 0.0, 1.0, -1.0)
    return np.sqrt(min_d2), signed_d, min_s, float(cum_len[-1])


def create_highres_terrain(bvh, path_3d, moon_center, moon_radius):
    # High-detail 385x385 adaptive grid (~148k verts, ~295k quads) focused tightly on the crater,
    # secondary craters, and foreground rock outcrops (0.28-0.45m spacing in core frustum)
    n_grid = 385
    u = np.linspace(-1.0, 1.0, n_grid, dtype=np.float64)
    v = np.linspace(-1.0, 1.0, n_grid, dtype=np.float64)
    wx = np.sign(u) * (0.44 * np.abs(u) + 0.56 * (np.abs(u) ** 1.85))
    wy = np.sign(v) * (0.40 * np.abs(v) + 0.60 * (np.abs(v) ** 1.85))
    xs = np.clip(-10.0 + np.where(wx >= 0.0, wx * 121.0, wx * 101.0), -111.5, 111.5)
    ys = np.clip(-18.0 + np.where(wy >= 0.0, wy * 163.0, wy * 59.5), -77.5, 145.5)

    w, h = len(xs), len(ys)
    xx, yy = np.meshgrid(xs, ys)
    flat_xy = np.stack((xx.ravel(), yy.ravel()), axis=1).astype(np.float32)
    z_arr = np.empty(w * h, dtype=np.float32)
    for i, (x, y) in enumerate(flat_xy):
        hit, _ = sample_terrain_surface(bvh, x, y, 0.0)
        z_arr[i] = hit.z

    path_xy = np.array([(p.x, p.y) for p, _ in path_3d], dtype=np.float32)
    _, signed_d, s_along, total_len = dist_to_path_2d(flat_xy, path_xy)
    fade_ends = np.clip(s_along / 3.5, 0.0, 1.0) * np.clip((total_len - s_along) / 2.2, 0.0, 1.0)
    tire_l = np.exp(-((signed_d - 0.72) / 0.24) ** 2)
    tire_r = np.exp(-((signed_d + 0.72) / 0.24) ** 2)
    berm = 0.015 * (
        np.exp(-((signed_d - 1.06) / 0.20) ** 2) + np.exp(-((signed_d + 1.06) / 0.20) ** 2)
    )
    z_arr += fade_ends * (-0.048 * (tire_l + tire_r) + berm)

    coords = np.stack((flat_xy[:, 0], flat_xy[:, 1], z_arr), axis=-1)
    index = np.arange(w * h, dtype=np.int32).reshape(h, w)
    quads = [
        np.stack((index[:-1, :-1], index[:-1, 1:], index[1:, 1:], index[1:, :-1]), axis=-1).reshape(-1, 4)
    ]

    boundary = np.concatenate((index[0, :], index[1:, -1], index[-1, -2::-1], index[-2:0:-1, 0]))
    unit = (coords[boundary] - moon_center) / moon_radius
    axis = unit.mean(axis=0)
    axis /= np.linalg.norm(axis)
    theta = np.arccos(np.clip(unit @ axis, -1.0, 1.0))
    outward = unit - np.outer(unit @ axis, axis)
    outward /= np.linalg.norm(outward, axis=1)[:, None]
    positions = [coords]
    old = boundary
    cursor = len(coords)
    for step in range(1, 13):
        frac = (step / 12.0) ** 1.35
        phi = theta + (math.pi * 0.72 - theta) * frac
        ring = moon_center + moon_radius * (np.outer(np.cos(phi), axis) + np.sin(phi)[:, None] * outward)
        positions.append(ring.astype(np.float32))
        new = np.arange(cursor, cursor + len(boundary), dtype=np.int32)
        cursor += len(new)
        quads.append(np.stack((old, new, np.roll(new, -1), np.roll(old, -1)), axis=1))
        old = new

    xyz = np.concatenate(positions)
    quadrangles = np.concatenate(quads)
    mesh = bpy.data.meshes.new("Lunar_Terrain_Mesh")
    mesh.vertices.add(len(xyz))
    mesh.vertices.foreach_set("co", (xyz - moon_center.astype(np.float32)).ravel())
    loops = quadrangles.ravel()
    starts = np.arange(0, len(quadrangles) * 4, 4, dtype=np.int32)
    mesh.loops.add(len(loops))
    mesh.loops.foreach_set("vertex_index", loops)
    mesh.polygons.add(len(quadrangles))
    mesh.polygons.foreach_set("loop_start", starts)
    mesh.polygons.foreach_set("loop_total", np.full(len(quadrangles), 4, dtype=np.int32))
    mesh.polygons.foreach_set("use_smooth", np.ones(len(quadrangles), dtype=bool))
    mesh.update(calc_edges=True)

    uv_layer = mesh.uv_layers.new(name="LunarBakeUV", do_init=False)
    patch_count = w * h
    u_norm = np.empty(len(xyz), dtype=np.float32)
    v_norm = np.empty(len(xyz), dtype=np.float32)
    u_norm[:patch_count] = 0.5 + (xyz[:patch_count, 0] / 112.0) * 0.40
    v_norm[:patch_count] = 0.5 + ((xyz[:patch_count, 1] - 34.0) / 112.0) * 0.40

    ring_len = len(boundary)
    b_dx = coords[boundary, 0] / 112.0
    b_dy = (coords[boundary, 1] - 34.0) / 112.0
    for step in range(1, 13):
        s0 = patch_count + (step - 1) * ring_len
        s1 = s0 + ring_len
        scale = 0.40 * (1.0 + 0.20 * (step / 12.0))
        u_norm[s0:s1] = 0.5 + b_dx * scale
        v_norm[s0:s1] = 0.5 + b_dy * scale

    uv_pts = np.stack((u_norm, v_norm), axis=-1).astype(np.float32)
    uv_layer.data.foreach_set("uv", uv_pts[loops].ravel())

    ob = bpy.data.objects.new("Lunar_Terrain", mesh)
    ob.location = Vector(moon_center.tolist())
    bpy.context.scene.collection.objects.link(ob)
    return ob, path_xy


def bake_terrain_textures(src_obj, low_obj, path_xy):
    TEMP_DIR.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    bake_res = 2048

    mat = bpy.data.materials.new("Lunar_Regolith_PBR")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.94
    bsdf.inputs["Specular IOR Level"].default_value = 0.16
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    albedo_img = bpy.data.images.new("Lunar_Albedo", width=bake_res, height=bake_res, alpha=False, float_buffer=False)
    albedo_img.colorspace_settings.name = "sRGB"
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = albedo_img
    nt.nodes.active = tex_node
    low_obj.data.materials.append(mat)

    bpy.ops.object.select_all(action="DESELECT")
    src_obj.select_set(True)
    low_obj.select_set(True)
    bpy.context.view_layer.objects.active = low_obj

    scene.cycles.samples = 16
    scene.cycles.use_denoising = False
    scene.render.bake.use_selected_to_active = True
    scene.render.bake.cage_extrusion = 2.0
    scene.render.bake.max_ray_distance = 4.5
    scene.render.bake.margin = 8
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True

    src_mat = src_obj.data.materials[0]
    bsdf_src = next(n for n in src_mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    soil_node = next((n for n in src_mat.node_tree.nodes if n.label == "Soil reflectance"), None)
    if soil_node is not None:
        src_mat.node_tree.links.new(soil_node.outputs[0], bsdf_src.inputs["Base Color"])

    print("Baking lunar albedo (2048x2048)...", flush=True)
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})

    normal_img = bpy.data.images.new("Lunar_Normal", width=bake_res, height=bake_res, alpha=False, float_buffer=False)
    normal_img.colorspace_settings.name = "Non-Color"
    tex_node.image = normal_img
    print("Baking high-to-low normal map from 1.55M poly surface (2048x2048)...", flush=True)
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")

    iu, iv = np.meshgrid(
        np.linspace(0.0, 1.0, bake_res, endpoint=False) + 0.5 / bake_res,
        np.linspace(0.0, 1.0, bake_res, endpoint=False) + 0.5 / bake_res,
    )
    wx = (iu - 0.5) * 280.0
    wy = (iv - 0.5) * 280.0 + 34.0
    in_patch = (np.abs(iu - 0.5) < 0.40) & (np.abs(iv - 0.5) < 0.40)
    valid = in_patch & (np.abs(wx) < 60.0) & (wy > -78.0) & (wy < 25.0)
    idx_valid = np.flatnonzero(valid.ravel())
    pts_xy = np.stack((wx.ravel()[idx_valid], wy.ravel()[idx_valid]), axis=1).astype(np.float32)
    _, signed_d, s_along, total_len = dist_to_path_2d(pts_xy, path_xy)
    fade = np.clip(s_along / 3.5, 0.0, 1.0) * np.clip((total_len - s_along) / 2.2, 0.0, 1.0)
    track = fade * (np.exp(-((signed_d - 0.72) / 0.22) ** 2) + np.exp(-((signed_d + 0.72) / 0.22) ** 2))
    tread = fade * np.sin(s_along * 16.0) * (np.exp(-((signed_d - 0.72) / 0.16) ** 2) + np.exp(-((signed_d + 0.72) / 0.16) ** 2))

    a_buf = np.empty(bake_res * bake_res * 4, dtype=np.float32)
    albedo_img.pixels.foreach_get(a_buf)
    a_px = a_buf.reshape(-1, 4)
    skirt_idx = np.flatnonzero((~in_patch).ravel())
    a_px[skirt_idx, :3] = (0.21, 0.208, 0.202)
    a_px[idx_valid, :3] *= (1.0 - 0.24 * track[:, None])
    albedo_img.pixels.foreach_set(a_buf)
    albedo_path = TEMP_DIR / "lunar_albedo.png"
    albedo_img.filepath_raw = str(albedo_path)
    albedo_img.file_format = "PNG"
    albedo_img.save()
    albedo_img.pack()

    n_buf = np.empty(bake_res * bake_res * 4, dtype=np.float32)
    normal_img.pixels.foreach_get(n_buf)
    n_px = n_buf.reshape(-1, 4)
    n_px[skirt_idx, :3] = (0.5, 0.5, 1.0)
    n_px[idx_valid, 1] = np.clip(n_px[idx_valid, 1] + tread * 0.06, 0.0, 1.0)
    normal_img.pixels.foreach_set(n_buf)
    normal_path = TEMP_DIR / "lunar_normal.png"
    normal_img.filepath_raw = str(normal_path)
    normal_img.file_format = "PNG"
    normal_img.save()
    normal_img.pack()

    tex_col = nt.nodes.new("ShaderNodeTexImage")
    tex_col.image = albedo_img
    nt.links.new(tex_col.outputs["Color"], bsdf.inputs["Base Color"])

    tex_nrm = nt.nodes.new("ShaderNodeTexImage")
    tex_nrm.image = normal_img
    nrm_node = nt.nodes.new("ShaderNodeNormalMap")
    nrm_node.uv_map = "LunarBakeUV"
    nrm_node.inputs["Strength"].default_value = 0.90
    nt.links.new(tex_nrm.outputs["Color"], nrm_node.inputs["Color"])
    nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])
    nt.nodes.remove(tex_node)


def build_beacons(bvh, path_3d, owner):
    titan = bpy.data.materials.new("Lunar_Beacon_Mast")
    titan.use_nodes = True
    bsdf = titan.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.48, 0.50, 0.49, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.72
    bsdf.inputs["Roughness"].default_value = 0.34

    glow = bpy.data.materials.new("Lunar_Beacon_Glow")
    glow.use_nodes = True
    gb = glow.node_tree.nodes.get("Principled BSDF")
    gb.inputs["Base Color"].default_value = (1.0, 0.72, 0.35, 1.0)
    gb.inputs["Emission Color"].default_value = (1.0, 0.72, 0.35, 1.0)
    gb.inputs["Emission Strength"].default_value = 2.6
    gb.inputs["Roughness"].default_value = 0.25

    pts = [p for p, _ in path_3d]
    cum = [0.0]
    for i in range(1, len(pts)):
        cum.append(cum[-1] + (pts[i].xy - pts[i - 1].xy).length)
    total = cum[-1]
    beacon_world_positions = []
    bm_mast = bmesh.new()
    bm_glow = bmesh.new()

    targets = [4.0 + (total - 9.0) * (k / 8.0) for k in range(9)]
    for k, target_s in enumerate(targets):
        idx = next((i for i in range(len(cum) - 1) if cum[i + 1] >= target_s), len(pts) - 2)
        denom = max(1e-6, cum[idx + 1] - cum[idx])
        u = (target_s - cum[idx]) / denom
        center_p = pts[idx].lerp(pts[idx + 1], u)
        tangent = (pts[idx + 1].xy - pts[idx].xy).normalized()
        side = Vector((tangent.y, -tangent.x))
        sign = 1.0 if k % 2 == 0 else -1.0
        bx = center_p.x + side.x * 1.65 * sign
        by = center_p.y + side.y * 1.65 * sign
        ground_p, _ = sample_terrain_surface(bvh, bx, by, center_p.z)

        m_base = Matrix.Translation((ground_p.x, ground_p.y, ground_p.z + 0.015))
        bmesh.ops.create_cone(
            bm_mast, cap_ends=True, cap_tris=False, segments=8, radius1=0.14, radius2=0.09, depth=0.05, matrix=m_base
        )
        m_pole = Matrix.Translation((ground_p.x, ground_p.y, ground_p.z + 0.28))
        bmesh.ops.create_cone(
            bm_mast, cap_ends=True, cap_tris=False, segments=6, radius1=0.028, radius2=0.022, depth=0.52, matrix=m_pole
        )
        head_z = ground_p.z + 0.56
        m_head = Matrix.Translation((ground_p.x, ground_p.y, head_z))
        bmesh.ops.create_uvsphere(bm_glow, u_segments=8, v_segments=6, radius=0.055, matrix=m_head)
        beacon_world_positions.append(blender_to_three((ground_p.x, ground_p.y, head_z)))

    for name, bm, mat in [
        ("Lunar_Path_Masts", bm_mast, titan),
        ("Lunar_Path_Beacons", bm_glow, glow),
    ]:
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(mat)
        ob = bpy.data.objects.new(name, mesh)
        owner.objects.link(ob)

    return beacon_world_positions


def bake_breccia_vertex_colors(mesh, seed_offset=0):
    # Match terrain.py breccia() noise ramp: dark basalt (.115) -> pale feldspar (.38)
    col_attr = mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    seed_vec = Vector((seed_offset * 3.7, seed_offset * 1.9, seed_offset * 5.3))
    vert_cols = []
    for v in mesh.vertices:
        n = noise.noise(v.co * 2.8 + seed_vec) * 0.5 + 0.5
        t = min(1.0, max(0.0, (n - 0.15) / (0.84 - 0.15)))
        c = 0.115 + (0.38 - 0.115) * t
        vert_cols.append((c, c * 0.99, c * 0.96, 1.0))
    loop_cols = [0.0] * (len(mesh.loops) * 4)
    for i, lp in enumerate(mesh.loops):
        rgba = vert_cols[lp.vertex_index]
        loop_cols[i * 4 : i * 4 + 4] = rgba
    col_attr.data.foreach_set("color", loop_cols)


def export_rock_prototypes_and_instances(path_xy, export_col):
    scatter_ob = bpy.data.objects.get("02  Impact ejecta / 碎石分布")
    if scatter_ob is None:
        return
    library = sorted(bpy.data.collections["岩样 • Basalt fracture library"].objects, key=lambda o: o.name)
    mesh_data = scatter_ob.data
    n = len(mesh_data.vertices)
    co = np.empty(3 * n, dtype=np.float32)
    mesh_data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    scales = np.empty(3 * n, dtype=np.float32)
    mesh_data.attributes["Rock scale"].data.foreach_get("vector", scales)
    scales = scales.reshape(-1, 3)
    rots = np.empty(3 * n, dtype=np.float32)
    mesh_data.attributes["Rock rotation"].data.foreach_get("vector", rots)
    rots = rots.reshape(-1, 3)
    specimens = np.empty(n, dtype=np.int32)
    mesh_data.attributes["Rock specimen"].data.foreach_get("value", specimens)

    # Filter visible rocks in wide camera+drag frustum with rad >= 0.05m (plus all 4 registered landmarks)
    cam = bpy.context.scene.camera
    cam_loc = np.array(cam.location[:], dtype=np.float32)
    fwd = np.array([0.0, math.cos(math.radians(18.05)), -math.sin(math.radians(18.05))], dtype=np.float32)
    right = np.array([1.0, 0.0, 0.0], dtype=np.float32)
    up = np.array([0.0, math.sin(math.radians(18.05)), math.cos(math.radians(18.05))], dtype=np.float32)

    rel = co - cam_loc
    d = rel @ fwd
    u = (rel @ right) / np.maximum(d, 1.0)
    v = (rel @ up) / np.maximum(d, 1.0)
    rad = np.maximum(scales[:, 0], scales[:, 1])

    d_path, _, _, _ = dist_to_path_2d(co[:, :2].astype(np.float32), path_xy)
    landmarks = np.zeros(n, dtype=bool)
    landmarks[-4:] = True

    vis = (d > 6.0) & (np.abs(u) < 0.65) & (v > -0.45) & (v < 0.45) & (d_path > 1.75) & (rad >= 0.05)
    keep = np.flatnonzero(landmarks | vis)
    print(f"Exporting {len(keep)} instanced rocks (out of {n} raw)", flush=True)

    # Prepare materials
    breccia_mat = bpy.data.materials.new("Lunar_Rock_Breccia_VCol")
    breccia_mat.use_nodes = True
    nt_b = breccia_mat.node_tree
    bp = nt_b.nodes.get("Principled BSDF")
    bp.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bp.inputs["Roughness"].default_value = 0.89
    bp.inputs["Specular IOR Level"].default_value = 0.2
    vc_node = nt_b.nodes.new("ShaderNodeVertexColor")
    vc_node.layer_name = "Col"
    nt_b.links.new(vc_node.outputs["Color"], bp.inputs["Base Color"])

    proto_col = bpy.data.collections.new("Lunar_Rock_Prototypes")
    export_col.children.link(proto_col)
    proto_root = bpy.data.objects.new("Lunar_Rock_Prototypes", None)
    export_col.objects.link(proto_root)

    # Build 14 prototypes:
    # 0..3: scanned moon_rock_01/03/05/07 (~1150 tris each, monochrome 512 diff + 512 normal)
    # 4..9: 6 medium breccia archetypes (~240 tris each, vertex-colored fractured basalt)
    # 10..13: 4 small gravel pebble archetypes (~56 tris each, vertex-colored)
    scan_libs = [o for o in library if o.name.startswith("Photogrammetry")]
    breccia_libs = [o for o in library if not o.name.startswith("Photogrammetry")]

    proto_names = []
    # Scanned 0..3
    for idx, lib_ob in enumerate(scan_libs):
        src_mat = lib_ob.data.materials[0]
        new_mat = bpy.data.materials.new(f"Lunar_ScanRock_{idx}")
        new_mat.use_nodes = True
        nt = new_mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Roughness"].default_value = 0.90
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        diff_im = next((nd.image for nd in src_mat.node_tree.nodes if nd.type == "TEX_IMAGE" and "diff" in nd.image.name), None)
        nor_im = next((nd.image for nd in src_mat.node_tree.nodes if nd.type == "TEX_IMAGE" and "nor" in nd.image.name), None)
        if diff_im:
            bw_im = diff_im.copy()
            bw_im.scale(512, 512)
            px = np.empty(512 * 512 * 4, dtype=np.float32)
            bw_im.pixels.foreach_get(px)
            rgba = px.reshape(-1, 4)
            lum = 0.2126 * rgba[:, 0] + 0.7152 * rgba[:, 1] + 0.0722 * rgba[:, 2]
            rgba[:, 0] = lum
            rgba[:, 1] = lum * 0.995
            rgba[:, 2] = lum * 0.985
            bw_im.pixels.foreach_set(px)
            bw_path = TEMP_DIR / f"{diff_im.name}_gray.png"
            bw_im.filepath_raw = str(bw_path)
            bw_im.file_format = "PNG"
            bw_im.save()
            bw_im.pack()
            t = nt.nodes.new("ShaderNodeTexImage")
            t.image = bw_im
            nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if nor_im:
            n_im = nor_im.copy()
            n_im.scale(512, 512)
            n_path = TEMP_DIR / f"{nor_im.name}_512.png"
            n_im.filepath_raw = str(n_path)
            n_im.file_format = "PNG"
            n_im.save()
            n_im.colorspace_settings.name = "Non-Color"
            n_im.pack()
            tn = nt.nodes.new("ShaderNodeTexImage")
            tn.image = n_im
            nm = nt.nodes.new("ShaderNodeNormalMap")
            nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
            nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

        me = lib_ob.data.copy()
        name = f"RockProto_scan_{idx}"
        proto_names.append(name)
        ob = bpy.data.objects.new(name, me)
        ob.parent = proto_root
        export_col.objects.link(ob)
        dec = ob.modifiers.new("Dec", "DECIMATE")
        dec.ratio = min(1.0, 1200.0 / max(1, len(me.polygons)))
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.modifier_apply(modifier=dec.name)
        me.materials.clear()
        me.materials.append(new_mat)

    # Medium breccia 4..9
    for idx in range(6):
        lib_ob = breccia_libs[idx]
        me = lib_ob.data.copy()
        name = f"RockProto_breccia_{idx}"
        proto_names.append(name)
        ob = bpy.data.objects.new(name, me)
        ob.parent = proto_root
        export_col.objects.link(ob)
        dec = ob.modifiers.new("Dec", "DECIMATE")
        dec.ratio = min(1.0, 240.0 / max(1, len(me.polygons)))
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.modifier_apply(modifier=dec.name)
        me.materials.clear()
        me.materials.append(breccia_mat)
        bake_breccia_vertex_colors(me, idx + 1)

    # Pebble breccia 10..13
    for idx in range(4):
        lib_ob = breccia_libs[6 + idx]
        me = lib_ob.data.copy()
        name = f"RockProto_pebble_{idx}"
        proto_names.append(name)
        ob = bpy.data.objects.new(name, me)
        ob.parent = proto_root
        export_col.objects.link(ob)
        dec = ob.modifiers.new("Dec", "DECIMATE")
        dec.ratio = min(1.0, 56.0 / max(1, len(me.polygons)))
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.modifier_apply(modifier=dec.name)
        me.materials.clear()
        me.materials.append(breccia_mat)
        bake_breccia_vertex_colors(me, idx + 20)

    # Map library specimen index -> prototype index 0..13
    buckets = [[] for _ in range(14)]
    first_scan_idx = next(i for i, o in enumerate(library) if o.name.startswith("Photogrammetry"))
    for pt_idx in keep:
        spec = int(specimens[pt_idx])
        r_size = float(rad[pt_idx])
        is_lm = bool(landmarks[pt_idx])
        cam_dist = float(max(1.0, d[pt_idx]))
        score = 1e6 if is_lm else (r_size * 100.0 / cam_dist)
        if spec >= first_scan_idx:
            p_idx = spec - first_scan_idx
        elif r_size >= 0.095:
            p_idx = 4 + (spec % 6)
        else:
            p_idx = 10 + (spec % 4)
        buckets[p_idx].append((score, pt_idx))

    # Write compact binary lunar_rocks.bin sorted by visual score descending inside each bucket
    OUT_ROCKS_BIN.parent.mkdir(parents=True, exist_ok=True)
    counts = []
    packed_floats = []
    for p_idx, items in enumerate(buckets):
        items.sort(key=lambda pair: -pair[0])
        counts.append(len(items))
        for _, pt_idx in items:
            px, py, pz = float(co[pt_idx, 0]), float(co[pt_idx, 1]), float(co[pt_idx, 2])
            q = Euler(rots[pt_idx].tolist(), "XYZ").to_quaternion()  # w, x, y, z
            sx, sy, sz = float(scales[pt_idx, 0]), float(scales[pt_idx, 1]), float(scales[pt_idx, 2])
            # Convert Blender Z-up -> Three.js Y-up (x, z, -y)
            packed_floats.extend([
                px, pz, -py,
                float(q.x), float(q.z), float(-q.y), float(q.w),
                sx, sz, sy,
            ])

    total_rocks = sum(counts)
    header = struct.pack(f"<{2 + len(counts)}I", len(counts), total_rocks, *counts)
    body = np.array(packed_floats, dtype=np.float32).tobytes()
    OUT_ROCKS_BIN.write_bytes(header + body)
    print(f"Wrote {OUT_ROCKS_BIN}: {total_rocks} rocks across {counts}, {OUT_ROCKS_BIN.stat().st_size} bytes", flush=True)


def clean_station_materials_and_geometry(station_cols):
    glass_mats = {}
    for v in (1, 2):
        gm = bpy.data.materials.new(f"Lunar_Glazing_{v}")
        gm.use_nodes = True
        gm.blend_method = "BLEND"
        bsdf = gm.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = (0.78, 0.85, 0.80, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.14 if v == 1 else 0.17
        bsdf.inputs["IOR"].default_value = 1.48
        bsdf.inputs["Alpha"].default_value = 0.34 if v == 1 else 0.38
        bsdf.inputs["Emission Color"].default_value = (1.0, 0.68, 0.32, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 0.16
        glass_mats[f"Optical laminate / pane {v}"] = gm

    for mat in list(bpy.data.materials):
        if not mat.use_nodes or mat.name in glass_mats:
            continue
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None:
            continue
        for inp_name in ("Base Color", "Normal", "Roughness"):
            inp = bsdf.inputs.get(inp_name)
            if inp and inp.is_linked:
                src = inp.links[0].from_node
                if src.type not in ("TEX_IMAGE", "NORMAL_MAP"):
                    for l in list(inp.links):
                        mat.node_tree.links.remove(l)
        if "Crop foliage" in mat.name:
            bsdf.inputs["Emission Strength"].default_value = 0.16

    station_objs = []
    for col_name in station_cols:
        col = bpy.data.collections.get(col_name)
        if col:
            station_objs.extend(list(col.objects))

    bpy.ops.object.select_all(action="DESELECT")
    for ob in list(station_objs):
        if ob.type == "LIGHT":
            bpy.data.objects.remove(ob, do_unlink=True)
            continue
        for slot in ob.material_slots:
            if slot.material and slot.material.name in glass_mats:
                slot.material = glass_mats[slot.material.name]

        if ob.type == "CURVE":
            ob.data.resolution_u = 4
            ob.data.bevel_resolution = 2
            bpy.context.view_layer.objects.active = ob
            ob.select_set(True)
            bpy.ops.object.convert(target="MESH")
            ob.select_set(False)
        elif ob.type == "MESH":
            for mod in list(ob.modifiers):
                bpy.context.view_layer.objects.active = ob
                try:
                    bpy.ops.object.modifier_apply(modifier=mod.name)
                except RuntimeError:
                    ob.modifiers.remove(mod)
            if "leaf canopies" in ob.name:
                dec = ob.modifiers.new("LeafDec", "DECIMATE")
                dec.ratio = 0.65
                bpy.context.view_layer.objects.active = ob
                bpy.ops.object.modifier_apply(modifier=dec.name)


def main():
    blend_path = Path(r"H:\appdata\H\cbd\月面农研站\亚洲视角\月面农研站-亚洲晨昏线.blend")
    bpy.ops.wm.open_mainfile(filepath=str(blend_path))
    scene = bpy.context.scene
    setup_gpu(scene)

    extract_earth_and_regolith_maps()

    src_terrain = bpy.data.objects["01  月球 / 球面与古陨坑"]
    moon_center = np.array(src_terrain.location[:], dtype=np.float64)
    moon_radius = float(src_terrain["Surface radius (scene units)"])

    deps = bpy.context.evaluated_depsgraph_get()
    eval_ob = src_terrain.evaluated_get(deps)
    bm_src = bmesh.new()
    bm_src.from_mesh(eval_ob.data)
    bmesh.ops.transform(bm_src, matrix=src_terrain.matrix_world, verts=bm_src.verts)
    bvh = BVHTree.FromBMesh(bm_src)
    bm_src.free()

    path_3d = build_lunar_path_samples(bvh)
    path_three = [blender_to_three(p) for p, _ in path_3d]

    high_terrain, path_xy = create_highres_terrain(bvh, path_3d, moon_center, moon_radius)
    bake_terrain_textures(src_terrain, high_terrain, path_xy)

    export_col = bpy.data.collections.new("Lunar_Export_Root")
    scene.collection.children.link(export_col)
    for c in list(high_terrain.users_collection):
        c.objects.unlink(high_terrain)
    export_col.objects.link(high_terrain)

    beacons_three = build_beacons(bvh, path_3d, export_col)
    export_rock_prototypes_and_instances(path_xy, export_col)

    station_cols = [
        "01  农业温室 / Crop biomes",
        "02  工作舱 / Pressure habitats",
        "03  对接通道 / Passageways",
        "04  光伏与通信 / Power and communications",
    ]
    clean_station_materials_and_geometry(station_cols)
    for col_name in station_cols:
        col = bpy.data.collections.get(col_name)
        if col:
            for ob in list(col.objects):
                if ob.type == "MESH":
                    for c in list(ob.users_collection):
                        c.objects.unlink(ob)
                    export_col.objects.link(ob)

    bpy.ops.object.select_all(action="DESELECT")
    total_polys = 0
    for ob in export_col.objects:
        ob.select_set(True)
        if ob.type == "MESH":
            total_polys += len(ob.data.polygons)
    print(f"Exporting {len(export_col.objects)} objects, {total_polys} polygons to {OUT_RAW}", flush=True)

    OUT_RAW.parent.mkdir(parents=True, exist_ok=True)
    OUT_PACKED.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_RAW),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_normals=True,
        export_tangents=False,
        export_texcoords=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_yup=True,
        export_lights=False,
        export_cameras=False,
    )
    OUT_PACKED.write_bytes(OUT_RAW.read_bytes())

    path_meta = REPO / "src" / "earth" / "lunar_path.json"
    stride = max(1, len(path_three) // 24)
    sampled_path = path_three[::stride]
    if sampled_path[-1] != path_three[-1]:
        sampled_path.append(path_three[-1])
    path_meta.write_text(
        json.dumps({"path": sampled_path, "beacons": beacons_three}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print("Saved lunar path metadata:", path_meta, "pts:", len(sampled_path), "beacons:", len(beacons_three), flush=True)
    print("Raw GLB bytes:", OUT_RAW.stat().st_size, flush=True)


if __name__ == "__main__":
    main()
