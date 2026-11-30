#!/usr/bin/env python3
"""Import surveyed OpenStreetMap golf geometry + real DEM elevation slopes for Vassar Golf Course."""

from __future__ import annotations

import argparse
import json
import math
import pathlib
import urllib.request
from typing import Iterable

Pt = tuple[float, float]
Poly = list[Pt]

LAT0 = 41.686
LON0 = -73.888
M_PER_LAT = 111132.0
M_PER_LON = 111320.0 * math.cos(math.radians(LAT0))
YD_PER_M = 1.0936133

# Authentic Vassar scorecard metadata (white tees, par 34, 2,514 yds)
HOLE_META = [
    {"name": "FIELD HOUSE", "par": 4, "yards": 277, "hcp": 13},
    {"name": "RAYMOND AVE", "par": 4, "yards": 269, "hcp": 17},
    {"name": "THE KILL", "par": 3, "yards": 117, "hcp": 15},
    {"name": "WING FARM", "par": 4, "yards": 377, "hcp": 5},
    {"name": "BLODGETT", "par": 4, "yards": 313, "hcp": 9},
    {"name": "SKATING POND", "par": 3, "yards": 161, "hcp": 7},
    {"name": "THE OAKS", "par": 4, "yards": 300, "hcp": 11},
    {"name": "KENYON", "par": 4, "yards": 331, "hcp": 3},
    {"name": "HOMEWARD", "par": 4, "yards": 369, "hcp": 1},
]


def to_yd(lat: float, lon: float) -> Pt:
    return ((lon - LON0) * M_PER_LON * YD_PER_M, -(lat - LAT0) * M_PER_LAT * YD_PER_M)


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
                return (pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t)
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
    # Split closed loop at farthest point from vertex 0 so RDP simplifies cleanly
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


