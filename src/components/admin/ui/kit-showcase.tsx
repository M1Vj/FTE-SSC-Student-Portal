"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { InboxIcon, PlusIcon, ProjectsIcon } from "../../ui/icons";
import {
  AccessDenied,
  Button,
  ButtonLink,
  CheckboxField,
  ConfirmDialog,
  ConflictNotice,
  CorrectionBanner,
  DataTable,
  DateField,
  Dialog,
  DialogStack,
  EmptyState,
  ErrorSummary,
  FieldGroup,
  FileField,
  FilterMenu,
  FormActions,
  FormGrid,
  formatMoneyDisplay,
  GuardedLink,
  HistoryButton,
  HistoryView,
  IconButton,
  KeyFigures,
  KitEmptyState,
  LoadError,
  LoadingRegion,
  MoneyField,
  NumberField,
  PageToolbar,
  PaginationBar,
  PendingButton,
  RadioGroupField,
  ReasonDialog,
  RefreshingIndicator,
  ReviewCorrection,
  ScrollTable,
  SelectField,
  Skeleton,
  SortMenu,
  StatusChip,
  Surface,
  SwitchField,
  TextareaField,
  TextField,
  ToastButton,
  useAnnounce,
  useDialogStack,
  useUnsavedChangesGuard,
  useToast,
  type DataTableSort,
  type HistoryEvent,
} from "./index";
import { HelpTip } from "../help/help-tip";

function HistoryRetryExample() {
  const olderAttempts = useRef(0);
  const initialUnavailable = useRef(true);
  const [open, setOpen] = useState<"initial" | "older" | null>(null);
  const load = useCallback(
    async (cursor?: string | null) => {
      if (cursor) {
        if (++olderAttempts.current === 1)
          throw new Error("Older history is temporarily unavailable.");
        return { events: [FAKE_HISTORY[1]!], nextCursor: null };
      }
      if (open === "initial" && initialUnavailable.current)
        throw new Error("History is temporarily unavailable.");
      return { events: [FAKE_HISTORY[0]!], nextCursor: "older" };
    },
    [open],
  );
  return (
    <>
      <Button
        type="button"
        data-testid="kit-history-older-retry"
        onClick={() => {
          olderAttempts.current = 0;
          setOpen("older");
        }}
      >
        Open older history retry
      </Button>
      <Button
        type="button"
        data-testid="kit-history-initial-retry"
        onClick={() => {
          initialUnavailable.current = true;
          setOpen("initial");
        }}
      >
        Open initial history retry
      </Button>
      {open ? (
        <Dialog open onOpenChange={() => setOpen(null)} title="History retry example" size="sm">
          {open === "initial" ? (
            <Button
              onClick={() => {
                initialUnavailable.current = false;
              }}
            >
              Restore history availability
            </Button>
          ) : null}
          <HistoryView entityKind="record" entityId="kit-retry" load={load} />
        </Dialog>
      ) : null}
    </>
  );
}

type ShowcaseProject = {
  id: string;
  name: string;
  status: string;
  amount: string;
  updated: string;
};

const showcaseRows: readonly ShowcaseProject[] = [
  {
    id: "reading-corners",
    name: "Campus reading corners",
    status: "Ongoing",
    amount: "₱84,500.00",
    updated: "Sep 18, 2026",
  },
  {
    id: "accessibility",
    name: "Accessibility practice",
    status: "Published",
    amount: "₱42,000.00",
    updated: "Sep 12, 2026",
  },
  {
    id: "peer-learning",
    name: "Peer learning sessions",
    status: "Proposed",
    amount: "₱18,750.00",
    updated: "Sep 08, 2026",
  },
  {
    id: "portfolio-clinic",
    name: "Student portfolio clinic",
    status: "Ongoing",
    amount: "₱26,400.00",
    updated: "Sep 04, 2026",
  },
  {
    id: "project-basa",
    name: "Project Basa mobile library",
    status: "Published",
    amount: "₱63,200.00",
    updated: "Aug 29, 2026",
  },
  {
    id: "wellness-fair",
    name: "Student wellness fair",
    status: "Proposed",
    amount: "₱38,000.00",
    updated: "Aug 26, 2026",
  },
  {
    id: "study-circles",
    name: "First-year study circles",
    status: "Ongoing",
    amount: "₱12,600.00",
    updated: "Aug 22, 2026",
  },
];

