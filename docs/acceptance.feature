Feature: Students inspect council transparency records

  Rule: Published facts have visible context

    Scenario: A student checks the current reported balance
      Given the sample Student Portal is open
      When the student views the home or funds page
      Then the opening amount, spent amount, and current balance are consistent
      And the reporting period, last update, source, and sample-data label are visible

    Scenario: A student reconciles the expense ledger
      Given the sample ledger contains eight expenses
      When the student totals the published expense rows
      Then the total is PHP 71,264.80
      And the opening amount minus expenses equals the displayed current balance

  Rule: Project visibility is honest

    Scenario: A student opens a completed project
      Given Project Basa is marked completed
      When the student follows its project link
      Then its description, objectives, budget, timeline, SDGs, status, evidence, and report are shown

    Scenario Outline: A student sees an unpublished project
      Given a project is marked <status>
      When the student views the project list
      Then its details are not interactive
      And the interface explains that details are not yet published

      Examples:
        | status   |
        | Ongoing  |
        | Proposed |

  Rule: Bounded details use responsive overlays

    Scenario: A student opens Project Basa quick view
      Given Project Basa is listed as a published project
      When the student activates its Quick view action
      Then a dialog named "Project Basa — Reading Corners for Future Teachers" shows the published project details
      And pressing Escape closes the dialog and restores focus to the Quick view action

    Scenario: A student previews Project Basa evidence without losing Quick view context
      Given the Project Basa Quick view dialog is open
      When the student activates the Sample Photo 1 evidence trigger
      Then a depth-two evidence preview opens while the Quick view dialog remains open but inert
      When the student closes the evidence preview
      Then focus returns to the exact Sample Photo 1 trigger in the Quick view dialog
      When the student closes the Quick view dialog
      Then focus returns to the Project Basa Quick view action

    Scenario: A student previews a sample document in a bounded overlay
      Given a sample document is listed
      When the student activates Preview
      Then a dialog says "Sample preview — no file is attached"
      And Close dismisses the dialog
      And Download shows a non-blocking no-file message without navigation

    Scenario: A student opens More navigation on a narrow phone
      Given a public page is open at 393x852 CSS pixels
      When the student activates More navigation
      Then a fixed bottom-sheet dialog titled "More navigation" shows Board team, Reports, and Council access
      And pressing Escape closes the sheet and restores focus to More navigation

  Rule: Admin prototype workflows stay local

    Scenario: An administrator previews an expense form
      Given the admin finances route is open
      When the administrator activates Log expense
      Then a dialog shows "Prototype only — changes are not saved"
      And Preview action closes the dialog with "Prototype action previewed; nothing was saved."

    Scenario: An administrator uses the compact admin information architecture
      Given the admin finances route is open at 393x852 CSS pixels
      When the administrator activates More navigation
      Then the fixed sheet shows Officers, Messages, and Return to public board
      And pressing Escape closes the sheet and restores focus to More navigation

  Rule: The interface remains usable by more people

    Scenario: A keyboard user navigates a page
      Given a public route is open
      When the user presses Tab from the top of the document
      Then a skip link can move focus to the main content
      And every interactive control has a visible focus indicator

    Scenario Outline: A student uses a narrow phone
      Given the viewport width is <width> CSS pixels
      When the student opens every public and administrative route
      Then no page has unintended horizontal overflow
      And visible interactive targets follow the 44 pixel project policy

      Examples:
        | width |
        | 320   |
        | 393   |

  Rule: Prototype actions do not mislead

    Scenario: A student previews a sample document
      Given a sample document is listed
      When the student activates Preview or Download
      Then a non-blocking message explains that the action is a prototype
      And no broken navigation occurs

    Scenario: A student selects anonymous feedback
      Given the feedback form is a non-persistent prototype
      When the student enables anonymous mode
      Then the name field is hidden
      And the page does not claim production-grade anonymity
