"""Download a public GitHub repository and list the files worth indexing."""

import re
import shutil
import subprocess
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent / ".data"

CODE_SUFFIXES = {".py", ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx"}
TEXT_SUFFIXES = {".md", ".rst"}
SKIP_DIRS = {".git", "node_modules", "dist", "build", "vendor", ".venv", "__pycache__"}
MAX_FILE_BYTES = 400_000  # larger files are almost always generated or minified

_GITHUB_URL = re.compile(r"https://github\.com/([\w.-]+)/([\w.-]+?)(?:\.git)?/?")


def repo_id(url: str) -> str:
    """Turn a GitHub URL into a safe folder and namespace name."""
    match = _GITHUB_URL.fullmatch(url.strip())
    if not match or set(match[1]) <= {"."} or set(match[2]) <= {"."}:
        raise ValueError("Expected a URL like https://github.com/owner/name")
    return f"{match[1]}__{match[2]}".lower()


def clone(url: str) -> Path:
    """Fetch the latest version of the repo, replacing any earlier copy."""
    target = DATA_DIR / repo_id(url) / "repo"
    if target.exists():
        shutil.rmtree(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["git", "clone", "--quiet", "--depth", "1", "--", url.strip(), str(target)],
        check=True,
        timeout=300,
    )
    return target


def source_files(root: Path) -> list[Path]:
    files = []
    for path in sorted(root.rglob("*")):
        if path.is_symlink() or not path.is_file():
            continue
        if SKIP_DIRS & set(path.relative_to(root).parts[:-1]):
            continue
        if path.suffix not in CODE_SUFFIXES | TEXT_SUFFIXES:
            continue
        if path.stat().st_size <= MAX_FILE_BYTES:
            files.append(path)
    return files


def resolve_inside(root: Path, relative: str) -> Path:
    """Resolve a path the model asked for, refusing anything outside the repo."""
    root = root.resolve()
    path = (root / relative).resolve()
    if not path.is_relative_to(root) or ".git" in path.relative_to(root).parts:
        raise ValueError(f"{relative} is outside the repository")
    if not path.is_file():
        raise ValueError(f"{relative} does not exist")
    return path
