from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from dataclasses import fields, is_dataclass
from enum import Enum
from pathlib import Path
from typing import Iterable, Iterator

from app import ADMIN
from bar import EASY_BAR, GLOSSARY
from model import App, Dialog, Element, Kind, Mark, Page, Region, Saves, Status


ROOT = Path(__file__).resolve().parents[2]
CHECKLIST = ROOT / "docs" / "ADMIN-CHECKLIST.md"
COLUMNS = ("rev", "fix", "easy", "ver")
FEATURE_ID = re.compile(r"^[A-Z]{1,2}-\d{2}$")


def node_id(node: Page | Region | Dialog | Element) -> str:
    return node.id


def node_label(node: Page | Region | Dialog | Element) -> str:
    if isinstance(node, (Page, Region)):
        return node.title
    if isinstance(node, Dialog):
        return node.title
    return node.label


def node_kind(node: Page | Region | Dialog | Element) -> str:
    if isinstance(node, Page):
        return "page"
    if isinstance(node, Region):
        return "region"
    if isinstance(node, Dialog):
        return node.kind
    return node.kind.value


def _walk_child(
    node: Region | Dialog | Element,
    path: str,
) -> Iterator[tuple[Region | Dialog | Element, str]]:
    if isinstance(node, Region):
        current = f"{path} > Region: {node.title}"
        yield node, current
        for child in node.children:
            yield from _walk_child(child, current)
    elif isinstance(node, Dialog):
        current = f"{path} > {node.kind.title()}: {node.title}"
        yield node, current
        for child in node.children:
            yield child, f"{current} > Element: {child.label}"
    else:
        yield node, f"{path} > Element: {node.label}"


def iter_nodes(app: App = ADMIN) -> Iterator[tuple[Page | Region | Dialog | Element, str]]:
    for page in app.pages:
        page_path = f"App > Page: {page.title}"
        yield page, page_path
        for child in page.children:
            yield from _walk_child(child, page_path)


def iter_elements(app: App = ADMIN) -> Iterator[tuple[Element, str]]:
    for node, path in iter_nodes(app):
        if isinstance(node, Element):
            yield node, path


def iter_dialogs(app: App = ADMIN) -> Iterator[tuple[Dialog, str]]:
    for node, path in iter_nodes(app):
        if isinstance(node, Dialog):
            yield node, path


def page_for_id(node: Page | Region | Dialog | Element, path: str, app: App = ADMIN) -> Page | None:
    del node
    title = path.split(" > ")[1].removeprefix("Page: ") if " > " in path else ""
    return next((page for page in app.pages if page.title == title), None)


def _status_marks(status: Status) -> tuple[str, str, str, str]:
    return tuple(getattr(status, column).value for column in COLUMNS)  # type: ignore[return-value]


def _all_status_nodes(page: Page) -> list[Page | Region | Dialog | Element]:
    return [node for node, _ in iter_nodes(App(ADMIN.title, [page]))]


def _page_elements(page: Page) -> list[Element]:
    return [node for node, _ in iter_elements(App(ADMIN.title, [page]))]


def _page_dialogs(page: Page) -> list[Dialog]:
    return [node for node, _ in iter_dialogs(App(ADMIN.title, [page]))]


def progress_text(app: App = ADMIN) -> str:
    headers = ("Page", "Route", "Elements", "Dialogs", "Rev", "Fix", "Easy", "Ver")
    rows: list[tuple[str, ...]] = [headers]
    total_elements = 0
    total_dialogs = 0
    total_status_nodes = 0
    total_done = dict.fromkeys(COLUMNS, 0)
    for page in app.pages:
        elements = _page_elements(page)
        dialogs = _page_dialogs(page)
        status_nodes = _all_status_nodes(page)
        total_elements += len(elements)
        total_dialogs += len(dialogs)
        total_status_nodes += len(status_nodes)
        done = {
            column: sum(getattr(node.status, column) is Mark.DONE for node in status_nodes)
            for column in COLUMNS
        }
        for column in COLUMNS:
            total_done[column] += done[column]
        rows.append((
            page.title,
            page.route,
            str(len(elements)),
            str(len(dialogs)),
            *(f"{done[column]}/{len(status_nodes)}" for column in COLUMNS),
        ))
    rows.append((
        "Total",
        "—",
        str(total_elements),
        str(total_dialogs),
        *(f"{total_done[column]}/{total_status_nodes}" for column in COLUMNS),
    ))
    widths = [max(len(row[index]) for row in rows) for index in range(len(headers))]
    return "\n".join(
        " | ".join(value.ljust(widths[index]) for index, value in enumerate(row)).rstrip()
        for row in rows
    )


