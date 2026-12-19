import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  DataTable,
  Dialog,
  EmptyState,
  FormActions,
  IconButton,
  PageHeader,
  Pagination,
  PreviewBanner,
  Section,
  Skeleton,
  StatStrip,
  StatTile,
  StatusChip,
  Table,
  Toast,
  Toolbar,
} from "../src/components/admin/ui";
import { FilterChips } from "../src/components/admin/ui/toolbar";
import { TestModeNotice } from "../src/components/admin/ui/core";
import * as publicKit from "../src/components/admin/ui";
import { KitShowcase } from "../src/components/admin/ui/kit-showcase";

describe("canonical public kit adapters", () => {
  it("keeps budget storage details out of the rendered form copy", () => {
    const html = renderToStaticMarkup(h(KitShowcase));
    expect(html).toContain('id="kit-money"');
    expect(html).not.toContain("Stored as whole cents.");
  });
  it("does not export retired banner or filter-chip APIs", () => {
    expect(Object.hasOwn(publicKit, "TestModeNotice")).toBe(false);
    expect(Object.hasOwn(publicKit, "FilterChips")).toBe(false);
  });
  it("legacy empty-state adapters preserve the canonical variants and medallion", () => {
    const html = renderToStaticMarkup(
      h(publicKit.KitEmptyState, {
        variant: "no-matches",
        title: "No matching records",
        body: "Change your search.",
      }),
    );
    expect(html).toContain('data-variant="no-matches"');
    expect(html).toContain('data-empty-variant="no-matches"');
    expect(html).toContain("admin-kit-empty-state__icon");
    expect(html).toContain("Change your search.");
  });
});

