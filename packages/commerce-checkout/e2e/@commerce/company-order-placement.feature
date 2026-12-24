@commerce @checkout @authenticated @web
Feature: Company Checkout Order Placement

  Rule: Net Terms Order placement

    Scenario: A Company Member places a Net 30 Order and consumes available credit
      Given Store "default-store" serves locale "en-US" in currency "USD"
      And deliveries to "US" have Shipping Options:
        | Shipping Option          | Price  | Currency |
        | Standard shipping method | 100.00 | USD      |
      And Product "A789 BC Deep Mining Excavator" has an available Product Variant in Store "default-store" priced at "16500.00" in currency "USD" with attributes:
        | Attribute | Value |
        | Model     | 2015  |
      And "Ada Lovelace" is a Company Member of "Analytical Engines" with the "Buyer" role
      And Company "Analytical Engines" has Net 30 with "20000.00" available to spend in currency "USD"
      And I am logged in as "Ada Lovelace"
      When Customer "Ada Lovelace" visits the PDP for Product "A789 BC Deep Mining Excavator"
      And the buyer selects the Product Variant with attributes:
        | Attribute | Value |
        | Model     | 2015  |
      And the buyer adds 1 unit of the selected Product Variant to their Cart
      And the buyer proceeds from the Cart to "Checkout"
      And Customer "Ada Lovelace" uses their Profile for "Contact"
      And "Delivery Details" offers the default Shipping Address for Company "Analytical Engines":
        | Field          | Value     |
        | Address line 1 | 1 E2E Way |
        | Address line 2 |           |
        | City           | New York  |
        | Postal code    | 10001     |
        | Region         | NY        |
        | Country        | US        |
      And Customer "Ada Lovelace" selects that Shipping Address and saves "Delivery Details"
      And the buyer selects Shipping Option "Standard shipping" for Delivery Group "Delivery 1"
      And the buyer saves Shipping Options
      And the buyer selects Payment Method "Net 30" and uses the Shipping Address for Billing
      And the buyer saves Payment Options
      And the buyer places the Order
      Then Order Confirmation shows one Order for "16500.00" in currency "USD"
      And Order Confirmation shows Payment Method "Net 30"
      And the Net 30 Payment records transactions:
        | Transaction   | State   |
        | Authorization | Success |
        | Charge        | Success |
      And Company "Analytical Engines" has a "16500.00" ledger debit in currency "USD" for the Order
      And Company "Analytical Engines" has "3500.00" available to spend in currency "USD"