def _tree_node(node: Region | Dialog | Element, depth: int) -> list[str]:
    marks = " ".join(_status_marks(node.status))
    line = f"{'  ' * depth}{node_id(node)}  {node_kind(node)}  {node_label(node)}  [{marks}]"
    lines = [line]
    if isinstance(node, Region):
        for child in node.children:
            lines.extend(_tree_node(child, depth + 1))
    elif isinstance(node, Dialog):
        for child in node.children:
            lines.append(
                f"{'  ' * (depth + 1)}{child.id}  {child.kind.value}  {child.label}  [{ ' '.join(_status_marks(child.status)) }]"
            )
    return lines


def tree_text(page_id: str | None = None, app: App = ADMIN) -> str:
    pages = [page for page in app.pages if page_id is None or page.id == page_id]
    if page_id is not None and not pages:
        return f"No page with ID {page_id}."
    lines: list[str] = []
    for page in pages:
        marks = " ".join(_status_marks(page.status))
        lines.append(f"{page.id}  page  {page.title}  [{marks}]")
        for child in page.children:
            lines.extend(_tree_node(child, 1))
    return "\n".join(lines)


def _to_plain(value: object) -> object:
    if isinstance(value, Enum):
        return value.value
    if is_dataclass(value):
        return {item.name: _to_plain(getattr(value, item.name)) for item in fields(value)}
    if isinstance(value, list):
        return [_to_plain(item) for item in value]
    return value


def show_text(identifier: str, app: App = ADMIN) -> str:
    for node, path in iter_nodes(app):
        if node_id(node) == identifier:
            payload = {"path": path, "node": _to_plain(node)}
            return json.dumps(payload, ensure_ascii=False, indent=2)
    return f"No node with ID {identifier}."


def todo_text(page_id: str | None = None, column: str | None = None, app: App = ADMIN) -> str:
    if column is not None and column not in COLUMNS:
        raise ValueError(f"Unknown column {column!r}; choose rev, fix, easy, or ver.")
    result: list[str] = []
    for node, path in iter_nodes(app):
        page = page_for_id(node, path, app)
        if page_id is not None and (page is None or page.id != page_id):
            continue
        marks = _status_marks(node.status)
        selected = [getattr(node.status, column)] if column else [getattr(node.status, col) for col in COLUMNS]
        if any(mark not in (Mark.DONE, Mark.NA) for mark in selected):
            result.append(f"{node_id(node)}  {node_kind(node)}  {node_label(node)}  [{ ' '.join(marks) }]  {path}")
    return "\n".join(result) if result else "No items to do."


def _search_text(node: Page | Region | Dialog | Element) -> str:
    parts = [node_id(node), node_label(node)]
    if isinstance(node, Page):
        parts.extend([node.route, node.file, node.purpose, *node.notes])
    elif isinstance(node, (Region, Dialog)):
        parts.extend([node.does, node.source, *node.notes])
    else:
        parts.extend([node.does, node.source, *node.notes, *node.options])
    return " ".join(parts)


def _find_result(node: Page | Region | Dialog | Element, path: str) -> str:
    result = f"{node_id(node)}  {node_kind(node)}  {node_label(node)}  {path}"
    if isinstance(node, Page):
        result += f"\n    Source: {node.file}"
        if node.notes:
            result += f"\n    Notes: {'; '.join(node.notes)}"
    elif isinstance(node, Element):
        if node.source:
            result += f"\n    Source: {node.source}"
        if node.options:
            result += f"\n    Options: {'; '.join(node.options)}"
        if node.notes:
            result += f"\n    Notes: {'; '.join(node.notes)}"
    elif isinstance(node, (Region, Dialog)):
        if node.source:
            result += f"\n    Source: {node.source}"
        if node.notes:
            result += f"\n    Notes: {'; '.join(node.notes)}"
    return result


def find_text(query: str, app: App = ADMIN) -> str:
    needle = query.casefold()
    matches = [
        _find_result(node, path)
        for node, path in iter_nodes(app)
        if needle in _search_text(node).casefold()
    ]
    return "\n".join(matches) if matches else f"No matches for {query!r}."


