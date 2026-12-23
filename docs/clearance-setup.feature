Feature: Primary council admin sets up clearance before officer release
  Scenario: Setup is enabled independently
    Given an exact server-owned setup term and draft template
    And the officer desk release is disabled
    When the verified primary admin opens Clearance from the admin menu
    Then the setup link is available
    And no officer desk or signing authority is enabled

  Scenario: Setup requires explicit scoped authority
    Given an active hosted primary account with a current origin-bound cookie
    When its term read or configure grant is missing or revoked
    Then setup cannot read or mutate the term configuration

  Scenario: Student roster administration has its own page
    Given an active operator with explicit term read and configure grants
    When the operator manages the term student roster from the Student roster page at /admin/roster
    Then preview_roster, stage_roster, inspect_roster, confirm_roster, verified roster readback and single-transaction readRosterState() durable journal recovery are served by POST /api/admin/settings/roster
    And /admin/clearance/setup links to /admin/roster from "Student roster" in the intro and "Open student roster" in step 1 for authorized operators
    And the preserved PostgreSQL roster tables, privileged SQL routines and explicit grants share one verified term roster without duplicating student data
    And future attendance and payments roster integrations remain unimplemented in this change

  Scenario: Council admins and Clearance officers open the roster from the menu
    Given a council admin or an officer with the Clearance section
    When they choose Student roster, below Officers in the menu
    Then /admin/roster opens
    And an account without current roster operator access sees a notice and receives no student data
    And an officer without Clearance, including a Settings editor, has no menu item and gets notFound()

  Scenario: Old roster addresses keep working
    When someone opens /admin/settings/roster, /admin/settings?tab=roster or /admin/settings#student-roster
    Then the browser lands on /admin/roster

  Scenario: Roster recovery discovery uses scoped metadata
    Given an operator with current account and term authority
    When they bootstrap or reload the roster
    Then readRosterState() reads active unresolved handles for the fixed term and session in one bounded metadata query
    And inspecting a specific draft still reads and validates its retained rows

  Scenario: Durable identity changes refuse stale operations
    Given an operator request with a verified primary UUID and epoch
    When the hosted account is disabled or its epoch changes
    Then the stale request is refused
    And account and grant changes serialize with an admitted transaction

  Scenario: Policy and roster require deliberate confirmation
    Given exact student IDs verified in Settings and authoritative policy inputs for the fixed setup term
    When the operator saves a checklist draft in /admin/clearance/setup, confirms "I checked this exact checklist and the student roster", and clicks "Approve checklist"
    And the operator chooses "Use approved version N for this term" and clicks "Make checklist live"
    And the operator uses "Preview students" and "Show student IDs" to review the exact plan
    And the operator confirms "I checked these students and want to create their clearance records" and clicks "Create clearance records"
    Then only empty version-zero cases are initialized
    And no requirements are verified and no office is signed
    And saving a draft restores focus to "Step 2 Build the clearance checklist" while "Approve checklist" and "Make checklist live" stay disabled with unsaved edits
    And roster links require isSuperAdmin, Settings access, or hasRosterOperatorAccess(session)
    And deskAvailable gates the /admin/clearance breadcrumb and the "Open the signing desk" link to /admin/clearance?view=desk after record creation

  Scenario: Primary operators manage signing offices in setup
    Given a verified primary operator and enabled setup scope
    When the operator opens /admin/clearance/setup/offices
    Then the route redirects to /admin/clearance/setup#clearance-step-signers
    And the signing office panel is available in step 4 after a checklist goes live
    And the old route returns notFound() for non-primary operators or missing setup scope

  Scenario: Super administrators enter the signing desk with officer access
    Given the signing desk release is enabled
    When a super administrator with clearance officer access opens /admin/clearance
    Then "Open signing desk" links to /admin/clearance?view=desk and that URL opens the desk
    And absent or unverifiable officer access shows the overview without a desk link

  Scenario: Primary setup grants never become officer decisions
    Given a primary setup operator with explicit read and configure grants
    When signing, manual verification, override, revocation or resolver authority is requested
    Then no such capability is granted by the operator path

  Scenario: Uncertain writes preserve recovery
    Given a Clearance setup or student roster write whose response is lost
    When /admin/clearance/setup or /admin/roster is reopened in the same session
    Then the original operation can be inspected through setup recovery or durable journal recovery
    And it is never automatically replayed
    And "Check if the last create finished" checks the original request
    And when recover_initialization returns status "unknown", checking "I checked the existing records and want to clear this unfinished request without repeating it" enables "Clear unfinished request" to clear stale plan and confirmInit in addition to initId, initUnknown, confirmClearInit, and uncertain

  Scenario: Legacy setup session recovery stays safe across upgrade
    Given legacy session recovery state recorded under fte-clearance-setup:* before roster administration had its own page
    When the operator opens /admin/clearance/setup or /admin/roster after the upgrade
    Then valid configuration or initialization-only legacy entries remain usable and valid legacy rosterHandle entries migrate safely without replaying any operation
    And malformed, truncated, non-object, or invalid legacy fte-clearance-setup:* entries in sessionStorage preserve their exact bytes untouched and fail closed (storageReady=false, uncertain=true, mutation controls disabled with recovery-storage alert)
    And roster recovery proceeds on the Student roster page through the durable journal

  Scenario: Clearance setup endpoint enforces single-transaction bootstrap, method safety, and retired roster rejection
    Given a verified operator session for /api/admin/clearance/setup and /api/admin/settings/roster
    When a client requests bootstrap or reload on POST /api/admin/clearance/setup
    Then readSetupBootstrap() reads clearance_operator_context and clearance_configuration_lock inside one PostgreSQL operator transaction
    When a client sends preview_roster, stage_roster, inspect_roster, or confirm_roster to POST /api/admin/clearance/setup
    Then the server rejects the request with HTTP 400 without reading private context or mutating roster state
    And non-POST requests (GET, HEAD, PUT, PATCH, DELETE, OPTIONS) to /api/admin/clearance/setup or /api/admin/settings/roster return HTTP 405 with operatorResponseHeaders
    And student roster operations remain served exclusively by POST /api/admin/settings/roster

  Scenario: Empty verified roster summary blocks clearance policy approval
    Given an OperatorBootstrap payload for /admin/clearance/setup with non-PII rosterSummary reporting revision and verifiedStudentCount equal to 0
    When the operator opens /admin/clearance/setup with a saved policy draft
    Then no student identities or names are included in OperatorBootstrap.rosterSummary
    And the setup interface blocks policy approval and directs the operator to the roster workspace

  Scenario: Review flags problem rows before anything is saved
    Given added or edited students on the Student roster page
    When the officer selects Review and save with a missing or invalid student ID
    Then preview_roster returns needs_review for those rows and Save stays disabled
    And each flagged row offers a corrected ID or Exclude from this save, with a reason
    And Check corrections runs the review again before Save is available
    And a stage_roster 400 or 409 releases the recovery lock, while a 409 asks for a fresh review

  Scenario: Server-authoritative terminal non-applied roster handles clear recovery state, persist dismissal, and advance pendingHandles
    Given active pending roster handles surfaced in the roster workspace via single-transaction readRosterState()
    When inspect_roster returns status "expired" or "unknown" and the operator dismisses the expired or unrecorded save
    Then the handle is cleared from active pending recovery state, recorded in sessionStorage dismissedHandles, and immediately replaced by the next non-dismissed active handle in pendingHandles
    And Refresh list and remounts do not re-lock on dismissed handles
    And server pendingHandles readback returns only active unresolved handles for the scoped term

  Scenario: Unconfirmed pending roster handles stay locked until server-authoritative terminal resolution
    Given an unconfirmed or inspect_roster status "pending" roster handle in the roster workspace
    When the operator inspects recovery state with Check save result or Refresh list
    Then no client-side dismissal button or checkbox is offered for "pending" or "unconfirmed" handles
    And roster mutation controls remain locked until server inspection resolves the handle to "applied", "expired", or "unknown"

  Scenario: Sources are chosen deliberately from the authorized term
    Given a bounded payment and attendance catalog for the fixed setup term
    When the operator selects a labeled payment source
    Then the draft uses its exact source ID and catalog charge
    And selection does not approve policy or verify a student

  Scenario: Saved unavailable sources remain visible
    Given a saved source that is missing or has a changed charge
    When the operator opens its saved draft
    Then its previous mapping remains visible for review
    And a reviewed replacement or deliberate reselection is required

  Scenario: Legitimate setup activity preserves only the idle window
    Given a valid primary cookie within its absolute lifetime
    When a validated authorized setup operation succeeds
    Then its process-local idle activity is recorded
    And invalid, denied and foreign-origin operations do not renew it
    And absolute expiry remains unchanged
