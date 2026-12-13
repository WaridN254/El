ALTER TABLE pending_subscription_checkouts
  ADD COLUMN merchant_reference varchar(50),
  ADD COLUMN expected_amount_minor numeric(14, 0),
  ADD CONSTRAINT pending_checkout_expected_amount_positive
    CHECK (expected_amount_minor > 0);