def saves_text(app: App = ADMIN) -> str:
    lines: list[str] = []
    for save_value in Saves:
        values = [(element, path) for element, path in iter_elements(app) if element.saves is save_value]
        lines.append(f"{save_value.value} ({len(values)})")
        lines.extend(f"  {element.id}  {element.label}  {path}" for element, path in values)
    return "\n".join(lines)


def _feature_elements(app: App = ADMIN) -> dict[str, Element]:
    return {element.id: element for element, _ in iter_elements(app) if element.kind is Kind.FEATURE}


def _markdown_cells(line: str) -> list[str]:
    return [cell.strip() for cell in line.strip().strip("|").split("|")]


def _legacy_feature_rows(path: Path) -> dict[str, dict[str, object]]:
    if not path.exists():
        return {}
    rows: dict[str, dict[str, object]] = {}
    header: list[str] | None = None
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.lstrip().startswith("|"):
            continue
        cells = _markdown_cells(line)
        lowered = [cell.casefold() for cell in cells]
        if cells and cells[0].casefold() == "id" and all(column in lowered for column in COLUMNS):
            header = lowered
            continue
        if header is None or not cells:
            continue
        identifier = cells[0]
        if not FEATURE_ID.fullmatch(identifier):
            continue
        indexes = {name: header.index(name) for name in COLUMNS}
        note_index = next((i for i, value in enumerate(header) if value in ("notes", "notes / known issues")), None)
        if max(indexes.values()) >= len(cells):
            continue
        notes = cells[note_index] if note_index is not None and note_index < len(cells) else ""
        note_lines: list[str] = []
        for note_line in notes.split("<br>"):
            if note_line.startswith(("Options: ", "Source: ")):
                break
            note_lines.append(note_line)
        rows[identifier] = {
            "marks": tuple(cells[indexes[column]] for column in COLUMNS),
            "notes": "<br>".join(note_lines),
        }
    return rows


def _source_path(source: str) -> str:
    return source.split("#", 1)[0].strip()