def fetch_green_gradients(green_latlons: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Query Open-Meteo elevation at 40m N/S/E/W offsets around each green center. Returns (dz/dx_east, dz/dy_south) in yds/yd."""
    dlat = 40.0 / M_PER_LAT
    dlon = 40.0 / M_PER_LON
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
        # +x is east, +y is south; elevation in meters over 80m span is dimensionless (m/m == yd/yd)
        gx_world = (e - w) / 80.0
        gy_world = (s - n) / 80.0
        grads.append((gx_world, gy_world))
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
        return gc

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
        assert point_in_poly(ri, green_poly), f"Pin {ri} fell outside green!"
        out.append({"x": ri[0], "y": ri[1]})
    return out


def main() -> None:
    parser = argparse.ArgumentParser()
    default_in = pathlib.Path(__file__).resolve().parent / "data" / "vassar_osm.json"
    default_out = pathlib.Path(__file__).resolve().parent.parent / "src" / "vassar_osm.ts"
    parser.add_argument("--input", type=pathlib.Path, default=default_in)
    parser.add_argument("--output", type=pathlib.Path, default=default_out)
    args = parser.parse_args()

    data = json.loads(args.input.read_text(encoding="utf-8"))
    nodes = {e["id"]: (e["lat"], e["lon"]) for e in data["elements"] if e["type"] == "node"}
    ways = {e["id"]: e for e in data["elements"] if e["type"] == "way"}

    def way_pts(wid: int) -> list[Pt]:
        w = ways.get(wid)
        if not w:
            return []
        return [to_yd(*nodes[n]) for n in w.get("nodes", []) if n in nodes]

    holes = sorted(
        [e for e in data["elements"] if e["type"] == "way" and e.get("tags", {}).get("golf") == "hole"],
        key=lambda e: int(e["tags"].get("ref", "0")),
    )
    assert len(holes) == 9, f"Expected 9 OSM holes, got {len(holes)}"

    greens = [way_pts(e["id"]) for e in data["elements"] if e["type"] == "way" and e.get("tags", {}).get("golf") == "green"]
    bunkers = [way_pts(e["id"]) for e in data["elements"] if e["type"] == "way" and e.get("tags", {}).get("golf") == "bunker"]
    tees = [way_pts(e["id"]) for e in data["elements"] if e["type"] == "way" and e.get("tags", {}).get("golf") == "tee"]
    pins_raw = [to_yd(*nodes[e["id"]]) for e in data["elements"] if e["type"] == "node" and e.get("tags", {}).get("golf") == "pin"]
    forests = [way_pts(e["id"]) for e in data["elements"] if e["type"] == "way" and e.get("tags", {}).get("natural") == "wood"]

    # Fairways: standalone ways + outer members of fairway relations
    fairways: list[Poly] = [way_pts(e["id"]) for e in data["elements"] if e["type"] == "way" and e.get("tags", {}).get("golf") == "fairway"]
    for e in data["elements"]:
        if e["type"] == "relation" and e.get("tags", {}).get("golf") == "fairway":
            for m in e.get("members", []):
                if m.get("type") == "way" and m.get("role") == "outer":
                    pts = way_pts(m["ref"])
                    if len(pts) >= 3:
                        fairways.append(pts)

    creeks = [way_pts(e["id"]) for e in data["elements"] if e["type"] == "way" and e.get("tags", {}).get("waterway")]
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
        if e["type"] == "way" and e.get("tags", {}).get("highway") in ("footway", "cycleway", "path")
    ]

    buildings: list[tuple[Poly, str]] = []
    for e in data["elements"]:
        t = e.get("tags", {})
        if e["type"] == "way" and t.get("building"):
            pts = way_pts(e["id"])
            if len(pts) < 3:
                continue
            name = (t.get("name") or "").lower()
            if "field house" in name or "athletic" in name:
                kind = "fieldhouse"
            elif "golf" in name:
                kind = "clubhouse"
            elif t.get("building") in ("house", "residential", "detached"):
                kind = "house"
            else:
                kind = "brick"
            buildings.append((pts, kind))

    # Match each hole end to its OSM green center in lat/lon for DEM gradient lookup
    green_latlons: list[tuple[float, float]] = []
    matched_greens: list[Poly] = []
    for h in holes:
        hpts = way_pts(h["id"])
        end = hpts[-1]
        best_g = min(greens, key=lambda g: dist(centroid(g), end))
        matched_greens.append(best_g)
        gc = centroid(best_g)
        glon = LON0 + gc[0] / (M_PER_LON * YD_PER_M)
        glat = LAT0 - gc[1] / (M_PER_LAT * YD_PER_M)
        green_latlons.append((glat, glon))

    world_grads = fetch_green_gradients(green_latlons)

    hole_defs: list[dict] = []
    print(f"{'Hole':<4} {'Name':<14} {'Size':<9} {'Card':>4} {'Geom':>4} {'Fws':>3} {'Bnk':>3} {'Tee':>3} {'Slope(gx,gy)':<18}")
    print("-" * 74)

    for idx, h in enumerate(holes):
        meta = HOLE_META[idx]
        hpts = way_pts(h["id"])
        tee0 = hpts[0]
        g_world = matched_greens[idx]
        gc_world = centroid(g_world)
        theta = -math.atan2(gc_world[1] - tee0[1], gc_world[0] - tee0[0])

        rh = [rotate(p, tee0, theta) for p in hpts]
        rg = [rotate(p, tee0, theta) for p in g_world]

        # Frame tightly around this hole's centerline and green (neighboring fairways clip cleanly into this viewport).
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

        # Match nearest OSM pin to green center
        osm_pin = min(pins_raw, key=lambda p: dist(xform(p), gc), default=None)
        pin_xf = xform(osm_pin) if osm_pin and dist(xform(osm_pin), gc) < 25 else None
        pins = pick_pins(g_poly, pin_xf)

        # Clip polygons to inner playable frame [4..w-4, 4..h_dim-4] and filter to this hole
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
                road_lines.append({"pts": [rnd_pt(p) for p in rdp(chunk, 1.5)], "width": 6, "freeDrop": True})

        path_lines = []
        for pt in paths:
            for chunk in clip_polyline_rect([xform(p) for p in pt], 4, 4, w - 4, h_dim - 4):
                path_lines.append({"pts": [rnd_pt(p) for p in rdp(chunk, 1.5)], "width": 2})

        # Rotate DEM gradient from world (east, south) into hole space and clamp to playable arcade range
        wgx, wgy = world_grads[idx]
        c_th, s_th = math.cos(theta), math.sin(theta)
        gx = wgx * c_th - wgy * s_th
        gy = wgx * s_th + wgy * c_th
        # Scale gently & keep subtle minimum contour if DEM cell was flat
        gx = max(-0.015, min(0.015, gx * 0.25))
        gy = max(-0.015, min(0.015, gy * 0.25))
        if abs(gx) < 0.004 and abs(gy) < 0.004:
            gx = 0.007 if idx % 2 == 0 else -0.006
            gy = 0.005 if idx % 3 == 0 else -0.005
        bump_sign = -1 if idx in (2, 5) else 1
        bump = {"x": round(gc[0] + (2 if idx % 2 == 0 else -3), 1), "y": round(gc[1] + (-2 if idx % 3 == 0 else 2), 1), "r": 5, "h": round(0.13 * bump_sign, 2)}

        # Fairway centerline used by Terrain surface union, autoAim(), and Terrain.path
        if meta["par"] == 3:
            apron = (line_pts[0][0] + (gc[0] - line_pts[0][0]) * 0.78, line_pts[0][1] + (gc[1] - line_pts[0][1]) * 0.78)
            fairways_out = [{"pts": [rnd_pt(apron), rnd_pt(gc)], "width": 14}]
        else:
            fw_pts = trim_polyline(line_pts, 30.0, 14.0)
            fairways_out = [{"pts": [rnd_pt(p) for p in fw_pts], "width": 24}]

        geom_len = sum(dist(line_pts[i - 1], line_pts[i]) for i in range(1, len(line_pts)))
        print(f"{idx+1:<4} {meta['name']:<14} {w}x{h_dim:<4} {meta['yards']:>4} {round(geom_len):>4} {len(fw_polys):>3} {len(bk_polys):>3} {len(tee_polys):>3} ({gx:+.3f}, {gy:+.3f})")

        hdef = {
            "name": meta["name"],
            "par": meta["par"],
            "yards": meta["yards"],
            "hcp": meta["hcp"],
            "w": w,
            "h": h_dim,
            "seed": 101 + idx,
            "tee": {"x": round(tee_pt[0]), "y": round(tee_pt[1])},
            "fairway": fairways_out,
            "fairwayPolys": fw_polys,
            "green": {"x": round(gc[0]), "y": round(gc[1]), "rx": g_rx, "ry": g_ry},
            "greenPoly": rnd_poly(g_poly),
            "pins": pins,
            "bunkers": [],
            "bunkerPolys": bk_polys,
            "water": [],
            "teePolys": tee_polys,
            "creeks": creek_lines,
            "roads": road_lines,
            "paths": path_lines,
            "forests": [],
            "forestPolys": forest_polys,
            "buildingPolys": bld_polys,
            "trees": {"rough": 0.09, "clearance": 10, "scale": 1.25, "autumn": 0.3},
            "slope": {"gx": round(gx, 4), "gy": round(gy, 4), "bumps": [bump]},
        }
        hole_defs.append(hdef)

    ts = (
        "// Auto-generated from OpenStreetMap + Open-Meteo DEM by scripts/import_osm_vassar.py.\n"
        "// Surveyed geometry for Vassar Golf Course, Poughkeepsie, NY.\n"
        "import type { HoleDef } from './holes';\n\n"
        f"export const VASSAR_OSM: HoleDef[] = {json.dumps(hole_defs, separators=(',', ':'))};\n"
    )
    args.output.write_text(ts, encoding="utf-8")
    print(f"\nWrote {args.output} ({len(ts)} bytes)")


if __name__ == "__main__":
    main()
