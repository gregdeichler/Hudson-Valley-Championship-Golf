#!/usr/bin/env python3
"""Reusable offline-capable OpenStreetMap + Open-Meteo DEM course importer."""

from __future__ import annotations

import argparse
import json
import math
import pathlib
import urllib.request
from typing import Iterable

Pt = tuple[float, float]
Poly = list[Pt]

M_PER_LAT = 111132.0
YD_PER_M = 1.0936133


def m_per_lon(lat0: float) -> float:
    return 111320.0 * math.cos(math.radians(lat0))


def to_yd(lat: float, lon: float, lat0: float, lon0: float, mplon: float) -> Pt:
    return ((lon - lon0) * mplon * YD_PER_M, -(lat - lat0) * M_PER_LAT * YD_PER_M)


def rotate(p: Pt, origin: Pt, theta: float) -> Pt:
    dx, dy = p[0] - origin[0], p[1] - origin[1]
    c, s = math.cos(theta), math.sin(theta)
    return (dx * c - dy * s, dx * s + dy * c)


def centroid(pts: Iterable[Pt]) -> Pt:
    lst = list(pts)
    return (sum(p[0] for p in lst) / len(lst), sum(p[1] for p in lst) / len(lst))


def dist(a: Pt, b: Pt) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def dist_to_seg(p: Pt, a: Pt, b: Pt) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    l2 = dx * dx + dy * dy
    t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
    return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))


def dist_to_polyline(p: Pt, pts: list[Pt]) -> float:
    if not pts:
        return float("inf")
    if len(pts) == 1:
        return dist(p, pts[0])
    return min(dist_to_seg(p, pts[i - 1], pts[i]) for i in range(1, len(pts)))


def trim_polyline(pts: list[Pt], start_trim: float, end_trim: float) -> list[Pt]:
    if len(pts) < 2:
        return list(pts)
    cum = [0.0]
    for i in range(1, len(pts)):
        cum.append(cum[-1] + dist(pts[i - 1], pts[i]))
    total = cum[-1]
    if total <= 0:
        return [pts[0]]

    def pt_at(d: float) -> Pt:
        d = max(0.0, min(total, d))
        for i in range(1, len(pts)):
            if cum[i] >= d:
                seg = cum[i] - cum[i - 1]
                t = (d - cum[i - 1]) / seg if seg > 0 else 0.0
                return (
                    pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t,
                    pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t,
                )
        return pts[-1]

    if total <= start_trim + end_trim + 1.0:
        return [pt_at(total * 0.5)]
    d0 = start_trim
    d1 = total - end_trim
    out: list[Pt] = [pt_at(d0)]
    for i in range(1, len(pts) - 1):
        if d0 < cum[i] < d1:
            out.append(pts[i])
    out.append(pt_at(d1))
    return out


def dist_to_poly_edge(p: Pt, poly: Poly) -> float:
    best = float("inf")
    for i in range(len(poly)):
        best = min(best, dist_to_seg(p, poly[i - 1], poly[i]))
    return best


def point_in_poly(p: Pt, poly: Poly) -> bool:
    x, y = p
    inside = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside


def rdp(pts: list[Pt], eps: float) -> list[Pt]:
    if len(pts) < 3:
        return pts
    a, b = pts[0], pts[-1]
    max_d, idx = -1.0, 0
    for i in range(1, len(pts) - 1):
        d = dist_to_seg(pts[i], a, b)
        if d > max_d:
            max_d, idx = d, i
    if max_d > eps:
        left = rdp(pts[: idx + 1], eps)
        right = rdp(pts[idx:], eps)
        return left[:-1] + right
    return [a, b]


def simplify_poly(poly: Poly, eps: float = 1.2) -> Poly:
    if len(poly) <= 4:
        return poly
    if dist(poly[0], poly[-1]) < 0.05:
        poly = poly[:-1]
    if len(poly) <= 4:
        return poly
    far_i = max(range(1, len(poly)), key=lambda i: dist(poly[0], poly[i]))
    h1 = rdp(poly[: far_i + 1], eps)
    h2 = rdp(poly[far_i:] + [poly[0]], eps)
    out = h1[:-1] + h2[:-1]
    return out if len(out) >= 3 else poly