def check_errors(app: App = ADMIN, checklist_path: Path = CHECKLIST) -> list[str]:
    errors: list[str] = []
    all_nodes = list(iter_nodes(app))
    identifiers: dict[str, str] = {}
    elements = [node for node, _ in all_nodes if isinstance(node, Element)]

    for node, path in all_nodes:
        identifier = node_id(node)
        if identifier in identifiers:
            errors.append(f"duplicate ID {identifier}: {identifiers[identifier]} and {path}")
        else:
            identifiers[identifier] = path
        page = page_for_id(node, path, app)
        if isinstance(node, Page):
            if node.id != node.id.strip() or not node.id:
                errors.append(f"invalid page ID {node.id!r}")
        elif page is not None and not identifier.startswith(f"{page.id}-"):
            errors.append(f"ID prefix mismatch {identifier}: expected {page.id}-... ({path})")

        if page is not None:
            if isinstance(node, Region) and not re.fullmatch(re.escape(page.id) + r"-R\d+", identifier):
                errors.append(f"invalid region ID {identifier}: expected {page.id}-R<n> ({path})")
            elif isinstance(node, Dialog) and not re.fullmatch(re.escape(page.id) + r"-D\d+", identifier):
                errors.append(f"invalid dialog ID {identifier}: expected {page.id}-D<n> ({path})")
            elif isinstance(node, Element):
                valid_element_id = (
                    FEATURE_ID.fullmatch(identifier) is not None
                    if node.kind is Kind.FEATURE and FEATURE_ID.fullmatch(identifier)
                    else re.fullmatch(re.escape(page.id) + r"-\d{3}", identifier) is not None
                )
                if not valid_element_id:
                    expected = f"{page.id}-<3 digits> or legacy <prefix>-<2 digits>"
                    errors.append(f"invalid element ID {identifier}: expected {expected} ({path})")

        is_legacy_feature = (
            isinstance(node, Element)
            and node.kind is Kind.FEATURE
            and FEATURE_ID.fullmatch(node.id) is not None
        )
        if not is_legacy_feature:
            if _status_marks(node.status) != _status_marks(Status()):
                errors.append(f"new node has non-default review marks {identifier}: {_status_marks(node.status)}")

        if isinstance(node, Page):
            if not node.title.strip() or not node.purpose.strip():
                errors.append(f"empty page title/purpose {node.id}")
            source = node.file
            if source and not (ROOT / _source_path(source)).is_file():
                errors.append(f"missing source {node.id} -> {_source_path(source)}")
        elif isinstance(node, Region):
            if not node.title.strip() or not node.does.strip():
                errors.append(f"empty label/does {node.id}")
            source = node.source
            if source and not (ROOT / _source_path(source)).is_file():
                errors.append(f"missing source {node.id} -> {_source_path(source)}")
        elif isinstance(node, Dialog):
            if not node.title.strip() or not node.does.strip():
                errors.append(f"empty label/does {node.id}")
            source = node.source
            if source and not (ROOT / _source_path(source)).is_file():
                errors.append(f"missing source {node.id} -> {_source_path(source)}")
        else:
            if not node.label.strip() or not node.does.strip():
                errors.append(f"empty label/does {node.id}")
            source = node.source
            if source and not (ROOT / _source_path(source)).is_file():
                errors.append(f"missing source {node.id} -> {_source_path(source)}")
            if node.kind in (Kind.SELECT, Kind.RADIO, Kind.TAB) and not node.options:
                errors.append(f"missing options {node.id} ({node.kind.value})")
            if node.saves is Saves.SAVES_TO_SITE:
                evidence = " ".join(node.evidence).casefold()
                if not (
                    "app/api/admin/" in evidence
                    or "/actions/" in evidence
                    or "server action:" in evidence
                ):
                    errors.append(f"unproven Saves to site {node.id}: add the admin API route or server action to evidence")
                for proof in node.evidence:
                    candidate = _source_path(proof)
                    if candidate.endswith((".ts", ".tsx", ".js", ".mjs")) and not (ROOT / candidate).is_file():
                        errors.append(f"missing save evidence {node.id} -> {candidate}")

    element_ids = {element.id for element in elements}
    for dialog, path in iter_dialogs(app):
        if dialog.opened_by not in element_ids:
            errors.append(f"missing dialog trigger {dialog.id}: {dialog.opened_by} ({path})")

    features = _feature_elements(app)
    expected_feature_ids = {
        f"{prefix}-{number:02d}"
        for prefix, count in {
            "G": 19,
            "D": 9,
            "P": 6,
            "E": 14,
            "F": 7,
            "R": 5,
            "M": 8,
            "O": 5,
            "MS": 3,
            "S": 11,
            "X": 12,
        }.items()
        for number in range(1, count + 1)
    }
    package_legacy_ids = {identifier for identifier in features if FEATURE_ID.fullmatch(identifier)}
    markdown_features = _legacy_feature_rows(checklist_path)
    markdown_legacy_ids = set(markdown_features)
    for identifier in sorted(expected_feature_ids - package_legacy_ids):
        errors.append(f"missing orchestrator feature ID {identifier}")
    for identifier in sorted(package_legacy_ids - expected_feature_ids):
        errors.append(f"unexpected legacy feature ID {identifier}")
    for identifier in sorted(expected_feature_ids - markdown_legacy_ids):
        errors.append(f"missing orchestrator checklist row {identifier}")
    for identifier in sorted(markdown_legacy_ids - expected_feature_ids):
        errors.append(f"unexpected orchestrator checklist row {identifier}")
    if not markdown_features:
        errors.append("no orchestrator feature rows found in docs/ADMIN-CHECKLIST.md")
    for identifier in sorted(expected_feature_ids & markdown_legacy_ids):
        feature = features.get(identifier)
        if feature is None:
            continue
        expected = markdown_features[identifier]
        actual_marks = _status_marks(feature.status)
        if actual_marks != expected["marks"]:
            errors.append(f"feature marks differ for {identifier}: markdown {expected['marks']}, package {actual_marks}")
        actual_notes = "<br>".join(feature.notes)
        if actual_notes != expected["notes"]:
            errors.append(f"feature notes differ for {identifier}: markdown {expected['notes']!r}, package {actual_notes!r}")

    sourced = {_source_path(node.file) for node in app.pages if node.file}
    for node, _ in all_nodes:
        if not isinstance(node, Page):
            source = _source_path(node.source)
            if source:
                sourced.add(source)
    element_sourced = {
        _source_path(element.source)
        for element, _ in iter_elements(app)
        if element.source
    }
    required = {
        path.relative_to(ROOT).as_posix()
        for path in (ROOT / "app" / "(admin)").rglob("page.tsx")
    }
    required.update(
        path.relative_to(ROOT).as_posix()
        for path in (ROOT / "src" / "components" / "admin").rglob("*.tsx")
    )
    for source in sorted(required - sourced):
        errors.append(f"unmapped file {source}")
    for source in sorted(required - element_sourced):
        errors.append(f"no element source for {source}")

    return errors


