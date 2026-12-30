"""Builds the runtime soldier from the CC0 Quaternius source packs.

Usage:  python scripts/build-soldier.py            (needs numpy, scipy, Pillow, Node + npm)
        --no-textures            rebuild only the geometry
        --uniforms [variant ...] repaint only the colour atlases (all, or the ones named)
Input:  models/Universal Base Characters[Standard]  (body)
        models/Universal Animation Library[Standard] (clips)
Output: models/characters/soldier.glb               body + gear pieces x 3 detail levels, 23 bones, clips
        models/characters/soldier_<variant>.jpg     colour atlas (left half body, right half 4x4 gear swatches)
        models/characters/soldier_normal.jpg        shared normal atlas (green follows +v, i.e. down the image)

The source body is nearly unclothed, so the uniform is made here: covered areas are smoothed and
inflated, gear is wrapped around the result, and camouflage is painted in 3D so seams never show.
Units are metres, +Z forward, so the character's right hand is at -X. """
import json
import os
import struct
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACK = os.path.join(ROOT, 'models', 'Universal Base Characters[Standard]', 'Base Characters', 'Godot - UE')
ANIM = os.path.join(ROOT, 'models', 'Universal Animation Library[Standard]', 'Unreal-Godot', 'UAL1_Standard.glb')
OUT = os.path.join(ROOT, 'models', 'characters')
WORK = os.path.join(ROOT, '.cache', 'soldier')
SIZE = 1024  # Atlas height; the atlas is twice as wide

CLIPS = ['Idle_Loop', 'Idle_Talking_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop']
LODS = [(0.62, 0.004), (0.24, 0.015), (0.085, 0.06)]  # (share of triangles kept, error limit)

# ---------------------------------------------------------------- glTF reading
CT = {5120: 'i1', 5121: 'u1', 5122: 'i2', 5123: 'u2', 5125: 'u4', 5126: 'f4'}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def load_gltf(path):
    if path.endswith('.glb'):
        raw = open(path, 'rb').read()
        n = struct.unpack('<I', raw[12:16])[0]
        g, bufs = json.loads(raw[20:20 + n]), [raw[28 + n:]]
    else:
        g = json.load(open(path))
        bufs = [open(os.path.join(os.path.dirname(path), b['uri']), 'rb').read() for b in g['buffers']]

    def acc(i):
        a = g['accessors'][i]
        v = g['bufferViews'][a['bufferView']]
        dt, n = np.dtype('<' + CT[a['componentType']]), NC[a['type']]
        w = dt.itemsize * n
        st = v.get('byteStride', w)
        flat = np.frombuffer(bufs[v['buffer']], np.uint8, st * (a['count'] - 1) + w, v.get('byteOffset', 0) + a.get('byteOffset', 0))
        r = np.lib.stride_tricks.as_strided(flat, (a['count'], w), (st, 1)).copy().view(dt).reshape(a['count'], n)
        return r.astype('f4') / np.iinfo(dt).max if a.get('normalized') else r
    return g, acc


def quat_mat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def trs(t, q):
    m = np.eye(4)
    m[:3, :3], m[:3, 3] = quat_mat(q), t
    return m


body_g, body_acc = load_gltf(os.path.join(PACK, 'Superhero_Male_FullBody.gltf'))
anim_g, anim_acc = load_gltf(ANIM)
nodes = body_g['nodes']
index = {n['name']: i for i, n in enumerate(nodes)}
parent = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
REST = {n['name']: (np.array(n.get('translation', [0, 0, 0]), float), np.array(n.get('rotation', [0, 0, 0, 1]), float)) for n in nodes}
BONES = ['root', 'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head',
         'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r',
         'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r']
B = {n: i for i, n in enumerate(BONES)}
PARENT = {n: nodes[parent[index[n]]]['name'] if n != 'root' else None for n in BONES}


def fk(pose):
    """World matrix of every source joint; `pose` overrides (translation, rotation) by name."""
    out = {}

    def world(name):
        if name not in out:
            t, q = pose.get(name, REST[name])
            p = parent.get(index[name])
            m = trs(t, q)
            out[name] = m if p is None or nodes[p]['name'] == 'Armature' else world(nodes[p]['name']) @ m
        return out[name]
    for n in REST:
        if n in B or '_0' in n or 'leaf' in n:
            world(n)
    return out


REST_W = fk({})

# ---------------------------------------------------------------- clips
anim_names = [n.get('name') for n in anim_g['nodes']]
anim_rest_hip = np.array(anim_g['nodes'][anim_names.index('pelvis')]['translation'])


def read_clip(name):
    a = next(x for x in anim_g['animations'] if x['name'] == name)
    out = {}
    for c in a['channels']:
        s = a['samplers'][c['sampler']]
        out[(anim_names[c['target']['node']], c['target']['path'])] = (anim_acc(s['input'])[:, 0], anim_acc(s['output']))
    return out


def clip_at(clip, bone, path, t):
    ts, vs = clip[(bone, path)]
    i = min(np.searchsorted(ts, t), len(ts) - 1)
    if i == 0 or ts[i] == t:
        v = vs[i]
    else:
        f = (t - ts[i - 1]) / (ts[i] - ts[i - 1])
        b = vs[i] if np.dot(vs[i], vs[i - 1]) >= 0 or path != 'rotation' else -vs[i]
        v = vs[i - 1] * (1 - f) + b * f
    return v / np.linalg.norm(v) if path == 'rotation' else v


# ---------------------------------------------------------------- body geometry
def read_mesh(i):
    p = body_g['meshes'][i]['primitives'][0]
    a = p['attributes']
    return [body_acc(a[k]).astype(float) for k in ('POSITION', 'TEXCOORD_0')] + [body_acc(a['JOINTS_0']).astype(int), body_acc(a['WEIGHTS_0']).astype(float), body_acc(p['indices']).reshape(-1, 3).astype(int)]


src_joints = [nodes[j]['name'] for j in body_g['skins'][0]['joints']]


def to_bone(name):
    while name not in B:
        name = nodes[parent[index[name]]]['name']
    return B[name]


def remap(j, w):
    """65 source joints -> dense weights over our 23 bones (fingers follow the hand)."""
    lut = np.array([to_bone(n) for n in src_joints])
    dense = np.zeros((len(j), len(BONES)))
    for k in range(4):
        np.add.at(dense, (np.arange(len(j)), lut[j[:, k]]), w[:, k])
    return dense / dense.sum(1, keepdims=True)


# Bake a gripping hand, since the finger bones are dropped
grip = read_clip('Pistol_Idle_Loop')
finger_pose = {n: (REST[n][0], clip_at(grip, n, 'rotation', 0.0)) for n in REST if any(f in n for f in ('index_', 'middle_', 'ring_', 'pinky_', 'thumb_'))}
posed = fk(finger_pose)
P0, UV0, J0, W0, F0 = read_mesh(2)
skin_m = np.stack([posed[n] @ np.linalg.inv(REST_W[n]) for n in src_joints])
Ph = np.c_[P0, np.ones(len(P0))]
P1 = sum(W0[:, k, None] * np.einsum('nij,nj->ni', skin_m[J0[:, k]], Ph)[:, :3] for k in range(4))
D0 = remap(J0, W0)

weld_key, weld = np.unique(np.round(P0, 5), axis=0, return_inverse=True)
weld = weld.reshape(-1)
NW = len(weld_key)
first = np.zeros(NW, int)
first[weld[::-1]] = np.arange(len(P0))[::-1]
Wp, FW = P1[first], weld[F0]
Wo = P0[first]  # Original pose: all region tests use this
edges = np.unique(np.sort(np.vstack([FW[:, [0, 1]], FW[:, [1, 2]], FW[:, [2, 0]]]), 1), axis=0)
deg = np.bincount(edges.ravel(), minlength=NW)[:, None]


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def blur(v, rounds, amount):
    for _ in range(rounds):
        s = np.zeros_like(v)
        np.add.at(s, edges[:, 0], v[edges[:, 1]])
        np.add.at(s, edges[:, 1], v[edges[:, 0]])
        v = v + (s / deg - v) * 0.5 * amount
    return v


