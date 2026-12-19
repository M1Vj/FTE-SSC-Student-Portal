import { EmptyState } from "@/components/admin/ui";
import styles from "./hosted-account-notice.module.css";

// Guidance only: Sign out stays in the admin shell menus, which own the
// offline attendance check before the session ends.
export function ClearanceHostedAccountNotice() {
  return (
    <div role="status">
      <EmptyState
        variant="true-empty"
        announce={false}
        title="Sign in with your officer account"
        description="Clearance requires a hosted officer or primary administrator account. The built-in administrator login can't set up or sign clearance."
      >
        <ol className={styles.steps} aria-label="Switch accounts">
          <li className={styles.step}>
            <span className={styles.stepLead}>Sign out of the built-in administrator login:</span>
            <span className={styles.path}>
              <strong>On a computer:</strong> select your initial at the top right, then choose Sign
              out.
            </span>
            <span className={styles.path}>
              <strong>Or on a phone:</strong> tap More in the bottom bar, then Sign out under
              Account.
            </span>
          </li>
          <li className={styles.step}>
            If Sign out warns about unsynced attendance, choose Cancel and sync first.
          </li>
          <li className={styles.step}>
            Sign in with your officer or primary administrator account, then open Clearance.
          </li>
        </ol>
      </EmptyState>
    </div>
  );
}
