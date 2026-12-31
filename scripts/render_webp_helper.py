#!/usr/bin/env python3
"""
Fast helper invoked by scripts/convert-drive-psds.mjs to:
1. Encode raw RGBA buffers to optimized WebP (overlays & alpha masks).
2. Render crisp layout blueprint thumbnails (showing real background, overlays,
   editable slot placeholders, and text placements) as lightweight WebP.
"""
import json
import os
import sys
from PIL import Image, ImageDraw, ImageFont


def encode_rgba_webp(raw_path: str, w: int, h: int, out_path: str, max_dim: int = 1620, quality: int = 84):
    with open(raw_path, "rb") as f:
        raw = f.read()
    im = Image.frombytes("RGBA", (w, h), raw)
    if max_dim > 0 and max(w, h) > max_dim:
        im.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    im.save(out_path, "WEBP", quality=quality, method=4)


def encode_mask_webp(raw_path: str, w: int, h: int, out_path: str, max_dim: int = 1024):
    """Converts a PSD grayscale RGBA mask buffer into a white-with-alpha WebP for Canvas destination-in masking."""
    with open(raw_path, "rb") as f:
        raw = f.read()
    im = Image.frombytes("RGBA", (w, h), raw)
    # PSD mask intensity is stored in R channel; convert to (255,255,255, alpha=R)
    r_ch = im.split()[0]
    white = Image.new("L", (w, h), 255)
    alpha_im = Image.merge("RGBA", (white, white, white, r_ch))
    if max_dim > 0 and max(w, h) > max_dim:
        alpha_im.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    alpha_im.save(out_path, "WEBP", quality=88, method=4)


def hex_to_rgba(hex_str: str, alpha: int = 255):
    s = (hex_str or "#FFFFFF").strip().lstrip("#")
    if len(s) == 3:
        s = "".join(c * 2 for c in s)
    if len(s) != 6:
        return (255, 255, 255, alpha)
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16), alpha)


def load_font(size: int):
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, max(8, size))
            except Exception:
                pass
    return ImageFont.load_default()


def render_thumbnail(spec_path: str, public_dir: str, out_path: str):
    with open(spec_path, "r", encoding="utf-8") as f:
        doc = json.load(f)

    dw = max(1, int(doc["width"]))
    dh = max(1, int(doc["height"]))
    max_edge = 320
    scale = min(1.0, max_edge / max(dw, dh))
    tw = max(1, int(round(dw * scale)))
    th = max(1, int(round(dh * scale)))

    canvas = Image.new("RGBA", (tw, th), hex_to_rgba(doc.get("backgroundColor", "#FFFFFF"), 255))
    draw = ImageDraw.Draw(canvas, "RGBA")

    slot_idx = 0
    for layer in doc.get("layers", []):
        if not layer.get("visible", True):
            continue
        lx = int(round(layer["x"] * scale))
        ly = int(round(layer["y"] * scale))
        lw = max(2, int(round(layer["width"] * scale)))
        lh = max(2, int(round(layer["height"] * scale)))
        op = float(layer.get("opacity", 1.0))

        ltype = layer["type"]
        if ltype == "image":
            src = layer.get("src", "")
            rel = src.lstrip("./")
            full_path = os.path.join(public_dir, rel)
            if os.path.exists(full_path):
                try:
                    ov = Image.open(full_path).convert("RGBA").resize((lw, lh), Image.Resampling.LANCZOS)
                    if op < 0.99:
                        alpha = ov.split()[3].point(lambda a: int(a * op))
                        ov.putalpha(alpha)
                    canvas.alpha_composite(ov, (lx, ly))
                except Exception:
                    pass
        elif ltype == "slot":
            slot_idx += 1
            slot_img = Image.new("RGBA", (lw, lh), (42, 44, 52, int(235 * op)))
            sd = ImageDraw.Draw(slot_img, "RGBA")
            # Crisp inner border + subtle diagonal blueprint lines
            sd.rectangle([0, 0, lw - 1, lh - 1], outline=(10, 132, 255, 210), width=max(1, int(round(2 * scale * 2))))
            sd.line([(2, 2), (lw - 3, lh - 3)], fill=(255, 255, 255, 28), width=1)
            sd.line([(lw - 3, 2), (2, lh - 3)], fill=(255, 255, 255, 28), width=1)

            # Apply custom Photoshop mask if present
            mask_src = layer.get("maskDataUrl")
            if mask_src:
                m_full = os.path.join(public_dir, mask_src.lstrip("./"))
                if os.path.exists(m_full):
                    try:
                        m_im = Image.open(m_full).convert("RGBA").resize((lw, lh), Image.Resampling.LANCZOS)
                        m_alpha = m_im.split()[3]
                        cur_a = slot_img.split()[3]
                        combined = Image.fromarray(
                            bytes(min(a, b) for a, b in zip(cur_a.tobytes(), m_alpha.tobytes())),
                            mode="L",
                        ) if False else Image.eval(m_alpha, lambda a: int(a * op))
                        slot_img.putalpha(combined)
                    except Exception:
                        pass

            # Label pill in center
            label = f"F{slot_idx}"
            fnt = load_font(max(10, min(18, int(min(lw, lh) * 0.24))))
            bbox = sd.textbbox((0, 0), label, font=fnt)
            txt_w = bbox[2] - bbox[0]
            txt_h = bbox[3] - bbox[1]
            cx = (lw - txt_w) // 2
            cy = (lh - txt_h) // 2 - 1
            sd.rounded_rectangle(
                [cx - 6, cy - 3, cx + txt_w + 6, cy + txt_h + 5],
                radius=4,
                fill=(18, 20, 26, 195),
            )
            sd.text((cx, cy), label, fill=(245, 245, 247, 235), font=fnt)
            canvas.alpha_composite(slot_img, (lx, ly))
            draw = ImageDraw.Draw(canvas, "RGBA")
        elif ltype == "text":
            txt = (layer.get("text") or "").strip()
            if not txt:
                continue
            fs = max(7, int(round(layer.get("fontSize", 32) * scale)))
            fnt = load_font(fs)
            col = hex_to_rgba(layer.get("color", "#111114"), int(255 * op))
            lines = txt.splitlines()[:3]
            lh_px = int(fs * 1.2)
            cur_y = ly + max(0, (lh - lh_px * len(lines)) // 2)
            for line in lines:
                line = line[:36]
                bbox = draw.textbbox((0, 0), line, font=fnt)
                tw_line = bbox[2] - bbox[0]
                align = layer.get("align", "center")
                if align == "left":
                    tx = lx
                elif align == "right":
                    tx = lx + lw - tw_line
                else:
                    tx = lx + (lw - tw_line) // 2
                draw.text((tx, cur_y), line, fill=col, font=fnt)
                cur_y += lh_px

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    canvas.convert("RGB").save(out_path, "WEBP", quality=82, method=4)


def main():
    cmd = sys.argv[1]
    if cmd == "webp":
        encode_rgba_webp(sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5], int(sys.argv[6]), int(sys.argv[7]))
    elif cmd == "mask":
        encode_mask_webp(sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5], int(sys.argv[6]))
    elif cmd == "thumb":
        render_thumbnail(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        raise ValueError(f"Unknown command: {cmd}")


if __name__ == "__main__":
    main()