def check_text(app: App = ADMIN) -> tuple[int, str]:
    errors = check_errors(app)
    node_count = sum(1 for _ in iter_nodes(app))
    element_count = sum(1 for _ in iter_elements(app))
    dialog_count = sum(1 for _ in iter_dialogs(app))
    feature_count = sum(FEATURE_ID.fullmatch(identifier) is not None for identifier in _feature_elements(app))
    if errors:
        return 1, "\n".join([*errors, f"check failed: {len(errors)} problem(s)"])
    return 0, (
        f"check passed: 0 missing sources; {node_count} nodes, {element_count} elements, "
        f"{dialog_count} dialogs, {feature_count} legacy feature rows"
    )


def _md_cell(value: str) -> str:
    return value.replace("|", "\\|").replace("\n", "<br>").strip()


ADMIN_PREFIXES = (
    "app/(admin)/",
    "src/components/admin/",
    "app/api/admin/",
    "src/server/admin/",
    "app/(site)/(public)/access/",
    "src/components/public/access-entry.tsx",
    "src/components/public/access-form.tsx",
    "src/components/public/admin-login-dialog.tsx",
    "styles/admin-",
    "styles/reference-admin.css",
)
_KB_PREFIX = "docs/admin_kb/"
_FAKE_CHANGED_ENV = "ADMIN_KB_FAKE_CHANGED"
_ENTITY_REPLACEMENTS = (("&amp;", "&"), ("&apos;", "'"), ("&quot;", '"'))
_NORMALIZE_WS = re.compile(r"\s+")


def _working_tree_changed() -> list[str]:
    # Test hook: only test processes may replace Git output.
    fake = os.environ.get(_FAKE_CHANGED_ENV)
    if fake is not None and os.environ.get("NODE_ENV") == "test":
        return sorted({part.strip() for part in re.split(r"[,\n;]+", fake) if part.strip()})
    seen: set[str] = set()
    commands = (
        ["git", "diff", "--name-only", "HEAD"],
        ["git", "ls-files", "--others", "--exclude-standard"],
    )
    for argv in commands:
        try:
            proc = subprocess.run(argv, cwd=ROOT, capture_output=True, text=True, timeout=30)
        except (OSError, subprocess.SubprocessError):
            command = " ".join(argv)
            raise RuntimeError(
                f"Git change discovery failed while running {command}; "
                "check that Git is available and this is a repository"
            ) from None
        if proc.returncode != 0:
            command = " ".join(argv)
            raise RuntimeError(
                f"Git change discovery failed while running {command}; "
                "check the repository state and Git availability"
            )
        for line in proc.stdout.splitlines():
            name = line.strip()
            if name:
                seen.add(name)
    return sorted(seen)


def _is_admin_path(path: str) -> bool:
    return any(path.startswith(prefix) for prefix in ADMIN_PREFIXES)


def _is_kb_update(path: str) -> bool:
    if not path.startswith(_KB_PREFIX):
        return False
    rest = path[len(_KB_PREFIX):]
    return not (rest.startswith("__pycache__/") or rest.endswith(".pyc"))


def _referenced_sources(app: App = ADMIN) -> set[str]:
    refs = {_source_path(page.file) for page in app.pages if page.file}
    for node, _ in iter_nodes(app):
        if isinstance(node, Page):
            continue
        source = _source_path(node.source)
        if source:
            refs.add(source)
    return refs


def _normalize_text(value: str) -> str:
    for entity, char in _ENTITY_REPLACEMENTS:
        value = value.replace(entity, char)
    return _NORMALIZE_WS.sub(" ", value).strip().casefold()


