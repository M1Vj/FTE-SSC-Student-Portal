import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button, FooterButtonsContext } from "@/components/admin/ui/buttons";

describe("admin dialog footer actions", () => {
  it.each(["Log expense", "Schedule meeting", "Add officer"])(
    "keeps the %s toolbar icon and omits it only within a footer",
    (label) => {
      const button = h(Button, { variant: "primary", type: "submit" }, label);
      const toolbar = renderToStaticMarkup(button);
      expect(toolbar.match(/<svg/g)).toHaveLength(1);
      const footer = renderToStaticMarkup(
        h(FooterButtonsContext.Provider, { value: true }, button),
      );
      expect(footer).not.toContain("<svg");
      expect(footer).toContain(`<span>${label}</span>`);
      expect(footer).toContain('type="submit"');
      expect(footer).toContain("admin-kit-button--primary");
    },
  );
  it("also removes explicit decorative icons without changing the button name", () => {
    const html = renderToStaticMarkup(
      h(
        FooterButtonsContext.Provider,
        { value: true },
        h(
          Button,
          { icon: h("svg", { "aria-hidden": true }), "aria-label": "Save expense" },
          "Save",
        ),
      ),
    );
    expect(html).not.toContain("<svg");
    expect(html).toContain('aria-label="Save expense"');
    expect(html).toContain("<span>Save</span>");
  });
});
