"""Trace the six chibi cats out of the reference sheet into vector paths.

The project owner made that sheet with ChatGPT.

uv run --no-project --with pillow --with opencv-python-headless --with vtracer \
    python _tools/trace-chibi.py <sheet image> <out dir> [hooks/chibi.ts]

Writes <out dir>/<pose>.svg to look at. With the third argument it also rewrites the POSES table in
that file, between the "traced" markers.
Eyes, mouth and blush are painted out before the trace and redrawn as clean shapes (see FACE).
"""
import os
import re
import sys

import cv2
import numpy as np
import vtracer

UP = 8  # work on an enlarged crop, so edges come out smooth
THIN = 0.45  # half width, in source pixels, under which a band of colour counts as blur
SIMPLIFY = 2.6  # how far a curve may leave the traced edge, in enlarged pixels
GRID = 400  # every pose is drawn on a 400 x 400 grid with whole numbers

# box: crop in the sheet. eyes/mouth/blush: centres in crop pixels, eye: half size of an eye.
# sparks: boxes in crop pixels that hold the orange marks. fine: how large the source noise is.
# calm: boxes where every light or warm colour becomes one flat colour. skip: colours a pose does not use.
FACE = {
    'boss': dict(fine=1.4, box=(38, 172, 208, 332), eyes=[(83.3, 69.9), (116.7, 69)], eye=(2.9, 4.9), mouth=(102.5, 82), blush=[(72.6, 80.8), (126.6, 79)],
                 sparks=[(5, 28, 33, 60), (135, 15, 163, 48)],
                 calm=[(92, 8, 120, 32, '#a6a6b8'), (94, 106, 112, 134, '#f2a866'), (58, 118, 84, 142, '#e08f58')]),
    'laptop': dict(box=(134, 366, 250, 480), eyes=[(52, 46.8), (77.1, 46.8)], eye=(2.3, 3.7), mouth=(65.5, 56.5), blush=[(41.5, 53.9), (83.3, 54.3)], sparks=[],
                   calm=[(75, 6, 88, 30, '#dc8f84'), (54, 76, 60, 96, '#f2a866'), (16, 78, 41, 103, '#f6f1ec')]),
    'wrench': dict(box=(142, 522, 258, 642), eyes=[(49.7, 41.8), (73.9, 41.4)], eye=(2.2, 3.8), mouth=(62.9, 50.9), blush=[(41.6, 49.7), (80.7, 48.4)], sparks=[],
                   calm=[(69, 4, 82, 25, '#dc8f84'), (86, 54, 115, 82, '#e08f58'), (53, 69, 77, 102, '#f2a866')]),
    'headset': dict(fine=0.8, box=(254, 662, 338, 750), eyes=[(34.4, 41.2), (56.6, 40.5)], eye=(2.0, 3.2), mouth=(46.4, 48.8), blush=[(27.7, 46.8), (63.2, 46.8)],
                    sparks=[(70, 11, 82, 27)], calm=[(53, 10, 64, 23, '#dc8f84')]),
    'box': dict(fine=0.8, box=(254, 764, 342, 852), eyes=[(34.1, 39.9), (56.5, 39.5)], eye=(2.0, 3.3), mouth=(46.8, 47.5), blush=[(26.3, 46.6), (63.6, 45.1)],
                sparks=[(68, 12, 85, 32)], skip=['#e08f58', '#dc8f84']),
    'palette': dict(box=(136, 872, 252, 982), eyes=[(50.9, 43.6), (75.8, 45.3)], eye=(2.2, 3.6), mouth=(64, 53.9), blush=[(41.5, 50.1), (82.3, 52.8)],
                    sparks=[(89, 10, 104, 29)], skip=['#e08f58'],
                    calm=[(80, 5, 89, 30, '#dc8f84'), (50, 71, 64, 92, '#f2a866'), (8, 61, 44, 75, '#ecca9c')]),
}

# Source colour -> drawn colour. The hoodie tones are lifted a little so they hold on a #111 pane.
INK = '#0d0c14'
PALETTE = [
    ('#08080b', INK), ('#1f1f28', '#2a2a38'), ('#2f2e3d', '#3a394c'), ('#43424f', '#4b4a5e'), ('#6b697e', '#6f6d85'),
    ('#a3a3b4', '#a6a6b8'), ('#ece7e4', '#f6f1ec'), ('#cf8a86', '#dc8f84'), ('#e8743a', '#ec7a3c'), ('#c07c54', '#e08f58'), ('#f0a562', '#f2a866'),
    ('#e6c598', '#ecca9c'), ('#7a3a26', '#7a3a26'),
]


