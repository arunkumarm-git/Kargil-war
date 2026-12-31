"""Builds the ground textures in assets/textures/{rock,gravel,snow} from CC0 Poly Haven scans.

Usage: python scripts/build-terrain-textures.py <source folder> <output folder>
Needs Pillow and numpy. The source folder holds the 2K JPG maps from polyhaven.com, named as downloaded
without the size: rock_face_03_diff.jpg, _nor_gl, _ao, _disp, and the same for rocky_trail and snow_02.

Each layer becomes two images, so the terrain shader reads two textures per layer:
  Diffuse  colour graded towards Kargil's grey-brown, crevices darkened, height in alpha
  nor_gl   the scanned normals
.webp is the 1K fallback. .rgba is the raw 2K image, bottom row first, for a KTX2 encoder: UASTC, mipmaps,
Zstandard; sRGB for Diffuse, normal-map mode for nor_gl. Save those as Diffuse_2k.ktx2 and nor_gl_2k.ktx2."""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

# layer: (scan, average colour in linear light, how much of the scan's own colour to keep,
#         contrast, how much large light and dark patches are evened out, crevice darkening,
#         darkest detail allowed as a share of the average)
LAYERS = {
    'rock': ('rock_face_03', (0.250, 0.218, 0.182), 0.55, 1.10, 0.75, 1.3, 0.2),
    'gravel': ('rocky_trail', (0.330, 0.283, 0.226), 0.60, 1.05, 0.70, 0.7, 0.2),
    'snow': ('snow_02', (0.780, 0.800, 0.830), 0.30, 0.45, 0.85, 0.0, 0.9),
}

to_linear = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
to_srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)


def read(path):
    return np.asarray(Image.open(path).convert('RGB'), dtype=np.float32) / 255


def wide_blur(img, sigma):
    """Gaussian blur that wraps around the edges, so the texture still tiles."""
    fy = np.fft.fftfreq(img.shape[0])[:, None]
    fx = np.fft.rfftfreq(img.shape[1])[None, :]
    return np.fft.irfft2(np.fft.rfft2(img) * np.exp(-2 * (np.pi * sigma) ** 2 * (fx**2 + fy**2)), img.shape)


def save(folder, name, img):
    data = np.round(np.clip(img, 0, 1) * 255).astype(np.uint8)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f'{name}.rgba').write_bytes(np.ascontiguousarray(data[::-1]).tobytes())
    alpha = data[..., 3].min() < 255
    small = Image.fromarray(data if alpha else data[..., :3]).resize((1024, 1024), Image.LANCZOS)
    small.save(folder / f'{name}.webp', quality=86, method=5, exact=True)


def main(source, output):
    for layer, (scan, target, keep, contrast, even, crevice, darkest) in LAYERS.items():
        color = to_linear(read(source / f'{scan}_diff.jpg'))
        ao = read(source / f'{scan}_ao.jpg')[..., 0]
        height = read(source / f'{scan}_disp.jpg')[..., 0]
        size = color.shape[0]

        lum = color @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
        color = lum[..., None] + (color - lum[..., None]) * keep
        patches = wide_blur(lum, size / 9)
        detail = np.maximum((lum / lum.mean()) / (patches / patches.mean()) ** even, darkest)
        color *= (detail**contrast / np.maximum(lum / lum.mean(), 1e-4))[..., None]
        color *= np.clip(ao / np.percentile(ao, 90), 0, 1)[..., None] ** crevice
        color *= np.array(target) / color.reshape(-1, 3).mean(0)

        low, high = np.percentile(height, [1, 99])
        height = np.clip((height - low) / (high - low), 0, 1) * 0.9 + 0.05
        save(output / layer, 'Diffuse', np.dstack([to_srgb(np.clip(color, 0, 1)), height]))

        normal = read(source / f'{scan}_nor_gl.jpg') * 2 - 1
        normal[..., :2] -= normal[..., :2].mean((0, 1))  # A scan's overall tilt would light every slope unevenly
        normal /= np.maximum(np.linalg.norm(normal, axis=2, keepdims=True), 1e-6)
        save(output / layer, 'nor_gl', np.dstack([normal * 0.5 + 0.5, np.ones((size, size))]))
        print(layer, scan, f'{size}px', 'mean', color.reshape(-1, 3).mean(0).round(3))


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]))