def drift_results(app: App = ADMIN) -> tuple[list[str], list[str]]:
    failures: list[str] = []
    warnings: list[str] = []
    try:
        changed = _working_tree_changed()
    except RuntimeError as error:
        failures.append(
            f"{error} (restore Git change discovery, then rerun python3 docs/admin_kb drift)"
        )
        changed = []
    admin_changed = sorted(
        {path for path in changed if _is_admin_path(path) and (ROOT / path).is_file()}
    )
    kb_changed = sorted({path for path in changed if _is_kb_update(path)})
    refs = _referenced_sources(app)
    if admin_changed and not kb_changed:
        joined = ", ".join(admin_changed)
        failures.append(
            f"KB not updated for: {joined} "
            "(update the docs/admin_kb entries covering these sources, "
            "then run python3 docs/admin_kb markdown --write)"
        )
    for path in admin_changed:
        if path not in refs:
            failures.append(
                f"no KB node points to {path} "
                f"(add or update a docs/admin_kb node with source {path})"
            )
    for error in check_errors(app):
        if error.startswith("missing source "):
            failures.append(f"{error} (fix the source path or remove the node)")
    cache: dict[str, str] = {}
    for element, _ in iter_elements(app):
        label = element.label
        if not element.source or label.startswith("(") or len(label) <= 2:
            continue
        if element.kind in (Kind.LIST_ITEM, Kind.TABLE_COLUMN) and "(dynamic)" in " ".join(element.notes):
            continue
        relative = _source_path(element.source)
        text = cache.get(relative)
        if text is None:
            try:
                text = _normalize_text((ROOT / relative).read_text(encoding="utf-8"))
            except (OSError, UnicodeError):
                warnings.append(
                    f"WARN source unreadable {element.id} {relative} "
                    "(make the source readable and rerun drift)"
                )
                continue
            cache[relative] = text
        if _normalize_text(label) not in text:
            warnings.append(
                f'WARN label not found in source {element.id} "{label}" {relative} '
                "(update the label or the source)"
            )
    candidates = set()
    for base in (ROOT / "app" / "(admin)", ROOT / "src" / "components" / "admin"):
        if base.is_dir():
            candidates.update(path.relative_to(ROOT).as_posix() for path in base.rglob("*.tsx"))
    for path in sorted(candidates - refs):
        failures.append(
            f"unmapped file {path} (reference it from a docs/admin_kb node source)"
        )
    return failures, warnings


def drift_text(app: App = ADMIN, strict: bool = False) -> tuple[int, str]:
    failures, warnings = drift_results(app)
    problems = [*failures, *(warnings if strict else [])]
    if not problems and not warnings:
        return 0, "drift passed: the knowledge base matches the admin sources"
    if not problems:
        lines = [*failures, *warnings]
        return 0, "\n".join([*lines, f"drift passed with {len(warnings)} warning(s)"])
    return 1, "\n".join([*failures, *warnings, f"drift failed: {len(problems)} problem(s)"])


def _status_values(status: Status) -> tuple[str, str, str, str]:
    return _status_marks(status)


TABLE_HEADER = "| ID | Element | Type | Label / text shown | What it does | Saves? | Rev | Fix | Easy | Ver | Notes |"
TABLE_DIVIDER = "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"


def _notes_cell(notes: list[str], source: str, options: list[str] | None = None) -> str:
    parts = list(notes)
    if options:
        parts.append("Options: " + "; ".join(options))
    if source:
        parts.append("Source: " + source)
    return "<br>".join(parts)


def _element_row(element: Element) -> str:
    options = element.options or None
    notes = _notes_cell(element.notes, element.source, options)
    rev, fix, easy, ver = _status_values(element.status)
    values = (
        element.id,
        element.label,
        element.kind.value,
        element.label,
        element.does,
        element.saves.value,
        rev,
        fix,
        easy,
        ver,
        notes,
    )
    return "| " + " | ".join(_md_cell(value) for value in values) + " |"


def _dialog_row(dialog: Dialog) -> str:
    rev, fix, easy, ver = _status_values(dialog.status)
    values = (
        dialog.id,
        dialog.title,
        dialog.kind,
        dialog.title,
        dialog.does,
        Saves.NONE.value,
        rev,
        fix,
        easy,
        ver,
        _notes_cell([f"Opened by {dialog.opened_by}."], dialog.source),
    )
    return "| " + " | ".join(_md_cell(value) for value in values) + " |"


def _render_table(children: Iterable[Element | Dialog]) -> list[str]:
    rows = [TABLE_HEADER, TABLE_DIVIDER]
    for child in children:
        rows.append(_element_row(child) if isinstance(child, Element) else _dialog_row(child))
    if len(rows) == 2:
        rows.append("| — | — | — | — | — | — | — | — | — | — | — |")
    return rows


def _render_dialog(dialog: Dialog) -> list[str]:
    rev, fix, easy, ver = _status_values(dialog.status)
    lines = [
        f"#### Dialog: {dialog.title}",
        "",
        f"{dialog.does} (opened by `{dialog.opened_by}`).",
        f"Source: {dialog.source}".rstrip(),
        f"Status: [ {rev} {fix} {easy} {ver} ]",
    ]
    if dialog.notes:
        lines.append("Notes: " + "<br>".join(dialog.notes))
    lines.append("")
    lines.extend(_render_table(dialog.children))
    lines.append("")
    return lines