CLOTH = [1, 2, 3]  # rows of PALETTE


def bgr(h):
    return [int(h[i:i + 2], 16) for i in (5, 3, 1)]


def lab(img):
    return cv2.cvtColor(img.astype(np.uint8), cv2.COLOR_BGR2LAB).astype(np.float32)


def disc(r):
    n = int(round(r)) * 2 + 1
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))


def big_parts(mask, least):
    n, ids, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    keep = np.zeros(n, np.uint8)
    keep[1:] = stats[1:, cv2.CC_STAT_AREA] >= least
    return keep[ids] * 255


def spark_mask(big, spec):
    hsv = cv2.cvtColor(big, cv2.COLOR_BGR2HSV)
    hot = (((hsv[..., 0] < 22) | (hsv[..., 0] > 172)) & (hsv[..., 1] > 95) & (hsv[..., 2] > 85)).astype(np.uint8) * 255
    out = np.zeros_like(hot)
    for l, t, r, b in spec['sparks']:
        out[t * UP:b * UP, l * UP:r * UP] = hot[t * UP:b * UP, l * UP:r * UP]
    out = cv2.morphologyEx(cv2.morphologyEx(out, cv2.MORPH_CLOSE, disc(UP)), cv2.MORPH_OPEN, disc(3))
    return big_parts(out, 6 * UP * UP)


def cat_mask(big, sparks):
    """Flood the background in from the border; the near-black outline stops it."""
    v = cv2.GaussianBlur(big, (0, 0), 2).astype(np.int16)
    h, w = v.shape[:2]
    # The background is a slow gradient: fit a plane per channel to the crop's rim.
    rim = np.zeros((h, w), bool)
    rim[:2 * UP] = rim[-2 * UP:] = True
    rim[:, :2 * UP] = rim[:, -2 * UP:] = True
    ys, xs = np.nonzero(rim)
    A = np.c_[xs, ys, np.ones(len(xs))]
    yy, xx = np.mgrid[0:h, 0:w]
    diff = np.zeros((h, w), np.float32)
    for c in range(3):
        vals = v[..., c][rim].astype(np.float32)
        ok = np.abs(vals - np.median(vals)) < 25
        k = np.linalg.lstsq(A[ok], vals[ok], rcond=None)[0]
        diff = np.maximum(diff, v[..., c] - (k[0] * xx + k[1] * yy + k[2]))
    lit = (diff > 10).astype(np.uint8) * 255  # anything lighter than the background
    lit[cv2.dilate(sparks, disc(UP)) > 0] = 0
    lit = big_parts(lit, 70 * UP * UP)  # drops the "+" background dots
    lit = cv2.morphologyEx(lit, cv2.MORPH_CLOSE, disc(1.6 * UP))
    room = cv2.copyMakeBorder(255 - lit, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=255)
    cv2.floodFill(room, None, (0, 0), 128)
    solid = (room[1:-1, 1:-1] != 128).astype(np.uint8) * 255
    solid = cv2.morphologyEx(solid, cv2.MORPH_OPEN, disc(0.6 * UP))
    return cv2.dilate(big_parts(solid, 300 * UP * UP), disc(1.2 * UP))


