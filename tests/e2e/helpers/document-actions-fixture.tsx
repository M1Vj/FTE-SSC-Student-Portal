import { createRoot } from "react-dom/client";
import { DocumentsLibrary } from "../../../src/components/public/documents-library";
import { ToastProvider } from "../../../src/components/ui/toast";
import { actionFixturePublication, actionFixtureTerm } from "../../fixtures/document-actions";

export function mount() {
  createRoot(document.getElementById("document-actions-fixture-root")!, {
    onUncaughtError(error) {
      document.body.dataset.fixtureError = String(error);
    },
  }).render(
    <ToastProvider>
      <DocumentsLibrary publication={actionFixturePublication} term={actionFixtureTerm} />
    </ToastProvider>,
  );
}
