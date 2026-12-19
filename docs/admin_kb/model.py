from __future__ import annotations
from dataclasses import dataclass, field
from enum import Enum


class Mark(Enum):
    TODO = "☐"
    PARTIAL = "⚠️"
    DONE = "✅"
    NA = "—"


class Saves(Enum):
    SAVES_TO_SITE = "Saves to site"
    ON_SCREEN_ONLY = "On screen only"
    DOWNLOAD = "Download"
    NAVIGATES = "Navigates"
    NONE = "—"


class Kind(Enum):
    FEATURE = "feature"; SECTION = "section"; HEADING = "heading"; TEXT = "text"
    BUTTON = "button"; LINK = "link"; ICON_BUTTON = "icon button"
    INPUT_TEXT = "input(text)"; INPUT_EMAIL = "input(email)"; INPUT_PASSWORD = "input(password)"
    INPUT_NUMBER = "input(number)"; INPUT_DATE = "input(date)"; INPUT_FILE = "input(file)"
    INPUT_RANGE = "input(range)"; INPUT_SEARCH = "input(search)"; TEXTAREA = "textarea"
    SELECT = "select"; CHECKBOX = "checkbox"; SWITCH = "switch"; RADIO = "radio group"
    TAB = "tab"; TABLE = "table"; TABLE_COLUMN = "table column"; ROW_ACTION = "row action"
    TILE = "tile"; LIST = "list"; LIST_ITEM = "list item template"; CHIP = "chip/badge"
    IMAGE = "image"; EMPTY_STATE = "empty state"; ERROR_MESSAGE = "error message"
    LOADING_STATE = "loading state"; TOAST = "toast"; MENU = "menu"; MENU_ITEM = "menu item"
    CALENDAR = "calendar"; CHART = "chart"; NOTICE = "notice"


@dataclass
class Status:
    rev: Mark = Mark.TODO
    fix: Mark = Mark.TODO
    easy: Mark = Mark.TODO
    ver: Mark = Mark.TODO


@dataclass
class Element:
    id: str
    kind: Kind
    label: str
    does: str
    saves: Saves = Saves.NONE
    status: Status = field(default_factory=Status)
    source: str = ""
    options: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    evidence: list[str] = field(default_factory=list)
    commit: str = ""


@dataclass
class Dialog:
    id: str
    title: str
    kind: str  # "dialog" | "drawer" | "sheet" | "menu" | "popover"
    opened_by: str  # element id of the trigger
    does: str
    children: list[Element] = field(default_factory=list)
    status: Status = field(default_factory=Status)
    source: str = ""
    notes: list[str] = field(default_factory=list)


@dataclass
class Region:
    id: str
    title: str
    does: str
    children: list[Element | Dialog | Region] = field(default_factory=list)
    status: Status = field(default_factory=Status)
    source: str = ""
    notes: list[str] = field(default_factory=list)


@dataclass
class Page:
    id: str  # page prefix, e.g. "D"
    title: str
    route: str
    file: str
    purpose: str  # one plain sentence a non-technical officer understands
    children: list[Region | Dialog | Element] = field(default_factory=list)
    status: Status = field(default_factory=Status)
    notes: list[str] = field(default_factory=list)


@dataclass
class App:
    title: str
    pages: list[Page]
