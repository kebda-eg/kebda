-- Data integrity rules and query indexes. This migration adds schema only; no rows are inserted.
ALTER TABLE Categories
  ADD CONSTRAINT CK_Categories_SortOrder_NonNegative CHECK (SortOrder >= 0);

ALTER TABLE Products
  ADD CONSTRAINT CK_Products_PriceMinor_NonNegative CHECK (PriceMinor >= 0),
      CONSTRAINT CK_Products_SortOrder_NonNegative CHECK (SortOrder >= 0);

ALTER TABLE Orders
  ADD CONSTRAINT CK_Orders_Fulfillment CHECK (Fulfillment IN ('pickup', 'delivery')),
      CONSTRAINT CK_Orders_PaymentMethod CHECK (PaymentMethod IN ('cash', 'transfer')),
      CONSTRAINT CK_Orders_Status CHECK (Status IN
        ('pending', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'completed', 'cancelled')),
      CONSTRAINT CK_Orders_Totals_NonNegative CHECK
        (SubtotalMinor >= 0 AND DeliveryFeeMinor >= 0 AND TotalMinor = SubtotalMinor + DeliveryFeeMinor);

ALTER TABLE OrderItems
  ADD CONSTRAINT CK_OrderItems_Quantity_Positive CHECK (Quantity > 0),
      CONSTRAINT CK_OrderItems_UnitPrice_NonNegative CHECK (UnitPriceMinor >= 0);

CREATE INDEX IX_Products_Category_Availability_Sort
  ON Products (CategoryId, IsAvailable, SortOrder);

CREATE INDEX IX_Orders_Customer_CreatedAt
  ON Orders (CustomerId, CreatedAt DESC);

CREATE INDEX IX_Orders_Status_CreatedAt
  ON Orders (Status, CreatedAt DESC);

CREATE INDEX IX_Customers_Phone
  ON Customers (Phone);

CREATE INDEX IX_OrderItems_Order
  ON OrderItems (OrderId);