def normals(p, f):
    n = np.zeros_like(p)
    c = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
    for k in range(3):
        np.add.at(n, f[:, k], c)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


rng = np.random.default_rng(1999)
_lat = rng.random((64, 64, 64))


def noise(p, freq, seed=0.0):
    q = p * freq + seed * 17.31
    i = np.floor(q).astype(int)
    f = q - i
    f = f * f * (3 - 2 * f)
    r = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                r = r + w * _lat[(i[..., 0] + dx) % 64, (i[..., 1] + dy) % 64, (i[..., 2] + dz) % 64]
    return r


def regions(p):
    """Soft masks from the original T-pose position."""
    ax, y = np.abs(p[..., 0]), p[..., 1]
    arm = ss(0.20, 0.26, ax)
    hand = ss(0.688, 0.692, ax)
    head = ss(0, 0.015, y - 1.525 - 0.55 * np.minimum(ax, 0.1)) * (1 - ss(0.11, 0.14, ax))  # Rises over the shoulders
    boot = 1 - ss(0.255, 0.262, y)
    cloth = (1 - hand) * (1 - head) * (1 - boot)
    return dict(ax=ax, y=y, arm=arm, hand=hand, head=head, boot=boot, cloth=cloth)


def cloth_height(p):
    """Fold relief in metres."""
    r = regions(p)
    ax, y = r['ax'], r['y']
    leg = (1 - r['arm']) * (1 - ss(0.93, 1.0, y))
    along_arm = np.stack([p[..., 0] * 26, p[..., 1] * 7 + p[..., 0] * 9, p[..., 2] * 7], -1)
    along_leg = np.stack([p[..., 0] * 8, p[..., 1] * 20 + p[..., 0] * 8, p[..., 2] * 8], -1)
    torso = np.stack([p[..., 0] * 9, p[..., 1] * 13 + np.abs(p[..., 0]) * 9, p[..., 2] * 6], -1)
    ridge = lambda q, s: 1 - np.abs(2 * noise(q, 1.0, s) - 1)
    big_arm = ridge(along_arm, 1) ** 2 * (0.35 + 0.9 * np.exp(-((ax - 0.46) / 0.09) ** 2) + 0.7 * ss(0.58, 0.68, ax))
    big_leg = ridge(along_leg, 2) ** 2 * (0.3 + np.exp(-((y - 0.53) / 0.09) ** 2) + np.exp(-((y - 0.30) / 0.07) ** 2) + 0.7 * np.exp(-((y - 0.88) / 0.08) ** 2))
    big_torso = ridge(torso, 3) ** 2 * 0.6
    h = r['arm'] * big_arm + leg * big_leg + (1 - r['arm']) * (1 - leg) * big_torso
    return r['cloth'] * h * 0.0085


reg = regions(Wo)
smooth_face = blur(Wp, 14, reg['cloth'][:, None])
smooth_boot = blur(smooth_face, 26, reg['boot'][:, None] * ss(-0.01, 0.02, Wo[:, 1])[:, None])
N1 = normals(smooth_boot, FW)
ax, y = reg['ax'], reg['y']
arm_in = 0.015 + 0.008 * ss(0.25, 0.4, ax) + 0.004 * ss(0.6, 0.66, ax) - 0.010 * ss(0.672, 0.688, ax)
leg_in = 0.022 + 0.012 * (1 - ss(0.30, 0.55, y)) + 0.010 * np.exp(-((y - 0.30) / 0.035) ** 2)
torso_in = np.full(NW, 0.014)
leg_w = (1 - reg['arm']) * (1 - ss(0.90, 1.0, y))
inflate = reg['cloth'] * (reg['arm'] * arm_in + (1 - reg['arm']) * (leg_w * leg_in + (1 - leg_w) * torso_in))
inflate = inflate + reg['boot'] * (0.011 + 0.004 * ss(0.05, 0.2, y))
inflate = np.where((Wo[:, 1] < 0.93) & (np.abs(Wo[:, 0]) < 0.03), np.minimum(inflate, 0.006), inflate)  # Keep the inner thighs apart
Wq = smooth_boot + N1 * (inflate + (cloth_height(Wo) - 0.002) * reg['cloth'] * 0.7)[:, None]
sole = Wo[:, 1] < 0.012
Wq[sole, 1] = np.minimum(Wq[sole, 1], -0.022)
P, N = Wq[weld], normals(Wq, FW)[weld]


# ---------------------------------------------------------------- gear
def cast(origin, direction, pos=Wq, faces=FW):
    """Distance to the outermost surface hit along each ray."""
    a = pos[faces[:, 0]]
    e1, e2 = pos[faces[:, 1]] - a, pos[faces[:, 2]] - a
    out = np.zeros(len(origin))
    for i, (o, d) in enumerate(zip(origin, direction)):
        h = np.cross(d, e2)
        det = (e1 * h).sum(1)
        ok = np.abs(det) > 1e-12
        inv = np.where(ok, 1 / np.where(ok, det, 1), 0)
        s = o - a
        u = (s * h).sum(1) * inv
        q = np.cross(s, e1)
        v = q @ d * inv
        t = (e2 * q).sum(1) * inv
        hit = ok & (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6) & (t > 0)
        out[i] = t[hit].max() if hit.any() else np.nan
    return out


torso_faces = FW[(np.abs(Wo[FW][:, :, 0]) < 0.235).all(1) & (Wo[FW][:, :, 1] > 0.5).all(1)]
body_tree = cKDTree(Wq)
Dw = D0[first]


def cell_uv(cell, s, t, scale=(1, 1)):
    """Swatch `cell` of the 4x4 grid in the right half of the atlas."""
    pad = 0.04
    c, r = cell % 4, cell // 4
    return np.stack([0.5 + (c + pad + np.clip(s * scale[0], 0, 1) * (1 - 2 * pad)) / 8, (r + pad + np.clip(t * scale[1], 0, 1) * (1 - 2 * pad)) / 4], -1)


def piece(p, f, uv, weights):
    """weights: a bone name for rigid gear, or None to follow the nearest cloth."""
    p, f = np.asarray(p, float), np.asarray(f, int)
    if isinstance(weights, dict):
        d = np.zeros((len(p), len(BONES)))
        for k, v in weights.items():
            d[:, B[k]] = v
    else:
        dist, near = body_tree.query(p, k=6)
        k = 1 / (dist + 0.01)
        d = (Dw[near] * k[..., None]).sum(1)
        for side in 'lr':  # Torso gear must not be dragged by the arms
            d[:, B['spine_03']] += d[:, B[f'upperarm_{side}']] + d[:, B[f'lowerarm_{side}']]
            d[:, B[f'upperarm_{side}']] = d[:, B[f'lowerarm_{side}']] = 0
        d /= d.sum(1, keepdims=True)
    key, wl = np.unique(np.round(p, 5), axis=0, return_inverse=True)
    n = normals(key, wl.reshape(-1)[f])[wl.reshape(-1)]
    return dict(p=p, n=n, uv=uv, d=d, f=f)


def grid_faces(rows, cols, flip=False):
    i = np.arange(rows - 1)[:, None] * cols + np.arange(cols - 1)[None]
    i = i.ravel()
    f = np.vstack([np.c_[i, i + cols, i + 1], np.c_[i + 1, i + cols, i + cols + 1]])
    return f[:, ::-1] if flip else f


def join(*ps):
    off, fs = 0, []
    for q in ps:
        fs.append(q['f'] + off)
        off += len(q['p'])
    return dict(p=np.vstack([q['p'] for q in ps]), n=np.vstack([q['n'] for q in ps]), uv=np.vstack([q['uv'] for q in ps]), d=np.vstack([q['d'] for q in ps]), f=np.vstack(fs))


def outward(p, f, centre):
    """Flip faces so the shell faces away from `centre`."""
    m = p[f].mean(1)
    n = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
    return f if (n * (m - centre)).sum() > 0 else f[:, ::-1]


