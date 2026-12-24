"""Place every file of a repo in 3D: folders spread on a sphere, files around them.

The layout depends only on the file list, so a repo looks the same every visit
and stars never jump between page loads.
"""

import math
from collections import defaultdict

from .chunker import Chunk

GOLDEN_ANGLE = math.pi * (3 - math.sqrt(5))


def _sphere(i: int, n: int) -> tuple[float, float, float]:
    """The i-th of n points spread evenly over a unit sphere."""
    if n == 1:
        return 0.0, 0.0, 0.0
    y = 1 - 2 * (i + 0.5) / n
    r = math.sqrt(1 - y * y)
    return math.cos(GOLDEN_ANGLE * i) * r, y, math.sin(GOLDEN_ANGLE * i) * r


def folder_of(path: str) -> str:
    parts = path.split("/")
    if len(parts) == 1:
        return "(root)"
    if parts[0] in {"src", "lib", "packages", "apps"} and len(parts) > 2:
        return "/".join(parts[:2])
    return parts[0]


def build(chunks: list[Chunk]) -> dict:
    lines: dict[str, int] = defaultdict(int)
    for chunk in chunks:
        lines[chunk.path] = max(lines[chunk.path], chunk.end)
    groups: dict[str, list[str]] = defaultdict(list)
    for path in sorted(lines):
        groups[folder_of(path)].append(path)

    # Biggest folders first, so they take the most central-looking spots.
    ordered = sorted(groups, key=lambda f: (-len(groups[f]), f))
    spread = 6 + 2.2 * math.sqrt(len(ordered))
    folders, files = [], []
    for i, name in enumerate(ordered):
        cx, cy, cz = (v * spread for v in _sphere(i, len(ordered)))
        members = groups[name]
        radius = 1.0 + 0.55 * len(members) ** (1 / 3)
        folders.append({"name": name, "x": cx, "y": cy, "z": cz, "radius": radius, "files": len(members)})
        for j, path in enumerate(members):
            # Fill the folder's ball from the middle out.
            depth = radius * ((j + 0.5) / len(members)) ** (1 / 3)
            dx, dy, dz = _sphere(j, len(members))
            files.append({
                "path": path,
                "folder": name,
                "lines": lines[path],
                "x": round(cx + dx * depth, 3),
                "y": round(cy + dy * depth, 3),
                "z": round(cz + dz * depth, 3),
                "size": round(0.09 + 0.045 * math.log2(lines[path] + 1), 3),
            })
    for folder in folders:
        for key in ("x", "y", "z", "radius"):
            folder[key] = round(folder[key], 3)
    return {"folders": folders, "files": files}
