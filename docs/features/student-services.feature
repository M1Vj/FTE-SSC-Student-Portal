Feature: Public Student services entry points
  Owner decision: 25 October 2026

  Scenario: Open services share one compact section
    Given Payments and Attendance visibility are on
    And a collection and one explicitly linked event registration are open
    When a student visits the homepage
    Then one Student services section shows Payment, Attendance and Check a payment
    And Attendance links directly to that registration
    And no feature cards, icons or event lists appear

  Scenario: Multiple linked registrations
    Given more than one linked event registration is open
    When a student chooses Attendance
    Then the public events page opens

  Scenario: Nothing open or one store unavailable
    Given a service has no open entries or its store fails
    When a student visits the homepage
    Then that service action is absent
    And an enabled Payments service still offers Check a payment
    And the other service can remain available

  Scenario: Both visibility switches are off
    When a student visits the homepage
    Then Student services is absent

  Scenario: Stable public-event association
    Given an attendance event is explicitly linked to a public event
    And Attendance visibility is on and registration is open
    When a student visits that event page
    Then Get your attendance pass links to the linked registration
    And renaming the public event does not change the association
    And deleting the public event clears the association

  Scenario: Closed registration or disabled Attendance
    Given registration is closed or Attendance visibility is off
    When a student visits the public event page
    Then no attendance button or entrance guidance appears

  Scenario: Search indexing remains disabled
    Then payment and attendance routes remain noindex and outside the sitemap
