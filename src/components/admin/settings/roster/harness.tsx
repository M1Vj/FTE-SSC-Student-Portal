"use client";
import { useState } from "react";
import { previewRosterImport } from "@/domain/student-roster-import";
import { checkRosterProfiles, type RosterProfile } from "@/domain/student-roster-profile";
import { StudentRosterSection } from "../student-roster-section";
import { Note } from "./parts";
import type { RosterBootstrapResult, RosterView } from "./request";
import { OperatorRequestError, type createOperatorClient } from "../../clearance/operator-client";

type Source = { studentId: string; name: string };
type Input = {
  rows: Source[];
  resolutions: {
    row: number;
    action: string;
    studentId?: string;
    reason: string;
    evidenceReference: string;
  }[];
  details?: { editing: boolean[]; profiles: (RosterProfile | null)[]; revision: number };
  expectedSourceDigest?: string;
};
const names = [
  "Mira Solano",
  "Nico Dela Peña",
  "Lia Castaño",
  "José A. Rivera",
  "Iris Serrano",
  "Renzo Flores",
  "Ángel Cruz",
  "Luz María Leonor del Rosario de la Peña Santos Villanueva",
  "Ina Pascual",
  "Noel Salazar",
];
const prior = { studentId: "21-2-90777", name: "Sample Earlier" };
// Invented IDs. Two saved students keep an older style, which must stay valid.
const olderIds: Record<number, string> = { 3: "19-00412", 8: "2019-0457" };
const sampleId = (index: number) =>
  olderIds[index] ?? `${22 + (index % 4)}-${1 + (index % 2)}-${90001 + index}`;
const programs = ["BSEd", "BEEd", "BTVTEd", "BPED"];
function createDemo(count: number): ReturnType<typeof createOperatorClient> {
  const sessionKey = crypto.randomUUID().replaceAll("-", "").repeat(2);
  const profiles: Record<string, RosterProfile> = {};
  const identities = Array.from({ length: count }, (_, index) => {
    const studentId = sampleId(index);
    const name = names[index % names.length] + " " + (1 + Math.floor(index / names.length));
    profiles[studentId] = {
      name,
      program: programs[index % 4],
      year: String(((index + Math.floor(index / 4)) % 4) + 1),
      archived: false,
    };
    return { name, studentId };
  });
  const roster = {
    revision: 1,
    identities,
    profiles,
    memberships: identities.map((row) => ({ termId: "demo", studentId: row.studentId })),
  };
  const boot: RosterBootstrapResult = {
    termId: "demo",
    termLabel: "Sample roster · First semester",
    templateId: "sample",
    roster,
  };
  let stage: RosterView | undefined;
  return async (action, _, payload = {}) => {
    if (action === "bootstrap" || action === "reload")
      return { sessionKey, result: structuredClone(boot) };
    if (action === "inspect_roster") return { sessionKey, result: stage ?? { status: "unknown" } };
    if (
      action === "abandon_roster" &&
      stage?.handle === payload.handle &&
      stage?.digest === payload.digest &&
      stage?.status === "review"
    ) {
      stage = undefined;
      return { sessionKey, result: { status: "expired" } };
    }
    if (action === "confirm_roster") {
      if (
        !stage ||
        stage.handle !== payload.handle ||
        stage.digest !== payload.digest ||
        !payload.reviewedExactIds ||
        !payload.confirmedImport
      )
        throw Error("Invalid confirmation");
      if (stage.status === "applied") return { sessionKey, result: stage };
      const before = identities.length;
      const saved = new Set(identities.map((student) => student.studentId));
      for (const { studentId, name, profile } of stage.rows ?? []) {
        if (!saved.has(studentId)) {
          identities.push(studentId === prior.studentId ? prior : { studentId, name });
          roster.memberships.push({ termId: "demo", studentId });
        }
        if (profile) profiles[studentId] = profile;
      }
      roster.revision++;
      const added = identities.length - before;
      stage = {
        handle: stage.handle,
        status: "applied",
        receipt: {
          revision: roster.revision,
          insertedIdentities: added,
          insertedMemberships: added,
          historicalReceipt: true,
        },
      };
      return { sessionKey, result: stage };
    }
    const input = payload.input as Input;
    const digest = "d".repeat(64);
    if (input.details && input.details.revision !== roster.revision)
      throw new OperatorRequestError("Refresh the sample roster.", 409);
    const decisions = new Map(input.resolutions.map((decision) => [decision.row, decision]));
    const retained = input.rows.flatMap((row, index) => {
      const decision = decisions.get(index + 1);
      return decision?.action === "exclude"
        ? []
        : [
            {
              ...row,
              name: row.name.trim(),
              studentId: decision?.studentId ?? row.studentId,
              sourceRow: index + 1,
              profile: input.details?.profiles[index] ?? undefined,
            },
          ];
    });
    const reviewed = previewRosterImport(retained, identities).map((row, index) => ({
      ...row,
      row: retained[index].sourceRow,
    }));
    checkRosterProfiles(
      reviewed,
      identities,
      input.details,
      new Set(input.resolutions.filter((d) => d.studentId !== undefined).map((d) => d.row)),
    );
    for (const [index, row] of reviewed.entries()) {
      const choice = decisions.get(row.row);
      const conflict =
        row.status === "new_id_candidate" &&
        row.normalizedId === prior.studentId &&
        previewRosterImport([row.input], [prior])[0].problems.includes("name_conflict");
      if (choice?.action === "same_student") {
        if (!choice.reason.trim() || !choice.evidenceReference.trim())
          throw new OperatorRequestError("Review this student ID again.", 400);
        if (!conflict) {
          row.status = "needs_review";
          row.problems.push("same_student_unneeded");
        }
        retained[index].profile ??= {
          name: retained[index].name,
          year: "",
          program: "",
          archived: false,
        };
      } else if (conflict) {
        row.status = "needs_review";
        row.problems.push("verified_name_conflict");
      }
    }
    const unresolvedCount = reviewed.filter((row) => row.problems.length).length;
    if (action === "preview_roster")
      return {
        sessionKey,
        result: {
          sourceDigest: digest,
          reviewed,
          excludedRows: input.resolutions
            .filter((decision) => decision.action === "exclude")
            .map((decision) => decision.row),
          candidateCount: reviewed.length - unresolvedCount,
          unresolvedCount,
        },
      };
    if (action !== "stage_roster" || input.expectedSourceDigest !== digest || unresolvedCount)
      throw new OperatorRequestError("Review the sample rows.", 400);
    const newMemberships = reviewed.filter((row) => row.status === "new_id_candidate").length;
    if (newMemberships + identities.length > 5000)
      throw new OperatorRequestError("This term is limited to 5,000 students.", 400);
    stage = {
      status: "review",
      confirmationAllowed: true,
      handle: String(payload.handle),
      digest,
      rows: retained.map((row) => ({ ...row, studentId: row.studentId.trim().toUpperCase() })),
      newMemberships,
    };
    return { sessionKey, result: stage };
  };
}

export function RosterHarness({ count, readOnly }: { count: number; readOnly: boolean }) {
  const [client] = useState(() => createDemo(count));
  return (
    <>
      <Note>
        <strong>Practice roster.</strong> Use sample details only. Changes reset when you reload or
        leave this page. Practice entries never reach the signing desk. Clearance setup requires a
        connected portal.
      </Note>
      <StudentRosterSection client={client} readOnly={readOnly} />
    </>
  );
}
