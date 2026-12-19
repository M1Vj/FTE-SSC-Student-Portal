# Admin UI kit

The admin UI kit lives in `src/components/admin/ui/` and is styled only inside `.admin-shell` by `styles/admin-kit.css`. It follows the shared public design tokens while keeping admin surfaces isolated from public routes.

## Page structure

Use `PageHeader` for a plain title and description, then `StatStrip` when a page needs up to four summary values. Put related controls and content in `Card`. `Toolbar` groups search, filters, actions, and result feedback; `DataTable` keeps rows available as cards on small screens. Use `Pagination` for multiple result pages and `FilterChips` for compact, mutually exclusive filters.

```tsx
<PageHeader
  title="Finances"
  description="Review expenses and reimbursements."
  primaryAction={<Button variant="primary">Add expense</Button>}
/>
<StatStrip items={stats} />
<Card title="Transactions">
  <Toolbar search={search} filters={filters} resultText="13 expenses" />
  <DataTable caption="Expenses" columns={columns} rows={rows} rowKey={(row) => row.id} empty={<EmptyState title="No expenses yet" />} />
</Card>
```

Use `TextField`, `TextareaField`, `SelectField`, `NumberField`, `MoneyField`, `DateField`, `FileField`, `SwitchField`, `CheckboxField`, and `RadioGroupField` for labelled inputs. Pair form errors with `ErrorSummary` and `FormActions`. A page with unsaved data should call `useUnsavedChangesGuard(dirty)` so shell navigation, kit-generated links, and `GuardedLink` show the Stay/Leave dialog. The guard also handles browser Back/Forward; use `GuardedLink` for additional client-side links on that page. When a mobile filter sheet closes because the viewport widens, focus returns to the now-visible search or filter control. Controlled `MoneyField` values refresh from their cents prop while idle and preserve the displayed value when editing starts. `FormActions` disables custom controls while saving. Dialogs and sheets use native `<dialog>` semantics. `ToastProvider` and `useToast()` handle temporary save feedback.

`FileField` treats `accept` as a picker hint and checks chosen or dropped files against it and `maxBytes`. Rejected files remain visible with an error but are removed from the native form input and are not reported as accepted. Upload handlers must still validate files on the server.

## Responsive rules

- Keep one page heading and one main action. Do not add hero cards or duplicate slogans.
- Keep search placeholders short; show active filters and result counts.
- Use 44px controls and 12px control corners. Chips use 10px corners.
- Tables turn into labelled cards below 768px. Keep all rows and meaningful columns visible.
- Toolbar filters move into a bottom sheet below 640px; at wider widths they remain visible beside the search and actions.
- Resizing above 640px closes an open mobile filter sheet and returns focus to a visible toolbar control.
- Page headers stack below 640px. Between 640px and 767px, tables use mobile cards while page actions and toolbar filters stay inline.
- Use `TestModeNotice` when writes are only local. The notice must not imply the data reached the live site.
- Respect dark theme tokens and reduced motion. Keep all admin selectors scoped to `.admin-shell`.

## Development showcase

`/admin/ui-kit` is an authenticated development showcase for kit states. It returns not found in production. It is a visual review surface, not a production page.
