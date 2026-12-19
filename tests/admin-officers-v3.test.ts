import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { content as officersHelp } from "@/components/admin/help/content/officers";

const root = process.env.OFF_SOURCE_ROOT ?? process.cwd();
const source = (file: string) => readFileSync(resolve(root, file), "utf8");
const explorer = source("src/components/admin/officers/officers-explorer.tsx");
const table = source("src/components/admin/officers/officers-table.tsx");
const sheet = source("src/components/admin/officers/officer-sheet.tsx");
const statusForm = source("src/components/admin/officers/officer-status-controls.tsx");

describe("Officers v3 structure regressions", () => {
  it("uses the topbar title and removes list-page stat tiles", () => {
    expect(explorer).not.toMatch(/<PageHeader|<StatStrip/);
    expect(explorer).toContain('usePageTitle({ title: "Officers" })');
  });
  it("puts the kit toolbar before the single list surface", () => {
    expect(explorer).toContain("<PageToolbar");
    expect(explorer).toContain("<FilterMenu");
    expect(explorer).toContain("<SortMenu");
    expect(explorer).not.toMatch(/<Toolbar|<FilterChips|<SelectField|<SwitchField/);
    expect(explorer.indexOf("<PageToolbar")).toBeLessThan(explorer.indexOf("<Surface"));
    expect(explorer).toContain('label: "Former officers"');
  });
  it("uses ScrollTable with the phone list and shared status chips", () => {
    expect(table).toContain("<ScrollTable");
    expect(table).toContain("mobile={{");
    expect(table).toContain("<StatusChip");
    expect(table).not.toContain("<DataTable");
  });
  it("gives the outer surface and scroll table distinguishable landmark names", () => {
    expect(explorer).toContain('label="Officer directory"');
    expect(table).toContain('caption="Officers"');
  });
  it("uses responsive pagination and real links to preserve browser history", () => {
    expect(explorer).toContain("<PaginationBar");
    expect(explorer).toContain("officerPageSizeForWidth");
    expect(explorer).toContain("hrefFor=");
  });
  it("uses kit track and fill tokens without page colour literals", () => {
    const css = source("styles/admin-page-officers.css");
    expect(css).toContain("var(--adm-track)");
    expect(css).toContain("var(--adm-primary)");
    expect(css).not.toMatch(/#[\da-f]{3,8}\b|rgba?\(|color-mix\(/i);
  });
  it("paints dialog section headings with the admin ink token, not the public forest green", () => {
    const css = source("styles/admin-page-officers.css");
    expect(css).toMatch(/\.admin-officers-sheet-content h3\s*\{[^}]*color: var\(--adm-ink\)/);
    expect(css).not.toMatch(/forest/);
  });
  it("gives the unpaired office-hours field the full form row", () => {
    const css = source("styles/admin-page-officers.css");
    expect(css).toMatch(/\.admin-officers-form-grid > :last-child\s*\{\s*grid-column: 1 \/ -1/);
  });
  it("flattens officer form footers and aligns labels with and without help", () => {
    const css = source("styles/admin-page-officers.css");
    expect(css).toContain(
      ".adm-dialog:has(.admin-officers-form-grid, .admin-officers-status-lede)",
    );
    expect(css).toMatch(/\.admin-kit-field__label-row\s*\{\s*min-height: 2rem/);
  });
  it("keeps one modal at a time with the kit dialog stack", () => {
    expect(sheet).toContain("<DialogStack");
    expect(sheet).toContain("useDialogStack");
    expect(sheet).not.toMatch(/<Sheet[ >]/);
    expect(sheet).not.toContain("<OfficerEditorDialog");
    expect(sheet).not.toContain("<OfficerStatusForm");
    expect(statusForm).not.toMatch(/<Dialog[ >]/);
    expect(statusForm).toContain("OfficerStatusReasonForm");
    expect(statusForm).toContain("OfficerStatusButtons");
  });
  it("keeps add and discard in one stack with a live draft and pending state", () => {
    const create = source("src/components/admin/officers/officer-editor-dialog.tsx");
    expect(create).toContain("<DialogStack");
    expect(create).not.toMatch(/<Dialog[ >]/);
    expect(create).toContain("useUnsavedChangesGuard");
    expect(create).toContain("stack.stack.map");
    expect(create).toContain("<OfficerFormActions");
    expect(create).not.toMatch(/<FormActions\b/);
    const form = source("src/components/admin/officers/officer-editor-form.tsx");
    expect(form).toContain("export function OfficerFormActions");
    expect(form).not.toMatch(/<Dialog\b/);
  });
  it("refreshes stacked view props so reason typing, pending locks and Undo are live", () => {
    expect(sheet).toContain("stack.stack.map");
    expect(sheet).toContain("onStatusChange(change, updated)");
    // The heading is not editable, so it must not take a focus ring that reads
    // as a text input; the close control is the honest landing spot.
    expect(sheet).toContain('initialFocus={stack.current?.id === "status" ? "cancel" : "close"}');
    expect(sheet).not.toContain('"cancel" : "title"');
    expect(sheet).toContain("pop: requestBack");
    expect(sheet).toContain("focusStatusRef");
  });
  it("routes detail to edit, status and history views with Back", () => {
    expect(sheet).toMatch(/id === "edit"/);
    expect(sheet).toMatch(/id === "status"/);
    expect(sheet).toMatch(/id === "history"/);
    expect(sheet).toContain("stack.push(");
    expect(sheet).toContain("<HistoryButton");
    expect(sheet).toContain("<HistoryView");
    expect(sheet).toContain("Discard unsaved changes?");
  });
  it("resolves every officer helpId against the help registry", () => {
    const used = new Set(
      [
        explorer,
        sheet,
        source("src/components/admin/officers/officer-editor-dialog.tsx"),
        source("src/components/admin/officers/officer-editor-form.tsx"),
        statusForm,
      ]
        .flatMap((text) => [...text.matchAll(/(?:helpId=|help: )"([^"]+)"/g)])
        .map((match) => match[1]),
    );
    expect(used.size).toBeGreaterThan(0);
    for (const id of used) expect(Object.hasOwn(officersHelp, id), id).toBe(true);
  });
  it("keeps officer help entries short and complete", () => {
    expect(Object.keys(officersHelp).length).toBeGreaterThan(0);
    for (const [id, entry] of Object.entries(officersHelp)) {
      expect(entry.title, id).toBeTruthy();
      expect(entry.what, id).toBeTruthy();
      expect(entry.publicSees, id).toBeTruthy();
      const bodyWords = [entry.what, ...(entry.changes ?? []), entry.publicSees]
        .join(" ")
        .split(/\s+/)
        .filter(Boolean).length;
      expect(bodyWords, id).toBeLessThanOrEqual(80);
    }
  });
  it("gives fields and destructive confirmation registered help without loose toolbar help", () => {
    const form = source("src/components/admin/officers/officer-editor-form.tsx");
    for (const id of ["name", "position", "committee", "email", "hours"])
      expect(form).toContain(`helpId="officers.${id}"`);
    expect(statusForm).toContain('helpId="officers.former"');
    expect(sheet).toContain('<HelpTip id="officers.attendance"');
  });
  it("keeps error focus scheduling independent of changing completion callbacks", () => {
    const form = source("src/components/admin/officers/officer-editor-form.tsx");
    expect(form).toContain("if (!state || state.ok) return;");
    expect(form).toContain("}, [committeeIsNew, state]);");
  });
  it("uses shared titled loading and retry states instead of an error card with empty data", () => {
    const page = source("app/(admin)/admin/officers/page.tsx");
    expect(page).not.toContain("<Card");
    expect(page).toContain("<OfficersLoadError");
    expect(page).toContain('canViewMeetings={access.sections.includes("meetings")}');
    const states = source("src/components/admin/officers/officers-page-states.tsx");
    expect(states).toContain("<LoadError");
    expect(states).toContain("router.refresh()");
    expect(states).toContain('usePageTitle({ title: "Officers" })');
    expect(explorer).toContain("fallback={<OfficersLoading />}");
    expect(explorer).not.toContain("fallback={<Skeleton");
  });
  it("loads ten history events per server cursor rather than eagerly fetching all history", () => {
    expect(sheet).toMatch(
      /loadEntityHistoryPageAction\(\s*"officer",\s*officerId,\s*10,\s*cursor \?\? undefined,?\s*\)/,
    );
    expect(sheet).toContain("nextCursor:");
    expect(sheet).not.toContain("for (;;)");
  });
});

describe("Officers round-1 critic fixes", () => {
  it("never deactivates an officer without a person-written reason", () => {
    expect(statusForm).not.toContain('value="Undo previous officer status change."');
    expect(statusForm).not.toMatch(/name="reason"\s+value="Undo/);
    // The Undo control must route through the reason view, exactly like the
    // first deactivation does.
    expect(statusForm).toContain('data-status-action="undo"');
    // The quick undo form is reachable only when it restores an officer to
    // active; every active -> former path goes through onMarkFormer.
    expect(statusForm).toMatch(/if \(undoAvailable\)[\s\S]{0,900}if \(targetActive\)/);
    expect(statusForm).not.toMatch(/<input type="hidden" name="reason" value="[^"]+"/);
  });
  it("gives every error summary link its own element id", () => {
    expect(statusForm).not.toMatch(/id: `\$\{anchorId\}-errors`/);
    expect(statusForm).toContain("id: `${anchorId}-error-${index}`");
    expect(statusForm).toContain("const summaryId = `${anchorId}-error-summary`");
  });
  it("moves focus by action identity, not by matching button label text", () => {
    expect(sheet).not.toMatch(/textContent\?\.trim\(\) === label/);
    expect(sheet).toContain('[data-status-action="${label}"]:not([disabled])');
    expect(statusForm).toContain('data-status-action="mark-former"');
    expect(statusForm).toContain('data-status-action="restore"');
  });
  it("protects a typed reason draft when the confirmation view is left with Back", () => {
    const guarded = sheet.match(/viewIsDirty\(stack\.current\?\.id\)/g) ?? [];
    expect(guarded.length).toBe(2);
    expect(sheet).toContain('if (id === "status") return statusReason.trim().length > 0;');
    expect(sheet).toMatch(
      /function requestBack\(\)[\s\S]{0,180}if \(stack\.current\?\.id === "status"\) \{\s*stack\.pop\(\);\s*return;/,
    );
    expect(sheet).toMatch(/if \(viewIsDirty\(stack\.current\?\.id\)\) push\("discard"/);
  });
  it("shows recorded attendance for both active and former officers", () => {
    expect(sheet).toContain('entry.status !== "Not recorded"');
    expect(sheet).toContain('title="No recorded attendance yet"');
    expect(sheet).toContain("Showing the {history.length} most recent recorded meetings");
  });
  it("lands initial focus on a control instead of the non-editable heading", () => {
    expect(sheet).toMatch(
      /initialFocus=\{stack\.current\?\.id === "status" \? "cancel" : "close"\}/,
    );
  });
  it("keeps the safe action emphasized and the destructive one quiet in the detail footer", () => {
    const editButton =
      sheet.match(
        /<Button[^>]*variant="primary"[\s\S]{0,200}?>[\s\S]{0,120}?Edit[\s\S]{0,40}?<\/Button>/,
      )?.[0] ?? "";
    expect(editButton).toContain("setEditOfficer(item)");
    const markButton =
      statusForm.match(/<Button[^>]*data-status-action="mark-former"[\s\S]{0,200}?>/)?.[0] ?? "";
    // UX round D2: destructive red lives only inside confirm dialogs, so the
    // sheet's initial deactivation affordance is secondary.
    expect(markButton).toContain('variant="secondary"');
    expect(markButton).not.toContain('variant="danger"');
  });
  it("keeps the email readable in the narrow tablet band without character breaking", () => {
    const css = source("styles/admin-page-officers.css");
    expect(css).toMatch(/\.admin-officers-name\s*\{[^}]*min-width: 11rem/);
    expect(css).toMatch(/\.admin-officers-name__email\s*\{[^}]*overflow-wrap: break-word/);
    expect(css).not.toMatch(/\.admin-officers-name__email\s*\{[^}]*overflow-wrap: anywhere/);
    expect(sheet).toContain("admin-officers-email-link");
  });
  it("keeps the position suggestions out of flow without disabling the popup", () => {
    const css = source("styles/admin-page-officers.css");
    expect(css).toMatch(/\.admin-officers-datalist\s*\{[^}]*clip-path: inset\(50%\)/);
    expect(css).not.toMatch(/\.admin-officers-datalist\s*\{[^}]*display: none/);
    expect(source("src/components/admin/officers/officer-editor-form.tsx")).toContain(
      'className="admin-officers-datalist"',
    );
  });
  it("states the result count once, through the shared pagination bar", () => {
    expect(explorer).not.toContain("header={{");
    expect(explorer).not.toMatch(/\$\{filtered\.length\} \$\{/);
    expect(explorer).toContain("<PaginationBar");
  });
  it("uses a concise search hint and offers former officers when the list is empty", () => {
    expect(explorer).toContain('placeholder: "Search officers"');
    expect(explorer).toContain("Include former officers");
    expect(explorer).toContain("onlyHiddenByFormer");
    expect(explorer).toMatch(
      /emptyState === "no-match" &&\s+!includeFormer &&\s+query\.trim\(\) === "" &&\s+committee\.length === 0/,
    );
  });
  it("does not swallow the load failure cause on the server", () => {
    const page = source("app/(admin)/admin/officers/page.tsx");
    expect(page).toMatch(/catch \(error\)/);
    expect(page).toMatch(/console\.error\("admin\/officers failed to load officers"/);
  });
  it("does not override the visible submit label with an aria-label", () => {
    const form = source("src/components/admin/officers/officer-editor-form.tsx");
    const dialog = source("src/components/admin/officers/officer-editor-dialog.tsx");
    expect(form).not.toMatch(/aria-label=\{officer \? "Edit officer"/);
    expect(form).not.toMatch(/aria-label=\{officer \? "Save/);
    expect(dialog).toContain('variant="primary"');
  });
  it("uses the shared detail list without dividers and clears the sticky phone footer", () => {
    const css = source("styles/admin-page-officers.css");
    expect(source("src/components/admin/officers/officer-sheet.tsx")).toContain(
      'className="admin-detail-list"',
    );
    expect(source("styles/admin-kit.css")).toMatch(
      /\.admin-detail-list > div\s*\{[^}]*min-height: 40px;/,
    );
    expect(css).not.toContain(".admin-officers-description-list");
    expect(css).toMatch(
      /\.adm-dialog:has\(\.admin-officers-form-grid, \.admin-officers-status-lede\) \.adm-dialog__body\s*\{[^}]*padding-block-end/,
    );
  });
});
