import math
import fitz
from doc_store import get_doc

MIN_SEGMENT_PT = 10.0
CHAIN_TOL_PT   = 2.0


def _seg_len(p0, p1):
    return math.hypot(p1[0] - p0[0], p1[1] - p0[1])


def snap_vector_in_bbox(pdf_path: str, page_num: int, bbox_pts: list[float]) -> dict | None:
    doc  = get_doc(pdf_path)
    page = doc[page_num]
    clip = fitz.Rect(*bbox_pts).intersect(page.rect)

    if clip.is_empty:
        return None

    paths = page.get_drawings()
    if not paths:
        return None

    # Collect all qualifying segments within bbox
    raw_segs = []
    for path in paths:
        sw     = path.get("width", 0) or 0
        dashes = path.get("dashes", "") or ""
        for item in path.get("items", []):
            if item[0] != "l":
                continue
            p0, p1 = item[1], item[2]
            p0 = (p0.x, p0.y)
            p1 = (p1.x, p1.y)
            if not (clip.contains(fitz.Point(p0)) or clip.contains(fitz.Point(p1))):
                continue
            if _seg_len(p0, p1) < MIN_SEGMENT_PT:
                continue
            raw_segs.append((p0, p1, sw, dashes))

    if not raw_segs:
        return None

    # Assemble polylines via greedy chain building
    used   = [False] * len(raw_segs)
    chains = []

    for i, (p0, p1, sw, dashes) in enumerate(raw_segs):
        if used[i]:
            continue
        used[i]      = True
        chain_pts    = [p0, p1]
        chain_sw     = sw
        chain_dashes = dashes

        changed = True
        while changed:
            changed = False
            tail = chain_pts[-1]
            for j, (q0, q1, qsw, qdashes) in enumerate(raw_segs):
                if used[j]:
                    continue
                if _pt_dist(tail, q0) <= CHAIN_TOL_PT:
                    chain_pts.append(q1); used[j] = True; changed = True; break
                if _pt_dist(tail, q1) <= CHAIN_TOL_PT:
                    chain_pts.append(q0); used[j] = True; changed = True; break

        chains.append((chain_pts, chain_sw, chain_dashes))

    if not chains:
        return None

    # --- Scoring helpers -------------------------------------------------------

    bbox_cx = (clip.x0 + clip.x1) / 2
    bbox_cy = (clip.y0 + clip.y1) / 2
    # Half-diagonal of the search bbox — used to normalise distance
    bbox_half_diag = math.hypot(clip.x1 - clip.x0, clip.y1 - clip.y0) / 2

    def _chain_midpoint(pts):
        """Return the point at half the arc-length of the chain."""
        total = sum(_seg_len(pts[k], pts[k + 1]) for k in range(len(pts) - 1))
        if total == 0:
            return pts[0]
        acc = 0.0
        for k in range(len(pts) - 1):
            seg = _seg_len(pts[k], pts[k + 1])
            acc += seg
            if acc >= total / 2:
                t = (acc - total / 2) / seg
                return (
                    pts[k][0] + t * (pts[k + 1][0] - pts[k][0]),
                    pts[k][1] + t * (pts[k + 1][1] - pts[k][1]),
                )
        return pts[-1]

    def _proximity_factor(pts):
        """
        1.0 when the chain midpoint is at the bbox centre.
        Decays to ~0.15 at the bbox edge.
        Prevents beams on adjacent levels from winning over the target beam.
        """
        mx, my = _chain_midpoint(pts)
        dist   = math.hypot(mx - bbox_cx, my - bbox_cy)
        norm   = dist / max(bbox_half_diag, 1.0)
        return max(0.15, 1.0 - norm * 0.85)

    def _axis_bonus(pts):
        """2× when the overall vector is within 15° of horizontal or vertical."""
        dx = pts[-1][0] - pts[0][0]
        dy = pts[-1][1] - pts[0][1]
        if dx == 0 and dy == 0:
            return 1.0
        angle = abs(math.degrees(math.atan2(abs(dy), abs(dx))))  # 0–90
        return 2.0 if angle <= 15.0 or angle >= 75.0 else 1.0

    def score_chain(pts, sw):
        total = sum(_seg_len(pts[k], pts[k + 1]) for k in range(len(pts) - 1))
        return total * _axis_bonus(pts) * _proximity_factor(pts) / (sw + 1), total

    # --- Pick best chain -------------------------------------------------------
    best_pts = best_sw = best_dashes = None
    best_score = -1
    for (pts, sw, dashes) in chains:
        sc, _ = score_chain(pts, sw)
        if sc > best_score:
            best_score  = sc
            best_pts    = pts
            best_sw     = sw
            best_dashes = dashes

    total_len = sum(_seg_len(best_pts[k], best_pts[k + 1]) for k in range(len(best_pts) - 1))

    return {
        "x0":            best_pts[0][0],
        "y0":            best_pts[0][1],
        "x1":            best_pts[-1][0],
        "y1":            best_pts[-1][1],
        "length_pts":    round(total_len, 1),
        "line_style":    "dashed" if best_dashes else "solid",
        "stroke_width":  best_sw,
        "segment_count": len(best_pts) - 1,
    }


def _pt_dist(p0, p1):
    return math.hypot(p1[0] - p0[0], p1[1] - p0[1])
