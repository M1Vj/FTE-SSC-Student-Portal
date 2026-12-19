/** Tracks one request separately from a dialog opening or an editable draft. */
export function createFeedbackSubmissionState() {
  let draftRevision = 0;
  let viewRevision = 0;
  let pending: { draftRevision: number; viewRevision: number } | null = null;
  return {
    draftChanged() {
      draftRevision += 1;
    },
    viewChanged() {
      viewRevision += 1;
    },
    begin() {
      if (pending) return null;
      pending = { draftRevision, viewRevision };
      return pending;
    },
    settle(request: { draftRevision: number; viewRevision: number }, success: boolean) {
      if (request !== pending) return null;
      pending = null;
      const resetDraft = success && request.draftRevision === draftRevision;
      return { resetDraft, closeDialog: resetDraft && request.viewRevision === viewRevision };
    },
  };
}
