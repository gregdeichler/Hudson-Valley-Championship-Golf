#!/usr/bin/env python3
"""
Slice Google Flow pixel-art assets from art/Flow/INDEX.json, re-encode swing/putt
frames into #F{material}{step*16}A5 palette-swappable codes, merge with the base pxl
atlas, pack art/atlas.png + src/atlas.ts, update PWA icons/thumb, and emit /tmp/flow_preview.png.
"""
import base64
import io
import json
import re
from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / 'art'
FLOW = ART / 'Flow'
PUBLIC = ROOT / 'public'
ATLAS_TS = ROOT / 'src' / 'atlas.ts'
BASE_PNG = ART / 'base_atlas.png'
BASE_JSON = ART / 'base_frames.json'


def load_or_snapshot_base() -> dict[str, Image.Image]:
    """Snapshot the original pxl atlas on first run so re-runs stay idempotent."""
    if BASE_PNG.exists() and BASE_JSON.exists():
        atlas_im = Image.open(BASE_PNG).convert('RGBA')
        frames = json.loads(BASE_JSON.read_text())
        return {k: atlas_im.crop((x, y, x + w, y + h)) for k, (x, y, w, h) in frames.items()}

    ts = ATLAS_TS.read_text()
    m = re.search(r'export const ATLAS_PNG = "data:image/png;base64,([^"]+)";', ts)
    if not m:
        raise RuntimeError('Could not locate ATLAS_PNG in src/atlas.ts')
    png_bytes = base64.b64decode(m.group(1))
    BASE_PNG.write_bytes(png_bytes)
    frames = {
        km.group(1): [int(km.group(2)), int(km.group(3)), int(km.group(4)), int(km.group(5))]
        for km in re.finditer(r'"([^"]+)":\s*\[(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\]', ts)
    }
    BASE_JSON.write_text(json.dumps(frames, indent=2) + '\n')
    atlas_im = Image.open(io.BytesIO(png_bytes)).convert('RGBA')
    return {k: atlas_im.crop((x, y, x + w, y + h)) for k, (x, y, w, h) in frames.items()}