const MANY_ROWS: readonly ShowcaseProject[] = Array.from({ length: 80 }, (_, index) => {
  const base = showcaseRows[index % showcaseRows.length]!;
  return { ...base, id: `${base.id}-${index + 1}`, name: `${base.name} ${index + 1}` };
});

function ShowcaseProjectStatus({ state }: { state: string }) {
  const domain = state === "Published" ? "expense" : "project-workflow";
  return (
    <StatusChip domain={domain} state={state}>
      {state}
    </StatusChip>
  );
}

const FAKE_HISTORY: HistoryEvent[] = [
  {
    id: "h1",
    label: "Voided",
    actor: "admin",
    at: "28 Sep 2026, 4:12 PM",
    reason: "Duplicate charge for the same vendor.",
  },
  { id: "h2", label: "Created", actor: "admin", at: "20 Sep 2026, 9:02 AM" },
];

const STATUS_OPTIONS = [
  { value: "Published", label: "Published", count: 23 },
  { value: "Ongoing", label: "Ongoing", count: 34 },
  { value: "Proposed", label: "Proposed", count: 22 },
];

const SORT_OPTIONS = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "name", label: "Name" },
];

export function KitShowcase() {
  return <KitShowcaseContent />;
}

function DialogExample({ open, setOpen }: { open: boolean; setOpen: (open: boolean) => void }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  return (
    <>
      <Button type="button" data-testid="kit-open-dialog" onClick={() => setOpen(true)}>
        Open dialog
      </Button>
      {/* A destructive confirmation: Cancel takes initial focus so a stray
          Enter can never confirm the destructive action. */}
      <Button
        type="button"
        data-testid="kit-open-confirm-danger"
        variant="danger-ghost"
        onClick={() => setConfirmOpen(true)}
      >
        Delete record
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Delete this record"
        description="This removes the record for good. You cannot undo this."
        confirmLabel="Delete"
        danger
        onConfirm={() => setConfirmOpen(false)}
      />
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Add project"
        description="The native dialog keeps keyboard focus inside while it is open."
        help="ui-kit.dialog"
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" variant="primary" onClick={() => setOpen(false)}>
              Save project
            </Button>
          </>
        }
      >
        <p>This dialog restores focus to its trigger after closing.</p>
      </Dialog>
    </>
  );
}

/**
 * Stack-view bodies live at module scope on purpose. A component defined
 * inside the parent is a new type on every render, so React remounts the
 * subtree and an unsaved draft is lost on each keystroke — exactly the
 * "keeps its draft" promise the view stack makes.
 */
function CorrectionDetailBody({
  title,
  onTitleChange,
  onCancel,
  onReview,
}: {
  title: string;
  onTitleChange: (value: string) => void;
  onCancel: () => void;
  onReview: () => void;
}) {
  return (
    <>
      <CorrectionBanner onCancel={onCancel} />
      <TextField
        id="kit-stack-correct-title"
        label="Project title"
        value={title}
        onChange={(event) => onTitleChange(event.target.value)}
      />
      <p className="adm-t-body">Locked items open a review step before anything saves.</p>
      <Button type="button" variant="primary" onClick={onReview}>
        Review correction
      </Button>
    </>
  );
}

function CorrectionReviewBody({
  title,
  onSave,
}: {
  title: string;
  onSave: (reason: string) => void;
}) {
  return (
    <ReviewCorrection
      changes={[{ label: "Title", from: "Campus reading corners", to: title }]}
      onSave={onSave}
    />
  );
}