def wrap(y0, y1, a0, a1, off, cell, rows=5, cols=33, thick=0.012, flare=None, weights=None, uvs=(1, 1), rmax=9):
    """A band of cloth that follows the torso. Angles in degrees, 0 = front, + = character's left."""
    ys, an = np.linspace(y0, y1, rows), np.radians(np.linspace(a0, a1, cols))
    yy, aa = np.meshgrid(ys, an, indexing='ij')
    d = np.stack([np.sin(aa), np.zeros_like(aa), np.cos(aa)], -1).reshape(-1, 3)
    o = np.stack([np.zeros(d.shape[0]), yy.ravel(), np.full(d.shape[0], -0.015)], -1)
    r = cast(o, d, faces=torso_faces).reshape(rows, cols)
    r = np.where(np.isnan(r), np.nanmedian(r), r)
    r = ndimage.gaussian_filter1d(r, 1.2, axis=1, mode='wrap' if a1 - a0 >= 359 else 'nearest')
    r = np.minimum(r, rmax) + off + (flare(yy) if flare else 0)
    outer = o + d * r.reshape(-1, 1)
    inner = o + d * (r - thick).reshape(-1, 1)
    # Outer face plus rolled-in edges
    p = np.concatenate([inner.reshape(rows, cols, 3)[:1], outer.reshape(rows, cols, 3), inner.reshape(rows, cols, 3)[-1:]])
    s, t = np.meshgrid(np.linspace(0, 1, cols), np.r_[0, np.linspace(0.05, 0.95, rows), 1])
    f = grid_faces(rows + 2, cols)
    pp = p.reshape(-1, 3)
    return piece(pp, outward(pp, f, np.array([0, (y0 + y1) / 2, -0.015])), cell_uv(cell, s.ravel(), t.ravel(), uvs), weights)


def strap(x0, x1, a0, a1, off, cell, half=0.024, n=22, over=None):
    """Shoulder strap: a ribbon over the shoulder. Angle 0 = front, 90 = top, 180 = back."""
    an = np.radians(np.linspace(a0, a1, n))
    k = np.linspace(0, 1, n)
    rows = []
    for e in (-1, -0.92, 0.92, 1):
        x = (x0 + (x1 - x0) * k if over is None else over + (x0 - over) * np.abs(2 * k - 1) ** 1.3) + e * half
        o = np.c_[x, np.full(n, 1.30), np.full(n, -0.02)]
        d = np.c_[np.zeros(n), np.sin(an), np.cos(an)]
        r = cast(o, d, faces=torso_faces)
        r = np.where(np.isnan(r), np.nanmedian(r), r)
        rows.append(o + d * (ndimage.gaussian_filter1d(r, 1.5) + (off if abs(e) < 1 else off - 0.012))[:, None])
    p = np.stack(rows).reshape(-1, 3)
    s, t = np.meshgrid(np.linspace(0, 1, n), [0, 0.03, 0.2, 0.23])
    return piece(p, outward(p, grid_faces(4, n), np.array([(x0 + x1) / 2, 1.3, -0.02])), cell_uv(cell, s.ravel(), t.ravel()), None)


def rot(rx=0, ry=0, rz=0):
    rx, ry, rz = np.radians([rx, ry, rz])
    X = np.array([[1, 0, 0], [0, np.cos(rx), -np.sin(rx)], [0, np.sin(rx), np.cos(rx)]])
    Y = np.array([[np.cos(ry), 0, np.sin(ry)], [0, 1, 0], [-np.sin(ry), 0, np.cos(ry)]])
    Z = np.array([[np.cos(rz), -np.sin(rz), 0], [np.sin(rz), np.cos(rz), 0], [0, 0, 1]])
    return Y @ X @ Z


def rbox(size, at, cell, bone, r=0.25, turn=(0, 0, 0), sag=0.0, uvs=(1, 1), n=4):
    """Soft-edged box. r = share of each half-size that is rounded."""
    g = np.r_[-1, np.linspace(-(1 - r), 1 - r, n - 1), 1] if n > 2 else np.array([-1, 1.0])
    ps, uv, fs, off = [], [], [], 0
    for axis in range(3):
        for sgn in (-1, 1):
            a, b = np.meshgrid(g, g, indexing='ij')
            q = np.zeros((*a.shape, 3))
            q[..., axis], q[..., (axis + 1) % 3], q[..., (axis + 2) % 3] = sgn, a, b
            core = np.clip(q, -(1 - r), 1 - r)
            v = q - core
            ln = np.linalg.norm(v, axis=-1, keepdims=True)
            q = core + v / np.maximum(ln, 1e-9) * r
            q[..., 2] += sag * (1 - q[..., 1] ** 2) * np.sign(q[..., 2])
            ps.append(q.reshape(-1, 3))
            s, t = (b, a) if axis == 2 else (a, b) if axis == 1 else (b, a)
            if axis == 2:
                s, t = a, -b
            elif axis == 0:
                s, t = b, -a
            uv.append(cell_uv(cell, (s.ravel() + 1) / 2, (t.ravel() + 1) / 2, uvs))
            fs.append(grid_faces(len(g), len(g), flip=sgn > 0) + off)
            off += len(ps[-1])
    p = np.vstack(ps)
    fs = np.vstack([outward(p, f, np.zeros(3)) for f in fs])
    p = (p * np.array(size) / 2) @ rot(*turn).T + np.array(at)
    return piece(p, fs, np.vstack(uv), {bone: 1} if isinstance(bone, str) else bone)


