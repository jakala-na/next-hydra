export const orderSubscription = {
  changes: [],
  messages: [
    {
      resourceTypeId: "order",
      types: [
        "OrderCreated",
        "OrderImported",
        "OrderPaymentStateChanged",
        "OrderPaymentAdded",
        "OrderShipmentStateChanged",
        "OrderStateChanged",
        "OrderEditApplied",
        "DeliveryAdded",
        "DeliveryItemsUpdated",
        "ParcelAddedToDelivery",
        "ParcelItemsUpdated",
        "ParcelTrackingDataUpdated",
      ],
    },
    {
      resourceTypeId: "payment",
      types: ["PaymentTransactionAdded", "PaymentTransactionStateChanged"],
    },
  ],
} as const;
