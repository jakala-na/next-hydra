@registration @shopify-company @shopify-company-invitation
Feature: Shopify company member invitations

  Company administrators can invite a buyer to join their purchasing location.

  Scenario: A company administrator invites a buyer who can accept and join the location
    Given I am signed in as the company administrator
    When I select the company's purchasing location
    And I invite "Grace Hopper" as a Buyer
    Then a pending Company Member Invitation is shown for "Grace Hopper"
    When the invited person "Grace Hopper" accepts their invitation
    Then the Company Member "Grace Hopper" belongs to the selected location as a Buyer
