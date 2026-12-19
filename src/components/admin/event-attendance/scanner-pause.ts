// A cancelled sign-out releases only the temporary sign-out pause.
// Authorization stays denied until a new scanner session is opened.
export function createScannerPause() {
  let accessDenied = false;
  let signingOut = false;

  return {
    denyAccess() {
      accessDenied = true;
    },
    setSigningOut(value: boolean) {
      signingOut = value;
    },
    isBlocked() {
      return accessDenied || signingOut;
    },
  };
}