def _render_region(region: Region) -> list[str]:
    rev, fix, easy, ver = _status_values(region.status)
    lines = [
        f"### Region: {region.title}",
        "",
        region.does,
        f"Source: {region.source}".rstrip(),
        f"Status: [ {rev} {fix} {easy} {ver} ]",
    ]
    if region.notes:
        lines.append("Notes: " + "<br>".join(region.notes))
    lines.append("")
    direct = [child for child in region.children if isinstance(child, (Element, Dialog))]
    lines.extend(_render_table(direct))
    lines.append("")
    for child in region.children:
        if isinstance(child, Dialog):
            lines.extend(_render_dialog(child))
        elif isinstance(child, Region):
            lines.extend(_render_region(child))
    return lines


def markdown_text(app: App = ADMIN) -> str:
    lines = [
        "# Admin checklist",
        "",
        "GENERATED from docs/admin_kb — edit the Python, then run python3 docs/admin_kb markdown --write",
        "",
        "For shift procedures see the [operator handoff](stakeholder-handoff.md) and [desk guide](desk-guide.md). Use the [handover checklist](handover-acceptance.md) for separate acceptance testing.",
        "",
        "## How to read it",
        "",
        "Each row has four status columns:",
        "",
        "| Column | Meaning |",
        "| --- | --- |",
        "| **Rev** | Reviewed: someone looked at it (screenshots at phone and desktop size, light and dark) and wrote down its problems. |",
        "| **Fix** | Fixed or upgraded: the problems in the row were addressed in code. |",
        "| **Easy** | Passes the \"easy for everyone\" bar below. |",
        "| **Ver** | Verified: checked again after the fix, with screenshots and tests. The commit is noted in Notes. |",
        "",
        "Marks: ✅ done · ⚠️ partly · ☐ not yet · — not applicable.",
        "",
        "Marks record earlier reviews. They do not certify the current build. Saves to site describes a connected, authorized action. Test mode and practice data cannot confirm a live save.",
        "",
        "If a reply is lost, keep the original tab open. Check the same item, term and history before any retry. If only the refresh failed after a confirmed save, refresh without repeating the action. Pause and ask the responsible administrator if the result stays unclear.",
        "",
        '## The "easy for everyone" bar',
        "",
        "The admin will be used by student council officers who are not technical, change every year and use it on their phones. Every page must pass all of these before its **Easy** box is ticked.",
        "",
    ]
    lines.extend(f"{index}. **{short}** {full}" for index, (short, full) in enumerate(EASY_BAR, 1))
    lines.extend(["", "## Glossary (use these words everywhere)", "", "| Use | Instead of |", "| --- | --- |"])
    lines.extend(f"| {use} | {instead} |" for use, instead in GLOSSARY)
    lines.extend(["", "## Progress", "", "```text", progress_text(app), "```", ""])
    lines.extend([
        "Progress fractions count DONE marks over every page, region, dialog, and element; the Elements and Dialogs columns count only those node types.",
        "",
        "## Terminal commands",
        "",
        "Run `python3 docs/admin_kb` for the progress table. Use `tree [PAGE_ID]` for the outline, `show ID` for every field and its path, `todo` for unfinished status checks, `find TEXT` for text search, `saves` for persistence groups, `check` for structural validation, `drift [--strict]` for changed-source and label checks, `check --drift [--strict]` for both checks, and `markdown --write` to regenerate this file. Its changed-file checks cover staged and unstaged edits relative to `HEAD` plus nonignored untracked files; run them before committing, because `drift` does not compare a committed branch with `main`.",
        "",
    ])
    for index, page in enumerate(app.pages, 1):
        elements = _page_elements(page)
        dialogs = _page_dialogs(page)
        rev, fix, easy, ver = _status_values(page.status)
        lines.extend([
            f"## {index}. {page.id} {page.title} (`{page.route}`)",
            "",
            f"Purpose: {page.purpose}",
            "",
            f"Source: {page.file}",
            "",
            f"Status: [ {rev} {fix} {easy} {ver} ]",
            "",
        ])
        if page.notes:
            lines.extend(["Notes: " + "<br>".join(page.notes), ""])
        lines.extend([
            f"Elements listed: {len(elements)} ({len(dialogs)} dialogs)",
            "",
        ])
        for child in page.children:
            if isinstance(child, Region):
                lines.extend(_render_region(child))
            elif isinstance(child, Dialog):
                lines.extend(["### Page items", ""])
                lines.extend(_render_table([child]))
                lines.append("")
                lines.extend(_render_dialog(child))
            else:
                lines.extend(["### Page items", ""])
                lines.extend(_render_table([child]))
                lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def _parse_flags(args: list[str], allowed: set[str]) -> tuple[dict[str, str | bool], list[str]]:
    flags: dict[str, str | bool] = {}
    positional: list[str] = []
    index = 0
    while index < len(args):
        argument = args[index]
        if argument.startswith("--"):
            name = argument[2:]
            if name not in allowed:
                raise ValueError(f"unknown option --{name}")
            if name in flags:
                raise ValueError(f"--{name} may only be provided once")
            if index + 1 < len(args) and not args[index + 1].startswith("--"):
                flags[name] = args[index + 1]
                index += 2
            else:
                flags[name] = True
                index += 1
        else:
            positional.append(argument)
            index += 1
    return flags, positional