def clip_poly_rect(poly: Poly, x0: float, y0: float, x1: float, y1: float) -> Poly:
    """Sutherland-Hodgman polygon clipping against axis-aligned rectangle."""
    def clip_edge(pts: Poly, inside_fn, intersect_fn) -> Poly:
        if not pts:
            return []
        out: Poly = []
        s = pts[-1]
        for e in pts:
            if inside_fn(e):
                if not inside_fn(s):
                    out.append(intersect_fn(s, e))
                out.append(e)
            elif inside_fn(s):
                out.append(intersect_fn(s, e))
            s = e
        return out

    def ix_x(a: Pt, b: Pt, x: float) -> Pt:
        t = (x - a[0]) / (b[0] - a[0]) if b[0] != a[0] else 0.0
        return (x, a[1] + t * (b[1] - a[1]))

    def ix_y(a: Pt, b: Pt, y: float) -> Pt:
        t = (y - a[1]) / (b[1] - a[1]) if b[1] != a[1] else 0.0
        return (a[0] + t * (b[0] - a[0]), y)

    pts = list(poly)
    if len(pts) >= 2 and dist(pts[0], pts[-1]) < 0.05:
        pts = pts[:-1]
    pts = clip_edge(pts, lambda p: p[0] >= x0, lambda a, b: ix_x(a, b, x0))
    pts = clip_edge(pts, lambda p: p[0] <= x1, lambda a, b: ix_x(a, b, x1))
    pts = clip_edge(pts, lambda p: p[1] >= y0, lambda a, b: ix_y(a, b, y0))
    pts = clip_edge(pts, lambda p: p[1] <= y1, lambda a, b: ix_y(a, b, y1))
    return pts


def clip_polyline_rect(pts: list[Pt], x0: float, y0: float, x1: float, y1: float) -> list[list[Pt]]:
    """Clip a polyline to [x0,x1] x [y0,y1] using Liang-Barsky per segment, returning connected chunks."""
    chunks: list[list[Pt]] = []
    cur: list[Pt] = []
    for i in range(1, len(pts)):
        ax, ay = pts[i - 1]
        bx, by = pts[i]
        dx, dy = bx - ax, by - ay
        t0, t1 = 0.0, 1.0
        ok = True
        for p, q in [(-dx, ax - x0), (dx, x1 - ax), (-dy, ay - y0), (dy, y1 - ay)]:
            if p == 0:
                if q < 0:
                    ok = False
                    break
            else:
                r = q / p
                if p < 0:
                    if r > t1:
                        ok = False
                        break
                    if r > t0:
                        t0 = r
                else:
                    if r < t0:
                        ok = False
                        break
                    if r < t1:
                        t1 = r
        if not ok:
            if len(cur) >= 2:
                chunks.append(cur)
            cur = []
            continue
        ca = (ax + t0 * dx, ay + t0 * dy)
        cb = (ax + t1 * dx, ay + t1 * dy)
        if not cur:
            cur = [ca, cb]
        elif dist(cur[-1], ca) < 0.25:
            cur.append(cb)
        else:
            if len(cur) >= 2:
                chunks.append(cur)
            cur = [ca, cb]
    if len(cur) >= 2:
        chunks.append(cur)
    return chunks


def rnd_pt(p: Pt) -> list[float]:
    return [round(p[0], 1), round(p[1], 1)]


def rnd_poly(poly: Poly) -> list[list[float]]:
    return [rnd_pt(p) for p in poly]


def stitch_rings(way_node_lists: list[list[int]]) -> list[list[int]]:
    """Assemble closed rings from a list of node-ID sequences (handles split multipolygon outers)."""
    rings: list[list[int]] = []
    open_segs: list[list[int]] = []
    for nl in way_node_lists:
        if len(nl) < 2:
            continue
        if nl[0] == nl[-1] and len(nl) >= 4:
            rings.append(nl)
        else:
            open_segs.append(list(nl))

    while open_segs:
        cur = open_segs.pop(0)
        changed = True
        while changed and cur[0] != cur[-1]:
            changed = False
            for i, seg in enumerate(open_segs):
                if seg[0] == cur[-1]:
                    cur.extend(seg[1:])
                    open_segs.pop(i)
                    changed = True
                    break
                elif seg[-1] == cur[-1]:
                    cur.extend(reversed(seg[:-1]))
                    open_segs.pop(i)
                    changed = True
                    break
                elif seg[-1] == cur[0]:
                    cur = seg[:-1] + cur
                    open_segs.pop(i)
                    changed = True
                    break
                elif seg[0] == cur[0]:
                    cur = list(reversed(seg[1:])) + cur
                    open_segs.pop(i)
                    changed = True
                    break
        if len(cur) >= 3:
            rings.append(cur)
    return rings


