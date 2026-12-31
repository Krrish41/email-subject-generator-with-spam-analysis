"""Renders the sky of the website: the same clouds in the morning, at dusk and above a furnace at night.

    uv run --no-project --with numpy --with pillow python scripts/build_sky.py

Writes public/sky/<light>.avif (wide) and public/sky/<light>-tall.avif (phones).
"""

from pathlib import Path

import numpy as np
from PIL import Image

FOLDER = Path(__file__).parents[1] / "public" / "sky"
WIDTH, HEIGHT = 2200, 1240
random = np.random.default_rng(8)


def noise(across: float, down: float) -> np.ndarray:
    """Smooth random hills, `across` by `down` of them in the picture."""
    columns, rows = int(across) + 3, int(down) + 3
    grid = random.random((rows, columns))
    x = np.linspace(0, across, WIDTH, endpoint=False)
    y = np.linspace(0, down, HEIGHT, endpoint=False)
    column, row = x.astype(int), y.astype(int)
    fx, fy = x - column, y - row
    fx, fy = (f * f * f * (f * (f * 6 - 15) + 10) for f in (fx, fy))
    top = grid[row][:, column] * (1 - fx) + grid[row][:, column + 1] * fx
    bottom = grid[row + 1][:, column] * (1 - fx) + grid[row + 1][:, column + 1] * fx
    return top * (1 - fy[:, None]) + bottom * fy[:, None]


def layers(across: float, down: float, count: int, fade: float = 0.52) -> np.ndarray:
    total, strength, weight = np.zeros((HEIGHT, WIDTH)), 1.0, 0.0
    for i in range(count):
        total += strength * noise(across * 2**i, down * 2**i)
        weight += strength
        strength *= fade
    return total / weight


def moved(field: np.ndarray, dx: np.ndarray | int, dy: np.ndarray | int) -> np.ndarray:
    rows, columns = np.mgrid[0:HEIGHT, 0:WIDTH]
    return field[
        np.clip(rows + dy, 0, HEIGHT - 1).astype(int), np.clip(columns + dx, 0, WIDTH - 1).astype(int)
    ]


def ramp(stops: list[tuple[float, str]]) -> np.ndarray:
    heights = np.linspace(0, 1, HEIGHT)
    colours = np.array([[int(c[i : i + 2], 16) / 255 for i in (1, 3, 5)] for _, c in stops])
    places = [place for place, _ in stops]
    return np.stack([np.interp(heights, places, colours[:, i]) for i in range(3)], axis=-1)[:, None, :]


def smooth(low: float, high: float, value: np.ndarray) -> np.ndarray:
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


swirl_x, swirl_y = layers(3, 3, 4), layers(3, 3, 4)
mass = moved(layers(2.6, 5.2, 7), (swirl_x - 0.5) * 520, (swirl_y - 0.5) * 300)
height = np.linspace(0, 1, HEIGHT)[:, None]
# Hardly any cloud at the top, where the headline stands, and a thick bank below.
cloud = smooth(0.50 - 0.16 * height, 0.80 - 0.18 * height, mass + 0.10 * height - 0.06)
from_below = np.clip((mass - moved(mass, 0, 26)) * 7 + 0.5, 0, 1)
from_above = np.clip((mass - moved(mass, 0, -26)) * 7 + 0.5, 0, 1)

LIGHTS = {
    "morning": {
        "sky": [(0, "#a9c8d8"), (0.55, "#cfe0e8"), (1, "#e9f1f3")],
        "lit": [(0, "#e6eff3"), (1, "#ffffff")],
        "shade": [(0, "#b7cfda"), (1, "#c3d7e0")],
        "light": from_above,
        "cover": 0.85,
    },
    "dusk": {
        "sky": [(0, "#0f2a37"), (0.6, "#21485a"), (0.86, "#5b5d59"), (1, "#a8683a")],
        "lit": [(0, "#23495a"), (0.6, "#4a6570"), (0.85, "#b0713f"), (1, "#e08a45")],
        "shade": [(0, "#0c222d"), (0.7, "#17333f"), (1, "#3a3533")],
        "light": from_below,
        "cover": 0.95,
    },
    "furnace": {
        "sky": [(0, "#071016"), (0.5, "#0c161c"), (0.8, "#2a1210"), (1, "#5a1a0b")],
        "lit": [(0, "#0f1c23"), (0.45, "#2a1a19"), (0.75, "#8a2a0f"), (1, "#e2581b")],
        "shade": [(0, "#060d12"), (0.6, "#0c1013"), (1, "#260c07")],
        "light": from_below,
        "cover": 1.0,
    },
}


def render(light: dict) -> Image.Image:
    lit = light["light"][:, :, None]
    clouds = ramp(light["shade"]) * (1 - lit) + ramp(light["lit"]) * lit
    cover = (cloud * light["cover"])[:, :, None]
    picture = ramp(light["sky"]) * (1 - cover) + clouds * cover
    # A little grain keeps the soft gradients free of visible steps.
    picture += random.normal(0, 0.006, (HEIGHT, WIDTH, 1))
    return Image.fromarray((np.clip(picture, 0, 1) * 255).astype(np.uint8))


if __name__ == "__main__":
    for name, light in LIGHTS.items():
        wide = render(light)
        wide.save(FOLDER / f"{name}.avif", quality=52)
        side = (WIDTH - 700) // 2
        wide.crop((side, 0, side + 700, HEIGHT)).save(FOLDER / f"{name}-tall.avif", quality=52)
