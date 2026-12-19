Feature: Clearance access and sign-off from officer accounts
  Scenario: A Clearance account runs setup and signs when requirements are met
    Given an active officer account has the Clearance section and no legacy access or signing grants
    When the officer opens setup, makes the reviewed checklist live and creates records
    Then setup completes without officer approval
    When the officer signs a student whose requirements are satisfied
    Then the student is cleared and the audit records the actor and review reason
    And the desk and print projection show the recorded officer name and time

  Scenario: A missing section denies access immediately
    Given an authenticated officer has no Clearance section
    Then the desk and setup pages, HTTP handlers and SQL decision reject the officer
    Given an officer previously opened clearance but has since lost the section
    Then the next request is rejected even with the existing session

  Scenario: Scope and authentication remain required
    Given an unauthenticated request or a mismatched term or council
    Then clearance is refused
    Given a verified durable primary administrator
    Then their normal session opens the desk and setup

  Scenario: Legacy clearances still require every stored sign-off
    Given a previously approved configuration contains two sign-off roles
    When a Clearance account signs the first role
    Then the student is still awaiting sign-off
    When the same account signs the second role
    Then the student is cleared and the original configuration and digest are preserved

  Scenario: Unmet requirements prevent sign-off
    Given a student has an unmet requirement
    When the officer attempts to sign
    Then no case change or sign-off audit entry is written

  Scenario: Unconfirmed work retains the original request
    Given a mounted original operation is pending or has an unknown outcome
    When the officer tries to change student pages
    Then the change is blocked until a fresh fence inspection and projection reconcile it
    And reopening the desk discovers the original durable per-case fence
    And the original decision is never automatically replayed

  Scenario: Revocation preserves history
    Given an officer's own recorded sign-off or a verified hosted primary administrator
    When the officer selects the signature and supplies a reason and explicit confirmation
    Then current origin, session, capability, evaluation, version and durable fence checks apply
    And an atomic revocation appends audit history preserving the original signature
    And lost responses keep the student locked until read-only reconciliation

  Scenario: Setup has four steps and the retired endpoint cannot edit access
    Given the current clearance setup page
    Then it shows roster, checklist, approval and publishing, and record creation
    And no signing-office configuration is visible
    When a primary operator uses the old setup link
    Then the original access gates run and the page redirects to current setup
    And the retired API has no handler and the retired SQL RPC is absent

  Scenario: Signer attribution survives profile changes
    Given a signed clearance with a signer name captured in the audit
    When the signer's profile is renamed
    Then the clearance slip shows the original signer name
    And legacy signatures without a stored name show "Clearance officer"

  Scenario: Roster preview does not reveal directory entries outside the term
    Given a file references matching, conflicting and unknown student identities outside the active term roster
    When a Clearance officer previews the file
    Then all those rows have the same neutral status
    And the server checks global identity consistency during explicit confirmation

  Scenario: Exceptional actions belong to hosted primary administrators
    Given a Clearance officer with superseded override, revoke, verification or resolution grants
    Then the stored grants confer no exceptional authority
    Given a hosted primary administrator with a current session
    Then they may exercise those powers where the clearance policy allows them

  Scenario: Env-only accounts cannot open operational Clearance
    Given an env-only super administrator
    Then Clearance is hidden from their navigation
    And direct overview and setup visits explain the hosted account requirement

  Scenario: The clearance migration preserves the prior College removal
    Given the College removal migration runs before Clearance access is changed
    Then the final scoped reader requires the Clearance section or hosted primary authority in the bound term
    And scoped source payloads do not contain a College field
