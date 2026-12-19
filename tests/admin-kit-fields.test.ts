import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CheckboxField,
  DateField,
  FileField,
  formatFileSize,
  getFileValidationError,
  formatMoneyCents,
  MoneyField,
  NumberField,
  RadioGroupField,
  SelectField,
  SwitchField,
  TextareaField,
  TextField,
} from "../src/components/admin/ui/fields";

describe("admin kit fields", () => {
  it("marks required controls and associates visible labels, hints, and errors", () => {
    const html = renderToStaticMarkup(
      h(
        "div",
        null,
        h(TextField, {
          id: "name",
          label: "Project name",
          required: true,
          hint: "Public title",
          error: "Required",
          maxLength: 40,
          defaultValue: "Campus garden",
        }),
        h(TextareaField, {
          id: "summary",
          label: "Summary",
          hint: "Describe the project",
          maxLength: 80,
          defaultValue: "A short description",
        }),
        h(SelectField, {
          id: "term",
          label: "Term",
          required: true,
          children: h("option", { value: "1" }, "First term"),
        }),
      ),
    );

    expect(html).toContain('for="name"');
    expect(html).toContain('aria-required="true"');
    expect(html).toContain('aria-describedby="name-hint name-error"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('class="admin-kit-field__error-icon"');
    expect(html).toContain("Required");
    expect(html).not.toContain("13/40");
    expect(html).not.toContain("19/80");
    expect(html).toContain('for="term"');
  });

  it("supports number, cents-based money, date, file, checkbox, switch, and radio fields", () => {
    const html = renderToStaticMarkup(
      h(
        "div",
        null,
        h(NumberField, { id: "count", label: "Count", min: 0, defaultValue: 2 }),
        h(MoneyField, { id: "amount", label: "Amount", valueCents: 12345, hint: "In pesos" }),
        h(DateField, { id: "date", label: "Meeting date", required: true }),
        h(FileField, { id: "receipt", label: "Receipt", accept: "application/pdf" }),
        h(CheckboxField, { id: "consent", label: "I agree", required: true }),
        h(SwitchField, { id: "visible", label: "Visible", checked: true, readOnly: true }),
        h(RadioGroupField, {
          id: "visibility",
          label: "Visibility",
          name: "visibility",
          value: "public",
          onChange: () => {},
          options: [
            { value: "public", label: "Public" },
            { value: "private", label: "Private" },
          ],
        }),
      ),
    );

    expect(html).toContain('id="count"');
    expect(html).toContain('type="number"');
    expect(html).toContain('value="123.45"');
    expect(html).toContain('class="admin-kit-field__money-prefix" aria-hidden="true">₱</span>');
    expect(html).toContain('type="date"');
    expect(html).toContain('type="file"');
    expect(html).toContain("Drop a file here or choose from this device.");
    expect(html).toContain(">Choose file</button>");
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('role="switch"');
    // A native fieldset/legend already exposes the group; role="radiogroup" on a
    // fieldset overrode those semantics, so the markup asserts the fieldset and
    // its labelling legend instead.
    expect(html).toContain('class="admin-kit-field admin-kit-radio-group');
    expect(html).toContain("<fieldset");
    expect(html).toContain('<legend class="admin-kit-field__label">');
    expect(html).toContain('id="visibility" tabindex="-1"');
    expect(html).not.toContain('role="radiogroup"');
    expect(html).toContain('type="radio"');
    expect(html.indexOf('for="consent"')).toBeLessThan(html.indexOf('id="consent"'));
    expect(html.indexOf('for="visible"')).toBeLessThan(html.indexOf('id="visible"'));
  });

  it("associates one label with required state and optional help", () => {
    const withHelp = renderToStaticMarkup(
      h(TextField, {
        id: "label-check",
        label: "Project name",
        required: true,
        helpId: "project-editor.slug",
      }),
    );
    expect(withHelp).toContain('for="label-check"');
    expect(withHelp.match(/<label\b[^>]*for="label-check"/g)).toHaveLength(1);
    expect(withHelp).toContain("Project name");
    expect(withHelp).toContain('class="admin-kit-field__required"');
    expect(withHelp).toContain('aria-required="true"');
    expect(withHelp.match(/aria-label="About Web address"/g)).toHaveLength(1);

    const withoutHelp = renderToStaticMarkup(
      h(TextField, { id: "label-plain", label: "Plain label" }),
    );
    expect(withoutHelp).toContain('for="label-plain"');
    expect(withoutHelp).not.toContain("adm-help-tip");
  });

  it("formats cents and file sizes for field feedback", () => {
    expect(formatMoneyCents(12345)).toBe("123.45");
    expect(formatMoneyCents(null)).toBe("");
    expect(formatFileSize(1024)).toBe("1.0 KB");
  });

  it("validates file size and accepted MIME types or extensions", () => {
    const pdf = { name: "receipt.PDF", type: "application/pdf", size: 100 };
    expect(getFileValidationError([pdf], "application/pdf,image/*", 1024)).toBeUndefined();
    expect(getFileValidationError([pdf], "application/pdf,image/*", 99)).toContain(
      "maximum allowed size is 99 B",
    );
    expect(
      getFileValidationError(
        [{ name: "notes.txt", type: "text/plain", size: 100 }],
        "application/pdf,image/*",
        1024,
      ),
    ).toBe("notes.txt must match application/pdf,image/*.");
    expect(
      getFileValidationError([{ name: "scan.PNG", type: "", size: 100 }], ".png", 1024),
    ).toBeUndefined();
    expect(getFileValidationError([pdf], "", 1024)).toBeUndefined();
  });
});
describe("required field accessible names", () => {
  it("keeps the required TextField name equal to its label text", () => {
    const html = renderToStaticMarkup(
      h(TextField, { id: "exact-name", label: "Project name", required: true }),
    );
    const label = html.match(/<label[^>]*for="exact-name"[^>]*>([\s\S]*?)<\/label>/)![1]!;
    const name = label
      .replace(/<span[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/span>/g, "")
      .replace(/<[^>]+>/g, "")
      .trim();
    expect(name).toBe("Project name");
    expect(html).toContain('aria-required="true"');
  });
});
