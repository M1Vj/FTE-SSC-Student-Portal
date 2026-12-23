"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  DEFAULT_PRIVACY_SUMMARY,
  IDENTITY_FIELDS,
  PAYABLE_LABELS,
  money,
  type Payable,
  type IdentityKey,
} from "@/domain/payments";
import {
  Button,
  ButtonLink,
  Card,
  CheckboxField,
  TextField,
  TextareaField,
  SelectField,
  NumberField,
  MoneyField,
  FormGrid,
  Table,
  usePageTitle,
  useUnsavedChangesGuard,
} from "@/components/admin/ui";
import { useImageUploads } from "../public-image-upload";
import { EditorSectionPicker } from "../ui/interactive";
import { PermanentDeleteButton } from "../ui/permanent-delete-button";
import { PaymentImageUpload } from "./payment-image-upload";
import { PaymentOptions } from "./payment-options";
import { paymentAction } from "./api";
import type { PayableClearanceTerm } from "@/server/payments/clearance-terms";
import { optionList } from "@/domain/site-settings";
import { useOptionSettings } from "../settings/lists-context";

const editorSections = [
  { id: "pay-details", label: "Details" },
  { id: "pay-pricing", label: "Pricing" },
  { id: "pay-identity", label: "Payer identity" },
  { id: "pay-custom-fields", label: "Custom fields" },
  { id: "pay-methods", label: "Payment methods" },
  { id: "pay-privacy", label: "Privacy" },
  { id: "pay-clearance", label: "Clearance" },
] as const;

