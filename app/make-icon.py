"""
生成黑马记账的应用图标

产出：build/icon.ico（多尺寸，Windows 用）
设计：圆角方形渐变底 + 白色「黑」字，与界面左上角 logo 一致
"""
from PIL import Image, ImageDraw, ImageFont
import os

OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "build")
os.makedirs(OUT_DIR, exist_ok=True)

SIZE = 1024
img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

# 背景：垂直渐变（2b5cff -> 6b93ff）
top = (0x2B, 0x5C, 0xFF)
bottom = (0x6B, 0x93, 0xFF)
for y in range(SIZE):
    t = y / (SIZE - 1)
    color = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
    draw.line([(0, y), (SIZE, y)], fill=color)

# 圆角遮罩
radius = int(SIZE * 0.22)
mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, SIZE - 1, SIZE - 1], radius=radius, fill=255)
img.putalpha(mask)

# 中间画「黑」字
def load_font(size):
    candidates = [
        r"C:\Windows\Fonts\msyhbd.ttc",   # 微软雅黑 粗体
        r"C:\Windows\Fonts\msyh.ttc",     # 微软雅黑
        r"C:\Windows\Fonts\simhei.ttf",   # 黑体
        r"C:\Windows\Fonts\arialbd.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                continue
    return ImageFont.load_default()

font = load_font(int(SIZE * 0.56))
char = "黑"

# 用 anchor 居中
draw = ImageDraw.Draw(img)
bbox = draw.textbbox((0, 0), char, font=font, anchor="mm")
w = bbox[2] - bbox[0]
h = bbox[3] - bbox[1]
# 微调垂直位置（汉字视觉中心略高于几何中心）
cx, cy = SIZE // 2, SIZE // 2 - int(h * 0.04)
draw.text((cx, cy), char, font=font, fill=(255, 255, 255, 255), anchor="mm")

# 导出多尺寸 ico
png_path = os.path.join(OUT_DIR, "icon.png")
img.save(png_path)

ico_path = os.path.join(OUT_DIR, "icon.ico")
sizes = [16, 24, 32, 48, 64, 128, 256]
img.save(ico_path, format="ICO", sizes=[(s, s) for s in sizes])

print("生成成功:")
print("  " + png_path)
print("  " + ico_path + "  尺寸: " + str(sizes))
print("  png 大小: %.1f KB" % (os.path.getsize(png_path) / 1024))
print("  ico 大小: %.1f KB" % (os.path.getsize(ico_path) / 1024))