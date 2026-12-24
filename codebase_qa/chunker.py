"""Split source files into chunks that follow the structure of the code.

Fixed-size splitting cuts functions in half, so a search result may show the
signature without the body. Parsing the file first lets each chunk hold one
complete function or class.
"""

from dataclasses import dataclass
from pathlib import Path

import tree_sitter_javascript
import tree_sitter_python
import tree_sitter_typescript
from tree_sitter import Language, Node, Parser

from .repo import source_files

MAX_LINES = 80  # longer pieces are split so embeddings stay focused
OVERLAP = 10

_JS = Language(tree_sitter_javascript.language())
_LANGUAGES = {
    ".py": Language(tree_sitter_python.language()),
    ".js": _JS,
    ".jsx": _JS,
    ".mjs": _JS,
    ".cjs": _JS,
    ".ts": Language(tree_sitter_typescript.language_typescript()),
    ".tsx": Language(tree_sitter_typescript.language_tsx()),
}
_CLASSES = {"class_definition", "class_declaration", "abstract_class_declaration"}
_FUNCTIONS = {
    "function_definition",
    "function_declaration",
    "generator_function_declaration",
    "method_definition",
}
_TYPES = {"interface_declaration", "type_alias_declaration", "enum_declaration"}
_FUNCTION_VALUES = {"arrow_function", "function_expression"}


@dataclass(frozen=True)
class Chunk:
    path: str
    start: int  # 1-based, inclusive
    end: int
    name: str
    code: str

    @property
    def location(self) -> str:
        return f"{self.path}:{self.start}-{self.end}"

    @property
    def text(self) -> str:
        """What gets searched: the location gives the code useful context."""
        return f"{self.path} {self.name}\n{self.code}"


def _name(node: Node) -> str:
    field = node.child_by_field_name("name")
    return field.text.decode("utf-8", "replace") if field else ""


def _definition(node: Node) -> Node | None:
    """Find the definition inside wrappers such as decorators and exports."""
    if node.type in _CLASSES | _FUNCTIONS | _TYPES:
        return node
    if node.type == "decorated_definition":
        return node.child_by_field_name("definition")
    if node.type == "export_statement":
        inner = node.child_by_field_name("declaration")
        return _definition(inner) if inner else None
    if node.type in {"lexical_declaration", "variable_declaration"}:
        for child in node.named_children:
            value = child.child_by_field_name("value")
            if value and value.type in _FUNCTION_VALUES:
                return child
    return None


def _spans(parent: Node, prefix: str = "") -> list[tuple[int, int, str]]:
    """Return (first row, last row, name) for each definition, 0-based."""
    spans = []
    for node in parent.named_children:
        definition = _definition(node)
        if definition is None:
            continue
        name = prefix + _name(definition)
        first, last = node.start_point[0], node.end_point[0]
        body = definition.child_by_field_name("body")
        if definition.type in _CLASSES and body and last - first + 1 > MAX_LINES:
            methods = _spans(body, name + ".")
            # The class header and attributes sit above the first method.
            header_end = methods[0][0] - 1 if methods else last
            if header_end >= first:
                spans.append((first, header_end, name))
            spans.extend(methods)
        else:
            spans.append((first, last, name))
    return spans


def _windows(first: int, last: int):
    while last - first + 1 > MAX_LINES:
        yield first, first + MAX_LINES - 1
        first += MAX_LINES - OVERLAP
    yield first, last


def chunk_source(path: str, source: str) -> list[Chunk]:
    lines = source.split("\n")
    language = _LANGUAGES.get(Path(path).suffix)
    spans = []
    if language:
        tree = Parser(language).parse(source.encode())
        spans = _spans(tree.root_node)

    # Imports, constants and anything else between definitions still matter.
    pieces, cursor = [], 0
    for first, last, name in sorted(spans):
        if first > cursor:
            pieces.append((cursor, first - 1, ""))
        pieces.append((max(first, cursor), last, name))
        cursor = max(cursor, last + 1)
    if cursor < len(lines):
        pieces.append((cursor, len(lines) - 1, ""))

    chunks = []
    for piece_first, piece_last, name in pieces:
        while piece_first <= piece_last and not lines[piece_first].strip():
            piece_first += 1
        while piece_last >= piece_first and not lines[piece_last].strip():
            piece_last -= 1
        if piece_first > piece_last:
            continue
        for first, last in _windows(piece_first, piece_last):
            code = "\n".join(lines[first : last + 1])
            chunks.append(Chunk(path, first + 1, last + 1, name, code))
    return chunks


def chunk_repo(root: Path) -> list[Chunk]:
    chunks = []
    for file in source_files(root):
        source = file.read_text(encoding="utf-8", errors="replace")
        source = source.replace("\r\n", "\n")
        chunks.extend(chunk_source(file.relative_to(root).as_posix(), source))
    return chunks
