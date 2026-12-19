// Reads and draft changes have separate lifetimes. A fresh read can still
// be too old to replace a draft the officer has edited since it began.
export function createEmailSettingsReadGate() {
  let readVersion = 0;
  let draftVersion = 0;

  return {
    begin() {
      const read = ++readVersion;
      const draft = draftVersion;
      return {
        isCurrent: () => read === readVersion,
        canReplaceDraft: () => read === readVersion && draft === draftVersion,
      };
    },
    draftChanged() {
      draftVersion++;
    },
    invalidate() {
      readVersion++;
    },
  };
}
