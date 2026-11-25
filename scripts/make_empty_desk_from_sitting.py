"""Build desk-empty.png from sitting sprites: keep stable furniture, drop character."""
from __future__ import annotations

from pathlib import Path

from PIL import Image

ROOM = Path(r"C:\Users\a\Desktop\study-world\public\assets\study-room")
dest = ROOM / "desk-empty.png"
sources = sorted(ROOM.glob("avatar-*-sitting.png"))

imgs = [Image.open(p).convert("RGBA") for p in sources]
w, h = imgs[0].size
pixels = [im.load() for im in imgs]
n = len(imgs)

out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
opx = out.load()

kept = 0
for y in range(h):
    for x in range(w):
        colors = []
        for px in pixels:
            r, g, b, a = px[x, y]
            if a >= 200:
                colors.append((r, g, b))
        if len(colors) < max(3, n // 2):
            continue
        # Mean + max channel deviation across avatars
        mr = sum(c[0] for c in colors) / len(colors)
        mg = sum(c[1] for c in colors) / len(colors)
        mb = sum(c[2] for c in colors) / len(colors)
        spread = max(
            abs(c[0] - mr) + abs(c[1] - mg) + abs(c[2] - mb) for c in colors
        )
        # Furniture is shared; characters/chairs vary a lot.
        # Allow a bit more variance in the lower desk band.
        limit = 42 if y >= int(h * 0.52) else 28
        if spread <= limit:
            opx[x, y] = (int(mr), int(mg), int(mb), 255)
            kept += 1

# Fill small holes inside the desk band using neighbor average.
desk_top = int(h * 0.48)
for _ in range(4):
    changes = []
    for y in range(desk_top, h):
        for x in range(w):
            if opx[x, y][3] > 0:
                continue
            # Only fill if this pixel is opaque in most source images
            opaque_n = sum(1 for px in pixels if px[x, y][3] >= 200)
            if opaque_n < max(3, n // 2):
                continue
            rs = gs = bs = cnt = 0
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if dx == 0 and dy == 0:
                        continue
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < w and 0 <= ny < h and opx[nx, ny][3] > 0:
                        r, g, b, _ = opx[nx, ny]
                        rs += r
                        gs += g
                        bs += b
                        cnt += 1
            if cnt >= 3:
                changes.append((x, y, rs // cnt, gs // cnt, bs // cnt))
    for x, y, r, g, b in changes:
        opx[x, y] = (r, g, b, 255)
        kept += 1

# Remove leftover head/torso islands above the desk line that are tiny.
# Keep largest connected component(s) intersecting the lower half.
visited = [[False] * w for _ in range(h)]
components: list[list[tuple[int, int]]] = []
for y in range(h):
    for x in range(w):
        if visited[y][x] or opx[x, y][3] == 0:
            continue
        stack = [(x, y)]
        visited[y][x] = True
        comp: list[tuple[int, int]] = []
        while stack:
            cx, cy = stack.pop()
            comp.append((cx, cy))
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = cx + dx, cy + dy
                if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx] and opx[nx, ny][3] > 0:
                    visited[ny][nx] = True
                    stack.append((nx, ny))
        components.append(comp)

keepers = []
for comp in components:
    size = len(comp)
    max_y = max(p[1] for p in comp)
    min_y = min(p[1] for p in comp)
    # Keep large components that reach into the desk area
    if size >= 800 and max_y >= int(h * 0.62):
        keepers.extend(comp)
    elif size >= 200 and min_y >= int(h * 0.55):
        keepers.extend(comp)

keep_set = set(keepers)
for y in range(h):
    for x in range(w):
        if opx[x, y][3] > 0 and (x, y) not in keep_set:
            opx[x, y] = (0, 0, 0, 0)

out.save(dest)
print(f"sources={len(sources)} kept~={kept} bytes={dest.stat().st_size} size={w}x{h}")
print(f"components={len(components)} kept_pixels={len(keep_set)}")