describe("admin kit foundation", () => {
  it("keeps page actions and the legacy actions prop available", () => {
    const html = renderToStaticMarkup(
      h(PageHeader, {
        title: "Projects",
        description: "Manage the public project list.",
        backHref: "/admin",
        primaryAction: h(ButtonLink, { href: "/admin/projects/new", children: "New project" }),
        secondaryActions: h(Button, { variant: "secondary", children: "Export" }),
      }),
    );

    expect(html).toContain('href="/admin"');
    expect(html).toContain('href="/admin/projects/new"');
    expect(html).toContain("New project");
    expect(html).toContain("Export");
    expect(
      renderToStaticMarkup(h(PageHeader, { title: "Legacy", actions: "Old action" })),
    ).toContain("Old action");
  });

  it("renders a section or div card with its optional heading content", () => {
    const section = renderToStaticMarkup(
      h(Card, {
        title: "Budget",
        description: "Current term",
        actions: "Review",
        children: "Card body",
      }),
    );
    const div = renderToStaticMarkup(h(Card, { as: "div", padding: "lg", children: "Div body" }));

    expect(section).toContain('class="admin-kit-card');
    expect(section).toMatch(/<h2[^>]*>Budget<\/h2>/);
    expect(section).toContain("Current term");
    expect(section).toContain("Review");
    expect(section).toContain("Card body");
    expect(div).toContain("admin-kit-card--lg");
    expect(div).toContain("Div body");
  });

  it("renders linked statistics and rejects more than four in development", () => {
    const html = renderToStaticMarkup(
      h(StatStrip, {
        items: [
          {
            label: "Projects",
            value: 12,
            detail: "This term",
            href: "/admin/projects",
            tone: "positive",
          },
          { label: "Drafts", value: 2 },
        ],
      }),
    );

    expect(html).toContain('href="/admin/projects"');
    expect(html).toContain("This term");
    expect(html).toContain("admin-kit-stat--positive");
    expect(html).toContain("admin-kit-stat--linked");
    expect(html).toContain('class="admin-kit-stat__arrow" aria-hidden="true"');
    expect(html).toContain('<dl class="admin-kit-stat-strip">');
    expect(() =>
      renderToStaticMarkup(
        h(StatStrip, {
          items: ["a", "b", "c", "d", "e"].map((label) => ({ label, value: 1 })),
        }),
      ),
    ).toThrow(/four/i);
  });

  it("renders desktop table semantics and every visible mobile field as a labeled pair", () => {
    type Project = { id: string; name: string; status: string; updated: string; internal: string };
    const columns = [
      {
        key: "name",
        header: "Project",
        primary: true,
        sortable: true,
        cell: (row: Project) => row.name,
      },
      { key: "status", header: "Status", cell: (row: Project) => row.status },
      {
        key: "updated",
        header: "Updated",
        align: "right" as const,
        cell: (row: Project) => row.updated,
      },
      {
        key: "internal",
        header: "Internal note",
        hideOnMobile: true,
        cell: (row: Project) => row.internal,
      },
    ];
    const html = renderToStaticMarkup(
      h(DataTable<Project>, {
        caption: "Projects",
        columns,
        rows: [
          {
            id: "p1",
            name: "Reading corners",
            status: "Ongoing",
            updated: "Today",
            internal: "Private",
          },
        ],
        rowKey: (row) => row.id,
        rowHref: (row) => `/admin/projects/${row.id}`,
        sort: { key: "name", dir: "asc" },
        onSortChange: () => undefined,
      }),
    );

    expect(html).toContain('class="adm-data-table__desktop admin-kit-data-table__desktop"');
    expect(html).toContain('class="adm-data-table__mobile admin-kit-data-table__mobile"');
    expect(html).toContain('class="adm-data-table__mobile admin-kit-data-table__mobile"');
    expect(html).toContain("<ul");
    expect(html).toContain('<li class="adm-data-table__card"');
    expect(html).toContain("<dt>Status</dt>");
    expect(html).toContain('class="adm-data-table__primary"');
    expect(html).toContain("<caption>Projects</caption>");
    expect(html).toContain('scope="col"');
    expect(html).toContain('aria-sort="ascending"');
    expect(html).toContain('data-label="Project"');
    expect(html).toContain('href="/admin/projects/p1"');
    expect(html).toContain('data-label="Status"');
    expect(html).toContain('data-label="Updated"');
    const mobileCards = html.slice(html.indexOf('<ul class="adm-data-table__mobile'));
    expect(mobileCards).not.toContain("Internal note");

    const compatibilitySort = renderToStaticMarkup(
      h(DataTable<Project>, {
        caption: "Projects",
        columns,
        rows: [
          {
            id: "p1",
            name: "Reading corners",
            status: "Ongoing",
            updated: "Today",
            internal: "Private",
          },
        ],
        rowKey: (row) => row.id,
        sort: { key: "name", direction: "desc" },
      }),
    );
    expect(compatibilitySort).toContain('aria-sort="descending"');
  });

  it("puts All first in filter chips and exposes a clearable toolbar search", () => {
    const chips = renderToStaticMarkup(
      h(FilterChips, {
        label: "Status",
        options: [
          { value: "draft", label: "Draft", count: 4 },
          { value: "published", label: "Published", count: 8 },
        ],
        value: "draft",
        onChange: () => undefined,
      }),
    );
    const toolbar = renderToStaticMarkup(
      h(Toolbar, {
        search: {
          label: "Search projects",
          placeholder: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
          value: "garden",
          onChange: () => undefined,
        },
        filters: h(FilterChips, {
          label: "Status",
          options: [],
          value: "all",
          onChange: () => undefined,
        }),
        actions: h(Button, null, "Add project"),
        resultText: "8 projects",
        activeFilterCount: 1,
      }),
    );

    expect(chips.indexOf(">All<")).toBeLessThan(chips.indexOf(">Draft<"));
    expect(chips).toContain('aria-pressed="true"');
    expect(chips).toContain("Draft");
    expect(chips).toContain(">4</span>");
    expect(toolbar).toContain(">Search projects</label>");
    expect(toolbar).toContain('placeholder="ABCDEFGHIJKLMNOPQRSTUVWX"');
    expect(toolbar).not.toContain('placeholder="ABCDEFGHIJKLMNOPQRSTUVWXYZ"');
    expect(toolbar).toContain('value="garden"');
    expect(toolbar).toContain('class="admin-kit-toolbar__search-icon"');
    expect(toolbar).toContain("Clear search");
    expect(toolbar).toContain("Filters");
    expect(toolbar).toContain("8 projects");
    expect(toolbar).toContain("Add project");
  });

  it("hides one-page pagination and keeps prior exports usable", () => {
    const onePage = renderToStaticMarkup(
      h(Pagination, { page: 1, pageCount: 1, hrefFor: (page) => `?page=${page}` }),
    );
    const pages = renderToStaticMarkup(
      h(Pagination, { page: 2, pageCount: 4, hrefFor: (page) => `?page=${page}` }),
    );
    const buttonPages = renderToStaticMarkup(
      h(Pagination, { page: 1, pageCount: 2, onPageChange: () => undefined }),
    );

    expect(onePage).toBe("");
    expect(pages).toContain('href="?page=1"');
    expect(pages).toContain('aria-current="page"');
    expect(pages).toContain("Page 2 of 4");
    expect(buttonPages).toContain("Page 1 of 2");
    expect(
      renderToStaticMarkup(h(Section, { title: "Legacy section", children: "Body" })),
    ).toContain("Legacy section");
    expect(renderToStaticMarkup(h(StatTile, { label: "Legacy stat", value: 3 }))).toContain(
      "Legacy stat",
    );
    expect(
      renderToStaticMarkup(
        h(Table<{ name: string }>, {
          caption: "Legacy table",
          columns: [{ key: "name", heading: "Name", render: (row) => row.name }],
          rows: [{ name: "A" }],
          rowKey: (row) => row.name,
        }),
      ),
    ).toContain("Legacy table");
    expect(renderToStaticMarkup(h(PreviewBanner))).toContain("Preview workspace");
    expect(renderToStaticMarkup(h(Badge, { tone: "warning", children: "Review" }))).toContain(
      "Review",
    );
    expect(renderToStaticMarkup(h(StatusChip, { children: "Published" }))).toContain("Published");
    expect(renderToStaticMarkup(h(EmptyState, { title: "No projects", children: null }))).toContain(
      "No projects",
    );
    expect(renderToStaticMarkup(h(Skeleton))).toContain('role="status"');
    const iconButton = renderToStaticMarkup(h(IconButton, { label: "More", icon: "⋯" }));
    expect(iconButton).toContain('aria-label="More"');
    expect(iconButton).toContain('data-tooltip="More"');
    expect(iconButton).toContain('type="button"');
  });

  it("states the exact test-mode boundary and provides a disclosure", () => {
    const html = renderToStaticMarkup(
      h(TestModeNotice, { reason: "There is no database connection or the write key is missing." }),
    );

    expect(html.replaceAll("&#x27;", "'")).toContain(
      "Test mode: changes stay on this computer and don't reach the live site.",
    );
    expect(html).toContain("Learn more");
    expect(html).toContain("database connection");
    expect(html).toContain("write key");
  });

  it("uses a native dialog with a consistently named close control", () => {
    const html = renderToStaticMarkup(
      h(Dialog, {
        open: true,
        onOpenChange: () => undefined,
        title: "Edit project",
        description: "Review project details.",
        children: "Dialog body",
        size: "lg",
      }),
    );

    expect(html).toContain("<dialog");
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-label="Close"');
    expect(html).toContain("adm-dialog--lg");
    expect(html).toContain("Dialog body");
  });

  it("marks error toasts as assertive alerts", () => {
    const html = renderToStaticMarkup(
      h(Toast, { message: "Could not save changes.", tone: "danger" }),
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-live="assertive"');
  });

  it("renders canonical dirty form actions and compatibility aliases", () => {
    const canonical = renderToStaticMarkup(
      h(FormActions, {
        dirty: true,
        primaryLabel: "Save project",
        secondary: h(Button, { type: "button" }, "Preview"),
      }),
    );
    const compatibility = renderToStaticMarkup(
      h(FormActions, { isDirty: true, submitLabel: "Save legacy" }),
    );

    expect(canonical).toContain('class="admin-kit-form-actions is-dirty"');
    expect(canonical).toContain("Unsaved changes");
    expect(canonical).toContain("Save project");
    expect(canonical).toContain("Preview");
    expect(compatibility).toContain("Save legacy");
  });

  it("disables custom submit controls while a form action is saving", () => {
    const html = renderToStaticMarkup(
      h(FormActions, {
        dirty: true,
        saving: true,
        children: h(Button, { type: "submit" }, "Save changes"),
      }),
    );

    expect(html).toContain('aria-busy="true"');
    expect(html).toContain(
      '<div class="admin-kit-form-actions__submit-contents" role="group" aria-label="Form submit actions" inert="">',
    );
    expect(html).toContain("Save changes");
  });
});