function KitShowcaseContent() {
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [rejectedReasonOpen, setRejectedReasonOpen] = useState(false);
  const [corrected, setCorrected] = useState(false);
  const [correctOpen, setCorrectOpen] = useState(false);
  const [correctReview, setCorrectReview] = useState(false);
  const [correctTitle, setCorrectTitle] = useState("Campus reading corners");
  // The stacked view's body is invoked by the kit, which holds the closure
  // captured when the view was pushed. Reading live state through a ref keeps
  // that stored body in step with the page, so a typed draft is what renders.
  const correctTitleRef = useRef(correctTitle);
  const updateCorrectTitle = (next: string) => {
    correctTitleRef.current = next;
    setCorrectTitle(next);
  };
  const [correctSaved, setCorrectSaved] = useState<string | null>(null);
  const [stackOpen, setStackOpen] = useState(false);
  const dialogStack = useDialogStack();
  const announce = useAnnounce();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string[]>([]);
  const [updatedAfter, setUpdatedAfter] = useState<string | null>(null);
  const [sort, setSort] = useState<DataTableSort | null>({ key: "updated", dir: "desc" });
  const [sortValue, setSortValue] = useState("newest");
  const [page, setPage] = useState(1);
  const [dirty, setDirty] = useState(false);
  const [moneyCents, setMoneyCents] = useState<number | null>(8450000);
  const [fileFeedback, setFileFeedback] = useState("No file selected.");
  const notify = useToast();
  useUnsavedChangesGuard(dirty);

  function clearProjectFilters() {
    setStatus([]);
    setUpdatedAfter(null);
    setSearch("");
    setPage(1);
  }

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const matches = MANY_ROWS.filter(
      (row) =>
        (status.length === 0 || status.includes(row.status)) &&
        (query.length === 0 || row.name.toLowerCase().includes(query)),
    );
    if (sortValue === "name") return [...matches].sort((a, b) => a.name.localeCompare(b.name));
    const dateOrder = sortValue === "oldest" ? 1 : -1;
    return matches.sort((a, b) => dateOrder * (Date.parse(a.updated) - Date.parse(b.updated)));
  }, [search, status, sortValue]);
  const pageSize = 25;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const activeFilters = [
    ...(status.length > 0
      ? [
          {
            key: "status",
            label: `Status: ${status.length} selected`,
            onRemove: () => {
              setStatus([]);
              setPage(1);
            },
          },
        ]
      : []),
    ...(updatedAfter
      ? [
          {
            key: "updated-after",
            label: `Updated after ${updatedAfter}`,
            onRemove: () => {
              setUpdatedAfter(null);
              setPage(1);
            },
          },
        ]
      : []),
  ];

  const openStack = () => {
    dialogStack.reset({
      id: "correct-detail",
      title: "Correct campus library",
      history: (
        <HistoryButton
          entityKind="project"
          entityId="campus-library"
          load={async () => FAKE_HISTORY}
          onOpenHistory={() =>
            dialogStack.push({
              id: "correct-history",
              title: "History",
              body: (
                <HistoryView
                  entityKind="project"
                  entityId="campus-library"
                  load={async () => FAKE_HISTORY}
                />
              ),
            })
          }
        />
      ),
      body: () => (
        <CorrectionDetailBody
          title={correctTitleRef.current}
          onTitleChange={updateCorrectTitle}
          onCancel={() => setStackOpen(false)}
          onReview={() => {
            dialogStack.push({
              id: "correct-review",
              title: "Review correction",
              body: () => (
                <CorrectionReviewBody
                  title={correctTitleRef.current}
                  onSave={(reason) => {
                    setCorrectSaved(`${correctTitleRef.current} · ${reason}`);
                    setCorrectReview(false);
                    setStackOpen(false);
                  }}
                />
              ),
            });
            setCorrectReview(true);
          }}
        />
      ),
    });
    setStackOpen(true);
  };

  return (
    <div className="admin-kit-showcase">
      <div data-testid="kit-toolbar">
        <PageToolbar
          label="Showcase filters"
          search={{
            label: "Search projects",
            placeholder: "Search projects",
            value: search,
            onChange: (value) => {
              setSearch(value);
              setPage(1);
            },
            tourTarget: "records-search",
          }}
          filter={
            <FilterMenu
              dataTour="records-filter"
              groups={[
                {
                  id: "status",
                  label: "Status",
                  type: "checkbox",
                  options: STATUS_OPTIONS,
                  value: status,
                  defaultValue: [],
                  helpId: "ui-kit.status-filter",
                  onChange: (value) => {
                    setStatus(Array.isArray(value) ? value : [value]);
                    setPage(1);
                  },
                },
                {
                  id: "updated-after",
                  label: "Updated after",
                  type: "date",
                  daysWithItems: ["2026-09-30", "2026-10-05", "2026-10-15"],
                  value: updatedAfter,
                  defaultValue: null,
                  onChange: (value) => {
                    setUpdatedAfter(value);
                    setPage(1);
                  },
                },
              ]}
              onClear={() => {
                setStatus([]);
                setUpdatedAfter(null);
                setPage(1);
              }}
            />
          }
          sort={<SortMenu options={SORT_OPTIONS} value={sortValue} onChange={setSortValue} />}
          secondaryActions={[{ label: "Download CSV", onSelect: () => notify("Saved") }]}
          primary={
            <Button
              type="button"
              variant="primary"
              icon={<PlusIcon />}
              onClick={() => setProjectDialogOpen(true)}
            >
              Add project
            </Button>
          }
          activeFilters={activeFilters}
          onClearAll={clearProjectFilters}
        />
      </div>

      <div data-testid="kit-paged">
        <Surface
          header={{
            start: <span>{filtered.length} projects</span>,
            end: (
              <div data-testid="kit-figures">
                <KeyFigures
                  items={[
                    { label: "Balance", value: "₱145,000.00" },
                    { label: "Spent", value: "₱89,400.00" },
                    { label: "Semestral budget", value: "₱21,300.00" },
                  ]}
                />
              </div>
            ),
          }}
          footer={
            <PaginationBar
              page={safePage}
              pageCount={pageCount}
              total={filtered.length}
              pageSize={pageSize}
              onPageChange={setPage}
            />
          }
          variant="list"
        >
          <div data-tour="records-table">
            <ScrollTable<ShowcaseProject>
              caption="Showcase projects"
              columns={[
                {
                  key: "name",
                  header: "Project",
                  render: (row) => (
                    <>
                      <span className="adm-scroll-table__name">{row.name}</span>
                      <span className="adm-scroll-table__id">{row.id}</span>
                    </>
                  ),
                },
                {
                  key: "status",
                  header: "Status",
                  render: (row) => <ShowcaseProjectStatus state={row.status} />,
                },
                { key: "amount", header: "Budget", align: "end", render: (row) => row.amount },
                { key: "updated", header: "Updated", align: "end", render: (row) => row.updated },
              ]}
              rows={pageRows}
              rowKey={(row) => row.id}
              rowLabel={(row) => row.name}
              onRowOpen={(row) => notify(`Opening ${row.name}`)}
              mobile={{
                primary: (row) => row.name,
                meta: (row) => `${row.updated} · ${row.amount}`,
                trailing: (row) => <ShowcaseProjectStatus state={row.status} />,
              }}
              emptyState={
                <EmptyState
                  title="No matching projects"
                  description="Try changing the filters or search terms."
                />
              }
            />
          </div>
        </Surface>
      </div>

      <section className="admin-kit-showcase__section" aria-labelledby="kit-status-heading">
        <h2 id="kit-status-heading">
          Status chips <HelpTip id="shell.status" />
        </h2>
        <div className="admin-kit-showcase__row" data-testid="kit-chips">
          <StatusChip tone="positive">Published</StatusChip>
          <ShowcaseProjectStatus state="Proposed" />
          <StatusChip tone="danger">Voided</StatusChip>
          <StatusChip domain="event" state="draft">
            Draft
          </StatusChip>
          <ShowcaseProjectStatus state="Ongoing" />
          <StatusChip domain="project-visibility" state="shown">
            Shown
          </StatusChip>
          <StatusChip domain="project-visibility" state="hidden">
            Hidden
          </StatusChip>
        </div>
      </section>

      <section className="admin-kit-showcase__section" aria-labelledby="kit-dialog-heading">
        <h2 id="kit-dialog-heading">Dialog</h2>
        <div className="admin-kit-showcase__row">
          <DialogExample open={projectDialogOpen} setOpen={setProjectDialogOpen} />
          <HistoryRetryExample />
          <Button type="button" data-testid="kit-open-reason" onClick={() => setReasonOpen(true)}>
            Correct a record
          </Button>
          <span data-testid="kit-open-history">
            <HistoryButton entityKind="record" entityId="demo" load={async () => FAKE_HISTORY} />
          </span>
        </div>
        <ReasonDialog
          open={reasonOpen}
          onOpenChange={setReasonOpen}
          title="Correct this expense"
          summary={
            <p>
              This changes the published record. The reason is saved in the history with your name.
            </p>
          }
          confirmLabel="Save correction"
          tone="primary"
          onConfirm={() => {
            setCorrected(true);
            setReasonOpen(false);
          }}
        />
        {corrected ? <p data-testid="kit-corrected">Correction saved.</p> : null}
        {/* A save the server refuses: the kit must keep every typed character
            and show the failure inline instead of losing the draft. */}
        <Button
          type="button"
          variant="secondary"
          data-testid="kit-open-reason-rejected"
          onClick={() => setRejectedReasonOpen(true)}
        >
          Correct a record (save refuses)
        </Button>
        <ReasonDialog
          open={rejectedReasonOpen}
          onOpenChange={setRejectedReasonOpen}
          title="Correct a locked record"
          summary={<p>The server refuses this save while corrections are switched off.</p>}
          confirmLabel="Save correction"
          tone="danger"
          onConfirm={() => {
            throw new Error("Corrections are turned off in Settings.");
          }}
        />
        <div className="admin-kit-showcase__row">
          <Button type="button" variant="secondary" onClick={openStack}>
            Open detail dialog
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setCorrectOpen(true);
              setCorrectReview(false);
              setCorrectSaved(null);
            }}
          >
            Correct a project
          </Button>
        </div>
        <DialogStack open={stackOpen} onOpenChange={setStackOpen} stack={dialogStack} />
        <Dialog
          open={correctOpen}
          onOpenChange={setCorrectOpen}
          title="Correct this project"
          size="md"
        >
          <CorrectionBanner onCancel={() => setCorrectOpen(false)} />
          {!correctReview ? (
            <>
              <TextField
                id="kit-correct-title"
                label="Project title"
                value={correctTitle}
                onChange={(event) => updateCorrectTitle(event.target.value)}
              />
              <div className="admin-kit-showcase__row">
                <Button type="button" variant="primary" onClick={() => setCorrectReview(true)}>
                  Review correction
                </Button>
              </div>
            </>
          ) : (
            <ReviewCorrection
              changes={[
                { label: "Project title", from: "Campus reading corners", to: correctTitle },
              ]}
              onSave={(reason) => {
                setCorrectSaved(reason);
                setCorrectOpen(false);
                announce("Correction saved");
              }}
            />
          )}
        </Dialog>
        {correctSaved !== null ? (
          <p data-testid="kit-correction-saved">Correction saved with reason.</p>
        ) : null}
      </section>

      <section className="admin-kit-showcase__section" aria-labelledby="kit-geometry-heading">
        <h2 id="kit-geometry-heading">Tall table (geometry)</h2>
        <div data-testid="kit-geometry-table">
          <Surface variant="list">
            <ScrollTable<ShowcaseProject>
              caption="All showcase projects"
              columns={[
                { key: "name", header: "Project", render: (row) => row.name },
                { key: "status", header: "Status", render: (row) => row.status },
              ]}
              rows={filtered}
              rowKey={(row) => `all-${row.id}`}
              rowLabel={(row) => row.name}
              mobile={{ primary: (row) => row.name, meta: (row) => row.status }}
              emptyState={<EmptyState title="No projects" description="Nothing here yet." />}
            />
          </Surface>
        </div>
      </section>

      <section className="admin-kit-showcase__section" aria-labelledby="kit-buttons-heading">
        <h2 id="kit-buttons-heading">Buttons</h2>
        <div className="admin-kit-showcase__row">
          <Button variant="primary">Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Button variant="danger-ghost">Delete</Button>
          <Button size="sm">Small</Button>
          <Button
            icon={
              <svg
                viewBox="0 0 16 16"
                width="16"
                height="16"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              >
                <path d="M8 3v10M3 8h10" />
              </svg>
            }
          >
            With icon
          </Button>
          <Button loading>Saving…</Button>
          <Button disabled>Disabled</Button>
          <ButtonLink href="/admin" variant="secondary">
            Button link
          </ButtonLink>
          <IconButton
            label="More actions"
            icon={
              <svg
                viewBox="0 0 16 16"
                width="16"
                height="16"
                aria-hidden="true"
                fill="currentColor"
              >
                <circle cx="3" cy="8" r="1.4" />
                <circle cx="8" cy="8" r="1.4" />
                <circle cx="13" cy="8" r="1.4" />
              </svg>
            }
          />
        </div>
      </section>

      <section className="admin-kit-showcase__section" aria-labelledby="kit-fields-heading">
        <h2 id="kit-fields-heading">Fields</h2>
        <FormGrid pairs>
          <TextField
            id="kit-empty-name"
            label="Project title"
            required
            maxLength={80}
            placeholder="Enter a project title"
          />
          <TextField
            id="kit-filled-name"
            label="Filled title"
            defaultValue="Campus reading corners"
            maxLength={80}
          />
          <TextField
            id="kit-error-email"
            label="Contact email"
            type="email"
            defaultValue="not-an-email"
            error="Enter a valid email address."
          />
          <TextField
            id="kit-disabled-name"
            label="Disabled field"
            defaultValue="Read only value"
            disabled
          />
          <TextareaField
            id="kit-summary"
            label="Project summary"
            hint="Share a short public description."
            defaultValue="A quiet place to read between classes."
            maxLength={180}
          />
          <TextareaField
            id="kit-error-note"
            label="Internal note"
            error="Add a note before saving."
          />
          <SelectField id="kit-term" label="Academic term" required defaultValue="2026-2027-first">
            <option value="2026-2027-first">2026–2027 First Semester</option>
            <option value="2026–2027-second">2026–2027 Second Semester</option>
          </SelectField>
          <SelectField id="kit-error-select" label="Status with error" error="Choose a status.">
            <option value="">Choose status</option>
            <option value="published">Published</option>
          </SelectField>
          <NumberField id="kit-number" label="Participant count" min={0} placeholder="0" />
          <MoneyField
            id="kit-money"
            label="Budget"
            helpId="ui-kit.budget"
            valueCents={moneyCents}
            onCentsChange={setMoneyCents}
          />
          <p className="adm-t-body" data-testid="kit-money-display">
            Display: {formatMoneyDisplay(moneyCents)}
          </p>
          <Button
            type="button"
            variant="secondary"
            data-testid="kit-update-money"
            onClick={() => setMoneyCents(7500000)}
          >
            Set budget to ₱75,000.00
          </Button>
          <DateField id="kit-date" label="Review date" defaultValue="2026-10-15" />
          <div>
            <FileField
              id="kit-file"
              label="Supporting document"
              accept="application/pdf,image/*"
              maxBytes={1024}
              onFilesChange={(files) => setFileFeedback(`${files.length} accepted`)}
            />
            <p className="adm-t-meta" data-testid="kit-file-feedback" aria-live="polite">
              {fileFeedback}
            </p>
          </div>
          <CheckboxField
            id="kit-checkbox"
            label="Keep as draft"
            hint="Only admins can see drafts."
          />
          <SwitchField id="kit-switch" label="Show on the Student Portal" defaultChecked />
          <RadioGroupField
            id="kit-radio"
            name="kit-visibility"
            label="Visibility"
            defaultValue="public"
            options={[
              { value: "public", label: "Public", description: "Visible to visitors." },
              { value: "admin", label: "Admin only", description: "Visible to board officers." },
            ]}
          />
          <RadioGroupField
            id="kit-radio-segmented"
            name="kit-attendance"
            label="Attendance"
            variant="segmented"
            helpId="ui-kit.correction"
            defaultValue="present"
            options={[
              { value: "present", label: "Present" },
              { value: "late", label: "Late" },
              { value: "absent", label: "Absent" },
            ]}
          />
        </FormGrid>
      </section>

      <section className="admin-kit-showcase__section" aria-labelledby="kit-data-table-heading">
        <h2 id="kit-data-table-heading">Data table</h2>
        <div className="admin-kit-showcase__table-wrap">
          <DataTable<ShowcaseProject>
            caption="Sample projects"
            columns={[
              {
                key: "name",
                header: "Project",
                primary: true,
                sortable: true,
                cell: (row) => row.name,
              },
              {
                key: "status",
                header: "Status",
                cell: (row) => <ShowcaseProjectStatus state={row.status} />,
              },
              { key: "amount", header: "Budget", align: "right", cell: (row) => row.amount },
              { key: "updated", header: "Updated", sortable: true, cell: (row) => row.updated },
            ]}
            rows={showcaseRows}
            rowKey={(row) => row.id}
            rowHref={(row) => `/admin/projects/${row.id}`}
            sort={sort}
            onSortChange={(key, dir) => setSort({ key, dir })}
          />
        </div>
      </section>

      <section className="admin-kit-showcase__section" aria-labelledby="kit-states-heading">
        <h2 id="kit-states-heading">Shared states</h2>
        <div className="admin-kit-showcase__row">
          <ToastButton message="Saved">Show toast</ToastButton>
          <Button type="button" variant="ghost" onClick={() => notify("Kit notification")}>
            Trigger toast hook
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => announce("12 projects match the current filters.")}
          >
            Announce count
          </Button>
          <StatusChip tone="positive">Published</StatusChip>
        </div>
        <FieldGroup title="Loading and refresh">
          <LoadingRegion label="Loading projects" />
          <RefreshingIndicator label="Refreshing…" />
        </FieldGroup>
        <FieldGroup title="Empty">
          <KitEmptyState
            variant="true-empty"
            title="No projects yet"
            body="Add the first project for this term."
            icon={<ProjectsIcon />}
            action={
              <Button type="button" onClick={() => setProjectDialogOpen(true)}>
                Add sample project
              </Button>
            }
          />
          <KitEmptyState
            variant="no-matches"
            title="No matches"
            body="Try a different search or reset the filters."
            icon={<InboxIcon />}
            action={
              <Button
                type="button"
                onClick={() => {
                  clearProjectFilters();
                  notify("Project filters cleared");
                }}
              >
                Reset filters
              </Button>
            }
          />
        </FieldGroup>
        <FieldGroup title="Failure and access">
          <LoadError what="projects" onRetry={() => notify("Retrying…")} />
          <AccessDenied />
          <ConflictNotice onReload={() => notify("Reloaded")} />
          <p>Reloading discards unsaved edits.</p>
        </FieldGroup>
        <div className="admin-kit-showcase__row">
          <PendingButton pending={false} pendingLabel="Saving project…">
            Save project
          </PendingButton>
          <PendingButton pending pendingLabel="Saving project…">
            Save project
          </PendingButton>
          <span>Saving…</span>
        </div>
        <EmptyState
          title="No matching projects"
          description="Try changing the filters or search terms."
          icon={<InboxIcon />}
        >
          <Button type="button" variant="secondary">
            Clear filters
          </Button>
        </EmptyState>
        <Skeleton label="Loading project summary" />
        <ErrorSummary
          errors={[
            {
              id: "kit-error-email",
              label: "Contact email",
              message: "Enter a valid email address.",
            },
            { id: "kit-radio", label: "Visibility", message: "Choose visibility." },
          ]}
        />
      </section>

      <section className="admin-kit-showcase__section" aria-labelledby="kit-guarded-heading">
        <h2 id="kit-guarded-heading">Guarded navigation</h2>
        <p>{dirty ? "This example has unsaved changes." : "This example is saved."}</p>
        <div className="admin-kit-showcase__row">
          <Button
            data-testid="kit-dirty-toggle"
            type="button"
            variant="secondary"
            onClick={() => setDirty((current) => !current)}
          >
            {dirty ? "Mark saved" : "Mark dirty"}
          </Button>
          <GuardedLink
            data-testid="kit-guarded-link"
            href="/admin/ui-kit?destination=example"
            isDirty={dirty}
            onLeave={() => setDirty(false)}
          >
            Leave this page
          </GuardedLink>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setDirty(false);
          }}
        >
          <FormActions
            dirty={dirty}
            onCancel={() => setDirty(false)}
            primaryLabel="Save example"
            secondary={
              <Button type="button" variant="ghost" onClick={() => notify("Saved")}>
                Preview
              </Button>
            }
          />
        </form>
      </section>
    </div>
  );
}
