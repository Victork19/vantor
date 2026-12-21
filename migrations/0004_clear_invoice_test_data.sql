-- One-time cleanup of confirmed test invoice data.
PRAGMA foreign_keys = ON;
DELETE FROM payment_events;
DELETE FROM payments;
DELETE FROM invoice_items;
DELETE FROM invoices;
DELETE FROM clients;
DELETE FROM audit_logs
WHERE entity_type IN ('invoice', 'payment', 'client');