def run(argv: list[str] | None = None) -> int:
    arguments = list(sys.argv[1:] if argv is None else argv)
    if not arguments:
        print(progress_text())
        return 0
    command, *args = arguments
    try:
        if command == "tree":
            flags, positional = _parse_flags(args, set())
            del flags
            if len(positional) > 1:
                raise ValueError("usage: python3 docs/admin_kb tree [PAGE_ID]")
            print(tree_text(positional[0] if positional else None))
            return 0
        if command == "show":
            if len(args) != 1:
                raise ValueError("usage: python3 docs/admin_kb show ID")
            print(show_text(args[0]))
            return 0
        if command == "todo":
            flags, positional = _parse_flags(args, {"page", "col"})
            if positional:
                raise ValueError("usage: python3 docs/admin_kb todo [--page PAGE_ID] [--col rev|fix|easy|ver]")
            page_id = flags.get("page")
            column = flags.get("col")
            if page_id is True or column is True:
                raise ValueError("--page and --col each need a value")
            print(todo_text(str(page_id) if page_id else None, str(column) if column else None))
            return 0
        if command == "find":
            if not args:
                raise ValueError("usage: python3 docs/admin_kb find TEXT")
            print(find_text(" ".join(args)))
            return 0
        if command == "saves":
            if args:
                raise ValueError("usage: python3 docs/admin_kb saves")
            print(saves_text())
            return 0
        if command == "check":
            flags, positional = _parse_flags(args, {"drift", "strict"})
            if "drift" in flags and flags["drift"] is not True:
                raise ValueError("--drift does not take a value")
            if "strict" in flags and flags["strict"] is not True:
                raise ValueError("--strict does not take a value")
            if positional or ("strict" in flags and "drift" not in flags):
                raise ValueError("usage: python3 docs/admin_kb check [--drift] [--strict with --drift]")
            code, output = check_text()
            if "drift" in flags:
                drift_code, drift_output = drift_text(strict=flags.get("strict") is True)
                output = f"{output}\n{drift_output}"
                code = code or drift_code
            print(output)
            return code
        if command == "drift":
            flags, positional = _parse_flags(args, {"strict"})
            if "strict" in flags and flags["strict"] is not True:
                raise ValueError("--strict does not take a value")
            if positional:
                raise ValueError("usage: python3 docs/admin_kb drift [--strict]")
            code, output = drift_text(strict=flags.get("strict") is True)
            print(output)
            return code
        if command == "markdown":
            flags, positional = _parse_flags(args, {"write"})
            if positional:
                raise ValueError("usage: python3 docs/admin_kb markdown [--write]")
            if "write" in flags and flags["write"] is not True:
                raise ValueError("--write does not take a value")
            output = markdown_text()
            if flags.get("write") is True:
                CHECKLIST.write_text(output, encoding="utf-8")
                print(f"wrote {CHECKLIST.relative_to(ROOT).as_posix()}")
            else:
                sys.stdout.write(output)
            return 0
    except ValueError as error:
        print(str(error), file=sys.stderr)
        return 2
    print("usage: python3 docs/admin_kb [tree|show|todo|find|saves|check|markdown|drift]", file=sys.stderr)
    return 2


if __name__ == "__main__":
    raise SystemExit(run())
