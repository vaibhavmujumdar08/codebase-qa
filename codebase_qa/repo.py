"""Download a public GitHub repository and list the files worth indexing."""

import json
import os
import re
import shutil
import subprocess
import urllib.error
import urllib.request
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent / ".data"

CODE_SUFFIXES = {".py", ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx"}
TEXT_SUFFIXES = {".md", ".rst"}
SKIP_DIRS = {".git", "node_modules", "dist", "build", "vendor", ".venv", "__pycache__"}
MAX_FILE_BYTES = 400_000  # larger files are almost always generated or minified

_GITHUB_URL = re.compile(r"https://github\.com/([\w.-]+)/([\w.-]+?)(?:\.git)?/?")
_LOOSE_URL = re.compile(
    r"(?:https?://)?(?:www\.)?github\.com/([\w.-]+)/([\w.-]+?)(?:\.git)?(?:[/?#].*)?"
)


def normalize_url(text: str) -> str:
    """Accept a GitHub link as people paste it (no scheme, www, a /tree/main
    tail) and return https://github.com/owner/name."""
    match = _LOOSE_URL.fullmatch(text.strip())
    if not match:
        raise ValueError("Paste a link like https://github.com/owner/name")
    return f"https://github.com/{match[1]}/{match[2]}"


def repo_id(url: str) -> str:
    """Turn a GitHub URL into a safe folder and namespace name."""
    match = _GITHUB_URL.fullmatch(url.strip())
    if not match or set(match[1]) <= {"."} or set(match[2]) <= {"."}:
        raise ValueError("Expected a URL like https://github.com/owner/name")
    return f"{match[1]}__{match[2]}".lower()


def github_info(url: str) -> dict | None:
    """Ask GitHub about a repo before downloading it.

    Raises ValueError if it does not exist or is private. Returns None if
    GitHub could not be asked (for example its hourly limit for anonymous
    requests), in which case the size is checked after downloading instead.
    """
    owner, name = repo_id(url).split("__", 1)
    request = urllib.request.Request(
        f"https://api.github.com/repos/{owner}/{name}",
        headers={"Accept": "application/vnd.github+json", "User-Agent": "codebase-qa"},
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            data = json.load(response)
    except urllib.error.HTTPError as error:
        if error.code == 404:
            raise ValueError("That repository does not exist or is private.") from None
        return None
    except (urllib.error.URLError, TimeoutError):
        return None
    if data.get("private"):
        raise ValueError("That repository is private.")
    return {"full_name": data["full_name"], "size_kb": data.get("size", 0)}


def clone(url: str) -> Path:
    """Fetch the latest version of the repo, replacing any earlier copy."""
    target = DATA_DIR / repo_id(url) / "repo"
    if target.exists():
        shutil.rmtree(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    # Never prompt for a password: a private or missing repo must fail, not hang.
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_LFS_SKIP_SMUDGE": "1"}
    subprocess.run(
        ["git", "clone", "--quiet", "--depth", "1", "--single-branch", "--no-tags",
         "--", url.strip(), str(target)],
        check=True,
        timeout=180,
        env=env,
        capture_output=True,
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
