import { StatusChip } from "../ui/core";

export type SetupStepState = "done" | "next" | "ready" | "later";

export type SetupStep = {
  id: "roster" | "checklist" | "approve" | "records";
  title: string;
  detail: string;
  state: SetupStepState;
};

export type SetupProgressInput = {
  verifiedStudents: number | null;
  latestRevision: number | null;
  approvedRevision: number | null;
  liveRevision: number | null;
  liveIsLatestApproved: boolean;
  recordsCreated: boolean;
};

const STATE_LABEL: Record<SetupStepState, string> = {
  done: "Done",
  next: "Next",
  ready: "Ready",
  later: "Later",
};

const STATE_TONE = { done: "success", next: "info", ready: "info", later: "muted" } as const;

export function setupSteps(input: SetupProgressInput): SetupStep[] {
  const rosterDone = (input.verifiedStudents ?? 0) > 0;
  const checklistDone = input.latestRevision !== null;
  const anyLive = input.liveRevision !== null;
  const liveDone = anyLive && input.liveIsLatestApproved;
  const steps: Omit<SetupStep, "state">[] = [
    {
      id: "roster",
      title: "Import the student roster",
      detail: rosterDone
        ? `${input.verifiedStudents} verified ${input.verifiedStudents === 1 ? "student" : "students"} this term`
        : "No verified students yet",
    },
    {
      id: "checklist",
      title: "Build the clearance checklist",
      detail: checklistDone ? `Version ${input.latestRevision} saved` : "Not saved yet",
    },
    {
      id: "approve",
      title: "Approve it and make it live",
      detail: liveDone
        ? `Version ${input.liveRevision} is live`
        : input.approvedRevision !== null
          ? `Version ${input.approvedRevision} approved, not live yet`
          : input.liveRevision !== null
            ? `Version ${input.liveRevision} is live; newer version waits for approval`
            : "Waiting for approval",
    },
    {
      id: "records",
      title: "Create student clearance records",
      detail: input.recordsCreated
        ? "Records created"
        : anyLive
          ? "Creates missing records; existing records are kept"
          : "Available once a checklist is live",
    },
  ];
  const tracked = [rosterDone, checklistDone, liveDone];
  const firstOpen = tracked.indexOf(false);
  const trackedState = (index: number): SetupStepState =>
    tracked[index] ? "done" : index === firstOpen ? "next" : "later";
  return steps.map((step, index) => ({
    ...step,
    state:
      step.id === "records"
        ? input.recordsCreated
          ? "done"
          : anyLive
            ? "ready"
            : "later"
        : trackedState(index),
  }));
}

export function SetupProgress({ steps }: { steps: readonly SetupStep[] }) {
  const completed = steps.filter((step) => step.state === "done").length;
  return (
    <nav className="clearance-setup-progress" aria-label="Setup progress">
      <p className="clearance-setup-progress__summary">
        {completed === steps.length
          ? "Setup is complete. Officers review students and sign off from the desk once requirements are met."
          : `${completed} of ${steps.length} setup steps done`}
      </p>
      <ol className="clearance-setup-progress__list">
        {steps.map((step, index) => (
          <li
            key={step.id}
            className="clearance-setup-progress__step"
            data-state={step.state}
            aria-current={step.state === "next" ? "step" : undefined}
          >
            <a href={`#clearance-step-${step.id}`} className="clearance-setup-progress__link">
              <span className="clearance-setup-progress__number" aria-hidden="true">
                {step.state === "done" ? "✓" : index + 1}
              </span>
              <span className="clearance-setup-progress__text">
                <span className="clearance-setup-progress__title">{step.title}</span>
                <span className="clearance-setup-progress__detail">{step.detail}</span>
              </span>
              <StatusChip tone={STATE_TONE[step.state]}>{STATE_LABEL[step.state]}</StatusChip>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function StepHeading({
  step,
  number,
  headingRef,
}: {
  step: SetupStep;
  number: number;
  headingRef?: React.Ref<HTMLHeadingElement>;
}) {
  return (
    <div className="clearance-setup-step__header">
      <h2 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
        <span className="clearance-setup-step__eyebrow">Step {number}</span> {step.title}
      </h2>
      <StatusChip tone={STATE_TONE[step.state]}>{STATE_LABEL[step.state]}</StatusChip>
    </div>
  );
}