const publicLinkStatus: Record<Payable["status"], string> = {
  draft: "Hidden from students",
  open: "Open to students",
  closed: "Closed to submissions",
  archived: "Hidden from students",
};

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Could not save payable.");
function readOptionGroups(groups: ReadonlyArray<{ name: string; values: string }>) {
  return groups.map(({ name, values }) => ({
    name: name.trim(),
    values: values
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  }));
}
function serializeEditorState(
  target: Payable,
  optionGroups: ReadonlyArray<{ name: string; values: string }>,
) {
  return JSON.stringify({
    payable: { ...target, allowHalfPayment: target.allowHalfPayment === true },
    groups: optionGroups.map(({ name, values }) => ({ name, values })),
  });
}
function localDate(iso: string) {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function PayableEditor({
  payable,
  clearanceTerms = null,
  deleteImpact = null,
}: {
  payable: Payable;
  clearanceTerms?: readonly PayableClearanceTerm[] | null;
  deleteImpact?: { submissions: number; verifiedCents: number } | null;
}) {
  const categories = optionList(useOptionSettings(), "payableCategories");
  const initialPayable: Payable = {
    ...payable,
    identityFields: payable.identityFields.filter((f) => Object.hasOwn(IDENTITY_FIELDS, f.key)),
  };
  const [p, setP] = useState(initialPayable),
    [saveError, setSaveError] = useState<{
      message: string;
      mapping?: true;
      fieldId?: string;
    } | null>(null),
    [busy, setBusy] = useState(false);
  const [variantError, setVariantError] = useState("");
  const [savedStatus, setSavedStatus] = useState(payable.id ? payable.status : null);
  const saveAlert = useRef<HTMLParagraphElement>(null);
  const fields = useRef<HTMLFieldSetElement>(null);
  const header = useRef<HTMLElement>(null);
  const [activeSection, setActiveSection] = useState("pay-details");
  useEffect(() => {
    if (saveError) saveAlert.current?.focus();
  }, [saveError]);
  useEffect(() => {
    const fieldset = fields.current;
    const sectionHeader = header.current;
    if (!fieldset || !sectionHeader || typeof IntersectionObserver === "undefined") return;
    const sections = editorSections.flatMap(({ id }) => {
      const section = fieldset.querySelector<HTMLElement>("#" + id);
      return section ? [{ id, section }] : [];
    });
    if (!sections.length) return;
    const first = sections[0].section;
    const last = sections[sections.length - 1];
    let observer: IntersectionObserver | undefined;
    let line = 0;
    let atBottom = false;
    function updateActiveSection() {
      const current = sections.findLast(
        ({ section }) => section.getBoundingClientRect().top <= line,
      );
      setActiveSection(atBottom ? last.id : (current?.id ?? "pay-details"));
    }
    function updateScrollEnd() {
      const next =
        window.scrollY > 0 &&
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24;
      if (next === atBottom) return;
      atBottom = next;
      updateActiveSection();
    }
    function observe() {
      const strip = header.current;
      fields.current?.style.setProperty(
        "--pay-editor-strip-height",
        strip && getComputedStyle(strip).position === "sticky" ? `${strip.offsetHeight}px` : "0px",
      );
      const zoom = first.getBoundingClientRect().width / first.offsetWidth || 1;
      const anchorOffset =
        (parseFloat(getComputedStyle(first).scrollMarginTop) || 0) +
        (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0);
      line = Math.min(window.innerHeight - 1, Math.ceil(anchorOffset * zoom + 8));
      observer?.disconnect();
      observer = new IntersectionObserver(updateActiveSection, {
        rootMargin: `0px 0px -${window.innerHeight - line}px 0px`,
      });
      for (const { section } of sections) observer.observe(section);
      updateScrollEnd();
    }
    const resize = new ResizeObserver(observe);
    resize.observe(fieldset);
    resize.observe(sectionHeader);
    window.addEventListener("resize", observe);
    window.addEventListener("scroll", updateScrollEnd, { passive: true });
    observe();
    return () => {
      resize.disconnect();
      observer?.disconnect();
      window.removeEventListener("resize", observe);
      window.removeEventListener("scroll", updateScrollEnd);
    };
  }, []);

  function jumpToSection(id: string, focusSection = false) {
    const section = document.getElementById(id);
    if (!section) return;
    window.history.pushState(window.history.state, "", `#${id}`);
    section.scrollIntoView({ block: "start", behavior: "instant" });
    if (focusSection) {
      section.tabIndex = -1;
      section.focus({ preventScroll: true });
    }
    setActiveSection(id);
  }
  const [mappingConfirmed, setMappingConfirmed] = useState(false);
  const mappingChanged =
    (p.termId ?? null) !== (payable.termId ?? null) ||
    (p.councilId ?? null) !== (payable.councilId ?? null);
  const [groups, setGroups] = useState(() =>
    payable.optionGroups.map((g, i) => ({
      id: `group-${i}`,
      name: g.name,
      values: g.values.join(", "),
    })),
  );
  const [baseline, setBaseline] = useState(() =>
    serializeEditorState(
      initialPayable,
      payable.optionGroups.map((g) => ({
        name: g.name,
        values: g.values.join(", "),
      })),
    ),
  );
  const isDirty = serializeEditorState(p, groups) !== baseline;
  const editStatus = !savedStatus ? "Unsaved draft" : isDirty ? "Unsaved changes" : "All saved";
  useUnsavedChangesGuard(isDirty);
  const uploads = useImageUploads();
  const router = useRouter();
  const currentStatus = savedStatus ?? "draft";
  const visibility =
    currentStatus === p.status
      ? p.status === "open"
        ? publicLinkStatus.open
        : `${PAYABLE_LABELS[p.status]} · ${publicLinkStatus[p.status]}`
      : `${PAYABLE_LABELS[currentStatus]} → ${PAYABLE_LABELS[p.status]} on save`;
  const saveLabel = p.status === "draft" ? "Save draft" : "Save changes";
  usePageTitle({
    title: p.id ? "Edit payable" : "New payable",
    parent: { label: "Payments", href: "/admin/payments" },
  });
  const patch = (value: Partial<Payable>) => setP((old) => ({ ...old, ...value }));
  function buildVariants() {
    try {
      if (p.priceCents < 1)
        throw new Error("Enter a default price above ₱0 before building variants.");
      const optionGroups = readOptionGroups(groups);
      for (const { name, values } of optionGroups) {
        if (!name || !values.length)
          throw new Error("Each option group needs a name and comma-separated values.");
        if (values.length > 16 || new Set(values).size !== values.length)
          throw new Error("Use at most 16 unique values per group.");
      }
      if (
        !optionGroups.length ||
        optionGroups.length > 4 ||
        new Set(optionGroups.map((g) => g.name)).size !== optionGroups.length ||
        optionGroups.reduce((n, g) => n * g.values.length, 1) > 128
      )
        throw new Error("Use 1–4 groups with no more than 128 combinations.");
      let combos: string[][] = [[]];
      for (const g of optionGroups)
        combos = combos.flatMap((combo) => g.values.map((v) => [...combo, v]));
      patch({
        optionGroups,
        variants: combos.map(
          (options) =>
            p.variants.find((v) => JSON.stringify(v.options) === JSON.stringify(options)) ?? {
              id: `v-${crypto.randomUUID()}`,
              options,
              priceCents: p.priceCents,
              stock: null,
            },
        ),
      });
      setVariantError("");
    } catch (e) {
      setVariantError(errorText(e));
    }
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || uploads.isUploading() || (savedStatus && !isDirty)) return;
    const invalid = e.currentTarget.querySelector<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >("input:invalid, select:invalid, textarea:invalid");
    if (invalid) {
      const label =
        invalid.getAttribute("aria-label") ??
        invalid.labels?.[0]?.textContent?.replace(/\*\s*$/, "").trim();
      setSaveError({
        message: label ? `${label}. ${invalid.validationMessage}` : invalid.validationMessage,
        fieldId: invalid.id,
      });
      return;
    }
    if (!p.title.trim() || !p.slug.trim()) {
      setSaveError({
        message: !p.title.trim() ? "Enter a title." : "Enter a payment web address.",
      });
      return;
    }
    if (p.pricing === "fixed" && p.priceCents < 1) {
      setSaveError({ message: "Enter a fixed price of at least ₱0.01." });
      return;
    }
    if (
      p.pricing === "variants" &&
      JSON.stringify(readOptionGroups(groups)) !==
        JSON.stringify(p.optionGroups.map(({ name, values }) => ({ name, values })))
    ) {
      setSaveError({ message: "Build variants from the updated option groups before saving." });
      return;
    }
    if (mappingChanged && !mappingConfirmed) {
      setSaveError({
        message: "Confirm the clearance term association before saving.",
        mapping: true,
      });
      return;
    }
    setBusy(true);
    setSaveError(null);
    try {
      const result = await paymentAction({
        action: "save_payable",
        payable: { ...p, clearanceTermMappingConfirmed: mappingConfirmed },
      });
      if (typeof result?.payable?.id !== "string" || !result.payable.id) {
        throw new Error(
          "The save could not be confirmed. Check the Payments list before retrying.",
        );
      }
      setBaseline(serializeEditorState(p, groups));
      setSavedStatus(p.status);
      router.push(`/admin/payments/${result.payable.id}`);
      router.refresh();
    } catch (e) {
      setSaveError({ message: errorText(e) });
      setBusy(false);
    }
  }
  const editor = (
    <form
      noValidate
      onSubmit={save}
      className="pay-admin-stack pay-editor"
      data-show-invalid={saveError?.fieldId ? "" : undefined}
    >
      <fieldset
        ref={fields}
        disabled={busy}
        className="pay-editor-fields"
        onFocus={({ target }) => {
          // A partially visible control can receive Tab focus without the browser
          // scrolling enough to reveal it. Honor the editor's scroll margins.
          requestAnimationFrame(() => {
            if (document.activeElement === target && target.matches(":focus-visible")) {
              target.scrollIntoView({ block: "nearest", behavior: "instant" });
            }
          });
        }}
      >
        <Card id="pay-details" title="Payable details">
          <FormGrid pairs>
            <TextField
              label="Title"
              value={p.title}
              onChange={(e) => patch({ title: e.target.value })}
              required
              maxLength={160}
            />
            <TextField
              label="Payment web address"
              className="adm-editor-web-address pay-slug-input"
              aria-describedby={p.slug ? "pay-editor-address-preview" : undefined}
              prefix="/pay/"
              placeholder="org-shirt"
              value={p.slug}
              onChange={(e) => patch({ slug: e.target.value })}
              required
              maxLength={100}
              hint="Example /pay/school-shirt. Use lowercase words joined with hyphens. Choose a name other than status or new."
              preview={
                p.slug ? (
                  <span id="pay-editor-address-preview" className="adm-editor-address-preview">
                    /pay/{p.slug}
                  </span>
                ) : undefined
              }
            />
          </FormGrid>
          <TextareaField
            label="Description"
            value={p.description}
            onChange={(e) => patch({ description: e.target.value })}
            maxLength={5000}
          />
          <FormGrid pairs>
            <SelectField
              label="Status"
              value={p.status}
              hint={publicLinkStatus[p.status]}
              onChange={(e) => patch({ status: e.target.value as Payable["status"] })}
            >
              {Object.entries(PAYABLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Category"
              value={
                payable.id || categories.some(({ value }) => value === p.category) ? p.category : ""
              }
              onChange={(e) => patch({ category: e.target.value })}
              required
            >
              <option value="" disabled>
                Choose a category
              </option>
              {payable.id &&
                p.category &&
                !categories.some(({ value }) => value === p.category) && (
                  <option value={p.category} disabled>
                    {p.category} (not in list)
                  </option>
                )}
              {categories.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
            <TextField
              label="Opens at (your local timezone)"
              type="datetime-local"
              value={localDate(p.opensAt)}
              onChange={(e) =>
                patch({ opensAt: e.target.value ? new Date(e.target.value).toISOString() : "" })
              }
            />
            <TextField
              label="Closes at (your local timezone)"
              type="datetime-local"
              value={localDate(p.closesAt)}
              onChange={(e) =>
                patch({ closesAt: e.target.value ? new Date(e.target.value).toISOString() : "" })
              }
            />
          </FormGrid>
          <PaymentImageUpload
            kind="cover"
            value={p.coverUrl}
            onChange={(coverUrl) => patch({ coverUrl })}
            onBusyChange={uploads.onBusyChange}
          />
          <TextareaField
            label="Payer instructions"
            rows={4}
            value={p.instructions}
            onChange={(e) => patch({ instructions: e.target.value })}
            maxLength={5000}
          />
          <FormGrid pairs>
            <NumberField
              label="Usually verified within (days, optional)"
              min={1}
              max={60}
              value={p.verifyWithinDays ?? ""}
              onChange={(e) =>
                patch({ verifyWithinDays: e.target.value === "" ? null : Number(e.target.value) })
              }
              hint="Shown to payers as “Officers usually check payments within N days.” Leave blank to show no promise."
            />
          </FormGrid>
        </Card>
        <Card id="pay-pricing" title="Pricing and quantities">
          <FormGrid pairs>
            <SelectField
              label="Pricing mode"
              value={p.pricing}
              onChange={(e) => {
                setVariantError("");
                patch({ pricing: e.target.value as Payable["pricing"] });
              }}
            >
              <option value="fixed">Fixed amount</option>
              <option value="variants">Variants</option>
              <option value="contribution">Pay what you want (minimum)</option>
            </SelectField>
            {p.pricing !== "contribution" && (
              <MoneyField
                label={
                  p.pricing === "fixed"
                    ? "Fixed price (PHP)"
                    : "Default price for newly built variants (PHP)"
                }
                valueCents={p.priceCents}
                minCents={p.pricing === "fixed" ? 1 : 0}
                min={p.pricing === "fixed" ? 0.01 : 0}
                maxCents={100_000_000}
                required
                hint={
                  p.pricing === "variants"
                    ? "Enter a positive price to build new variants."
                    : "Enter at least ₱0.01."
                }
                onCentsChange={(priceCents) => {
                  setVariantError("");
                  patch({ priceCents: priceCents ?? 0 });
                }}
              />
            )}
            {p.pricing === "contribution" && (
              <MoneyField
                label="Minimum contribution (PHP)"
                valueCents={p.minimumCents}
                minCents={1}
                maxCents={100_000_000}
                required
                onCentsChange={(minimumCents) => patch({ minimumCents: minimumCents ?? 0 })}
              />
            )}
            <NumberField
              label="Maximum quantity per order"
              min={1}
              max={100}
              value={p.maxQuantity}
              onChange={(e) => patch({ maxQuantity: Number(e.target.value) })}
              required
            />
            <NumberField
              label="Quantity limit per student"
              min={1}
              max={1000}
              value={p.perPayerLimit}
              onChange={(e) => patch({ perPayerLimit: Number(e.target.value) })}
              required
            />
          </FormGrid>
          <CheckboxField
            className="pay-inline-check"
            label="Goods require release / claim tracking"
            hint="Officers can mark paid orders ready for pickup and record when the payer collects them."
            checked={p.goods}
            onChange={(e) => patch({ goods: e.target.checked })}
          />
          <CheckboxField
            className="pay-inline-check"
            label="Allow half payment (50%)"
            hint="Full payment only by default. When checked, students can choose to pay half (50%) or full (100%) without typing an amount manually."
            checked={p.allowHalfPayment === true}
            onChange={(e) => patch({ allowHalfPayment: e.target.checked })}
          />
          {p.pricing === "variants" && (
            <div className="pay-admin-stack">
              <fieldset className="pay-option-groups">
                <legend>Option groups</legend>
                {groups.map((group, index) => (
                  <div className="pay-option-group" key={group.id}>
                    <TextField
                      label={`Group ${index + 1} name`}
                      value={group.name}
                      maxLength={60}
                      onChange={(e) =>
                        setGroups((old) =>
                          old.map((g) => (g.id === group.id ? { ...g, name: e.target.value } : g)),
                        )
                      }
                    />
                    <TextField
                      label={`Group ${index + 1} values`}
                      value={group.values}
                      hint="Separate values with commas."
                      onChange={(e) =>
                        setGroups((old) =>
                          old.map((g) =>
                            g.id === group.id ? { ...g, values: e.target.value } : g,
                          ),
                        )
                      }
                    />
                    <Button
                      className="pay-remove-action"
                      variant="danger-ghost"
                      onClick={() => setGroups((old) => old.filter((g) => g.id !== group.id))}
                    >
                      Remove group {index + 1}
                    </Button>
                  </div>
                ))}
                <Button
                  className="pay-add-action"
                  disabled={groups.length >= 4}
                  onClick={() =>
                    setGroups((old) => [...old, { id: crypto.randomUUID(), name: "", values: "" }])
                  }
                >
                  Add option group
                </Button>
              </fieldset>
              <div className="pay-build-variants">
                <p>
                  {p.priceCents > 0 && `New variants start at ${money(p.priceCents)}. `}
                  Rebuilding keeps the price and stock of existing variants. Pending payments
                  reserve stock.
                </p>
                <Button className="pay-add-action" onClick={buildVariants}>
                  Build variants
                </Button>
                {variantError && (
                  <p role="alert" className="pay-error">
                    {variantError}
                  </p>
                )}
              </div>
              <div className="pay-variants">
                <Table
                  caption="Variants"
                  rows={p.variants}
                  rowKey={(v) => v.id}
                  columns={[
                    {
                      key: "variant",
                      heading: "Variant",
                      render: (v) => <strong>{v.options.join(" / ")}</strong>,
                    },
                    {
                      key: "price",
                      heading: "Price",
                      render: (v) => (
                        <MoneyField
                          label="Price"
                          aria-label={`${v.options.join(" / ")} price (PHP)`}
                          valueCents={v.priceCents}
                          minCents={1}
                          min={0.01}
                          maxCents={100_000_000}
                          required
                          onCentsChange={(priceCents) =>
                            patch({
                              variants: p.variants.map((x) =>
                                x.id === v.id ? { ...x, priceCents: priceCents ?? 0 } : x,
                              ),
                            })
                          }
                        />
                      ),
                    },
                    {
                      key: "stock",
                      heading: "Stock",
                      render: (v) => (
                        <NumberField
                          label="Stock"
                          aria-label={`${v.options.join(" / ")} stock`}
                          min={0}
                          max={100000}
                          value={v.stock ?? ""}
                          hint="Leave blank for unlimited stock"
                          onChange={(e) =>
                            patch({
                              variants: p.variants.map((x) =>
                                x.id === v.id
                                  ? {
                                      ...x,
                                      stock: e.target.value === "" ? null : Number(e.target.value),
                                    }
                                  : x,
                              ),
                            })
                          }
                        />
                      ),
                    },
                    {
                      key: "remove",
                      heading: "Remove",
                      render: (v) => (
                        <Button
                          className="pay-remove-action"
                          variant="danger-ghost"
                          aria-label={`Remove ${v.options.join(" / ")}`}
                          onClick={() =>
                            patch({ variants: p.variants.filter((x) => x.id !== v.id) })
                          }
                        >
                          Remove
                        </Button>
                      ),
                    },
                  ]}
                />
              </div>
            </div>
          )}
        </Card>
        <Card id="pay-identity" title="Payer identity">
          <p>
            Student ID and full name are required. Enable only the extra details this collection
            needs.
          </p>
          <div className="pay-identity-table">
            <Table
              caption="Payer identity fields"
              rows={Object.keys(IDENTITY_FIELDS) as IdentityKey[]}
              rowKey={(key) => key}
              columns={[
                {
                  key: "field",
                  heading: "Field",
                  render: (key) => (
                    <div className="pay-identity-name">
                      <strong>{IDENTITY_FIELDS[key]}</strong>
                      {(key === "studentId" || key === "name") && (
                        <span className="pay-identity-locked">Always required</span>
                      )}
                    </div>
                  ),
                },
                {
                  key: "collect",
                  heading: "Collect",
                  render: (key) => {
                    const field = p.identityFields.find((f) => f.key === key),
                      fixed = key === "studentId" || key === "name";
                    return (
                      <CheckboxField
                        className="pay-inline-check pay-table-check"
                        label="Collect"
                        aria-label={`Collect ${IDENTITY_FIELDS[key]}`}
                        checked={!!field}
                        disabled={fixed}
                        onChange={(e) =>
                          patch({
                            identityFields: e.target.checked
                              ? [...p.identityFields, { key, required: false }]
                              : p.identityFields.filter((f) => f.key !== key),
                          })
                        }
                      />
                    );
                  },
                },
                {
                  key: "required",
                  heading: "Required",
                  render: (key) => {
                    const field = p.identityFields.find((f) => f.key === key),
                      fixed = key === "studentId" || key === "name";
                    return (
                      <CheckboxField
                        className="pay-inline-check pay-table-check"
                        label="Required"
                        aria-label={`Required: ${IDENTITY_FIELDS[key]}`}
                        checked={!!field?.required}
                        disabled={fixed || !field}
                        onChange={(e) =>
                          patch({
                            identityFields: p.identityFields.map((f) =>
                              f.key === key ? { ...f, required: e.target.checked } : f,
                            ),
                          })
                        }
                      />
                    );
                  },
                },
              ]}
            />
          </div>
        </Card>
        <PaymentOptions
          onImageBusyChange={uploads.onBusyChange}
          extraFields={p.extraFields}
          methods={p.methods}
          onExtras={(extraFields) => patch({ extraFields })}
          onMethods={(methods) => patch({ methods })}
        />
        <Card id="pay-privacy" title="Privacy notice">
          <TextareaField
            className="pay-editor-growing"
            label="Short privacy summary"
            value={p.privacySummary ?? ""}
            placeholder={DEFAULT_PRIVACY_SUMMARY}
            onChange={(e) => patch({ privacySummary: e.target.value })}
            maxLength={400}
            hint="Payers see this next to the privacy checkbox. Leave blank to use the sample text. Get council approval before opening this payable."
          />
          <FormGrid pairs>
            <SelectField
              label="Privacy action"
              value={p.privacyBasis ?? "consent"}
              hint="Use notice acknowledgement only when the institution has approved a legal basis other than consent."
              onChange={(e) =>
                patch({
                  privacyBasis: e.target.value as "consent" | "notice",
                  privacyApproved: false,
                })
              }
            >
              <option value="consent">Ask for consent</option>
              <option value="notice">Acknowledge notice</option>
            </SelectField>
          </FormGrid>
          <FormGrid pairs>
            <TextareaField
              className="pay-editor-growing"
              label="Why we can collect this data"
              aria-label="Approved basis and assistance route — Why we can collect this data"
              value={p.privacyBasisNotice ?? ""}
              onChange={(e) => patch({ privacyBasisNotice: e.target.value })}
              required={p.status === "open"}
              maxLength={1000}
              hint="State why the institution allows this collection, including any educational data. For example, explain how payers can ask for help, withdraw consent or appeal."
            />
            <TextareaField
              className="pay-editor-growing"
              label="Recipients and service providers"
              value={p.privacyRecipients ?? ""}
              onChange={(e) => patch({ privacyRecipients: e.target.value })}
              required={p.status === "open"}
              maxLength={1000}
              hint="Name the people and services allowed to receive the data, including hosting and database providers."
            />
            <TextField
              label="Full privacy notice URL"
              type="url"
              value={p.privacyNoticeUrl ?? ""}
              onChange={(e) => patch({ privacyNoticeUrl: e.target.value })}
              required={p.status === "open"}
              maxLength={1500}
              hint="Use a public HTTPS link. The notice should name the institution responsible, explain the purpose and rights, and say how to complain or withdraw consent."
            />
            <TextField
              label="Council privacy contact"
              value={p.privacyContact}
              onChange={(e) => patch({ privacyContact: e.target.value })}
              required={p.status === "open"}
              hint="Give the name of the person or council office responsible for privacy and a working email address or phone number."
              maxLength={500}
            />
          </FormGrid>
          <TextareaField
            className="pay-editor-growing"
            label="Retention and rights notice"
            value={p.retentionNotice}
            onChange={(e) => patch({ retentionNotice: e.target.value })}
            required={p.status === "open"}
            maxLength={1000}
            hint="Say how long you keep payment proofs and ledger entries, who supervises deletion, and how payers can exercise their rights."
          />
          <label className="pay-privacy-approval">
            <input
              type="checkbox"
              className="admin-kit-field__check"
              checked={p.privacyApproved === true}
              onChange={(e) => patch({ privacyApproved: e.target.checked })}
              required={p.status === "open"}
            />
            <span>
              The responsible institution approved why we collect this data, which fields we need,
              the full notice and how we supervise deletion.
              {p.status === "open" && (
                <span className="admin-kit-field__required" aria-hidden="true">
                  *
                </span>
              )}
            </span>
          </label>
        </Card>
        <Card id="pay-clearance" title="Clearance term association">
          <p>
            Optional. Choose the approved academic term for this payable and all its existing
            receipts.{" "}
            {p.pricing === "variants"
              ? "You can associate a payable with variants to a term. Only fixed-price payables qualify for automatic clearance review."
              : "Only fixed-price payables qualify for automatic clearance review."}
          </p>
          <FormGrid pairs>
            <SelectField
              label="Academic term for clearance"
              value={p.termId ?? ""}
              disabled={clearanceTerms === null}
              onChange={(e) => {
                const termId = e.target.value || null;
                patch({ termId, councilId: termId ? "fte-ssc" : null });
                setMappingConfirmed(false);
                if (saveError?.mapping) setSaveError(null);
              }}
            >
              <option value="">Unassigned to clearance</option>
              {p.termId && !clearanceTerms?.some((term) => term.id === p.termId) && (
                <option value={p.termId}>
                  Existing association: {p.termId} (not available in term list)
                </option>
              )}
              {clearanceTerms?.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.label} ({term.id})
                </option>
              ))}
            </SelectField>
          </FormGrid>
          {clearanceTerms === null && (
            <p role="status">
              Academic terms could not be loaded. You can save other edits and keep the current
              association.
            </p>
          )}
          {mappingChanged && (
            <CheckboxField
              className="pay-inline-check pay-approval-check"
              label="I confirm this entire payable and its existing receipts belong to the selected term, or should be unassigned. This change can block existing clearance policies."
              checked={mappingConfirmed}
              aria-invalid={saveError?.mapping}
              aria-describedby={saveError?.mapping ? "pay-editor-mapping-error" : undefined}
              onChange={(e) => {
                setMappingConfirmed(e.target.checked);
                if (saveError?.mapping) setSaveError(null);
              }}
            />
          )}
          {saveError?.mapping && (
            <p
              id="pay-editor-mapping-error"
              ref={saveAlert}
              role="alert"
              tabIndex={-1}
              className="pay-error"
            >
              {saveError.message}
            </p>
          )}
          <p className="pay-admin-hint">
            Clearance policies still need separate approval. Existing receipts and student clearance
            decisions stay as recorded.
          </p>
          {payable.id && (
            <p className="pay-admin-hint">
              Support reference ID <code>{payable.id}</code>
            </p>
          )}
        </Card>
      </fieldset>
      <div className="pay-editor-save">
        {saveError && !saveError.mapping && (
          <div className="pay-editor-save-error">
            <p ref={saveAlert} role="alert" tabIndex={-1} className="pay-error">
              {saveError.message}
            </p>
            {saveError.fieldId && (
              <Button onClick={() => document.getElementById(saveError.fieldId!)?.focus()}>
                Go to field
              </Button>
            )}
          </div>
        )}
        <div className="pay-editor-save-row">
          <p className="pay-editor-save-status" aria-live="polite">
            <strong>{busy && isDirty ? "Saving…" : editStatus}</strong>
            <span>{visibility}</span>
          </p>
          <div className="pay-admin-actions">
            <ButtonLink href={p.id ? `/admin/payments/${p.id}` : "/admin/payments"}>
              Cancel
            </ButtonLink>
            <Button
              type="submit"
              variant="primary"
              loading={busy}
              disabled={uploads.uploading || (savedStatus !== null && !isDirty)}
            >
              {saveLabel}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
  return (
    <div className="pay-admin-stack pay-editor-layout">
      <header className="pay-editor-header" ref={header}>
        {payable.id && (
          <div className="pay-editor-title-row">
            <h2 className="pay-editor-title">{p.title.trim() || payable.title}</h2>
            <PermanentDeleteButton
              target={{
                kind: "payable",
                id: payable.id,
                label: payable.title,
                version: payable.version,
                impact: deleteImpact
                  ? `${deleteImpact.submissions} ${deleteImpact.submissions === 1 ? "submission" : "submissions"}, ${money(deleteImpact.verifiedCents)} verified`
                  : "Submission and verified payment totals are currently unavailable.",
              }}
              disabled={busy || uploads.uploading}
              returnHref="/admin/payments"
            />
          </div>
        )}
        <nav aria-label="Payable form sections" className="pay-editor-jumps">
          <EditorSectionPicker
            sections={editorSections}
            active={activeSection}
            onJump={(id) => jumpToSection(id, true)}
          />
          {editorSections.map(({ id, label }) => (
            <a
              key={id}
              href={"#" + id}
              aria-current={activeSection === id ? "location" : undefined}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                jumpToSection(id);
              }}
            >
              {label}
            </a>
          ))}
        </nav>
      </header>
      {editor}
    </div>
  );
}
