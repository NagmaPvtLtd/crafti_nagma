-- Existing order items that already carry an extra charge were accepted by the manager.

UPDATE order_items
SET personalization_status = 'accepted'
WHERE extra_charges > 0;
