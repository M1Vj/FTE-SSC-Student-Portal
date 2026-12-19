import "server-only";
import {
  projectConfigurationEnvelope,
  type ClearanceConfigurationDraft,
} from "../../domain/clearance-configuration";
import { validateClearanceSourcePlan } from "./source-plan";
/** No persistence or authorization. Caller must resolve trusted IDs/policy before publication. */
export function validateConfigurationDraft(draft: ClearanceConfigurationDraft) {
  const envelope = projectConfigurationEnvelope(draft);
  validateClearanceSourcePlan(envelope.template);
  return envelope;
}
