from pathlib import Path

from PIL import Image

src = Path(r"C:\Users\a\Desktop\study-world\public\assets\study-room\desk-empty.backup.png")
dest = Path(r"C:\Users\a\Desktop\study-world\public\assets\study-room\desk-empty.png")
img = Image.open(src).convert("RGBA")
px = img.load()
w, h = img.size
y0 = int(h * 0.42)


def is_hole(x: int, y: int) -> bool:
    r, g, b, a = px[x, y]
    return a < 40 or (a > 200 and r < 28 and g < 28 and b < 28)


def is_solid(x: int, y: int) -> bool:
    if x < 0 or y < 0 or x >= w or y >= h:
        return False
    r, g, b, a = px[x, y]
    return a > 200 and not (r < 28 and g < 28 and b < 28)


filled = 0
for _ in range(5):
    changes = []
    for y in range(y0, h):
        for x in range(w):
            if not is_hole(x, y):
                continue
            rs = gs = bs = count = 0
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if dx == 0 and dy == 0:
                        continue
                    nx, ny = x + dx, y + dy
                    if not is_solid(nx, ny):
                        continue
                    r, g, b, _ = px[nx, ny]
                    rs += r
                    gs += g
                    bs += b
                    count += 1
            if count >= 2:
                changes.append((x, y, rs // count, gs // count, bs // count))
    for x, y, r, g, b in changes:
        px[x, y] = (r, g, b, 255)
        filled += 1

wood = (246, 156, 114, 255)
for y in range(y0, h):
    for x in range(w):
        r, g, b, a = px[x, y]
        if a > 200 and r < 28 and g < 28 and b < 28:
            px[x, y] = wood
            filled += 1

img.save(dest)
print(f"filled={filled} saved={dest}")
