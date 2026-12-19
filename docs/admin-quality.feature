Feature: Admin interactions preserve accessibility and validation boundaries

  # Passed in the 44-scenario Chromium sandbox batch on 2026-09-29.
  Rule: Motion does not extend interaction after dismissal

    Scenario: An administrator dismisses a popover with Escape
      Given the sort menu is open with normal motion enabled
      When the administrator presses Escape
      Then the closing panel becomes inert immediately
      And the trigger reports that the menu is closed
      And keyboard focus returns to the trigger
      And the exit animation finishes before the panel is removed

    Scenario: An administrator clicks another control outside a popover
      Given the sort menu is open
      When the administrator clicks the project search field
      Then the menu closes
      And focus remains in the search field

    Scenario: An administrator prefers reduced motion
      Given reduced motion is enabled
      When the administrator opens and closes a dialog or popover
      Then opening and closing animations are disabled
      And no animation duration delays dismissal
      And keyboard focus returns to the trigger after Escape

  Rule: Narrow layouts reflow without hiding controls

    Scenario: An administrator enlarges text on a narrow phone
      Given the UI kit is open at 320 CSS pixels wide
      When the administrator enlarges text to 200 percent
      Then the surface header and pagination controls wrap within the viewport
      And the document scrolls normally
      And every toolbar control remains usable

  # Dashboard layout regressions passed independently in the Chromium sandbox.
  Rule: Dashboard geometry follows the navigation state

    Scenario: An administrator views summary cards on a tablet
      Given the dashboard width is between 640 and 1023 CSS pixels
      Then the four summary cards form two balanced rows
      And both columns align and have equal widths

    Scenario: An administrator expands and collapses desktop navigation
      Given the dashboard width is at least 1024 CSS pixels
      When the administrator expands navigation
      Then all eight navigation labels are visible and fit their controls
      When the administrator collapses navigation
      Then the rail is 72 CSS pixels wide and the labels are hidden

  # Passed in the 13-case officer/motion Chromium batch on 2026-09-29.
  # All status mutations use the guarded Supabase-free sandbox.
  Rule: Officer status changes require a reason and preserve pending interaction

    Scenario: An administrator submits a reason shorter than ten characters
      Given the officer status confirmation is open
      When the administrator submits a short reason
      Then no status-change request is sent
      And the reason field is marked invalid and receives focus

    Scenario: A status change is still saving
      Given a valid reason has been submitted
      And the server response is held pending
      Then the reason and confirmation controls are disabled
      And repeated submission sends no additional request
      And Escape and the close control do not dismiss the pending confirmation
      And the parent officer panel remains open

    Scenario: An administrator undoes a completed status change
      Given normal motion or reduced motion is enabled
      When a status change completes successfully
      Then the confirmation closes after its result is committed
      And Undo is enabled and receives keyboard focus
      When the administrator selects Undo
      Then the original status is restored with an audit reason

  # Passed in the project editor Chromium sandbox workflow on 2026-09-29 UTC.
  Rule: Hiding project details requires an audit reason

    Scenario: An administrator hides public project details without a valid reason
      Given the public page or card details are visible
      When the administrator turns off their visibility and selects Save changes
      Then the reason field is marked invalid and receives focus
      And the administrator can supply a reason between ten and five hundred Unicode characters

    Scenario: Project details save but the visibility request fails
      Given an administrator has supplied a valid reason for hiding details
      When the project details save and the visibility request fails
      Then the selected visibility and reason remain in the editor
      And the notice explains that visibility still needs to be saved
      When the administrator retries Save changes
      Then visibility saves and survives reloading the editor

  # Passed in the 1057-test isolated unit suite on 2026-09-29.
  # Email scenarios are exercised with fake settings and a mocked transport.
  # No provider delivery or live database operation is part of these checks.
  Rule: All email callers share one sending validation boundary

    Scenario: An email contains invalid header characters
      Given a recipient or subject contains disallowed control characters
      When a caller requests email delivery
      Then an input error is returned before normalization can remove the characters
      And no sandbox message is recorded
      And the provider is not called

    Scenario: Persisted live settings contain an invalid sender
      Given the sender address is missing or malformed
      When a caller requests email delivery
      Then a sender input error is returned before provider delivery

    Scenario: A caller supplies malformed runtime email input
      Given required email fields are missing or have the wrong type
      When a caller requests email delivery
      Then an input error is returned without throwing

    Scenario: An administrator previews a valid message in the sandbox
      Given no sandbox sender address is configured
      When a valid message is requested with ordinary whitespace and body newlines
      Then the fallback display name is used only for the sandbox preview
      And body newlines and inline subject tabs are preserved
      And the provider is not called
