/** No fixture records or claim that the council has not published its records. */
export function PublicDataUnavailable() {
  return (
    <div className="main-content" role="status">
      <h1>Public records are temporarily unavailable.</h1>
      <p>Please try again later or contact the council for help.</p>
    </div>
  );
}
