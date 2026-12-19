import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  Badge,
  Button,
  EmptyState,
  PageHeader,
  PreviewBanner,
  StatTile,
  Table,
} from "../src/components/admin/ui";
import {
  CheckboxField,
  SelectField,
  SwitchField,
  TextField,
  TextareaField,
} from "../src/components/admin/ui/fields";
import { Tabs } from "../src/components/admin/ui/interactive";
import { AdminBreadcrumb } from "../src/components/admin/admin-breadcrumb";

describe("admin foundation primitives", () => {
  it("keeps legacy page actions without duplicating the shell heading", () => {
    const html = renderToStaticMarkup(
      h(PageHeader, {
        title: "Projects",
        description: "Manage projects",
        backHref: "/admin",
        actions: h(Button, null, "New project"),
      }),
    );
    expect(html).not.toContain("<h1");
    expect(html).toContain("Projects");
    expect(html).toContain('href="/admin"');
    expect(html).toContain("New project");
  });

  it("wires labels, hints, and errors to each kind of field", () => {
    const html = renderToStaticMarkup(
      h(
        "div",
        null,
        h(TextField, { id: "name", label: "Name", hint: "Public name", error: "Required" }),
        h(TextareaField, { id: "note", label: "Note", hint: "Short note" }),
        h(SelectField, {
          id: "term",
          label: "Term",
          error: "Choose a term",
          children: h("option", null, "First"),
        }),
        h(CheckboxField, { id: "consent", label: "Consent", hint: "Required" }),
        h(SwitchField, { id: "visible", label: "Visible", hint: "Published on the board" }),
      ),
    );
    expect(html).toContain('for="name"');
    expect(html).toContain('aria-describedby="name-hint name-error"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-describedby="visible-hint"');
  });

  it("renders accessible breadcrumbs, tabs, and a responsive table", () => {
    const breadcrumb = renderToStaticMarkup(h(AdminBreadcrumb, { pathname: "/admin/projects" }));
    expect(breadcrumb).toContain('aria-label="Breadcrumb"');
    expect(breadcrumb).toContain("<ol>");
    expect(breadcrumb).toContain('aria-current="page"');
    const tabs = renderToStaticMarkup(
      h(Tabs, {
        label: "Settings areas",
        activeId: "general",
        onChange: () => undefined,
        items: [
          { id: "general", label: "General", content: "General content" },
          { id: "access", label: "Access", content: "Access content" },
        ],
      }),
    );
    expect(tabs).toContain('role="tablist"');
    expect(tabs).toContain('aria-selected="true"');
    expect(tabs).toContain('role="tabpanel"');
    const table = renderToStaticMarkup(
      h(Table<{ id: string; name: string }>, {
        caption: "Projects",
        columns: [{ key: "name", heading: "Project", render: (row) => row.name }],
        rows: [{ id: "1", name: "Reading corners" }],
        rowKey: (row) => row.id,
      }),
    );
    expect(table).toContain("<caption>Projects</caption>");
    expect(table).toContain('data-label="Project"');
  });

  it("names status and loading content without claiming a preview persisted", () => {
    const html = renderToStaticMarkup(
      h(
        "div",
        null,
        h(StatTile, { label: "Projects", value: "8" }),
        h(Badge, { tone: "success", children: "Published" }),
        h(Button, { loading: true }, "Save"),
        h(EmptyState, { title: "No records" }),
        h(PreviewBanner),
      ),
    );
    expect(html).toContain("Projects");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Changes here aren’t saved");
    expect(html).toContain("No records");
  });
});
