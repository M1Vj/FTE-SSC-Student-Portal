import {
  clearanceSignedDate,
  formatClearancePrintAmount,
  validateClearancePrintData,
  type ClearancePrintData,
} from "../../../domain/clearance-print";

/** Private snapshot only. Printing does not issue or sign a clearance. */
export function ClearancePrint({ data }: { data: ClearancePrintData }) {
  validateClearancePrintData(data);
  return (
    <article className="clearance-print" aria-label="Draft internal clearance slip">
      <header className="clearance-print__header">
        <p>Visayas State University · Faculty of Teacher Education</p>
        <h1>Internal clearance</h1>
        <p className="clearance-print__term">{data.termLabel}</p>
      </header>
      <p className="clearance-print__draft">
        <strong>DRAFT — NOT AN ISSUED CLEARANCE</strong>
        <br />
        For review only.
      </p>
      {data.review && (
        <section className="clearance-print__review" aria-label="Current clearance review">
          <p>
            <strong>System status: </strong>
            {data.review.status === "cleared"
              ? "All sign-offs complete"
              : data.review.status === "awaiting_signoffs"
                ? "Awaiting sign-offs"
                : "Needs review"}
          </p>
          <p>
            Checked at {data.review.checkedAt}. This is a point-in-time copy; later changes may
            invalidate it.
          </p>
        </section>
      )}
      <dl className="clearance-print__student">
        <div>
          <dt>Name</dt>
          <dd>{data.student.name}</dd>
        </div>
        <div>
          <dt>Student ID No.</dt>
          <dd>{data.student.id}</dd>
        </div>
        <div>
          <dt>Degree program &amp; year level</dt>
          <dd>{data.student.programAndYear}</dd>
        </div>
        <div>
          <dt>Faculty</dt>
          <dd>{data.student.faculty}</dd>
        </div>
      </dl>
      <div
        className="clearance-print__table-scroll"
        role="region"
        aria-label="Financial evidence table"
        tabIndex={0}
      >
        <table className="clearance-print__finances">
          <caption>Confirmed financial evidence at the time checked</caption>
          <thead>
            <tr>
              <th scope="col">Collectibles</th>
              <th scope="col">Balance</th>
              <th scope="col">Fines</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{formatClearancePrintAmount(data.finances.collectiblesCents)}</td>
              <td>{formatClearancePrintAmount(data.finances.balanceCents)}</td>
              <td>{formatClearancePrintAmount(data.finances.finesCents)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="clearance-print__note">
        Not recorded means no confirmed amount was supplied. It does not establish a debt, payment
        or absence. Manual verification does not change the original financial record.
      </p>
      {data.review && (
        <div
          className="clearance-print__table-scroll"
          role="region"
          aria-label="Requirement status table"
          tabIndex={0}
        >
          <table className="clearance-print__requirements">
            <caption>Requirement status at the time checked</caption>
            <thead>
              <tr>
                <th scope="col">Requirement</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.review.requirements.map((r) => (
                <tr key={r.id}>
                  <th scope="row">{r.label}</th>
                  <td>
                    {r.stale
                      ? "Needs fresh review"
                      : (
                          {
                            unknown: "Needs verification",
                            outstanding: "Outstanding",
                            satisfied: "Verified in system",
                            waived: "Waived",
                            manually_verified: "Manually verified",
                          } as const
                        )[r.status]}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <section className="clearance-print__signoffs" aria-label="Sign-offs">
        {data.signoffRoles.map((role, index) => {
          const signoff = data.review?.signoffs[index];
          return (
            <p className="clearance-print__signoff" key={role}>
              {data.signoffRoles.length > 1 && `${role} · `}
              {signoff?.status === "current"
                ? signoff.name && signoff.at
                  ? `Cleared by ${signoff.name} on ${clearanceSignedDate(signoff.at)}`
                  : "Sign-off recorded"
                : signoff?.status === "stale"
                  ? "Needs fresh review"
                  : "Awaiting sign-off"}
            </p>
          );
        })}
      </section>
      <footer className="clearance-print__footer">
        Draft reference: {data.caseId} · Revision {data.revision}
        <br />
        Contains student information. Share only with authorized recipients.
      </footer>
    </article>
  );
}
