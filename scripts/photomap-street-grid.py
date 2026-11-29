# 通りの物件の「位置から見る」の地点を、きれいな並びに選び直す（2026-11-29 本人「もっときれいな配置にならない..?」「視点も一貫性ないし」）
#   既に撮ってある 360° の地点（graph.json の全ノード）から、通りの向きにそろえた等間隔の格子に最も近い地点を 1 つずつ選ぶ。
#   最初の向き o は「通りに沿った向き」にそろえる（同じ通りの地点は全部同じ向き。矢印 = 開いたときに見える向き）。
#
#   python scripts/photomap-street-grid.py <物件id> [--step=12] [--snap=0.4] [--write]
#     --step : 格子の間隔（m）。--snap : 格子点から地点までの許容（step に対する割合）
#     出力: all/<id>/pm_grid.json と確認図 pm_grid_preview.jpg。--write で pm.json を置き換える（元は pm_before_grid.json）
import sys, os, json, math, urllib.request
import numpy as np
from PIL import Image, ImageDraw

WS = 'F:/Codex/pvgen/tour/photomap'
args = [a for a in sys.argv[1:] if not a.startswith('--')]
opt = lambda k, d=None: next((a.split('=', 1)[1] for a in sys.argv[1:] if a.startswith(f'--{k}=')), d)
PID = args[0]; STEP = float(opt('step', '12')); SNAP = float(opt('snap', '0.4')); WRITE = '--write' in sys.argv
D = f'{WS}/all/{PID}'
pm_all = json.load(open(f'{D}/pm.json', encoding='utf-8')); pms = pm_all if isinstance(pm_all, list) else [pm_all]
pm = pms[0]
reg = json.load(open(f'{D}/0/reg.json', encoding='utf-8'))
A = np.array(reg['world2img'], float); cx0, cy0 = reg['crop'][0], reg['crop'][1]
W, H = pm['image']['width'], pm['image']['height']
key = pm['photoBase'].split('/api/pano/')[1].split('-g')[0]
g = json.load(urllib.request.urlopen(urllib.request.Request(f'https://locahun3d.com/api/pano/{key}.graph.json', headers={'User-Agent': 'Mozilla/5.0'})))
assert pm['photoBase'].endswith(f"-g{g['set']}-"), 'pm.json の写真セットと graph.json のセットが違う'
ppm = math.hypot(A[0, 0], A[0, 1])

def img(x, z):
    return A[0, 0] * x + A[0, 1] * z + A[0, 2] - cx0, A[1, 0] * x + A[1, 1] * z + A[1, 2] - cy0

def map_deg(yaw):  # ノードの正面（world の yaw, rad）→ 図の上を 0 とした時計回りの度
    dx, dz = math.sin(yaw), math.cos(yaw)
    vx, vy = A[0, 0] * dx + A[0, 1] * dz, A[1, 0] * dx + A[1, 1] * dz
    return math.degrees(math.atan2(vx, -vy))

nodes = []
for n in g['nodes']:
    u, v = img(n['pos']['x'], n['pos']['z'])
    if 0 <= u < W and 0 <= v < H:
        nodes.append((n['id'], u, v, map_deg(n.get('yaw', 0))))
# 今の pm.json の点と計算が合うか（変換の確かめ）
byid = {i: (u, v, d) for i, u, v, d in nodes}
err = [math.hypot(byid[p['id']][0] / W - p['x'], byid[p['id']][1] / H - p['y']) for p in pm['points'] if p['id'] in byid]
print(f'{PID}: ノード {len(nodes)} / 既存点 {len(pm["points"])}・位置の誤差 最大 {max(err) if err else -1:.4f}')
yerr = [abs((byid[p['id']][2] + p.get('o', 0) - p['yaw'] + 180) % 360 - 180) for p in pm['points'] if p['id'] in byid]
print(f'  正面の向きの誤差 最大 {max(yerr) if yerr else -1:.1f}°')

