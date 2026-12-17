@registration @merchant-center
Feature: Merchant Center registration approvals

  A reviewer in Merchant Center can approve a company registration and issue an onboarding invitation.

  Scenario: A Merchant Center reviewer approves a company registration
    Given a company has applied to register
    When I approve the company registration in Merchant Center
    Then the registration is approved and awaiting onboarding