def quantize(big, spec):
    img = cv2.bilateralFilter(big, 9, 28, 9)
    white = np.zeros(img.shape[:2], np.uint8)
    ex, ey = spec['eye']
    pt = lambda p: (int(p[0] * UP), int(p[1] * UP))
    for e in spec['eyes']:
        cv2.ellipse(white, pt(e), (int(ex * 1.7 * UP), int(ey * 1.5 * UP)), 0, 0, 360, 255, -1)
    cv2.ellipse(white, pt(spec['mouth']), (int(ex * 2.6 * UP), int(ey * 1.1 * UP)), 0, 0, 360, 255, -1)
    img[white > 0] = bgr('#ece7e4')
    soft = np.zeros(img.shape[:2], np.uint8)
    for b in spec['blush']:
        cv2.ellipse(soft, pt(b), (int(ex * 3.4 * UP), int(ey * 1.2 * UP)), 0, 0, 360, 255, -1)
    img[(soft > 0) & (img.min(axis=2) > 85)] = bgr('#ece7e4')
    want = lab(np.array([[bgr(s) for s, _ in PALETTE]], np.uint8))[0]
    d = ((lab(img)[:, :, None, :] - want[None, None]) ** 2).sum(axis=3)
    for i, (_, shown) in enumerate(PALETTE):
        if shown in spec.get('skip', []):
            d[..., i] = np.inf
    fine = spec.get('fine', 1) * UP  # the boss is drawn larger, so his noise is larger too
    # Blur each colour's vote, so thin fringes between two colours fall to a neighbour.
    votes = np.stack([cv2.GaussianBlur((d.argmin(axis=2) == i).astype(np.float32), (0, 0), 0.45 * fine) for i in range(len(PALETTE))])
    ids = votes.argmax(axis=0)
    # The three cloth tones differ by little and speckle: decide between them over a wider area.
    cloth = np.isin(ids, CLOTH)
    wide = np.stack([cv2.GaussianBlur((cloth & (ids == i)).astype(np.float32), (0, 0), 1.5 * fine) for i in CLOTH])
    ids = np.where(cloth, np.array(CLOTH)[wide.argmax(axis=0)], ids)
    for l, t, r, b, shown in spec.get('calm', []):
        area = ids[t * UP:b * UP, l * UP:r * UP]
        area[area > max(CLOTH)] = [c for _, c in PALETTE].index(shown)
    # Slivers thinner than a source pixel are blur between two colours: give them to the nearest real area.
    firm = np.zeros(ids.shape, np.uint8)
    for i in range(len(PALETTE)):
        firm |= big_parts(cv2.morphologyEx((ids == i).astype(np.uint8) * 255, cv2.MORPH_OPEN, disc(THIN * fine)), (12 if i in CLOTH else 2.5) * fine * fine)
    _, near = cv2.distanceTransformWithLabels(255 - firm, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    lut = np.zeros(near.max() + 1, np.int64)
    lut[near[firm > 0]] = ids[firm > 0]
    return lut[near]


def compact(d, sx, sy, dx, dy):
    """An absolute vtracer path (M, C, L, Z) as whole-number relative commands."""
    out, cur, last = [], (0, 0), ''
    start = cur
    for cmd, args in re.findall(r'([MCLZ])([^MCLZ]*)', d):
        n = [float(a) for a in re.findall(r'-?[\d.]+', args)]
        pts = [(round((x + dx) * sx), round((y + dy) * sy)) for x, y in zip(n[::2], n[1::2])]
        if cmd == 'M':
            out.append(f'M{pts[0][0]} {pts[0][1]}')
            cur = start = pts[0]
        elif cmd == 'Z':
            out.append('z')
            cur = start
        else:
            step = 3 if cmd == 'C' else 1
            for i in range(0, len(pts), step):
                rel = [(x - cur[0], y - cur[1]) for x, y in pts[i:i + step]]
                if all(p == (0, 0) for p in rel):
                    continue
                flat = [c for p in rel for c in p]
                text = ''.join(str(c) if j == 0 or c < 0 else f' {c}' for j, c in enumerate(flat))
                head = cmd.lower()
                out.append(text if last == head and text[0] == '-' else (' ' + text if last == head else head + text))
                cur, last = pts[i + step - 1], head
                continue
        if cmd in 'MZ':
            last = ''
    return ''.join(out)


def trace(rgba, speckle, simplify):
    h, w = rgba.shape[:2]
    svg = vtracer.convert_pixels(rgba.tobytes(), w, h, vtracer.Config(
        hierarchical='stacked', mode='spline', filter_speckle=speckle, color_precision=8, layer_difference=0,
        corner_threshold=65, length_threshold=UP * 1.2, splice_threshold=50, path_precision=1, optimize=0, simplify=simplify))
    found = []
    for tag in re.findall(r'<path[^>]*>', svg):
        fill = re.search(r'fill="(#[0-9A-Fa-f]{6})"', tag)[1].lower()
        move = re.search(r'translate\(([-\d.]+),([-\d.]+)\)', tag)
        found.append((fill, re.search(r' d="([^"]*)"', tag)[1], float(move[1]) if move else 0.0, float(move[2]) if move else 0.0))
    return found


def nearest(h):
    c = np.array(bgr(h))
    return min((p for _, p in PALETTE), key=lambda p: ((np.array(bgr(p)) - c) ** 2).sum())


def pose_art(sheet, spec):
    l, t, r, b = spec['box']
    pad = 3
    crop = sheet[t:b, l:r]
    big = cv2.resize(crop, None, fx=UP, fy=UP, interpolation=cv2.INTER_CUBIC)
    sparks = spark_mask(big, spec)
    cat = cat_mask(big, sparks)
    ids = quantize(big, spec)
    rgba = np.zeros((*ids.shape, 4), np.uint8)
    for i, (_, shown) in enumerate(PALETTE):
        rgba[ids == i] = [*bgr(shown)[::-1], 255]
    # The outline: a band of ink all round, whatever the crop had there.
    rim = cv2.erode(cat, disc(0.9 * UP)) == 0
    rgba[rim] = [*bgr(INK)[::-1], 255]
    rgba[cat == 0] = 0
    flame = np.zeros_like(rgba)
    flame[sparks > 0] = [*bgr('#ec7a3c')[::-1], 255]
    # Fit cat and sparks into the square, feet on the floor, centred.
    ys, xs = np.nonzero(cat | sparks)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    k = (GRID - 2 * pad) / max(x1 - x0, y1 - y0)
    ox = (GRID / k - (x1 - x0)) / 2 - x0
    oy = (GRID - pad) / k - y1
    paths = {}
    order = []
    for fill, d, dx, dy in trace(rgba, 14, SIMPLIFY * spec.get('fine', 1)):
        p = compact(d, k, k, dx + ox, dy + oy)
        fill = nearest(fill)
        if order and order[-1][0] == fill:
            order[-1][1] += p
        else:
            order.append([fill, p])
    paths['body'] = order
    paths['sparks'] = [compact(d, k, k, dx + ox, dy + oy) for _, d, dx, dy in trace(flame, 14, SIMPLIFY)] if spec['sparks'] else []
    to = lambda p: (round((p[0] * UP + ox) * k), round((p[1] * UP + oy) * k))
    paths['face'] = dict(eyes=[to(e) for e in spec['eyes']], eye=[round(float(v * UP * k), 1) for v in spec['eye']], mouth=to(spec['mouth']), blush=[to(b) for b in spec['blush']])
    return paths


def main():
    sheet = cv2.imread(sys.argv[1])
    out = sys.argv[2]
    os.makedirs(out, exist_ok=True)
    rows = []
    for name, spec in FACE.items():
        art = pose_art(sheet, spec)
        body = [f"['{c}', '{d}']" for c, d in art['body']]
        f = art['face']
        rows.append(
            f"  {name}: {{\n    body: [\n      " + ',\n      '.join(body) + ',\n    ],\n    sparks: ['
            + ', '.join(f"'{s}'" for s in art['sparks'])
            + f"],\n    eyes: {[list(e) for e in f['eyes']]},\n    eye: {f['eye']},\n    mouth: {list(f['mouth'])},\n    blush: {[list(b) for b in f['blush']]},\n  }},\n")
        svg = ''.join(f'<path fill="{c}" d="{d}"/>' for c, d in art['body']) + ''.join(f'<path fill="#ec7a3c" d="{s}"/>' for s in art['sparks'])
        with open(os.path.join(out, f'{name}.svg'), 'w', newline='\n') as fh:
            fh.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {GRID} {GRID}">{svg}</svg>')
        print(name, 'chars', len(svg), 'paths', len(art['body']), 'sparks', len(art['sparks']))
    if len(sys.argv) > 3:
        with open(sys.argv[3], encoding='utf-8', newline='') as fh:
            text = fh.read()
        table = '// traced:start\nconst POSES: Record<ChibiPose, Art> = {\n' + ''.join(rows) + '}\n// traced:end'
        with open(sys.argv[3], 'w', encoding='utf-8', newline='') as fh:
            fh.write(re.sub(r'// traced:start.*// traced:end', lambda _: table, text, flags=re.S))


main()