def tube(path, radius, cell, bone, sides=8):
    path = np.asarray(path, float)
    radius = np.broadcast_to(radius, len(path))
    tan = np.gradient(path, axis=0)
    tan /= np.linalg.norm(tan, axis=1, keepdims=True)
    ref = np.array([1.0, 0, 0]) if abs(tan[0, 0]) < 0.8 else np.array([0, 1.0, 0])
    u = np.cross(tan, ref)
    u /= np.linalg.norm(u, axis=1, keepdims=True)
    v = np.cross(tan, u)
    a = np.linspace(0, 2 * np.pi, sides + 1)
    rings = path[:, None] + radius[:, None, None] * (np.cos(a)[None, :, None] * u[:, None] + np.sin(a)[None, :, None] * v[:, None])
    rings = np.concatenate([np.repeat(path[:1, None], sides + 1, 1), rings, np.repeat(path[-1:, None], sides + 1, 1)])
    s, t = np.meshgrid(np.linspace(0, 1, sides + 1), np.linspace(0, 1, len(rings)))
    p = rings.reshape(-1, 3)
    f = grid_faces(len(rings), sides + 1)
    mid = path[len(path) // 2]
    return piece(p, outward(p, f, mid), cell_uv(cell, s.ravel(), t.ravel()), {bone: 1})


def shell(centre, radii, rim, cell, bone='Head', rows=11, cols=32, brim=0.0, lip=0.012):
    """Domed headgear. rim(angle) -> rim height; brim pushes the edge outwards."""
    an = np.linspace(-np.pi, np.pi, cols + 1)
    k = np.linspace(0, 1, rows)
    c, rad = np.array(centre), np.array(radii)
    ps = []
    for t in k:
        for a in an:
            low = np.arccos(np.clip((rim(a) - c[1]) / rad[1], -1, 1))
            th = t * low
            out = 1 + brim * ss(0.8, 1.0, t)
            ps.append(c + rad * np.array([np.sin(a) * np.sin(th) * out, np.cos(th), np.cos(a) * np.sin(th) * out]))
    ps = np.array(ps)
    edge = ps[-(cols + 1):]
    inner = c + (edge - c) * np.array([1 - lip / rad[0], 1, 1 - lip / rad[2]])
    p = np.vstack([ps, inner])
    s, t = np.meshgrid(np.linspace(0, 1, cols + 1), np.linspace(0, 1, rows + 1))
    return piece(p, outward(p, grid_faces(rows + 1, cols + 1), c), cell_uv(cell, s.ravel(), t.ravel()), {bone: 1})


C = dict(web=0, helmet=1, leather=2, metal=3, pack=4, wool=5, cross=6, strap=7, eye=8, hair=9, brass=10, paint=12, cap=13, sole=14, cloth=11, roll=15)
FACE = lambda a: ss(-0.2, 0.75, np.cos(a))

gear = {}
gear['collar'] = wrap(1.505, 1.582, -180, 180, 0.012, C['cloth'], rows=4, thick=0.02, weights={'spine_03': 0.45, 'neck_01': 0.55}, uvs=(1, 0.3), rmax=0.088)
gear['hem'] = wrap(0.845, 0.985, -180, 180, 0.012, C['cloth'], rows=4, thick=0.014, flare=lambda yy: 0.022 * (1 - ss(0.84, 0.97, yy)))
gear['belt'] = join(wrap(0.985, 1.035, -180, 180, 0.018, C['strap'], rows=3, weights={'pelvis': 0.5, 'spine_01': 0.5}, uvs=(1, 0.25)),
                    rbox((0.055, 0.045, 0.012), (0, 1.01, 0.142), C['brass'], {'pelvis': 0.5, 'spine_01': 0.5}, n=3))
gear['scarf'] = wrap(1.505, 1.60, -180, 180, 0.024, C['wool'], rows=5, thick=0.03, flare=lambda yy: 0.014 * np.sin(np.pi * ss(1.5, 1.6, yy)), weights={'spine_03': 0.4, 'neck_01': 0.6}, rmax=0.088)

low = {'spine_01': 0.75, 'pelvis': 0.25}
gear['webbing'] = join(
    strap(0.088, 0.105, -35, 215, 0.016, C['strap']), strap(-0.088, -0.105, -35, 215, 0.016, C['strap']),
    rbox((0.115, 0.165, 0.075), (0.098, 1.085, 0.128), C['web'], low, turn=(0, 24, 0)), rbox((0.115, 0.165, 0.075), (-0.098, 1.085, 0.128), C['web'], low, turn=(0, -24, 0)),
    rbox((0.118, 0.055, 0.088), (0.099, 1.152, 0.129), C['web'], low, turn=(0, 24, 0), n=3), rbox((0.118, 0.055, 0.088), (-0.099, 1.152, 0.129), C['web'], low, turn=(0, -24, 0), n=3),
    rbox((0.085, 0.16, 0.10), (0.205, 1.00, -0.045), C['web'], 'pelvis', r=0.6), rbox((0.05, 0.035, 0.05), (0.205, 1.09, -0.045), C['metal'], 'pelvis', n=3),
    rbox((0.16, 0.12, 0.085), (0.075, 1.01, -0.165), C['web'], low), rbox((0.16, 0.12, 0.085), (-0.09, 1.01, -0.165), C['web'], low),
    rbox((0.05, 0.11, 0.045), (0.112, 1.355, 0.142), C['web'], 'spine_03', turn=(-14, 10, 0), n=3))
gear['rig'] = join(  # Canvas chest rig
    wrap(1.12, 1.29, -104, 104, 0.017, C['web'], rows=4, thick=0.016, uvs=(1, 0.6)),
    strap(0.085, 0.03, -20, 200, 0.015, C['strap'], half=0.02), strap(-0.085, -0.03, -20, 200, 0.015, C['strap'], half=0.02),
    *[rbox((0.092, 0.185, 0.055), (x, 1.195, z), C['web'], {'spine_02': 0.7, 'spine_01': 0.3}, turn=(-3, t, 0)) for x, z, t in ((0, 0.158, 0), (0.1, 0.143, 22), (-0.1, 0.143, -22))],
    *[rbox((0.095, 0.05, 0.066), (x, 1.268, z), C['web'], {'spine_02': 0.7, 'spine_01': 0.3}, turn=(-3, t, 0), n=3) for x, z, t in ((0, 0.158, 0), (0.1, 0.143, 22), (-0.1, 0.143, -22))])
gear['pack'] = join(
    rbox((0.33, 0.40, 0.17), (0, 1.325, -0.255), C['pack'], 'spine_03', r=0.3, sag=0.15, n=5),
    rbox((0.345, 0.10, 0.185), (0, 1.50, -0.25), C['pack'], 'spine_03', r=0.45), rbox((0.20, 0.16, 0.07), (0, 1.25, -0.355), C['pack'], 'spine_03', r=0.35),
    rbox((0.028, 0.34, 0.012), (0.085, 1.36, -0.352), C['strap'], 'spine_03', n=2), rbox((0.028, 0.34, 0.012), (-0.085, 1.36, -0.352), C['strap'], 'spine_03', n=2),
    tube([(x, 1.585, -0.235) for x in np.linspace(-0.215, 0.215, 7)], [0.052, 0.058, 0.06, 0.058, 0.06, 0.058, 0.052], C['roll'], 'spine_03', sides=12))
gear['smallpack'] = join(
    rbox((0.28, 0.30, 0.13), (0, 1.33, -0.235), C['pack'], 'spine_03', r=0.4, sag=0.2, n=5),
    tube([(x, 1.15, -0.225) for x in np.linspace(-0.19, 0.19, 7)], 0.058, C['roll'], 'spine_03', sides=12))
gear['helmet'] = shell((0, 1.700, -0.002), (0.128, 0.145, 0.150), lambda a: 1.668 + 0.070 * FACE(a), C['helmet'], brim=0.075)
gear['goggles'] = join(
    rbox((0.17, 0.052, 0.035), (0, 1.782, 0.127), C['leather'], 'Head', r=0.5, turn=(-28, 0, 0)), rbox((0.145, 0.034, 0.02), (0, 1.786, 0.142), C['metal'], 'Head', r=0.5, turn=(-28, 0, 0)))
gear['beanie'] = shell((0, 1.700, -0.004), (0.108, 0.130, 0.132), lambda a: 1.672 + 0.066 * FACE(a), C['cap'], brim=0.05, lip=0.02)
gear['pakol'] = join(
    shell((0, 1.742, -0.002), (0.118, 0.082, 0.138), lambda a: 1.742, C['cap'], rows=7),
    tube([(0.107 * np.sin(a), 1.748 + 0.004 * np.cos(a), -0.002 + 0.127 * np.cos(a)) for a in np.linspace(0, 2 * np.pi, 25)], 0.024, C['cap'], 'Head'))
gear['beret'] = join(shell((0.014, 1.735, -0.008), (0.125, 0.085, 0.135), lambda a: 1.738, C['cap'], rows=7), rbox((0.028, 0.034, 0.01), (-0.045, 1.775, 0.108), C['brass'], 'Head', turn=(-20, -20, 0), n=3))
gear['bandolier'] = strap(0.135, 0.135, -48, 228, 0.034, C['brass'], half=0.028, n=34, over=-0.112)
gear['radio'] = join(
    rbox((0.27, 0.33, 0.12), (0, 1.34, -0.40), C['paint'], 'spine_03', r=0.12, n=4), rbox((0.24, 0.05, 0.09), (0, 1.525, -0.40), C['metal'], 'spine_03', r=0.2, n=3),
    tube([(-0.10, 1.53, -0.40), (-0.10, 1.70, -0.402), (-0.10, 1.95, -0.41), (-0.10, 2.22, -0.44)], [0.009, 0.006, 0.005, 0.003], C['metal'], 'spine_03', sides=6))
gear['medic'] = join(rbox((0.16, 0.13, 0.012), (0, 1.40, -0.362), C['cross'], 'spine_03', n=3), rbox((0.075, 0.15, 0.19), (0.215, 0.93, 0.0), C['pack'], 'pelvis', r=0.35), rbox((0.012, 0.09, 0.09), (0.256, 0.935, 0.0), C['cross'], 'pelvis', n=3))
gear['moustache'] = join(*[tube([(s * 0.003, 1.655, 0.1225), (s * 0.018, 1.654, 0.119), (s * 0.034, 1.645, 0.108), (s * 0.040, 1.637, 0.100)], [0.006, 0.0075, 0.005, 0.002], C['hair'], 'Head', sides=6) for s in (1, -1)])


def beard():
    """Lower-face skin copied and pushed out, leaving the mouth free."""
    c = Wo[FW].mean(1)
    lo = 1.648 + 0.02 * ss(0.035, 0.07, np.abs(c[:, 0]))
    m = (Wo[FW][:, :, 1] > 1.572).all(1) & (c[:, 1] < lo) & (c[:, 2] > 0.012) & (np.abs(c[:, 0]) < 0.075)
    m &= ~((np.abs(c[:, 0]) < 0.022) & (c[:, 1] > 1.628))
    ids, f = np.unique(FW[m], return_inverse=True)
    q = piece(Wq[ids], f.reshape(-1, 3), cell_uv(C['hair'], (Wo[ids, 0] + 0.08) / 0.16, (Wo[ids, 1] - 1.57) * 10), {'Head': 1})
    grow = 0.004 + 0.010 * (1 - ss(1.60, 1.65, Wo[ids, 1]))
    q['p'] = Wq[ids] + N1[ids] * grow[:, None]
    return q


gear['beard'] = join(beard(), gear['moustache'])


def robe():
    """Long wool skirt of the shepherd's phiran: loose cone that shares weight with the thighs."""
    ys, an = np.linspace(1.03, 0.36, 9), np.radians(np.linspace(-180, 180, 37))
    p, d = [], []
    for y_ in ys:
        k = (1.03 - y_) / 0.67
        for a in an:
            fold = 1 + 0.05 * k * np.sin(a * 9)
            p.append((np.sin(a) * (0.185 + 0.10 * k) * fold, y_, -0.02 + np.cos(a) * (0.155 + 0.115 * k) * fold))
            left = 0.5 + 0.5 * np.clip(np.sin(a) * 2.2, -1, 1)
            w = np.zeros(len(BONES))
            t = 0.62 * ss(0, 0.8, k)
            w[B['pelvis']], w[B['thigh_l']], w[B['thigh_r']] = 1 - t, t * left, t * (1 - left)
            d.append(w)
    p = np.array(p)
    s, t = np.meshgrid(np.linspace(0, 1, 37), np.linspace(0, 1, 9))
    q = piece(p, outward(p, grid_faces(9, 37), np.array([0, 0.7, -0.02])), cell_uv(C['cloth'], s.ravel(), t.ravel()), {'pelvis': 1})
    q['d'] = np.array(d)
    return q


gear['robe'] = robe()


def boot(side):
    s, sfx = (1, 'l') if side > 0 else (-1, 'r')
    x = 0.114 * s
    # Shaft rings from the trouser blouse down to the instep, following the calf bone
    ys = np.array([0.285, 0.25, 0.20, 0.15, 0.11, 0.075, 0.045])
    zc = np.array([-0.064, -0.068, -0.074, -0.078, -0.074, -0.062, -0.050])
    rx = np.array([0.060, 0.059, 0.055, 0.050, 0.048, 0.049, 0.050])
    rz = np.array([0.068, 0.066, 0.061, 0.058, 0.064, 0.076, 0.086])
    an = np.linspace(-np.pi, np.pi, 17)
    p = np.array([[x + rx[i] * np.sin(a), ys[i], zc[i] + rz[i] * np.cos(a)] for i in range(7) for a in an])
    u, t = np.meshgrid(np.linspace(0, 1, 17), np.linspace(0, 1, 7))
    shaft = piece(p, outward(p, grid_faces(7, 17), np.array([x, 0.15, -0.07])), cell_uv(C['leather'], u.ravel(), t.ravel()), {f'calf_{sfx}': 1})
    k = ss(0.09, 0.17, p[:, 1])
    shaft['d'][:, B[f'calf_{sfx}']], shaft['d'][:, B[f'foot_{sfx}']] = k, 1 - k
    foot = rbox((0.104, 0.098, 0.295), (x, 0.030, 0.012), C['leather'], f'foot_{sfx}', r=0.75, n=6)
    lo = foot['p'][:, 1] < 0.03
    foot['p'][lo, 1] = np.maximum(foot['p'][lo, 1], -0.004)
    foot['p'][:, 1] -= np.maximum(foot['p'][:, 1] - 0.03, 0) * 0.45 * ss(0.03, 0.15, foot['p'][:, 2])  # Toe slopes down
    sole = rbox((0.108, 0.026, 0.300), (x, -0.008, 0.012), C['sole'], f'foot_{sfx}', r=0.45, n=5)
    for q in (foot, sole):  # Bend at the ball of the foot
        k = ss(0.03, 0.075, q['p'][:, 2])
        q['d'][:, B[f'ball_{sfx}']], q['d'][:, B[f'foot_{sfx}']] = k, 1 - k
    return join(shaft, foot, sole)


BOOTS = join(boot(1), boot(-1))


def face_mesh(i, cell):
    p, uv, j, w, f = read_mesh(i)
    if cell == C['eye']:
        q = cell_uv(cell, uv[:, 0], uv[:, 1])
    else:
        q = cell_uv(cell, (p[:, 0] + 0.07) / 0.14, (p[:, 1] - 1.69) * 20)
    return piece(p, f, q, {'Head': 1})


eyes = join(face_mesh(1, C['eye']), face_mesh(0, C['hair']))
bare_feet = (P0[F0][:, :, 1] < 0.24).all(1)
bodyp = dict(p=P, n=N, uv=np.c_[UV0[:, 0] * 0.5, UV0[:, 1]], d=D0, f=F0[~bare_feet])
used = np.unique(bodyp['f'])
lut = np.zeros(len(P), int)
lut[used] = np.arange(len(used))
bodyp = {**{k: v[used] for k, v in bodyp.items() if k != 'f'}, 'f': lut[bodyp['f']]}
pieces = {'body': join(bodyp, eyes, BOOTS), **gear}

# ---------------------------------------------------------------- textures
def raster():
    """Original-pose position for every texel of the body half."""
    pos, mask = np.zeros((SIZE, SIZE, 3)), np.zeros((SIZE, SIZE), bool)
    for f in F0:
        q = UV0[f] * SIZE - 0.5
        x0, y0 = np.maximum(np.floor(q.min(0)).astype(int), 0)
        x1, y1 = np.minimum(np.ceil(q.max(0)).astype(int), SIZE - 1)
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        det = (q[1, 0] - q[0, 0]) * (q[2, 1] - q[0, 1]) - (q[2, 0] - q[0, 0]) * (q[1, 1] - q[0, 1])
        if abs(det) < 1e-9:
            continue
        b1 = ((X - q[0, 0]) * (q[2, 1] - q[0, 1]) - (q[2, 0] - q[0, 0]) * (Y - q[0, 1])) / det
        b2 = ((q[1, 0] - q[0, 0]) * (Y - q[0, 1]) - (X - q[0, 0]) * (q[1, 1] - q[0, 1])) / det
        m = (b1 >= -0.001) & (b2 >= -0.001) & (b1 + b2 <= 1.001)
        pos[Y[m], X[m]] = (1 - b1 - b2)[m][:, None] * P0[f[0]] + b1[m][:, None] * P0[f[1]] + b2[m][:, None] * P0[f[2]]
        mask[Y[m], X[m]] = True
    iy, ix = ndimage.distance_transform_edt(~mask, return_distances=False, return_indices=True)
    return pos[iy, ix], mask, (iy, ix)


T, T_mask, T_fill = raster()
hexc = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255.0
gauss_line = lambda x, w: np.exp(-(x / w) ** 2)


def camo(p, cols, scale=1.0):
    """Layered brush-stroke blobs; `cols` runs from the base colour to the topmost one."""
    q = p * np.array([1.0, 1.7, 1.0]) * scale
    warp = np.stack([noise(q, 9, s) for s in (5, 6, 7)], -1) * 0.12
    out = np.broadcast_to(hexc(cols[0]), (*p.shape[:-1], 3)).copy()
    for i, c in enumerate(cols[1:]):
        n = 0.68 * noise(q + warp, 8.5, 11 + i * 3) + 0.32 * noise(q + warp, 21, 12 + i * 3)
        m = ss(0.555, 0.575, n)[..., None]
        out = out * (1 - m) + hexc(c) * m
    return out


def weave(shape, k=1.0):
    yy, xx = np.mgrid[:shape[0], :shape[1]]
    return ((xx + yy) % 4 < 2) * 0.035 * k + (rng.random(shape) - 0.5) * 0.05 * k


VARIANTS = {
    'indian': dict(jacket=['#7d7d4c', '#4f6134', '#6f5030', '#222d1a'], boot='#1d1916', skin=(0.96, 0.92, 0.90), glove=None, web='#565a37', pack='#4c5232', helmet='#4b5433', wool='#5c5a3c', cap='#39452d', strap='#4a4d30', roll='#5d5f49', paint='#3f4a30', cloth=None, hair='#17110d'),
    'driver': dict(jacket=['#7d7d4c', '#4f6134', '#6f5030', '#222d1a'], boot='#241c16', skin=(1.0, 0.95, 0.93), glove=None, web='#565a37', pack='#4c5232', helmet='#4b5433', wool='#6b5f43', cap='#29351f', strap='#3a2c1e', roll='#5d5f49', paint='#3f4a30', cloth=None, hair='#17110d'),
    'enemy': dict(jacket=['#958a6f', '#6a5f4a', '#aba083', '#4a4336'], boot='#2c241d', skin=(1.04, 0.99, 0.97), glove='#3b362e', web='#6b5f42', pack='#595139', helmet='#847b63', wool='#4a4238', cap='#6d6049', strap='#4a402d', roll='#746b57', paint='#4d4a3a', cloth=None, hair='#1a130e'),
    'flanker': dict(jacket=['#625b4a', '#454136', '#756c57', '#2b2821'], boot='#221d18', skin=(1.0, 0.95, 0.93), glove='#2c2924', web='#4c4635', pack='#423e31', helmet='#4b473a', wool='#37332c', cap='#443c30', strap='#332e24', roll='#57503f', paint='#4d4a3a', cloth=None, hair='#1a130e'),
    'shepherd': dict(jacket=['#75614b', '#7e6a53', '#695641'], boot='#43301f', skin=(0.92, 0.86, 0.84), glove=None, web='#6b5f42', pack='#6b553c', helmet='#847b63', wool='#a58d6c', cap='#b9a88a', strap='#4f3a28', roll='#8a7657', paint='#4d4a3a', cloth=None, hair='#b9b2a6'),
}
src = lambda n: np.asarray(Image.open(os.path.join(PACK, n)).convert('RGB').resize((SIZE, SIZE), Image.LANCZOS)) / 255.0
SKIN = src('T_Superhero_Male_Dark.png')
R = regions(T)
detail_h = cloth_height(T)
CELL = SIZE // 4
gy, gx = np.mgrid[:CELL, :CELL] / CELL


def seam_mask():
    """Stitch lines, pockets, plackets and cuffs, as (dark line, raised patch)."""
    x, y_, z = T[..., 0], T[..., 1], T[..., 2]
    ax_ = np.abs(x)
    front, body = z > -0.02, (1 - R['arm']) * (y_ > 0.93)
    line = body * front * gauss_line(ax_ - 0.018, 0.0022)
    box = lambda cx, cy, w, h, on: on * ss(0.004, 0.0, np.maximum(np.abs(ax_ - cx) - w, np.abs(y_ - cy) - h))
    edge = lambda b: np.clip(ndimage.gaussian_gradient_magnitude(b, 1.0) * 2.2, 0, 1)
    pockets = np.maximum.reduce([box(0.095, 1.36, 0.046, 0.052, body * front), box(0.17, 0.72, 0.4, 0.085, (1 - R['arm']) * (ax_ > 0.15)),])
    flaps = np.maximum(box(0.095, 1.40, 0.049, 0.016, body * front), box(0.17, 0.79, 0.4, 0.018, (1 - R['arm']) * (ax_ > 0.148)))
    line = np.maximum.reduce([line, edge(pockets), edge(flaps), R['arm'] * gauss_line(ax_ - 0.655, 0.003), (1 - R['arm']) * gauss_line(y_ - 0.935, 0.003), (1 - R['arm']) * (y_ < 0.9) * gauss_line(z + 0.035, 0.0022)])
    return line * R['cloth'], np.maximum(pockets * 0.0016, flaps * 0.0028) * R['cloth']


SEAM, RAISED = seam_mask()


# Where the camouflaged gear lies in metres, so its blobs match the size of those on the jacket.
# The helmet cover is painted around a cylinder and has no seam at the back.
_turn = (gx - 0.04) / 0.92 * 2 * np.pi
CAMO_GEAR = {
    'helmet': np.stack([np.sin(_turn) * 0.13 + 2, 0.22 - gy * 0.22, np.cos(_turn) * 0.13 + 2], -1),
    'pack': np.stack([gx * 0.36 + 3, 0.42 - gy * 0.42, np.full_like(gx, 1.3)], -1),
    'web': np.stack([gx * 0.24 + 4, 0.26 - gy * 0.26, np.full_like(gx, 2.1)], -1),
    'roll': np.stack([gx * 0.36 + 5, 0.42 - gy * 0.42, np.full_like(gx, 0.7)], -1),
}


def swatch(cell, name, v):
    c = dict(web=v['web'], helmet=v['helmet'], leather=v['boot'], sole='#12100e', metal='#2b2e30', pack=v['pack'], wool=v['wool'], strap=v['strap'], hair=v['hair'], brass='#8a6f35', paint=v['paint'], cap=v['cap'], roll=v['roll'])
    e = np.minimum.reduce([gx, gy, 1 - gx, 1 - gy])
    if name == 'eye':
        im = np.asarray(Image.open(os.path.join(PACK, 'T_Eye_Brown.png')).convert('RGB').resize((CELL, CELL), Image.LANCZOS)) / 255.0
        return im * 0.86
    if name == 'cross':
        im = np.broadcast_to(np.array([0.80, 0.78, 0.72]), (CELL, CELL, 3)).copy()
        m = ((np.abs(gx - 0.5) < 0.11) & (np.abs(gy - 0.5) < 0.33)) | ((np.abs(gy - 0.5) < 0.11) & (np.abs(gx - 0.5) < 0.33))
        im[m] = (0.60, 0.07, 0.07)
        return im * (1 + weave((CELL, CELL)))[..., None]
    if name == 'cloth':
        p = np.stack([gx * 0.9, 0.9 - gy * 0.5, np.zeros_like(gx) + 0.3], -1)
        im = camo(p, v['jacket'])
        fold = 1 - np.abs(2 * noise(p * np.array([24, 4, 1]), 1.0, 4) - 1)
        return im * (0.80 + 0.22 * fold - 0.25 * ss(0.96, 1.0, gy) + weave((CELL, CELL)))[..., None]
    im = np.broadcast_to(hexc(c[name]), (CELL, CELL, 3)).copy()
    if name in CAMO_GEAR and v is not VARIANTS['shepherd']:
        im = camo(CAMO_GEAR[name], v['jacket'], 1.35) * 0.9  # A shade darker, so it stands off the jacket
    q = np.stack([gx * 4, gy * 4, np.full_like(gx, cell * 3.7)], -1)
    grime = 0.86 + 0.28 * noise(q, 1.6, 2)
    k = grime + weave((CELL, CELL), 0.3 if name in ('metal', 'sole', 'paint', 'leather') else 1.2)
    if name == 'leather':  # Laces up the front, dust towards the bottom
        lace = (np.abs(gx - 0.5) < 0.075) * (np.abs(((gy * 13) % 1) - 0.5) < 0.2) * (gy < 0.85)
        im = im * (1 - lace[..., None]) + hexc('#4a4236') * lace[..., None]
        d = 0.35 * ss(0.55, 1.0, gy)[..., None]
        im = im * (1 - d) + hexc('#6a5c47') * d
        k = k * 1.35
    if name in ('web', 'pack'):
        k = k * (0.72 + 0.28 * ss(0.0, 0.10, e)) - 0.30 * gauss_line(e - 0.055, 0.008)
    if name == 'helmet':  # Scrim net over the shell
        net = np.maximum(gauss_line(((gx * 26 + gy * 9) % 1) - 0.5, 0.13), gauss_line(((gx * 26 - gy * 9) % 1) - 0.5, 0.13))
        k = k * (1.08 - 0.24 * net) * (1 - 0.35 * ss(0.90, 1.0, gy))
    if name in ('wool', 'cap'):
        k = k * (0.84 + 0.2 * np.abs(np.sin(gx * np.pi * 46)))
    if name == 'brass':
        k = k * (0.45 + 0.75 * np.abs(np.sin(gx * np.pi * 36)))
    if name == 'roll':
        k = k * (0.8 + 0.2 * np.abs(np.sin(gy * np.pi * 7))) - 0.45 * (gauss_line(gy - 0.25, 0.02) + gauss_line(gy - 0.75, 0.02))
    if name == 'hair':
        k = k * (0.75 + 0.5 * noise(np.stack([gx * 60, gy * 6, gx * 0], -1), 1.0))
    if name == 'paint':
        k = k - 0.3 * gauss_line(e - 0.04, 0.01)
    return im * np.clip(k, 0.15, 1.5)[..., None]


def bake(v):
    skin = SKIN ** 1.12 * np.array(v['skin'])
    # Chin strap, painted because it hugs the jaw
    p = T
    helmeted = v['helmet'] and v is not VARIANTS['shepherd'] and v is not VARIANTS['driver'] and v is not VARIANTS['flanker']
    if helmeted:
        d = np.abs((p[..., 2] - 0.028) - (1.70 - p[..., 1]) * 0.25)
        m = (ss(0.0075, 0.006, d) * (p[..., 1] < 1.70) * (p[..., 1] > 1.55) * R['head'])[..., None]
        skin = skin * (1 - m) + hexc(v['strap']) * 0.8 * m
    cloth = camo(p, v['jacket'])
    fold = detail_h / 0.0085
    shade = 0.80 + 0.34 * np.clip(fold, 0, 1) + (noise(p, 5, 3) - 0.5) * 0.16 + weave((SIZE, SIZE)) - 0.38 * SEAM
    y_ = p[..., 1]
    ax_ = np.abs(p[..., 0])
    shade -= 0.30 * gauss_line(y_ - 0.98, 0.07) * (1 - R['arm']) + 0.22 * gauss_line(ax_ - 0.215, 0.03) * (y_ < 1.43) + 0.25 * gauss_line(y_ - 0.262, 0.02) * (1 - R['arm'])
    shade -= 0.25 * ss(0.05, 0.0, ax_) * (y_ < 0.90) * (y_ > 0.6)
    dust = 0.22 * (1 - ss(0.25, 0.62, y_)) * noise(p, 14, 9)
    cloth = cloth * np.clip(shade, 0.25, 1.4)[..., None]
    cloth = cloth * (1 - dust[..., None]) + hexc('#8a7c62') * dust[..., None]
    boot = np.broadcast_to(hexc(v['boot']), cloth.shape) * (0.9 + 0.5 * noise(p, 18, 4))[..., None]
    laces = (p[..., 2] > -0.02) * (np.abs(ax_ - 0.114) < 0.026) * (y_ > 0.07) * (np.abs(((y_ * 46) % 1) - 0.5) < 0.17)
    boot = boot * (1 - 0.55 * laces[..., None]) + hexc('#6b6250') * 0.3 * laces[..., None]
    mud = ss(0.10, 0.0, y_)[..., None] * (0.35 + 0.4 * noise(p, 30, 8))[..., None]
    boot = boot * (1 - mud) + hexc('#6a5c47') * mud
    sole_ = ss(0.018, 0.010, y_)[..., None]
    boot = boot * (1 - sole_) + hexc('#15120f') * sole_
    hand = skin if not v['glove'] else np.broadcast_to(hexc(v['glove']), cloth.shape) * (0.8 + 0.4 * noise(p, 60, 5) + weave((SIZE, SIZE)))[..., None]
    out = cloth * R['cloth'][..., None] + skin * R['head'][..., None] + hand * R['hand'][..., None]
    out = np.where((R['boot'] > 0.5)[..., None], boot, out)
    out = out[T_fill]
    right = np.zeros((SIZE, SIZE, 3))
    for n, c in C.items():
        r_, c_ = c // 4 * CELL, c % 4 * CELL
        right[r_:r_ + CELL, c_:c_ + CELL] = swatch(c, n, v)
    return np.clip(np.concatenate([out, right], 1), 0, 1)


def normal_atlas():
    h = detail_h + RAISED - 0.0012 * SEAM + R['cloth'] * weave((SIZE, SIZE)) * 0.0016
    h = ndimage.gaussian_filter(h, 0.7)
    dy, dx = np.gradient(h)
    py, px = np.gradient(T, axis=(0, 1))
    su, sv = np.linalg.norm(px, axis=-1), np.linalg.norm(py, axis=-1)
    ok = (su < 0.008) & (sv < 0.008) & (su > 1e-5) & (sv > 1e-5)
    n = np.dstack([np.where(ok, -dx / np.maximum(su, 2e-4), 0), np.where(ok, -dy / np.maximum(sv, 2e-4), 0), np.ones_like(h)])
    n[..., :2] = np.clip(n[..., :2] * 1.1, -1.6, 1.6)
    s = src('T_Superhero_Male_Normal.png') * 2 - 1
    s[..., 1] *= -1  # Source is +Y up; ours follows +v
    keep = np.clip(R['head'] + R['hand'], 0, 1)[..., None]
    n = n * (1 - keep) + s * keep
    n = n[T_fill]
    hr = np.zeros((SIZE, SIZE))
    for name, c in C.items():
        e = np.minimum.reduce([gx, gy, 1 - gx, 1 - gy])
        k = weave((CELL, CELL)) * 1.2
        if name in ('web', 'pack'):
            k = k - 0.5 * gauss_line(e - 0.055, 0.01) + 0.35 * noise(np.stack([gx * 7, gy * 5, gx * 0], -1), 1.0, c)
        if name == 'helmet':
            k = k * 0.4 + 0.5 * np.maximum(gauss_line(((gx * 26 + gy * 9) % 1) - 0.5, 0.15), gauss_line(((gx * 26 - gy * 9) % 1) - 0.5, 0.15))
        if name in ('wool', 'cap'):
            k = k + 0.5 * np.abs(np.sin(gx * np.pi * 46))
        if name == 'cloth':
            k = k + 1.6 * (1 - np.abs(2 * noise(np.stack([gx * 21.6, 3.6 - gy * 2, gx * 0 + 0.3], -1), 1.0, 4) - 1))
        if name in ('metal', 'sole', 'eye', 'cross', 'paint'):
            k = k * 0.1
        hr[c // 4 * CELL:(c // 4 + 1) * CELL, c % 4 * CELL:(c % 4 + 1) * CELL] = k
    gy_, gx_ = np.gradient(ndimage.gaussian_filter(hr, 0.8))
    right = np.dstack([-gx_ * 2.4, -gy_ * 2.4, np.ones_like(hr)])
    n = np.concatenate([n, right], 1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True) * 0.5 + 0.5


os.makedirs(OUT, exist_ok=True)
os.makedirs(WORK, exist_ok=True)
save = lambda a, n, q: Image.fromarray((a * 255 + 0.5).astype('u1')).save(os.path.join(OUT, n), quality=q, optimize=True)
if '--uniforms' in sys.argv:
    for n in sys.argv[sys.argv.index('--uniforms') + 1:] or VARIANTS:
        save(bake(VARIANTS[n]), f'soldier_{n}.jpg', 84)
    sys.exit()
if '--no-textures' not in sys.argv:
    save(normal_atlas(), 'soldier_normal.jpg', 88)
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(lambda kv: save(bake(kv[1]), f'soldier_{kv[0]}.jpg', 84), VARIANTS.items()))

# ---------------------------------------------------------------- detail levels (meshoptimizer)
if not os.path.exists(os.path.join(WORK, 'node_modules', 'meshoptimizer')):
    subprocess.run('npm install --silent --no-audit --no-fund --prefix . meshoptimizer@1.3.0', cwd=WORK, shell=True, check=True)
blob, jobs = b'', []
for name, q in pieces.items():
    p32, f32 = q['p'].astype('<f4').tobytes(), q['f'].astype('<u4').tobytes()
    jobs.append(dict(name=name, verts=len(q['p']), tris=len(q['f']), pos=len(blob), idx=len(blob) + len(p32)))
    blob += p32 + f32
open(os.path.join(WORK, 'in.bin'), 'wb').write(blob)
json.dump(dict(jobs=jobs, lods=LODS), open(os.path.join(WORK, 'in.json'), 'w'))
open(os.path.join(WORK, 'lod.mjs'), 'w').write("""
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier as S } from 'meshoptimizer';
await S.ready;
const { jobs, lods } = JSON.parse(readFileSync('in.json'));
const raw = readFileSync('in.bin'); const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
const out = {};
for (const j of jobs) {
  const pos = new Float32Array(buf, j.pos, j.verts * 3), idx = new Uint32Array(buf, j.idx, j.tris * 3);
  out[j.name] = lods.map(([keep, err]) => Array.from(S.simplify(idx, pos, 3, Math.floor(idx.length * keep / 3) * 3, err, ['ErrorAbsolute'])[0]));
}
writeFileSync('out.json', JSON.stringify(out));
""")
subprocess.run(['node', 'lod.mjs'], cwd=WORK, check=True)
lod_idx = json.load(open(os.path.join(WORK, 'out.json')))

# ---------------------------------------------------------------- glTF writing
bin_, views, accs = bytearray(), [], []


def put(arr, kind, target=None, norm=False, minmax=False):
    while len(bin_) % 4:
        bin_.append(0)
    views.append({'buffer': 0, 'byteOffset': len(bin_), 'byteLength': arr.nbytes, **({'target': target} if target else {})})
    bin_.extend(arr.tobytes())
    code = {v: k for k, v in CT.items()}[arr.dtype.str[1:]]
    a = {'bufferView': len(views) - 1, 'componentType': code, 'count': len(arr), 'type': kind}
    if norm:
        a['normalized'] = True
    if minmax:
        a['min'], a['max'] = np.atleast_1d(arr.min(0)).tolist(), np.atleast_1d(arr.max(0)).tolist()
    accs.append(a)
    return len(accs) - 1


gnodes = []
for n in BONES:
    t, q = REST[n]
    gnodes.append({'name': n, 'translation': t.tolist(), 'rotation': q.tolist(), 'children': [B[c] for c in BONES if PARENT[c] == n]})
    if not gnodes[-1]['children']:
        del gnodes[-1]['children']
ibm = np.stack([np.linalg.inv(REST_W[n]).T.reshape(16) for n in BONES]).astype('<f4')
skin = {'joints': list(range(len(BONES))), 'inverseBindMatrices': put(ibm, 'MAT4'), 'skeleton': 0}
meshes = []
for name, q in pieces.items():
    top = np.argsort(-q['d'], 1)[:, :4]
    w = np.take_along_axis(q['d'], top, 1)
    w = np.where(w < 0.02, 0, w)
    w8 = np.round(w / w.sum(1, keepdims=True) * 255).astype(int)
    w8[:, 0] += 255 - w8.sum(1)
    top = np.where(w8 == 0, 0, top)
    n4 = np.c_[np.round(q['n'] * 127), np.zeros(len(q['n']))].astype('i1')
    attr = {'POSITION': put(q['p'].astype('<f4'), 'VEC3', 34962, minmax=True), 'TEXCOORD_0': put(np.round(np.clip(q['uv'], 0, 1) * 65535).astype('<u2'), 'VEC2', 34962, True),
            'JOINTS_0': put(top.astype('u1'), 'VEC4', 34962), 'WEIGHTS_0': put(w8.astype('u1'), 'VEC4', 34962, True)}
    views.append({'buffer': 0, 'byteOffset': len(bin_), 'byteLength': n4.nbytes, 'byteStride': 4, 'target': 34962})
    bin_.extend(n4.tobytes())
    accs.append({'bufferView': len(views) - 1, 'componentType': 5120, 'count': len(n4), 'type': 'VEC3', 'normalized': True})
    attr['NORMAL'] = len(accs) - 1
    for i, idx in enumerate(lod_idx[name]):
        ind = put(np.array(idx, '<u2'), 'SCALAR', 34963)
        meshes.append({'name': f'{name}_{i}', 'primitives': [{'attributes': attr, 'indices': ind}]})
        gnodes.append({'name': f'{name}_{i}', 'mesh': len(meshes) - 1, 'skin': 0})
    print(f'{name:10} verts {len(q["p"]):5}  triangles {[len(i) // 3 for i in lod_idx[name]]}')

hip_scale = REST['pelvis'][0][2] / anim_rest_hip[2]
animations, speeds = [], {}
for name in CLIPS:
    clip = read_clip(name)
    end = max(t[-1] for t, _ in clip.values())
    ts = np.linspace(0, end, max(2, int(round(end * 24)) + 1))
    tacc = put(ts.astype('<f4'), 'SCALAR', minmax=True)
    ch, sm, poses = [], [], [dict() for _ in ts]
    for b in BONES[1:]:
        qs = np.stack([clip_at(clip, b, 'rotation', t) for t in ts])
        for i in range(1, len(qs)):
            if np.dot(qs[i], qs[i - 1]) < 0:
                qs[i] = -qs[i]
        tr = REST[b][0]
        for i in range(len(ts)):
            poses[i][b] = (tr, qs[i])
        sm.append({'input': tacc, 'output': put(qs.astype('<f4'), 'VEC4')})
        ch.append({'sampler': len(sm) - 1, 'target': {'node': B[b], 'path': 'rotation'}})
    hips = np.stack([clip_at(clip, 'pelvis', 'translation', t) for t in ts]) * hip_scale
    for i in range(len(ts)):
        poses[i]['pelvis'] = (hips[i], poses[i]['pelvis'][1])
    sm.append({'input': tacc, 'output': put(hips.astype('<f4'), 'VEC3')})
    ch.append({'sampler': len(sm) - 1, 'target': {'node': B['pelvis'], 'path': 'translation'}})
    animations.append({'name': name, 'channels': ch, 'samplers': sm})
    # Ground speed the clip was authored for: how fast a planted foot slides back under the body
    feet = np.array([[fk(p)[f'ball_{s}'][:3, 3] for s in 'lr'] for p in poses])
    vz = -np.gradient(feet[..., 2], ts, axis=0)
    planted = feet[..., 1] < feet[..., 1].min() + 0.025
    speeds[name] = round(float(np.median(vz[planted])), 2)
print('clip ground speeds m/s', speeds)

gltf = {'asset': {'version': '2.0', 'generator': 'build-soldier.py', 'copyright': 'CC0 1.0, base character and animations by Quaternius'},
        'scene': 0, 'scenes': [{'nodes': [0] + list(range(len(BONES), len(gnodes)))}], 'nodes': gnodes, 'meshes': meshes, 'skins': [skin],
        'animations': animations, 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(bin_)}]}
js = json.dumps(gltf, separators=(',', ':')).encode()
js += b' ' * (-len(js) % 4)
bin_.extend(b'\0' * (-len(bin_) % 4))
with open(os.path.join(OUT, 'soldier.glb'), 'wb') as f:
    f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(bin_)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(bin_), b'BIN\0') + bytes(bin_))
for n in sorted(os.listdir(OUT)):
    print(n, os.path.getsize(os.path.join(OUT, n)) // 1024, 'KB')
