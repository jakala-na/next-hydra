@commerce @shopify-company
Feature: Shopify company purchasing

  Company buyers can select a location and check out using their Shopify account.

  Scenario: A company buyer selects a location and reaches Shopify Checkout as that buyer
    Given I am signed in as the company buyer through Shopify
    When I select the company's purchasing location
    And I open the Product Detail Page for "Trail jacket"
    And the buyer selects the Product Variant with attributes:
      | Attribute | Value |
      | Size      | M     |
      | Color     | Red   |
    And the buyer adds 1 unit of the selected Product Variant to their Cart
    Then the Cart is open with 1 unit of Product "Trail jacket"
    When I proceed to Checkout from the Cart
    Then Shopify Checkout shows 1 unit of Product "Trail jacket" with options:
      | Option | Value |
      | Size   | M     |
      | Color  | Red   |
    And Shopify Checkout shows the company buyer's email