def sample_dem_grid(grid: dict, lat: float, lon: float) -> float:
    cols = int(grid["cols"])
    rows = int(grid["rows"])
    elev = grid["elev_m"]
    south, north = float(grid["south"]), float(grid["north"])
    west, east = float(grid["west"]), float(grid["east"])
    u = max(0.0, min(cols - 1.0, ((lon - west) / (east - west)) * (cols - 1) if east > west else 0.0))
    v = max(0.0, min(rows - 1.0, ((lat - south) / (north - south)) * (rows - 1) if north > south else 0.0))
    c0, r0 = int(u), int(v)
    c1, r1 = min(cols - 1, c0 + 1), min(rows - 1, r0 + 1)
    fu, fv = u - c0, v - r0
    return (
        elev[r0 * cols + c0] * (1.0 - fu) * (1.0 - fv)
        + elev[r0 * cols + c1] * fu * (1.0 - fv)
        + elev[r1 * cols + c0] * (1.0 - fu) * fv
        + elev[r1 * cols + c1] * fu * fv
    )


def fetch_green_gradients_online(green_latlons: list[tuple[float, float]], mplon: float) -> list[tuple[float, float]]:
    dlat = 40.0 / M_PER_LAT
    dlon = 40.0 / mplon
    lats, lons = [], []
    for glat, glon in green_latlons:
        for la, lo in [(glat + dlat, glon), (glat - dlat, glon), (glat, glon + dlon), (glat, glon - dlon)]:
            lats.append(f"{la:.6f}")
            lons.append(f"{lo:.6f}")
    url = f"https://api.open-meteo.com/v1/elevation?latitude={','.join(lats)}&longitude={','.join(lons)}"
    try:
        elevs = json.loads(urllib.request.urlopen(url, timeout=10).read())["elevation"]
    except Exception as exc:
        print(f"Warning: elevation lookup failed ({exc}); using gentle fallback slopes")
        return [(0.008, 0.005) for _ in green_latlons]
    grads = []
    for i in range(len(green_latlons)):
        n, s, e, w = elevs[i * 4 : (i + 1) * 4]
        grads.append(((e - w) / 80.0, (s - n) / 80.0))
    return grads


def pick_pins(green_poly: Poly, osm_pin: Pt | None) -> list[dict[str, int]]:
    gc = centroid(green_poly)
    xs = [p[0] for p in green_poly]
    ys = [p[1] for p in green_poly]
    rx = max(4.0, (max(xs) - min(xs)) / 2)
    ry = max(4.0, (max(ys) - min(ys)) / 2)

    def pull_inside(p: Pt, min_edge: float = 2.2) -> Pt:
        cur = p
        for t in range(21):
            cand = (cur[0] + (gc[0] - cur[0]) * (t / 20), cur[1] + (gc[1] - cur[1]) * (t / 20))
            if point_in_poly(cand, green_poly) and dist_to_poly_edge(cand, green_poly) >= min_edge:
                return cand
        # If centroid itself is closer than min_edge on a very thin green, pick best point along gc->p
        if point_in_poly(gc, green_poly):
            return gc
        # Fallback: vertex average of first 3 vertices
        return ((green_poly[0][0] + green_poly[1][0] + green_poly[2][0]) / 3.0,
                (green_poly[0][1] + green_poly[1][1] + green_poly[2][1]) / 3.0)

    cands: list[Pt] = []
    if osm_pin is not None:
        cands.append(pull_inside(osm_pin, 2.0))
    else:
        cands.append(pull_inside((gc[0] + rx * 0.25, gc[1] - ry * 0.15), 2.0))
    cands.append(pull_inside((gc[0] - rx * 0.38, gc[1] + ry * 0.25), 2.2))
    cands.append(pull_inside((gc[0] + rx * 0.35, gc[1] + ry * 0.28), 2.2))

    out: list[dict[str, int]] = []
    for p in cands:
        ri = (round(p[0]), round(p[1]))
        if not point_in_poly(ri, green_poly):
            ri = (round(gc[0]), round(gc[1]))
        if not point_in_poly(ri, green_poly):
            # Last resort: nudge toward interior
            for k in range(len(green_poly)):
                mx = round((green_poly[k][0] + gc[0]) * 0.5)
                my = round((green_poly[k][1] + gc[1]) * 0.5)
                if point_in_poly((mx, my), green_poly):
                    ri = (mx, my)
                    break
        assert point_in_poly(ri, green_poly), f"Pin {ri} fell outside green!"
        out.append({"x": ri[0], "y": ri[1]})
    return out


