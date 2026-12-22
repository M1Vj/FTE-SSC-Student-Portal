/** No fixture records or claim that the council has not published its records. */
export function PublicDataUnavailable() {
  return (
    <div className="main-content" role="status">
      <h1>We can’t load the council’s records right now.</h1>
      <p>Please try again in a few minutes. If it keeps happening, tell an officer.</p>
    </div>
  );
}