# 格子の向き = 地図の主な通りの向き（スキャン範囲の道路の画素の主軸）。地点（360° を撮った所）を等間隔の格子に寄せて選ぶ
import cv2
bpim = np.array(Image.open(f'{D}/bp/0.img').convert('RGB')).astype(int)[cy0:cy0 + H, cx0:cx0 + W]
road = (np.abs(bpim - np.array([222, 222, 220])).max(axis=2) <= 6).astype(np.uint8)
P = np.array([[u, v] for _, u, v, _ in nodes])
x0_, y0_ = P.min(0) - 10; x1_, y1_ = P.max(0) + 10
ys, xs = np.nonzero(road[int(y0_):int(y1_), int(x0_):int(x1_)])
w_, V = np.linalg.eigh(np.cov(np.stack([xs, ys]).astype(float)))
ax_a = V[:, int(np.argmax(w_))]                    # 主な通りの向き（図の単位ベクトル）
if opt('deg'): t = math.radians(float(opt('deg'))); ax_a = np.array([math.sin(t), -math.cos(t)])
ax_b = np.array([-ax_a[1], ax_a[0]])
print(f'  主な通りの向き {math.degrees(math.atan2(ax_a[0], -ax_a[1])):.1f}°（図の上から時計回り）')
a, b = P @ ax_a, P @ ax_b
s = STEP * ppm
best = None
for oa in np.linspace(0, s, 8, endpoint=False):
    for ob in np.linspace(0, s, 8, endpoint=False):
        ia, ib = np.round((a - oa) / s), np.round((b - ob) / s)
        dd = np.hypot(a - oa - ia * s, b - ob - ib * s)
        cells = {}
        for k in np.where(dd < SNAP * s)[0]:
            c = (int(ia[k]), int(ib[k]))
            if c not in cells or dd[k] < dd[cells[c]]: cells[c] = k
        sc = len(cells) - 0.02 * sum(dd[k] for k in cells.values()) / s
        if best is None or sc > best[0]: best = (sc, cells)
cells = best[1]
def unit_deg(vx, vy):
    deg = math.degrees(math.atan2(vx, -vy))
    return (deg + 360) % 360 - 180 if (deg > 135 or deg <= -45) else deg   # 上か右にそろえる
pick = []
for (ia_, ib_), k in cells.items():
    nid, u, v, fdeg = nodes[k]
    # その地点が載っている歩ける帯の向き: 細長い帯（幅 s・長さ 4s）に入る全ノード数が多い方の軸
    da, db = a - a[k], b - b[k]
    n_a = int(np.sum((np.abs(db) < s / 2) & (np.abs(da) < 2 * s)))
    n_b = int(np.sum((np.abs(da) < s / 2) & (np.abs(db) < 2 * s)))
    vx, vy = ax_a if n_b < 1.6 * n_a else ax_b   # 迷う所（交差点）は主な通りの向き
    deg = unit_deg(vx, vy)
    o = (deg - fdeg + 180) % 360 - 180
    pick.append({'id': nid, 'x': round(u / W, 4), 'y': round(v / H, 4), 'yaw': round(deg), 'o': round(o)})  # yaw = 開いたときの向き（build と同じ）
pick.sort(key=lambda p: (p['y'], p['x']))
out = dict(pm); out['points'] = pick
json.dump([out] + pms[1:], open(f'{D}/pm_grid.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
# 確認図: 地図の上に新しい点と矢印（開いたときの向き）
bp = Image.open(f'{D}/bp/0.img').convert('RGB').crop((cx0, cy0, cx0 + W, cy0 + H))
dr = ImageDraw.Draw(bp)
for p in pick:
    x, y = p['x'] * W, p['y'] * H; d = math.radians(p['yaw'])
    dr.ellipse((x - 4, y - 4, x + 4, y + 4), fill=(220, 60, 60))
    dr.line((x, y, x + 12 * math.sin(d), y - 12 * math.cos(d)), fill=(220, 60, 60), width=2)
bp.save(f'{D}/pm_grid_preview.jpg', quality=90)
print(f'  新しい点 {len(pick)}（間隔 {STEP} m）→ {D}/pm_grid.json, pm_grid_preview.jpg')
if WRITE:
    os.replace(f'{D}/pm.json', f'{D}/pm_before_grid.json'); os.replace(f'{D}/pm_grid.json', f'{D}/pm.json'); print('  pm.json を置き換えた')