def import_course(cfg_path: pathlib.Path, root: pathlib.Path, offline: bool = False) -> None:
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    venue = cfg["venue"]
    osm_path = root / cfg["osm_file"]
    dem_path = root / cfg["dem_file"]
    out_path = root / cfg["output"]

    lat0 = float(cfg["lat0"])
    lon0 = float(cfg["lon0"])
    mplon = m_per_lon(lat0)

    data = json.loads(osm_path.read_text(encoding="utf-8"))
    dem_data = json.loads(dem_path.read_text(encoding="utf-8")) if dem_path.exists() else None
    if offline and dem_data is None:
        raise FileNotFoundError(f"--offline requested but DEM cache missing: {dem_path}")

    nodes = {e["id"]: (e["lat"], e["lon"]) for e in data["elements"] if e["type"] == "node"}
    ways = {e["id"]: e for e in data["elements"] if e["type"] == "way"}

    def yd(lat: float, lon: float) -> Pt:
        return to_yd(lat, lon, lat0, lon0, mplon)

    def way_pts(wid: int) -> list[Pt]:
        w = ways.get(wid)
        if not w:
            return []
        return [yd(*nodes[n]) for n in w.get("nodes", []) if n in nodes]

    def extract_polys(pred) -> list[tuple[int, Poly]]:
        out: list[tuple[int, Poly]] = []
        for e in data["elements"]:
            t = e.get("tags", {})
            if e["type"] == "way" and pred(t):
                pts = way_pts(e["id"])
                if len(pts) >= 3:
                    out.append((e["id"], pts))
            elif e["type"] == "relation" and pred(t):
                outer_nlists = [
                    ways[m["ref"]].get("nodes", [])
                    for m in e.get("members", [])
                    if m.get("type") == "way" and m.get("role") == "outer" and m["ref"] in ways
                ]
                for ring in stitch_rings(outer_nlists):
                    pts = [yd(*nodes[n]) for n in ring if n in nodes]
                    if len(pts) >= 3:
                        out.append((e["id"], pts))
        return out

    greens_with_id = extract_polys(lambda t: t.get("golf") == "green")
    greens_by_id = {gid: poly for gid, poly in greens_with_id}
    greens = [poly for _, poly in greens_with_id]
    fairways = [poly for _, poly in extract_polys(lambda t: t.get("golf") == "fairway")]
    bunkers = [poly for _, poly in extract_polys(lambda t: t.get("golf") == "bunker")]
    tees = [poly for _, poly in extract_polys(lambda t: t.get("golf") == "tee")]
    forests = [poly for _, poly in extract_polys(lambda t: t.get("natural") == "wood")]

    exclude_water_ids = set(cfg.get("exclude_water_ids", []))
    water_polys_all = [
        poly
        for wid, poly in extract_polys(lambda t: t.get("natural") == "water" or t.get("golf") == "water_hazard")
        if wid not in exclude_water_ids
    ]

    pins_raw = [yd(*nodes[e["id"]]) for e in data["elements"] if e["type"] == "node" and e.get("tags", {}).get("golf") == "pin"]
    creeks = [
        way_pts(e["id"])
        for e in data["elements"]
        if e["type"] == "way" and e.get("tags", {}).get("waterway") and e.get("tags", {}).get("waterway") != "riverbank"
    ]
    roads = [
        way_pts(e["id"])
        for e in data["elements"]
        if e["type"] == "way"
        and (
            e.get("tags", {}).get("highway") == "residential"
            or (
                e.get("tags", {}).get("highway") == "service"
                and e.get("tags", {}).get("service") not in ("parking_aisle", "driveway")
            )
        )
    ]
    paths = [
        way_pts(e["id"])
        for e in data["elements"]
        if e["type"] == "way"
        and (
            e.get("tags", {}).get("highway") in ("footway", "cycleway", "path")
            or e.get("tags", {}).get("golf") == "cartpath"
        )
    ]

    buildings: list[tuple[Poly, str]] = []
    for bid, pts in extract_polys(lambda t: bool(t.get("building"))):
        el = next((e for e in data["elements"] if e["id"] == bid), None)
        t = el.get("tags", {}) if el else {}
        name = (t.get("name") or "").lower()
        if "field house" in name or "athletic" in name:
            kind = "fieldhouse"
        elif "golf" in name or "clubhouse" in name:
            kind = "clubhouse"
        elif "barn" in name:
            kind = "barn"
        elif "mansion" in name or "staatsburgh" in name:
            kind = "mansion"
        elif t.get("building") in ("house", "residential", "detached"):
            kind = "house"
        else:
            kind = "brick"
        buildings.append((pts, kind))

    # Index OSM golf=hole ways
    all_osm_holes = [e for e in data["elements"] if e["type"] == "way" and e.get("tags", {}).get("golf") == "hole"]
    if cfg.get("boundary_way_id"):
        bound_poly = way_pts(int(cfg["boundary_way_id"]))
        filtered_holes = []
        for h in all_osm_holes:
            hpts = way_pts(h["id"])
            if hpts and point_in_poly(hpts[0], bound_poly) and point_in_poly(hpts[-1], bound_poly):
                filtered_holes.append(h)
        all_osm_holes = filtered_holes

    holes_by_id = {h["id"]: h for h in all_osm_holes}
    holes_by_ref: dict[str, list[dict]] = {}
    for h in all_osm_holes:
        ref = str(h.get("tags", {}).get("ref", ""))
        holes_by_ref.setdefault(ref, []).append(h)

    dem_hole_map = {}
    if dem_data:
        for dh in dem_data.get("holes", []):
            dem_hole_map[dh["way_id"]] = dh

    free_drop_roads = bool(cfg.get("free_drop_roads", True))
    trees_cfg = cfg.get("trees", {"rough": 0.09, "clearance": 10, "scale": 1.25, "autumn": 0.3})
    look_cfg = cfg.get("look")
    river_cfg = cfg.get("river")

    print(f"\n=== {venue.upper()} ({cfg_path.name}) ===")
    print(f"{'Loop':<20} {'#':<3} {'Name':<16} {'Size':<9} {'Card':>4} {'Geom':>4} {'Fws':>3} {'Bnk':>3} {'Wat':>3} {'Slope(gx,gy)':<16}")
    print("-" * 92)

    exports: list[tuple[str, list[dict]]] = []
    for loop in cfg["loops"]:
        export_name = loop["export"]
        seed_base = int(loop.get("seed_base", 101))
        hole_defs: list[dict] = []

        # Resolve OSM hole ways for this loop
        resolved_holes: list[tuple[dict, dict]] = []
        for hmeta in loop["holes"]:
            if "way_id" in hmeta:
                hw = holes_by_id[int(hmeta["way_id"])]
            else:
                cands = holes_by_ref.get(str(hmeta["ref"]), [])
                assert len(cands) == 1, f"{venue}: expected 1 hole for ref={hmeta['ref']}, got {len(cands)}"
                hw = cands[0]
            resolved_holes.append((hmeta, hw))

        # Match greens and gather DEM gradients
        matched_greens: list[Poly] = []
        world_grads: list[tuple[float, float]] = []
        missing_dem_latlons: list[tuple[int, tuple[float, float]]] = []

        for idx, (hmeta, hw) in enumerate(resolved_holes):
            hpts = way_pts(hw["id"])
            end = hpts[-1]
            dh = dem_hole_map.get(hw["id"])
            if dh and dh.get("matched_green_id") in greens_by_id:
                best_g = greens_by_id[dh["matched_green_id"]]
            else:
                best_g = min(greens, key=lambda g: dist(centroid(g), end))
            matched_greens.append(best_g)
            if dh and "gx_world" in dh and "gy_world" in dh:
                world_grads.append((float(dh["gx_world"]), float(dh["gy_world"])))
            else:
                gc = centroid(best_g)
                glon = lon0 + gc[0] / (mplon * YD_PER_M)
                glat = lat0 - gc[1] / (M_PER_LAT * YD_PER_M)
                missing_dem_latlons.append((idx, (glat, glon)))
                world_grads.append((0.008, 0.005))

        if missing_dem_latlons and not offline:
            fetched = fetch_green_gradients_online([ll for _, ll in missing_dem_latlons], mplon)
            for (idx, _), g in zip(missing_dem_latlons, fetched):
                world_grads[idx] = g

        for idx, (hmeta, hw) in enumerate(resolved_holes):
            hpts = way_pts(hw["id"])
            tee0 = hpts[0]
            g_world = matched_greens[idx]
            gc_world = centroid(g_world)
            theta = -math.atan2(gc_world[1] - tee0[1], gc_world[0] - tee0[0])

            rh = [rotate(p, tee0, theta) for p in hpts]
            rg = [rotate(p, tee0, theta) for p in g_world]
            frame_pts = list(rh) + list(rg)

            min_x = min(p[0] for p in frame_pts)
            max_x = max(p[0] for p in frame_pts)
            min_y = min(p[1] for p in frame_pts)
            max_y = max(p[1] for p in frame_pts)

            raw_w = round(max_x - min_x + 44 + 54)
            w = max(320, raw_w)
            raw_h = round(max_y - min_y + 66 + 66)
            h_dim = max(196, raw_h)
            ox = 44.0 - min_x + (w - raw_w) / 2.0
            oy = 66.0 - min_y + (h_dim - raw_h) / 2.0

            def xform(p: Pt) -> Pt:
                rp = rotate(p, tee0, theta)
                return (rp[0] + ox, rp[1] + oy)

            tee_pt = xform(tee0)
            line_pts = [xform(p) for p in hpts]
            g_poly = simplify_poly([xform(p) for p in g_world], 0.9)
            gc = centroid(g_poly)
            g_rx = max(8, round((max(p[0] for p in g_poly) - min(p[0] for p in g_poly)) / 2))
            g_ry = max(8, round((max(p[1] for p in g_poly) - min(p[1] for p in g_poly)) / 2))

            osm_pin = min(pins_raw, key=lambda p: dist(xform(p), gc), default=None)
            pin_xf = xform(osm_pin) if osm_pin and dist(xform(osm_pin), gc) < 25 else None
            pins = pick_pins(g_poly, pin_xf)

            fw_polys = []
            for fw in fairways:
                cp = clip_poly_rect([xform(p) for p in fw], 6, 6, w - 6, h_dim - 6)
                if len(cp) >= 3:
                    sp = simplify_poly(cp, 1.2)
                    if len(sp) >= 3 and (
                        dist_to_polyline(centroid(sp), line_pts) <= 30
                        or sum(1 for p in sp if dist_to_polyline(p, line_pts) <= 28) >= max(2, len(sp) * 0.4)
                    ):
                        fw_polys.append(rnd_poly(sp))

            bk_polys = []
            for bk in bunkers:
                cp = clip_poly_rect([xform(p) for p in bk], 6, 6, w - 6, h_dim - 6)
                if len(cp) >= 3:
                    sp = simplify_poly(cp, 0.8)
                    if len(sp) >= 3 and (dist_to_polyline(centroid(sp), line_pts) <= 28 or dist(centroid(sp), gc) <= 24):
                        bk_polys.append(rnd_poly(sp))

            wt_polys = []
            for wt in water_polys_all:
                cp = clip_poly_rect([xform(p) for p in wt], 6, 6, w - 6, h_dim - 6)
                if len(cp) >= 3:
                    sp = simplify_poly(cp, 1.2)
                    if len(sp) >= 3 and (
                        dist_to_polyline(centroid(sp), line_pts) <= 38
                        or dist(centroid(sp), gc) <= 32
                        or sum(1 for p in sp if dist_to_polyline(p, line_pts) <= 32) >= 2
                    ):
                        wt_polys.append(rnd_poly(sp))

            tee_polys = []
            for tp in tees:
                xp = [xform(p) for p in tp]
                if dist(centroid(xp), tee_pt) <= 16:
                    cp = clip_poly_rect(xp, 4, 4, w - 4, h_dim - 4)
                    if len(cp) >= 3:
                        tee_polys.append(rnd_poly(simplify_poly(cp, 0.8)))

            forest_polys = []
            for fr in forests:
                cp = clip_poly_rect([xform(p) for p in fr], 2, 2, w - 2, h_dim - 2)
                if len(cp) >= 3:
                    sp = simplify_poly(cp, 2.0)
                    if len(sp) >= 3 and not point_in_poly(tee_pt, sp) and not point_in_poly(gc, sp):
                        forest_polys.append(rnd_poly(sp))

            bld_polys = []
            for bp, kind in buildings:
                cp = clip_poly_rect([xform(p) for p in bp], 2, 2, w - 2, h_dim - 2)
                if len(cp) >= 3:
                    sp = simplify_poly(cp, 1.0)
                    if len(sp) >= 3:
                        bld_polys.append({"poly": rnd_poly(sp), "kind": kind})

            creek_lines = []
            for cr in creeks:
                for chunk in clip_polyline_rect([xform(p) for p in cr], 0, 0, w, h_dim):
                    creek_lines.append({"pts": [rnd_pt(p) for p in rdp(chunk, 1.5)], "width": 5})

            road_lines = []
            for rd in roads:
                for chunk in clip_polyline_rect([xform(p) for p in rd], 0, 0, w, h_dim):
                    entry: dict = {"pts": [rnd_pt(p) for p in rdp(chunk, 1.5)], "width": 6}
                    if free_drop_roads:
                        entry["freeDrop"] = True
                    road_lines.append(entry)

            path_lines = []
            for pt in paths:
                for chunk in clip_polyline_rect([xform(p) for p in pt], 4, 4, w - 4, h_dim - 4):
                    path_lines.append({"pts": [rnd_pt(p) for p in rdp(chunk, 1.5)], "width": 2})

            wgx, wgy = world_grads[idx]
            c_th, s_th = math.cos(theta), math.sin(theta)
            gx = wgx * c_th - wgy * s_th
            gy = wgx * s_th + wgy * c_th
            gx = max(-0.015, min(0.015, gx * 0.25))
            gy = max(-0.015, min(0.015, gy * 0.25))
            if abs(gx) < 0.004 and abs(gy) < 0.004:
                gx = 0.007 if idx % 2 == 0 else -0.006
                gy = 0.005 if idx % 3 == 0 else -0.005
            bump_sign = -1 if idx in (2, 5) else 1
            bump = {
                "x": round(gc[0] + (2 if idx % 2 == 0 else -3), 1),
                "y": round(gc[1] + (-2 if idx % 3 == 0 else 2), 1),
                "r": 5,
                "h": round(0.13 * bump_sign, 2),
            }

            if hmeta["par"] == 3:
                apron = (
                    line_pts[0][0] + (gc[0] - line_pts[0][0]) * 0.78,
                    line_pts[0][1] + (gc[1] - line_pts[0][1]) * 0.78,
                )
                fairways_out = [{"pts": [rnd_pt(apron), rnd_pt(gc)], "width": 14}]
            else:
                fw_pts = trim_polyline(line_pts, 30.0, 14.0)
                fairways_out = [{"pts": [rnd_pt(p) for p in fw_pts], "width": 24}]

            geom_len = sum(dist(line_pts[i - 1], line_pts[i]) for i in range(1, len(line_pts)))
            print(
                f"{export_name:<20} {idx+1:<3} {hmeta['name']:<16} {w}x{h_dim:<4} "
                f"{hmeta['yards']:>4} {round(geom_len):>4} {len(fw_polys):>3} {len(bk_polys):>3} {len(wt_polys):>3} "
                f"({gx:+.3f},{gy:+.3f})"
            )

            hdef: dict = {
                "name": hmeta["name"],
                "par": hmeta["par"],
                "yards": hmeta["yards"],
                "hcp": hmeta["hcp"],
                "w": w,
                "h": h_dim,
                "seed": seed_base + idx,
                "tee": {"x": round(tee_pt[0]), "y": round(tee_pt[1])},
                "fairway": fairways_out,
                "fairwayPolys": fw_polys,
                "green": {"x": round(gc[0]), "y": round(gc[1]), "rx": g_rx, "ry": g_ry},
                "greenPoly": rnd_poly(g_poly),
                "pins": pins,
                "bunkers": [],
                "bunkerPolys": bk_polys,
                "water": [],
                "waterPolys": wt_polys,
                "teePolys": tee_polys,
                "creeks": creek_lines,
                "roads": road_lines,
                "paths": path_lines,
                "forests": [],
                "forestPolys": forest_polys,
                "buildingPolys": bld_polys,
                "trees": trees_cfg,
                "slope": {"gx": round(gx, 4), "gy": round(gy, 4), "bumps": [bump]},
            }
            dem_grid = dem_data.get("grid") if dem_data else None
            if dem_grid and dem_grid.get("elev_m"):
                def hole_px_to_latlon(hx: float, hy: float) -> tuple[float, float]:
                    rx = hx - ox
                    ry = hy - oy
                    wx = tee0[0] + rx * c_th + ry * s_th
                    wy = tee0[1] - rx * s_th + ry * c_th
                    lon = lon0 + wx / (mplon * YD_PER_M)
                    lat = lat0 - wy / (M_PER_LAT * YD_PER_M)
                    return (lat, lon)

                tee_elev_m = sample_dem_grid(dem_grid, *hole_px_to_latlon(tee_pt[0], tee_pt[1]))
                elev_cols, elev_rows = 6, 4
                elev_vals: list[float] = []
                for er in range(elev_rows):
                    hy = (er / (elev_rows - 1)) * h_dim
                    for ec in range(elev_cols):
                        hx = (ec / (elev_cols - 1)) * w
                        lat_s, lon_s = hole_px_to_latlon(hx, hy)
                        dz_yd = round((sample_dem_grid(dem_grid, lat_s, lon_s) - tee_elev_m) * YD_PER_M, 1)
                        elev_vals.append(int(dz_yd) if dz_yd == int(dz_yd) else dz_yd)
                hdef["elev"] = {"cols": elev_cols, "rows": elev_rows, "data": elev_vals}
            if look_cfg:
                hdef["look"] = look_cfg
            if river_cfg:
                hdef["river"] = river_cfg
            hole_defs.append(hdef)

        exports.append((export_name, hole_defs))

    holes_import = "../holes" if out_path.parent.name != "src" else "./holes"
    lines = [
        "// Auto-generated from OpenStreetMap + Open-Meteo DEM by scripts/import_osm_course.py.",
        f"// Surveyed geometry for {cfg.get('title', venue)}.",
        f"import type {{ HoleDef }} from '{holes_import}';",
        "",
    ]
    for export_name, hole_defs in exports:
        lines.append(f"export const {export_name}: HoleDef[] = {json.dumps(hole_defs, separators=(',', ':'))};")
    ts = "\n".join(lines) + "\n"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(ts, encoding="utf-8")
    print(f"Wrote {out_path} ({len(ts)} bytes)")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", type=pathlib.Path, help="Path to course JSON config")
    parser.add_argument("--all", action="store_true", help="Import all configs in scripts/courses/*.json")
    parser.add_argument("--offline", action="store_true", help="Use cached *_dem.json only (no HTTP)")
    args = parser.parse_args()

    root = pathlib.Path(__file__).resolve().parent.parent
    if args.all:
        for cfg_path in sorted((root / "scripts" / "courses").glob("*.json")):
            import_course(cfg_path, root, offline=args.offline)
    elif args.config:
        import_course(args.config, root, offline=args.offline)
    else:
        parser.error("Provide --config <path> or --all")


if __name__ == "__main__":
    main()