def remove_slate_bg(im: Image.Image, tol: float = 28.0, clear_interior: bool = True, edge_strip: bool = True) -> Image.Image:
    """Chroma-key Flow's #263241 dark slate background while protecting dark outlines."""
    rgb = np.array(im.convert('RGB'), dtype=np.float32)
    h, w, _ = rgb.shape
    top = np.median(rgb[: min(16, h), :, :], axis=0)
    bot = np.median(rgb[max(0, h - 16):, :, :], axis=0)
    corners = np.vstack([rgb[:8, :8].reshape(-1, 3), rgb[:8, -8:].reshape(-1, 3), rgb[-8:, :8].reshape(-1, 3), rgb[-8:, -8:].reshape(-1, 3)])
    global_bg = np.median(corners, axis=0)
    bg_col = 0.5 * (top + bot)
    bad_col = np.linalg.norm(bg_col - global_bg, axis=1) > 18.0
    bg_col[bad_col] = top[bad_col]
    bad_top = np.linalg.norm(bg_col - global_bg, axis=1) > 18.0
    bg_col[bad_top] = global_bg

    dist = np.linalg.norm(rgb - bg_col[None, :, :], axis=2)
    bg_mask = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()

    def seed(y: int, x: int) -> None:
        if not bg_mask[y, x] and dist[y, x] <= tol:
            bg_mask[y, x] = True
            q.append((y, x))

    for x in range(w):
        seed(0, x)
        seed(h - 1, x)
    for y in range(h):
        seed(y, 0)
        seed(y, w - 1)
    while q:
        y, x = q.popleft()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not bg_mask[ny, nx] and dist[ny, nx] <= tol:
                bg_mask[ny, nx] = True
                q.append((ny, nx))

    if clear_interior:
        cand = (~bg_mask) & (dist <= 22.0)
        seen = np.zeros((h, w), dtype=bool)
        for sy, sx in zip(*np.where(cand)):
            if seen[sy, sx]:
                continue
            comp = []
            cq = deque([(int(sy), int(sx))])
            seen[sy, sx] = True
            while cq:
                cy, cx = cq.popleft()
                comp.append((cy, cx))
                for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < h and 0 <= nx < w and cand[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        cq.append((ny, nx))
            if len(comp) >= 12:
                ys = [p[0] for p in comp]
                xs = [p[1] for p in comp]
                if float(dist[ys, xs].mean()) <= 14.5:
                    bg_mask[ys, xs] = True

    if edge_strip:
        for _ in range(2):
            adj = np.zeros((h, w), dtype=bool)
            adj[1:, :] |= bg_mask[:-1, :]
            adj[:-1, :] |= bg_mask[1:, :]
            adj[:, 1:] |= bg_mask[:, :-1]
            adj[:, :-1] |= bg_mask[:, 1:]
            luma = rgb.max(axis=2)
            fringe = (~bg_mask) & adj & (dist < 42.0) & (luma > 38.0)
            if not fringe.any():
                break
            bg_mask |= fringe

    out = np.zeros((h, w, 4), dtype=np.uint8)
    out[:, :, :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    out[:, :, 3] = np.where(bg_mask, 0, 255).astype(np.uint8)
    return Image.fromarray(out)


def crop_alpha(im: Image.Image) -> Image.Image:
    bbox = im.getbbox()
    return im.crop(bbox) if bbox else im


def crisp_resize(im: Image.Image, target_w: int, target_h: int, alpha_thresh: int = 128) -> Image.Image:
    resized = im.resize((max(1, target_w), max(1, target_h)), Image.Resampling.LANCZOS)
    arr = np.array(resized)
    arr[:, :, 3] = np.where(arr[:, :, 3] >= alpha_thresh, 255, 0).astype(np.uint8)
    return Image.fromarray(arr)


def fit_sprite(im: Image.Image, max_w: int, max_h: int, alpha_thresh: int = 128) -> Image.Image:
    c = crop_alpha(im)
    scale = min(max_w / max(1, c.width), max_h / max(1, c.height))
    tw = max(1, int(round(c.width * scale)))
    th = max(1, int(round(c.height * scale)))
    return crisp_resize(c, tw, th, alpha_thresh=alpha_thresh)


def split_spans(proj: np.ndarray, min_len: int = 10) -> list[tuple[int, int]]:
    spans: list[tuple[int, int]] = []
    in_s = False
    s = 0
    for i, val in enumerate(proj):
        if val and not in_s:
            s = i
            in_s = True
        elif not val and in_s:
            if i - s >= min_len:
                spans.append((s, i))
            in_s = False
    if in_s and len(proj) - s >= min_len:
        spans.append((s, len(proj)))
    return spans


def connected_components(fg: np.ndarray) -> tuple[np.ndarray, list[tuple[int, int, int, int, int, int]]]:
    h, w = fg.shape
    lab = np.zeros((h, w), dtype=np.int32)
    comps: list[tuple[int, int, int, int, int, int]] = []
    cur = 0
    for y in range(h):
        xs = np.where(fg[y] & (lab[y] == 0))[0]
        for x in xs:
            if lab[y, x] != 0:
                continue
            cur += 1
            q = deque([(y, int(x))])
            lab[y, x] = cur
            minx = maxx = int(x)
            miny = maxy = y
            area = 0
            while q:
                cy, cx = q.popleft()
                area += 1
                if cx < minx: minx = cx
                if cx > maxx: maxx = cx
                if cy < miny: miny = cy
                if cy > maxy: maxy = cy
                for dy in (-1, 0, 1):
                    ny = cy + dy
                    if 0 <= ny < h:
                        for dx in (-1, 0, 1):
                            nx = cx + dx
                            if 0 <= nx < w and fg[ny, nx] and lab[ny, nx] == 0:
                                lab[ny, nx] = cur
                                q.append((ny, nx))
            comps.append((area, minx, miny, maxx + 1, maxy + 1, cur))
    comps.sort(key=lambda c: -c[0])
    return lab, comps


def extract_swing_frames(im_rgba: Image.Image, expected: int) -> list[Image.Image]:
    arr = np.array(im_rgba)
    fg = arr[:, :, 3] > 0
    h, w = fg.shape
    lab, comps = connected_components(fg)
    big = [c for c in comps if c[0] > 3000]

    frames_masks: list[tuple[int, np.ndarray]] = []
    for area, x0, y0, x1, y1, cid in big:
        sub_mask = lab == cid
        torso_proj = sub_mask[int(h * 0.35):int(h * 0.62), x0:x1].sum(axis=0) > 15
        tspans = split_spans(torso_proj, min_len=35)
        if len(tspans) >= 2:
            cuts = [x0]
            for i in range(len(tspans) - 1):
                g0 = x0 + tspans[i][1]
                g1 = x0 + tspans[i + 1][0]
                low_sums = sub_mask[int(h * 0.56):, g0:g1].sum(axis=0)
                if (low_sums == 0).any():
                    empty_cols = np.where(low_sums == 0)[0]
                    cut = g0 + int(empty_cols[-1])
                else:
                    cut = g0 + int(np.argmin(sub_mask[:, g0:g1].sum(axis=0)))
                cuts.append(cut)
            cuts.append(x1)
            for i in range(len(cuts) - 1):
                m = np.zeros_like(sub_mask)
                m[:, cuts[i]:cuts[i + 1]] = sub_mask[:, cuts[i]:cuts[i + 1]]
                frames_masks.append((cuts[i], m))
        else:
            frames_masks.append((x0, sub_mask))

    frames_masks.sort(key=lambda t: t[0])
    if len(frames_masks) != expected:
        raise RuntimeError(f'Expected {expected} swing frames, found {len(frames_masks)}')

    result: list[Image.Image] = []
    for _, mask in frames_masks:
        f_arr = arr.copy()
        r = f_arr[:, :, 0].astype(np.int16)
        g = f_arr[:, :, 1].astype(np.int16)
        b = f_arr[:, :, 2].astype(np.int16)
        grass_fleck = (g - r > 18) & (g - b > 18) & (g > 70)
        keep = mask & (~grass_fleck)
        flab, fcomps = connected_components(keep)
        if fcomps:
            valid_ids = {c[5] for c in fcomps if c[0] >= 250}
            if not valid_ids:
                valid_ids = {fcomps[0][5]}
            keep = np.isin(flab, list(valid_ids))
        f_arr[~keep] = (0, 0, 0, 0)
        ys, xs = np.where(keep)
        result.append(Image.fromarray(f_arr[ys.min():ys.max() + 1, xs.min():xs.max() + 1]))
    return result


def encode_material_frame(im: Image.Image, female: bool, feet_x: int, feet_y: int) -> Image.Image:
    """
    Re-encode shirt, hat/visor, pants, skin, and hair pixels into #F{m}{step*16}A5 codes
    so src/art.ts can palette-swap all 16 Tour golfers + custom golfers dynamically.
    Materials: 1=skin, 2=shirt, 3=pants, 4=hair, 5=hat/visor.
    """
    arr = np.array(im.convert('RGBA'))
    h, w, _ = arr.shape
    a = arr[:, :, 3]
    fg = a > 0
    if not fg.any():
        return im

    ys_fg, _ = np.where(fg)
    bot_y = int(ys_fg.max())
    yy, xx = np.mgrid[0:h, 0:w]
    dx_center = np.abs(xx - feet_x)

    # Anchor head top strictly on the solid central head column (ignoring raised clubs/arms)
    head_band_cols = fg & (dx_center <= 4)
    head_row_sums = head_band_cols.sum(axis=1)
    head_rows = np.where(head_row_sums >= 2)[0]
    top_y = int(head_rows.min()) if len(head_rows) else int(ys_fg.min())
    body_h = max(1, bot_y - top_y + 1)

    rgb = arr[:, :, :3].astype(np.float32)
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    diff = mx - mn
    sat = np.where(mx > 0, diff / np.maximum(mx, 1.0), 0.0)
    hue = np.zeros_like(mx)
    m_pos = diff > 1e-3
    mr = m_pos & (mx == r)
    mg = m_pos & (mx == g) & (~mr)
    mb = m_pos & (~mr) & (~mg)
    hue[mr] = (60.0 * ((g[mr] - b[mr]) / diff[mr]) + 360.0) % 360.0
    hue[mg] = (60.0 * ((b[mg] - r[mg]) / diff[mg]) + 120.0) % 360.0
    hue[mb] = (60.0 * ((r[mb] - g[mb]) / diff[mb]) + 240.0) % 360.0

    rel_y = (yy - top_y) / body_h

    non_outline = fg & (mx >= 46) & (yy < bot_y - 1)
    in_core = dx_center <= 12

    is_crimson = (r > 52) & ((r - g) >= 28) & (b >= g - 5) & ((hue >= 330) | (hue <= 10))
    is_white = (sat < 0.30) & (mx > 135)
    is_khaki = (hue >= 33) & (hue <= 62) & (sat >= 0.14) & (sat <= 0.65) & (mx >= 85)
    is_skin = (r > g) & (g >= b - 2) & ((r - b) >= 16) & (hue < 33) & (mx >= 82) & (~is_crimson)
    is_dark_hair = (mx >= 30) & (mx <= 105) & ((r - b) >= 6) & (~is_crimson)

    mat = np.zeros((h, w), dtype=np.uint8)

    if not female:
        m_hat = non_outline & is_crimson & (rel_y >= -0.05) & (rel_y <= 0.28) & (dx_center <= 8)
        m_shirt = non_outline & in_core & is_white & (rel_y >= 0.14) & (rel_y <= 0.60) & (~m_hat)
        m_pants = non_outline & is_khaki & (rel_y >= 0.46) & (yy < bot_y - 2)
        m_skin = non_outline & is_skin & (rel_y >= 0.03) & (rel_y <= 0.62) & (~m_hat) & (~m_pants)
        m_hair = non_outline & is_dark_hair & (rel_y >= 0.0) & (rel_y <= 0.32) & (~m_hat) & (~m_skin)
    else:
        # Exclude raised follow-through white golf gloves (high or wide outside center head column)
        m_hat = non_outline & is_white & (rel_y >= -0.02) & (rel_y <= 0.20) & (dx_center <= 5)
        m_shirt = non_outline & in_core & is_crimson & (rel_y >= 0.12) & (rel_y <= 0.62) & (~m_hat)
        m_pants = non_outline & is_khaki & (rel_y >= 0.46) & (yy < bot_y - 2)
        m_skin = non_outline & is_skin & (rel_y >= 0.03) & (rel_y <= 0.62) & (~m_hat) & (~m_shirt) & (~m_pants)
        m_hair = fg & (mx >= 28) & (mx <= 100) & (rel_y >= -0.02) & (rel_y <= 0.34) & (~m_hat) & (~m_shirt) & (~m_skin) & (dx_center <= 9)

    mat[m_pants] = 3
    mat[m_skin] = 1
    mat[m_shirt] = 2
    mat[m_hair] = 4
    mat[m_hat] = 5

    # Grow skin 1px into adjacent unassigned warm shaded wrist/neck rim pixels
    swing_skin_grow = (
        fg & (~m_hat) & (~m_shirt) & (~m_pants) & (~m_hair)
        & (mx >= 62) & (r > g) & (g >= b - 3) & ((r - b) >= 12) & (hue < 36)
        & (rel_y >= 0.02) & (rel_y <= 0.64)
    )
    m_skin = m_skin | (_dilate4(m_skin) & swing_skin_grow)
    mat[m_skin] = 1

    luma = 0.299 * r + 0.587 * g + 0.114 * b
    out = arr.copy()
    for m_id in (1, 2, 3, 4, 5):
        mask_m = mat == m_id
        if not mask_m.any():
            continue
        vals = luma[mask_m]
        lo = float(np.percentile(vals, 5))
        hi = float(np.percentile(vals, 95))
        span = max(8.0, hi - lo)
        ys_m, xs_m = np.where(mask_m)
        for idx_p in range(len(ys_m)):
            y, x = int(ys_m[idx_p]), int(xs_m[idx_p])
            t = max(0.0, min(1.0, (float(vals[idx_p]) - lo) / span))
            # Encode continuous tone in g_byte [64..255] so swapRamps smoothly interpolates luminance
            out[y, x, 0] = 0xF0 + m_id
            out[y, x, 1] = int(round(64 + t * 191))
            out[y, x, 2] = 0xA5
            out[y, x, 3] = 255
    return Image.fromarray(out)


def build_swing_set(path: Path, expected: int, female: bool, prefix: str) -> dict[str, Image.Image]:
    CANVAS_W, CANVAS_H = 56, 48
    FEET_X, FEET_Y = 28, 44
    raw_im = Image.open(path)
    rgba = remove_slate_bg(raw_im, tol=28.0, clear_interior=True)
    frames = extract_swing_frames(rgba, expected)

    f0 = np.array(frames[0])
    a0 = f0[:, :, 3] > 0
    cx0 = f0.shape[1] // 2
    cw0 = max(6, int(f0.shape[1] * 0.35))
    ys0 = np.where(a0[:, max(0, cx0 - cw0):min(f0.shape[1], cx0 + cw0)].any(axis=1))[0]
    body_h0 = int(ys0.max() - ys0.min() + 1)
    scale = 36.0 / max(1, body_h0)

    out_frames: dict[str, Image.Image] = {}
    for i, fr in enumerate(frames):
        tw = max(1, int(round(fr.width * scale)))
        th = max(1, int(round(fr.height * scale)))
        small = crisp_resize(fr, tw, th, alpha_thresh=118)
        s_arr = np.array(small)
        sa = s_arr[:, :, 3] > 0
        # Drop any isolated dust speck left after downscaling
        slab, scomps = connected_components(sa)
        if scomps:
            valid = {c[5] for c in scomps if c[0] >= 16}
            if not valid:
                valid = {scomps[0][5]}
            sa = np.isin(slab, list(valid))
            s_arr[~sa] = (0, 0, 0, 0)
            small = Image.fromarray(s_arr)
        ys_s, xs_s = np.where(sa)
        bot = int(ys_s.max())
        foot_ys = np.where(sa[max(0, bot - 5):bot + 1, :])[1]
        fx_local = int(round(0.5 * (foot_ys.min() + foot_ys.max()))) if len(foot_ys) else tw // 2

        ox = FEET_X - fx_local
        oy = FEET_Y - bot
        canvas = Image.new('RGBA', (CANVAS_W, CANVAS_H), (0, 0, 0, 0))
        if oy < 0:
            small = small.crop((0, -oy, small.width, small.height))
            oy = 0
        canvas.paste(small, (ox, oy), small)
        encoded = encode_material_frame(canvas, female=female, feet_x=FEET_X, feet_y=FEET_Y)
        out_frames[f'{prefix}_{i}'] = encoded
    return out_frames


def slice_grid_sheet(path: Path, expected_rows: list[int], tol: float = 28.0) -> list[list[Image.Image]]:
    """Slice a uniform-row Flow sheet into tight cropped RGBA images."""
    rgba = remove_slate_bg(Image.open(path), tol=tol, clear_interior=True)
    arr = np.array(rgba)
    fg = arr[:, :, 3] > 0
    rows = split_spans(fg.any(axis=1), min_len=24)
    if len(rows) != len(expected_rows):
        raise RuntimeError(f'{path.name}: expected {len(expected_rows)} rows, found {len(rows)}')
    out: list[list[Image.Image]] = []
    for r_idx, (ry0, ry1) in enumerate(rows):
        cols = split_spans(fg[ry0:ry1, :].any(axis=0), min_len=24)
        if len(cols) != expected_rows[r_idx]:
            raise RuntimeError(f'{path.name} row {r_idx}: expected {expected_rows[r_idx]} cols, found {len(cols)}')
        out.append([crop_alpha(rgba.crop((cx0, ry0, cx1, ry1))) for cx0, cx1 in cols])
    return out


def quantize_sprite(im: Image.Image, colors: int = 44) -> Image.Image:
    arr = np.array(im.convert('RGBA'))
    a = arr[:, :, 3]
    rgb_im = Image.fromarray(arr[:, :, :3])
    q = rgb_im.quantize(colors=colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).convert('RGB')
    out = np.dstack([np.array(q), np.where(a >= 128, 255, 0).astype(np.uint8)])
    return Image.fromarray(out)


def slice_wildlife_primary(path: Path) -> dict[str, Image.Image]:
    rows = slice_grid_sheet(path, [4, 4, 4])
    target_h = [12, 17, 12]
    scaled = []
    for r_idx, row in enumerate(rows):
        mh = max(c.height for c in row)
        sc = target_h[r_idx] / mh
        scaled.append([quantize_sprite(crisp_resize(c, max(1, int(round(c.width * sc))), max(1, int(round(c.height * sc)))), 40) for c in row])
    g, d, f = scaled
    return {
        'goose_idle_0': g[0], 'goose_idle_1': g[1],
        'goose_walk_0': g[0], 'goose_walk_1': g[1], 'goose_walk_2': g[2], 'goose_walk_3': g[3],
        'deer_walk_0': d[0], 'deer_walk_1': d[3], 'deer_walk_2': d[0], 'deer_walk_3': d[3],
        'deer_run_0': d[0], 'deer_run_1': d[3],
        'deer_graze_0': d[1], 'deer_graze_1': d[2],
        'fox_0': f[0], 'fox_1': f[1], 'fox_2': f[2], 'fox_3': f[3],
    }


def slice_wildlife_extra(path: Path) -> dict[str, Image.Image]:
    rows = slice_grid_sheet(path, [3, 2])
    out: dict[str, Image.Image] = {}
    # Woodchuck / groundhog (3 frames): bottom-aligned on 12x11 canvas
    hog_raw = rows[0]
    mh = max(c.height for c in hog_raw)
    sc_h = 11.0 / mh
    for i, c in enumerate(hog_raw):
        sm = crisp_resize(c, max(1, int(round(c.width * sc_h))), max(1, int(round(c.height * sc_h))), alpha_thresh=115)
        w_canv = max(12, sm.width)
        canv = Image.new('RGBA', (w_canv, 11), (0, 0, 0, 0))
        canv.paste(sm, ((w_canv - sm.width) // 2, 11 - sm.height), sm)
        out[f'groundhog_{i}'] = quantize_sprite(canv, 36)

    # Flying goose (2 frames): uniform ~16x12
    fly_raw = rows[1]
    mfh = max(c.height for c in fly_raw)
    sc_f = 12.0 / mfh
    for i, c in enumerate(fly_raw):
        sm = crisp_resize(c, max(1, int(round(c.width * sc_f))), max(1, int(round(c.height * sc_f))), alpha_thresh=115)
        out[f'goose_fly_{i}'] = quantize_sprite(sm, 36)
    return out


def slice_scenery_trees(decid_path: Path, ever_path: Path) -> dict[str, Image.Image]:
    out: dict[str, Image.Image] = {}
    decid = slice_grid_sheet(decid_path, [4])[0]
    dec_variants = [('green', decid[0]), ('yellow', decid[1]), ('red', decid[2]), ('', decid[3])]
    dec_sizes = {'l': (27, 32), 'm': (21, 25), 's': (17, 20), 't': (15, 18), 'xs': (13, 15)}
    for suf, im in dec_variants:
        for sz, (tw, th) in dec_sizes.items():
            key = f'tree_{sz}_{suf}' if suf else f'tree_{sz}'
            sm = crisp_resize(im, tw, th, alpha_thresh=112)
            out[key] = quantize_sprite(sm, 40)

    ever = slice_grid_sheet(ever_path, [4], tol=32.0)[0]
    pine_im, spruce_im, apple_im, rock_im = ever
    con_sizes = {'l': (23, 33), 'm': (19, 28), 's': (15, 23), 't': (13, 20), 'xs': (11, 17)}
    for sz, (tw, th) in con_sizes.items():
        out[f'pine_{sz}'] = quantize_sprite(crisp_resize(pine_im, tw, th, alpha_thresh=112), 40)
        out[f'spruce_{sz}'] = quantize_sprite(crisp_resize(spruce_im, tw, th, alpha_thresh=112), 40)

    for sz, (tw, th) in {'s': (17, 19), 't': (15, 16), 'xs': (13, 14)}.items():
        out[f'apple_{sz}'] = quantize_sprite(crisp_resize(apple_im, tw, th, alpha_thresh=112), 44)

    for sz, (tw, th) in {'s': (14, 10), 't': (11, 8), 'xs': (9, 7)}.items():
        out[f'rock_{sz}'] = quantize_sprite(crisp_resize(rock_im, tw, th, alpha_thresh=115), 32)
    return out


def slice_props_and_cottage(path: Path) -> dict[str, Image.Image]:
    rows = slice_grid_sheet(path, [5, 1])
    out: dict[str, Image.Image] = {}

    def recolor_flag(im: Image.Image, palette: tuple[tuple[int, int, int], tuple[int, int, int], tuple[int, int, int]]) -> Image.Image:
        arr = np.array(im.convert('RGBA'))
        r = arr[:, :, 0].astype(np.float32)
        g = arr[:, :, 1].astype(np.float32)
        b = arr[:, :, 2].astype(np.float32)
        cloth = (arr[:, :, 3] > 0) & ((r - g) > 28) & (r > 60)
        if cloth.any():
            vals = (0.299 * r + 0.587 * g + 0.114 * b)[cloth]
            p33, p68 = np.percentile(vals, [33, 68])
            c_sh, c_mid, c_hi = palette
            ys, xs = np.where(cloth)
            for idx_p in range(len(ys)):
                v = float(vals[idx_p])
                col = c_sh if v <= p33 else c_mid if v <= p68 else c_hi
                arr[ys[idx_p], xs[idx_p], :3] = col
        return Image.fromarray(arr)

    # Row 0 frames 0..2: crimson (front), white (middle), and blue (back) tournament flags
    for i in range(3):
        fl = rows[0][i]
        arr = np.array(fl)
        r = arr[:, :, 0].astype(np.int16)
        g = arr[:, :, 1].astype(np.int16)
        red_cols = np.where((r - g > 45) & (arr[:, :, 3] > 0))[1]
        if len(red_cols):
            fl = fl.crop((int(red_cols.min()), 0, fl.width, fl.height))
        fl_fit = fit_sprite(fl, 10, 7, alpha_thresh=110)
        out[f'flag_{i}'] = quantize_sprite(fl_fit, 24)
        out[f'flag_white_{i}'] = quantize_sprite(recolor_flag(fl_fit, ((166, 182, 204), (223, 231, 242), (255, 255, 255))), 16)
        out[f'flag_blue_{i}'] = quantize_sprite(recolor_flag(fl_fit, ((22, 71, 158), (41, 121, 232), (98, 188, 255))), 16)

    # Row 0 frame 4: gold/white tournament tee marker
    out['tee_marker'] = quantize_sprite(fit_sprite(rows[0][4], 5, 4, alpha_thresh=110), 24)

    # Row 1: colonial starter cottage landmark
    out['lm_cottage'] = quantize_sprite(fit_sprite(rows[1][0], 48, 36, alpha_thresh=118), 56)
    return out


def slice_golf_balls_and_cup(path: Path) -> dict[str, Image.Image]:
    """Slice dimpled Flow golf ball + 3/4 cup into HUD, flight, course, and cup sizes."""
    ball_raw, cup_raw = slice_grid_sheet(path, [2], tol=28.0)[0]

    # Sample the bright specular ball at clean crisp pixel resolutions
    b_15 = crisp_resize(ball_raw, 15, 15, alpha_thresh=110)
    # Sharpen subtle dimples on 15x15 HUD ball without darkening highlights
    b_arr = np.array(b_15, dtype=np.float32)
    fg15 = b_arr[:, :, 3] > 0
    # Darken outline edge pixels slightly so 15x15 ball pops against #14213d HUD
    dim = b_arr.copy()
    dim[:, :, :3] = np.clip(dim[:, :, :3] * 0.54, 0, 255)
    b_15_dim = Image.fromarray(dim.astype(np.uint8))

    # High-apex 7x7 dimpled sphere from Flow ball
    b_7 = crisp_resize(ball_raw, 7, 7, alpha_thresh=115)
    # Enforce crisp circular corners & subtle underside dimple contrast at 7x7
    b7 = np.array(b_7)
    for cy, cx in ((0, 0), (0, 6), (6, 0), (6, 6), (0, 1), (1, 0), (0, 5), (1, 6), (5, 0), (6, 1), (5, 6), (6, 5)):
        b7[cy, cx, 3] = 0
    b_7 = Image.fromarray(b7)

    # Standard 5x5 course ball from Flow ball (rounded cross-circle silhouette with shaded bottom-right rim)
    b_5 = crisp_resize(ball_raw, 5, 5, alpha_thresh=105)
    b5 = np.array(b_5)
    for cy, cx in ((0, 0), (0, 4), (4, 0), (4, 4)):
        b5[cy, cx, 3] = 0
    # Ensure center-top gleam + subtle dimple/shadow contrast on 5x5
    b5[1, 1, :3] = (255, 255, 255)
    b5[2, 2, :3] = (232, 238, 245)
    b5[3, 3, :3] = (145, 162, 184)
    b_5 = Image.fromarray(b5)

    # Sinking 4x4 ball (chamfered 12px circle so it stays round, never a '+' cross)
    b_4 = crisp_resize(ball_raw, 4, 4, alpha_thresh=90)
    b4 = np.array(b_4)
    for cy, cx in ((0, 0), (0, 3), (3, 0), (3, 3)):
        b4[cy, cx, 3] = 0
    b4[0, 1] = (255, 255, 255, 255); b4[0, 2] = (232, 238, 246, 255)
    b4[1, 0] = (255, 255, 255, 255); b4[1, 1] = (255, 255, 255, 255); b4[1, 2] = (224, 232, 242, 255); b4[1, 3] = (176, 190, 208, 255)
    b4[2, 0] = (212, 222, 234, 255); b4[2, 1] = (202, 214, 228, 255); b4[2, 2] = (158, 174, 194, 255); b4[2, 3] = (118, 134, 156, 255)
    b4[3, 1] = (132, 148, 168, 255); b4[3, 2] = (92, 108, 130, 255)
    b_3 = Image.fromarray(b4)

    cup_7 = crisp_resize(cup_raw, 7, 4, alpha_thresh=110)

    return {
        'ball_hud': quantize_sprite(b_15, 32),
        'ball_hud_dim': quantize_sprite(b_15_dim, 24),
        'ball_lg': quantize_sprite(b_7, 24),
        'ball': quantize_sprite(b_5, 16),
        'ball_small': quantize_sprite(b_3, 12),
        'cup': quantize_sprite(cup_7, 20),
    }


def _dilate4(mask: np.ndarray) -> np.ndarray:
    """4-connected morphological dilation without border wrap-around."""
    out = mask.copy()
    out[1:, :] |= mask[:-1, :]
    out[:-1, :] |= mask[1:, :]
    out[:, 1:] |= mask[:, :-1]
    out[:, :-1] |= mask[:, 1:]
    return out


def build_portrait_mask(im: Image.Image, idx: int) -> Image.Image:
    """Build a 42x46 material mask (1=skin, 2=shirt, 5=hat) using geodesic rim growth while preserving eyes, hair, beards, and outlines."""
    arr = np.array(im.convert('RGBA'))
    h, w, _ = arr.shape
    a = arr[:, :, 3]
    fg = a > 0
    rgb = arr[:, :, :3].astype(np.float32)
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    diff = mx - mn
    sat = np.where(mx > 0, diff / np.maximum(mx, 1.0), 0.0)
    hue = np.zeros_like(mx)
    m_pos = diff > 1e-3
    mr = m_pos & (mx == r)
    mg = m_pos & (mx == g) & (~mr)
    mb = m_pos & (~mr) & (~mg)
    hue[mr] = (60.0 * ((g[mr] - b[mr]) / diff[mr]) + 360.0) % 360.0
    hue[mg] = (60.0 * ((b[mg] - r[mg]) / diff[mg]) + 120.0) % 360.0
    hue[mb] = (60.0 * ((r[mb] - g[mb]) / diff[mb]) + 240.0) % 360.0
    luma = 0.299 * r + 0.587 * g + 0.114 * b
    yy, xx = np.mgrid[0:h, 0:w]

    non_outline = fg & (mx >= 52)
    is_eye_white = (yy >= 17) & (yy <= 29) & (xx >= 14) & (xx <= 30) & (mx > 140) & (sat < 0.24) & ((r - b) < 34)
    is_lips = (yy >= 25) & (yy <= 28) & (xx >= 18) & (xx <= 25) & ((r - g) >= 36) & ((g - b) <= 18) & (hue < 18)
    warm_neck_skin = (r > g + 8) & (g >= b + 4) & (hue < 36) & (mx >= 120)

    # 1. Shirt/collar zone per portrait + 2px geodesic collar rim growth
    m_shirt = np.zeros((h, w), dtype=bool)
    shirt_grow = np.zeros((h, w), dtype=bool)
    if idx in (0, 3):
        m_shirt = non_outline & (yy >= 32) & (sat < 0.28) & (mx >= 105)
        shirt_grow = fg & (yy >= 30) & (sat < 0.34) & (mx >= 70) & (~warm_neck_skin)
    elif idx == 1:
        m_shirt = non_outline & (yy >= 33) & (hue >= 135) & (hue <= 215) & (mx >= 55)
        shirt_grow = fg & (yy >= 31) & (hue >= 130) & (hue <= 225) & (mx >= 44)
    elif idx == 2:
        m_shirt = non_outline & (yy >= 34) & (hue >= 22) & (hue <= 62) & (sat >= 0.32) & (mx >= 95)
        shirt_grow = fg & (yy >= 33) & (hue >= 24) & (hue <= 66) & (sat >= 0.28) & (mx >= 58)
    elif idx == 4:
        m_shirt = non_outline & (yy >= 32) & (hue >= 190) & (hue <= 260) & (sat >= 0.28) & (mx >= 55)
        shirt_grow = fg & (yy >= 30) & (hue >= 185) & (hue <= 265) & (sat >= 0.20) & (mx >= 44)
    elif idx == 5:
        m_shirt = non_outline & (yy >= 33) & (hue >= 110) & (hue <= 185) & (mx >= 50)
        shirt_grow = fg & (yy >= 31) & (hue >= 105) & (hue <= 195) & (mx >= 44)
    elif idx == 6:
        m_shirt = non_outline & (yy >= 32) & (sat < 0.26) & (mx >= 50)
        shirt_grow = fg & (yy >= 30) & (sat < 0.32) & (mx >= 44) & (~warm_neck_skin)
    elif idx == 7:
        m_shirt = non_outline & (yy >= 33) & ((hue >= 335) | (hue <= 20)) & (sat >= 0.32) & (mx >= 110)
        shirt_grow = fg & (yy >= 31) & ((hue >= 330) | (hue <= 22)) & (sat >= 0.26) & (mx >= 65)
    elif idx == 8:
        m_shirt = non_outline & (yy >= 33) & (hue >= 170) & (hue <= 240) & (mx >= 65)
        shirt_grow = fg & (yy >= 31) & (hue >= 165) & (hue <= 245) & (mx >= 46)
    elif idx == 9:
        m_shirt = non_outline & (yy >= 32) & (hue >= 250) & (hue <= 330) & (mx >= 60)
        shirt_grow = fg & (yy >= 30) & (hue >= 245) & (hue <= 335) & (mx >= 46)
    elif idx == 10:
        m_shirt = non_outline & (yy >= 33) & (hue >= 12) & (hue <= 44) & (sat >= 0.50) & (mx >= 110)
        shirt_grow = fg & (yy >= 32) & (hue >= 14) & (hue <= 46) & (sat >= 0.42) & (mx >= 68)
    elif idx == 11:
        m_shirt = non_outline & (yy >= 33) & ((hue >= 325) | (hue <= 14)) & (sat >= 0.35) & (mx >= 65)
        shirt_grow = fg & (yy >= 31) & ((hue >= 320) | (hue <= 18)) & (sat >= 0.28) & (mx >= 46)
    for _ in range(2):
        m_shirt = m_shirt | (_dilate4(m_shirt) & shirt_grow)

    # 2. Hat / visor zone on the 8 hatted portraits + 2px geodesic brim growth (above eyes)
    m_hat = np.zeros((h, w), dtype=bool)
    hat_grow = np.zeros((h, w), dtype=bool)
    if idx == 0:
        m_hat = fg & (yy <= 16) & (hue >= 195) & (hue <= 255) & (sat >= 0.24) & (mx >= 48)
        hat_grow = fg & (~m_shirt) & (yy <= 18) & (hue >= 190) & (hue <= 265) & (sat >= 0.18) & (mx >= 44)
    elif idx == 1:
        m_hat = fg & (yy >= 6) & (yy <= 15) & (sat < 0.22) & (mx >= 145)
        hat_grow = fg & (~m_shirt) & (yy >= 6) & (yy <= 17) & (sat < 0.28) & (mx >= 95)
    elif idx == 2:
        m_hat = fg & (yy <= 15) & (hue >= 90) & (hue <= 180) & (sat >= 0.24) & (mx >= 48)
        hat_grow = fg & (~m_shirt) & (yy <= 17) & (hue >= 85) & (hue <= 185) & (sat >= 0.18) & (mx >= 44)
    elif idx == 3:
        m_hat = fg & (yy >= 8) & (yy <= 15) & ((hue >= 332) | (hue <= 10)) & (sat >= 0.45) & (mx >= 85)
        hat_grow = fg & (~m_shirt) & (yy >= 7) & (yy <= 18) & ((hue >= 325) | (hue <= 14)) & (sat >= 0.35) & (mx >= 60)
    elif idx == 4:
        m_hat = fg & (yy <= 15) & (hue >= 195) & (hue <= 265) & (sat >= 0.26) & (mx >= 48) & (mx <= 145)
        hat_grow = fg & (~m_shirt) & (yy <= 17) & (hue >= 190) & (hue <= 270) & (sat >= 0.22) & (mx >= 44) & (mx <= 155)
    elif idx == 6:
        m_hat = fg & (yy <= 15) & ((hue >= 332) | (hue <= 12)) & (sat >= 0.48) & (mx >= 88)
        hat_grow = fg & (~m_shirt) & (yy <= 17) & ((hue >= 325) | (hue <= 14)) & (sat >= 0.36) & (mx >= 60)
    elif idx == 7:
        m_hat = fg & (yy >= 7) & (yy <= 15) & (hue >= 195) & (hue <= 260) & (sat >= 0.28) & (mx >= 55)
        hat_grow = fg & (~m_shirt) & (yy >= 6) & (yy <= 18) & (hue >= 190) & (hue <= 265) & (sat >= 0.22) & (mx >= 44)
    elif idx == 8:
        m_hat = fg & (yy <= 16) & (hue >= 26) & (hue <= 62) & (sat >= 0.16) & (sat <= 0.56) & (mx >= 80)
        hat_grow = fg & (~m_shirt) & (yy <= 18) & (hue >= 22) & (hue <= 64) & (sat >= 0.14) & (sat <= 0.58) & (mx >= 65)
    for _ in range(2):
        m_hat = m_hat | (_dilate4(m_hat) & hat_grow)

    # 3. Skin zone (face, forehead, ears, neck, V-neck) + 4px geodesic dilation into shaded rims
    skin_base = (
        fg & (~m_hat) & (~m_shirt) & (~is_eye_white) & (~is_lips)
        & (mx >= 68) & (yy >= 10) & (yy <= 42) & (xx >= 8) & (xx <= 34)
        & (r > g) & (g >= b - 3) & ((r - b) >= 18) & (hue < 38)
    )
    skin_grow_common = (
        fg & (~m_hat) & (~m_shirt) & (~is_eye_white) & (~is_lips)
        & (yy >= 9) & (yy <= 43) & (xx >= 8) & (xx <= 34)
        & (mx >= 58) & (r > g) & ((g >= b - 5) | ((yy >= 29) & (g >= b - 14))) & ((r - b) >= 12) & ((hue <= 42) | (hue >= 342))
    )
    if idx == 1:
        ponytail_left = (xx <= 15) & (yy <= 30) & (hue > 31)
        m_skin = skin_base & (xx >= 13) & (xx <= 32) & (yy >= 10) & (hue <= 32) & (~ponytail_left)
        skin_grow = skin_grow_common & (xx >= 13) & (xx <= 32) & (yy >= 10) & (~ponytail_left) & (hue <= 34)
    elif idx == 2:
        beard = (yy >= 24) & (yy <= 33) & (xx >= 14) & (xx <= 28) & (luma < 148)
        m_skin = skin_base & (xx >= 11) & (xx <= 31) & (~beard) & (mx >= 120)
        skin_grow = skin_grow_common & (xx >= 11) & (xx <= 31) & (yy >= 10) & (yy <= 40) & (~beard)
    elif idx == 3:
        m_skin = skin_base & (xx >= 11) & (xx <= 31) & (yy >= 14) & (yy <= 41) & (r >= 64) & ((r - b) >= 16) & (hue <= 36)
        skin_grow = skin_grow_common & (xx >= 11) & (xx <= 31) & (yy >= 14) & (yy <= 41) & (r >= 64) & ((r - b) >= 16) & ((hue <= 36) | (yy >= 29))
    elif idx == 10:
        m_skin = skin_base & (xx >= 13) & (xx <= 30) & (yy >= 14) & (yy <= 41) & (r >= 64) & ((r - b) >= 16) & (hue <= 36)
        skin_grow = skin_grow_common & (xx >= 13) & (xx <= 30) & (yy >= 14) & (yy <= 41) & (r >= 64) & ((r - b) >= 16) & ((hue <= 36) | (yy >= 29))
    elif idx == 5:
        upper_skin = (yy <= 25) & (sat < 0.52) & (mx >= 150)
        lower_skin = (yy >= 26) & (yy <= 42) & (mx >= 65) & ((r - b) >= 14)
        m_skin = skin_base & (yy >= 9) & (upper_skin | lower_skin)
        skin_grow = skin_grow_common & (yy >= 9) & (upper_skin | lower_skin)
    elif idx == 6:
        shades = (yy >= 17) & (yy <= 23) & ((sat < 0.24) | (mx < 95))
        goatee = (yy >= 25) & (yy <= 33) & (mx < 105)
        m_skin = skin_base & (yy >= 14) & (yy <= 41) & (~shades) & (~goatee) & (mx >= 72) & (hue <= 36)
        skin_grow = skin_grow_common & (yy >= 14) & (yy <= 41) & (~shades) & (~goatee) & (mx >= 68)
    elif idx == 7:
        m_skin = skin_base & (yy >= 11) & (yy <= 42) & (sat >= 0.22)
        skin_grow = skin_grow_common & (yy >= 11) & (yy <= 42) & (mx >= 70) & (sat >= 0.22) & ((r - b) >= 14)
    elif idx == 8:
        m_skin = skin_base & (yy >= 15) & (yy <= 41) & (hue <= 38) & ((r - b) >= 16) & (mx >= 68)
        skin_grow = skin_grow_common & (yy >= 15) & (yy <= 41) & ((r - b) >= 16) & (mx >= 68)
    elif idx == 9:
        m_skin = skin_base & (yy >= 12) & (yy <= 41) & (sat >= 0.22) & ((r - b) >= 16) & (mx >= 66)
        skin_grow = skin_grow_common & (yy >= 12) & (yy <= 41) & (sat >= 0.22) & ((r - b) >= 16) & (mx >= 66)
    elif idx == 11:
        m_skin = skin_base & (xx >= 13) & (xx <= 31) & (yy >= 11) & (yy <= 43) & (mx >= 70) & (sat >= 0.22) & ((r - b) >= 16)
        skin_grow = skin_grow_common & (xx >= 13) & (xx <= 31) & (yy >= 11) & (yy <= 43) & (mx >= 70) & (sat >= 0.22) & ((r - b) >= 16)
    else:  # 0 (CAP ACE), 4 (SILVER CAP)
        m_skin = skin_base & (yy >= 13) & (yy <= 41) & (sat >= 0.22) & (mx >= 65)
        skin_grow = skin_grow_common & (yy >= 13) & (yy <= 41) & (sat >= 0.22) & (mx >= 65)
    for _ in range(4):
        m_skin = m_skin | (_dilate4(m_skin) & skin_grow)

    mat = np.zeros((h, w), dtype=np.uint8)
    mat[m_skin] = 1
    mat[m_shirt] = 2
    mat[m_hat] = 5

    out = np.zeros((h, w, 4), dtype=np.uint8)
    for m_id in (1, 2, 5):
        mask_m = mat == m_id
        if not mask_m.any():
            continue
        vals = luma[mask_m]
        lo = float(np.percentile(vals, 2))
        hi = float(np.percentile(vals, 96))
        span = max(12.0, hi - lo)
        ys_m, xs_m = np.where(mask_m)
        for idx_p in range(len(ys_m)):
            y, x = int(ys_m[idx_p]), int(xs_m[idx_p])
            t = max(0.0, min(1.0, (float(vals[idx_p]) - lo) / span))
            out[y, x, 0] = 0xF0 + m_id
            out[y, x, 1] = int(round(64 + t * 191))
            out[y, x, 2] = 0xA5
            out[y, x, 3] = 255
    return Image.fromarray(out)


def slice_custom_portrait_gallery(paths: list[Path]) -> dict[str, Image.Image]:
    """Slice 2x2 Flow portrait sheets into uniform 42x46 gallery portraits + companion pmask_0..11 masks."""
    PW, PH = 42, 46
    out: dict[str, Image.Image] = {}
    idx = 0
    for path in paths:
        rgba = remove_slate_bg(Image.open(path), tol=26.0, clear_interior=False, edge_strip=True)
        w, h = rgba.size
        hw, hh = w // 2, h // 2
        quads = [
            rgba.crop((0, 0, hw, hh)),
            rgba.crop((hw, 0, w, hh)),
            rgba.crop((0, hh, hw, h)),
            rgba.crop((hw, hh, w, h)),
        ]
        for q in quads:
            fitted = fit_sprite(q, PW, PH, alpha_thresh=118)
            card = Image.new('RGBA', (PW, PH), (0, 0, 0, 0))
            card.paste(fitted, ((PW - fitted.width) // 2, PH - fitted.height), fitted)
            out[f'pmask_{idx}'] = build_portrait_mask(card, idx)
            out[f'portrait_custom_{idx}'] = quantize_sprite(card, colors=44)
            idx += 1
    return out


def generate_pwa_branding(logo_full: Image.Image) -> Image.Image:
    """Refresh public/icon-*.png, public/thumb.png, and atlas 32x32 icon from Flow crest."""
    PUBLIC.mkdir(exist_ok=True)
    # Square badge background (fairway green stripe + navy frame) for 512x512 PWA icons
    size = 512
    badge = Image.new('RGBA', (size, size), (20, 33, 61, 255))
    draw = ImageDraw.Draw(badge)
    pad = 24
    for i, x in enumerate(range(pad, size - pad, 64)):
        col = (64, 152, 62, 255) if i % 2 == 0 else (76, 168, 70, 255)
        draw.rectangle([x, pad, min(size - pad, x + 64), size - pad], fill=col)
    draw.rectangle([pad, pad, size - pad, size - pad], outline=(255, 236, 39, 255), width=10)

    lc = crop_alpha(logo_full)
    sc = min((size - 72) / lc.width, (size - 72) / lc.height)
    lc_fit = lc.resize((int(round(lc.width * sc)), int(round(lc.height * sc))), Image.Resampling.LANCZOS)
    badge.paste(lc_fit, ((size - lc_fit.width) // 2, (size - lc_fit.height) // 2), lc_fit)

    badge.save(PUBLIC / 'icon-512.png', 'PNG', optimize=True)
    badge.resize((192, 192), Image.Resampling.LANCZOS).save(PUBLIC / 'icon-192.png', 'PNG', optimize=True)

    # Maskable icon with slightly larger safe zone
    mask = Image.new('RGBA', (size, size), (20, 33, 61, 255))
    md = ImageDraw.Draw(mask)
    for i, x in enumerate(range(0, size, 64)):
        col = (64, 152, 62, 255) if i % 2 == 0 else (76, 168, 70, 255)
        md.rectangle([x, 0, x + 64, size], fill=col)
    sc_m = min((size - 140) / lc.width, (size - 140) / lc.height)
    lc_m = lc.resize((int(round(lc.width * sc_m)), int(round(lc.height * sc_m))), Image.Resampling.LANCZOS)
    mask.paste(lc_m, ((size - lc_m.width) // 2, (size - lc_m.height) // 2), lc_m)
    mask.save(PUBLIC / 'icon-maskable-512.png', 'PNG', optimize=True)

    # Social share thumbnail 1200x630
    thumb = Image.new('RGBA', (1200, 630), (20, 33, 61, 255))
    td = ImageDraw.Draw(thumb)
    for i, x in enumerate(range(0, 1200, 100)):
        col = (52, 134, 54, 255) if i % 2 == 0 else (60, 148, 62, 255)
        td.rectangle([x, 36, x + 100, 594], fill=col)
    td.rectangle([28, 36, 1172, 594], outline=(255, 236, 39, 255), width=8)
    sc_t = min(980 / lc.width, 500 / lc.height)
    lc_t = lc.resize((int(round(lc.width * sc_t)), int(round(lc.height * sc_t))), Image.Resampling.LANCZOS)
    thumb.paste(lc_t, ((1200 - lc_t.width) // 2, (630 - lc_t.height) // 2), lc_t)
    thumb.convert('RGB').save(PUBLIC / 'thumb.png', 'PNG', optimize=True)

    return quantize_sprite(crisp_resize(badge, 32, 32, alpha_thresh=110), 48)


def preview_tinted_portrait(im: Image.Image, mask: Image.Image, skin: str, shirt: str, hat: str) -> Image.Image:
    import colorsys
    def hex_rgb(h: str) -> np.ndarray:
        h = h.lstrip('#')
        return np.array([int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)], dtype=np.float32)
    def toward(h: float, target: float, amt: float) -> float:
        d = ((target - h + 540.0) % 360.0) - 180.0
        return h + np.sign(d) * min(abs(d), amt)
    def hls_rgb(h: float, l: float, s: float) -> tuple[int, int, int]:
        r, g, b = colorsys.hls_to_rgb((h % 360.0) / 360.0, max(0.0, min(1.0, l)), max(0.0, min(1.0, s)))
        return (int(round(r * 255)), int(round(g * 255)), int(round(b * 255)))
    def make_ramp(base: str, is_skin: bool = False):
        rgb = hex_rgb(base) / 255.0
        h, l, s = colorsys.rgb_to_hls(rgb[0], rgb[1], rgb[2])
        hd = h * 360.0
        if is_skin:
            return [hls_rgb(toward(hd, 10, 6), l * 0.45, s * 0.55), hls_rgb(toward(hd, 10, 4), l * 0.8, s * 0.95), tuple(int(v) for v in hex_rgb(base)), hls_rgb(hd, l + (1 - l) * 0.35, s * 0.85)]
        return [hls_rgb(toward(hd, 250, 18), l * 0.42, s * 1.1), hls_rgb(toward(hd, 250, 9), l * 0.72, s * 1.05), tuple(int(v) for v in hex_rgb(base)), hls_rgb(toward(hd, 60, 8), l + (1 - l) * 0.3, s * 0.9)]

    ramps = {1: make_ramp(skin, True), 2: make_ramp(shirt), 5: make_ramp(hat)}
    arr = np.array(im.convert('RGBA'))
    marr = np.array(mask.convert('RGBA'))
    h, w, _ = arr.shape
    for y in range(h):
        for x in range(w):
            mr, mg, mb, ma = marr[y, x]
            if ma == 0 or mb != 0xA5 or mr < 0xF1 or mr > 0xF5:
                continue
            m = int(mr) - 0xF0
            if m not in ramps:
                continue
            pos = 0.28 + ((int(mg) - 64) / 191.0) * 2.72
            i0 = min(2, int(pos))
            f = pos - i0
            c0, c1 = ramps[m][i0], ramps[m][i0 + 1]
            arr[y, x, :3] = tuple(int(round(c0[k] + (c1[k] - c0[k]) * f)) for k in range(3))
    return Image.fromarray(arr)


def preview_paletted_golfer(im: Image.Image, skin: str, shirt: str, pants: str, hair: str, hat: str, plaid: bool = False) -> Image.Image:
    import colorsys
    def hex_rgb(h: str) -> np.ndarray:
        h = h.lstrip('#')
        return np.array([int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)], dtype=np.float32)
    def toward(h: float, target: float, amt: float) -> float:
        d = ((target - h + 540.0) % 360.0) - 180.0
        return h + np.sign(d) * min(abs(d), amt)
    def hls_rgb(h: float, l: float, s: float) -> tuple[int, int, int]:
        r, g, b = colorsys.hls_to_rgb((h % 360.0) / 360.0, max(0.0, min(1.0, l)), max(0.0, min(1.0, s)))
        return (int(round(r * 255)), int(round(g * 255)), int(round(b * 255)))
    def make_ramp(base: str, is_skin: bool = False):
        rgb = hex_rgb(base) / 255.0
        h, l, s = colorsys.rgb_to_hls(rgb[0], rgb[1], rgb[2])
        hd = h * 360.0
        if is_skin:
            return [hls_rgb(toward(hd, 10, 6), l * 0.45, s * 0.55), hls_rgb(toward(hd, 10, 4), l * 0.8, s * 0.95), tuple(int(v) for v in hex_rgb(base)), hls_rgb(hd, l + (1 - l) * 0.35, s * 0.85)]
        return [hls_rgb(toward(hd, 250, 18), l * 0.42, s * 1.1), hls_rgb(toward(hd, 250, 9), l * 0.72, s * 1.05), tuple(int(v) for v in hex_rgb(base)), hls_rgb(toward(hd, 60, 8), l + (1 - l) * 0.3, s * 0.9)]

    ramps = {1: make_ramp(skin, True), 2: make_ramp(shirt), 3: make_ramp(pants), 4: make_ramp(hair), 5: make_ramp(hat)}
    arr = np.array(im.convert('RGBA'))
    h, w, _ = arr.shape
    for y in range(h):
        for x in range(w):
            r, g, b, a = arr[y, x]
            if a == 0 or b != 0xA5 or r < 0xF1 or r > 0xF6:
                continue
            m = int(r) - 0xF0
            gv = int(g)
            if gv >= 64:
                pos = 0.6 + ((gv - 64) / 191.0) * 2.4
                i0 = min(2, int(pos))
                f = pos - i0
                c0, c1 = ramps[m][i0], ramps[m][i0 + 1]
                col = tuple(int(round(c0[k] + (c1[k] - c0[k]) * f)) for k in range(3))
                if m == 3 and plaid and ((x + y) % 2 == 0):
                    col = tuple(max(0, int(round(c * 0.82))) for c in col)
            else:
                st = gv >> 4
                col = ramps[m][st]
                if m == 3 and plaid and st == 2 and (x + y) % 2 == 0:
                    col = ramps[3][1]
            arr[y, x, :3] = col
    return Image.fromarray(arr)


def main() -> None:
    frames = load_or_snapshot_base()
    idx = json.loads((FLOW / 'INDEX.json').read_text())

    # 1. Title logo & PWA branding
    logo_rgba = remove_slate_bg(Image.open(FLOW / idx['ui']['title_logo']), tol=28.0, clear_interior=True)
    frames['logo_flow'] = quantize_sprite(fit_sprite(logo_rgba, 128, 44, alpha_thresh=110), colors=64)
    frames['icon'] = generate_pwa_branding(logo_rgba)

    # 2. Tour golfer portraits
    for name, fname in idx['portraits'].items():
        p_rgba = remove_slate_bg(Image.open(FLOW / fname), tol=26.0, clear_interior=False, edge_strip=True)
        fitted = fit_sprite(p_rgba, 34, 38, alpha_thresh=120)
        card = Image.new('RGBA', (34, 38), (0, 0, 0, 0))
        card.paste(fitted, ((34 - fitted.width) // 2, 38 - fitted.height), fitted)
        frames[f'portrait_{name.lower()}'] = quantize_sprite(card, colors=44)

    # 3. Wildlife critters (goose, deer, red fox, woodchuck/groundhog, flying goose)
    frames.update(slice_wildlife_primary(FLOW / idx['wildlife']['critters_primary']))
    frames.update(slice_wildlife_extra(FLOW / idx['wildlife']['wildlife_extra']))

    # 4. Scenery (all 20 deciduous trees, 5 pines, 5 spruces, 3 apple trees, 3 rocks)
    frames.update(slice_scenery_trees(FLOW / idx['scenery']['trees_deciduous'], FLOW / idx['scenery']['trees_evergreen_orchard_rocks']))

    # 5. Course props + 7 isometric Hudson Valley landmarks + 12 custom golfer portraits
    frames.update(slice_props_and_cottage(FLOW / idx['scenery']['course_props_and_house']))
    frames.update(slice_golf_balls_and_cup(FLOW / idx['scenery']['golf_ball_props']))
    frames.update(slice_custom_portrait_gallery([
        FLOW / idx['custom']['portraits_1'],
        FLOW / idx['custom']['portraits_2'],
        FLOW / idx['custom']['portraits_3'],
    ]))
    lm_sizes = {
        'vassar_fieldhouse': (88, 56),
        'vassar_kenyon': (68, 48),
        'dutchess_clubhouse': (76, 52),
        'cronins_lodge': (76, 52),
        'applegreens_barn': (64, 48),
        'stone_manor': (76, 52),
    }
    for lm_key, (mw, mh) in lm_sizes.items():
        lm_rgba = remove_slate_bg(Image.open(FLOW / idx['landmarks'][lm_key]), tol=28.0, clear_interior=True)
        frames[f'lm_{lm_key}'] = quantize_sprite(fit_sprite(lm_rgba, mw, mh, alpha_thresh=118), colors=56)

    # 6. Golfer swings & putt strokes (exact RGBA so #F{m}{g}A5 material codes remain lossless)
    frames.update(build_swing_set(FLOW / idx['animations']['male_swing'], 9, female=False, prefix='flow_m'))
    frames.update(build_swing_set(FLOW / idx['animations']['female_swing'], 9, female=True, prefix='flow_f'))
    frames.update(build_swing_set(FLOW / idx['animations']['putt_swing'], 5, female=False, prefix='flow_p'))
    frames.update(build_swing_set(FLOW / idx['animations']['female_putt'], 5, female=True, prefix='flow_fp'))
    for fk in ('flow_m_0', 'flow_f_0', 'flow_p_0', 'flow_fp_0'):
        farr = np.array(frames[fk])
        fmask = (farr[:, :, 3] > 0) & (farr[:, :, 2] == 0xA5) & (farr[:, :, 0] >= 0xF1) & (farr[:, :, 0] <= 0xF5)
        counts = {m_name: int(((farr[:, :, 0] == 0xF0 + m_id) & fmask).sum()) for m_id, m_name in [(1, 'skin'), (2, 'shirt'), (3, 'pants'), (4, 'hair'), (5, 'hat')]}
        print(f'{fk} ({frames[fk].width}x{frames[fk].height}): {counts}')

    # Pack into atlas.png + src/atlas.ts
    items = sorted(frames.items(), key=lambda kv: (-kv[1].height, -kv[1].width, kv[0]))
    W = 768
    x = y = shelf = 0
    rects: dict[str, tuple[int, int, int, int]] = {}
    for name, im in items:
        if x + im.width > W:
            x = 0
            y += shelf + 1
            shelf = 0
        rects[name] = (x, y, im.width, im.height)
        x += im.width + 1
        shelf = max(shelf, im.height)
    H = y + shelf
    atlas = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    for name, im in items:
        atlas.paste(im, rects[name][:2])

    out_png = ART / 'atlas.png'
    atlas.save(out_png, 'PNG', optimize=True)
    buf = io.BytesIO()
    atlas.save(buf, 'PNG', optimize=True)
    png_bytes = buf.getvalue()
    b64 = base64.b64encode(png_bytes).decode()

    lines = [
        '// Generated by art/import_flow.py (base pxl tiles + full Google Flow asset suite). Do not edit by hand.',
        f'export const ATLAS_PNG = "data:image/png;base64,{b64}";',
        'export const FRAMES: Record<string, [number, number, number, number]> = {',
    ]
    for name in sorted(rects):
        rx, ry, rw, rh = rects[name]
        lines.append(f'  "{name}": [{rx}, {ry}, {rw}, {rh}],')
    lines.append('};')
    ATLAS_TS.write_text('\n'.join(lines) + '\n')
    print(f'Packed {len(rects)} frames into {W}x{H} ({len(png_bytes) / 1024:.1f} KB PNG)')

    # Visual QA preview sheet at /tmp/flow_preview.png (2x nearest)
    qa = Image.new('RGBA', (760, 520), (20, 33, 61, 255))
    lx = 8
    qa.paste(frames['logo_flow'], (lx, 8), frames['logo_flow'])
    lx += frames['logo_flow'].width + 10
    for k in list(lm_sizes.keys()) + ['cottage']:
        lm = frames[f'lm_{k}']
        qa.paste(lm, (lx, 8), lm)
        lx += lm.width + 8

    for i, pname in enumerate(idx['portraits']):
        px = 8 + i * 40
        box = Image.new('RGBA', (34, 38), (38, 50, 65, 255))
        box.paste(frames[f'portrait_{pname.lower()}'], (0, 0), frames[f'portrait_{pname.lower()}'])
        qa.paste(box, (px, 76))

    wx = 8
    for cname in ['goose_walk_0', 'goose_walk_1', 'goose_fly_0', 'goose_fly_1',
                  'deer_walk_0', 'deer_graze_0', 'deer_graze_1',
                  'fox_0', 'fox_1', 'fox_2', 'fox_3',
                  'groundhog_0', 'groundhog_1', 'groundhog_2',
                  'flag_0', 'flag_1', 'flag_2', 'flag_white_0', 'flag_white_1', 'flag_white_2', 'flag_blue_0', 'flag_blue_1', 'flag_blue_2',
                  'tee_marker', 'cup', 'ball_hud', 'ball_hud_dim', 'ball_lg', 'ball', 'ball_small', 'icon']:
        cim = frames[cname]
        qa.paste(cim, (wx, 126), cim)
        wx += cim.width + 6

    tx = 8
    for tname in ['tree_l_green', 'tree_l_yellow', 'tree_l_red', 'tree_l', 'pine_l', 'spruce_l', 'apple_s', 'rock_s']:
        tim = frames[tname]
        qa.paste(tim, (tx, 154), tim)
        tx += tim.width + 8

    for i in range(9):
        mike = preview_paletted_golfer(frames[f'flow_m_{i}'], '#7a4a2e', '#e4383c', '#2b2d42', '#1a1210', '#1d2b53')
        qa.paste(mike, (8 + i * 58, 200), mike)
        gary = preview_paletted_golfer(frames[f'flow_m_{i}'], '#e8b896', '#fff1e8', '#b22234', '#6a4a2a', '#6a4a2a', plaid=True)
        qa.paste(gary, (8 + i * 58, 252), gary)
        deb = preview_paletted_golfer(frames[f'flow_f_{i}'], '#c68c5a', '#f2c230', '#3b3b58', '#2a1a12', '#ffffff')
        qa.paste(deb, (8 + i * 58, 304), deb)
    for i in range(5):
        bill_p = preview_paletted_golfer(frames[f'flow_p_{i}'], '#f0c8a0', '#3a7bd5', '#c8b48a', '#e8e8e8', '#e8e8e8')
        qa.paste(bill_p, (8 + i * 58, 360), bill_p)
        deb_p = preview_paletted_golfer(frames[f'flow_fp_{i}'], '#c68c5a', '#f2c230', '#3b3b58', '#2a1a12', '#ffffff')
        qa.paste(deb_p, (8 + i * 58, 412), deb_p)

    qa.resize((qa.width * 2, qa.height * 2), Image.Resampling.NEAREST).save('/tmp/flow_preview.png')

    # Emit /tmp/swing_tint_qa.png verifying flow_m_0..8 & flow_f_0..8 across 4 skin tones
    skins = ['#f6d7c3', '#c68c5a', '#6b4228', '#3e2618']
    tqa = Image.new('RGBA', (9 * 58 + 16, len(skins) * 2 * 52 + 16), (38, 50, 65, 255))
    for si, sk in enumerate(skins):
        for i in range(9):
            gm = preview_paletted_golfer(frames[f'flow_m_{i}'], sk, '#29adff', '#3a4a5e', '#1a1210', '#e4383c')
            gf = preview_paletted_golfer(frames[f'flow_f_{i}'], sk, '#f2c230', '#3b3b58', '#2a1a12', '#ffffff')
            tqa.paste(gm, (8 + i * 58, 8 + (si * 2) * 52), gm)
            tqa.paste(gf, (8 + i * 58, 8 + (si * 2 + 1) * 52), gf)
    tqa.resize((tqa.width * 2, tqa.height * 2), Image.Resampling.NEAREST).save('/tmp/swing_tint_qa.png')

    # Emit /tmp/custom_gallery_qa.png verifying all 12 custom golfer gallery portraits on #263241
    cqa = Image.new('RGBA', (320, 180), (20, 33, 61, 255))
    for i in range(12):
        bx = 14 + (i % 4) * 76
        by = 10 + (i // 4) * 56
        box = Image.new('RGBA', (42, 46), (38, 50, 65, 255))
        pim = frames[f'portrait_custom_{i}']
        box.paste(pim, (0, 0), pim)
        cqa.paste(box, (bx, by))
    cqa.resize((cqa.width * 2, cqa.height * 2), Image.Resampling.NEAREST).save('/tmp/custom_gallery_qa.png')

    # Print mask counts and emit /tmp/portrait_tint_qa.png verifying live portrait tinting across all 12 portraits
    pqa = Image.new('RGBA', (12 * 48 + 12, 4 * 52 + 12), (20, 33, 61, 255))
    combos = [
        ('#f6d7c3', '#3a7bd5', '#e4383c'),
        ('#c68c5a', '#f2c230', '#3aa655'),
        ('#3e2618', '#f4f4f4', '#8e5bd6'),
    ]
    for i in range(12):
        pim = frames[f'portrait_custom_{i}']
        pm = frames[f'pmask_{i}']
        marr = np.array(pm)
        mc = {nm: int(((marr[:, :, 0] == 0xF0 + mid) & (marr[:, :, 3] > 0)).sum()) for mid, nm in [(1, 'skin'), (2, 'shirt'), (5, 'hat')]}
        parr = np.array(pim.convert('RGBA'))
        pm_skin = (marr[:, :, 3] > 0) & (marr[:, :, 0] == 0xF1)
        unassigned_warm = (parr[:, :, 3] > 0) & (marr[:, :, 3] == 0) & _dilate4(pm_skin) & (parr[:, :, 0] > parr[:, :, 1]) & (parr[:, :, :3].max(axis=2) >= 75)
        print(f'pmask_{i}: {mc} warm_rim_left={int(unassigned_warm.sum())}')
        pqa.paste(pim, (8 + i * 48, 8), pim)
        for ri, (sk, sh, ht) in enumerate(combos, start=1):
            tinted = preview_tinted_portrait(pim, pm, sk, sh, ht)
            pqa.paste(tinted, (8 + i * 48, 8 + ri * 52), tinted)
    pqa.resize((pqa.width * 3, pqa.height * 3), Image.Resampling.NEAREST).save('/tmp/portrait_tint_qa.png')
    print('Wrote /tmp/flow_preview.png, /tmp/swing_tint_qa.png, /tmp/custom_gallery_qa.png, /tmp/portrait_tint_qa.png, and updated public/ PWA branding')


if __name__ == '__main__':
    main()
