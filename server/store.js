const { DatabaseSync } = require('node:sqlite');
const { mkdirSync } = require('node:fs');
const { dirname } = require('node:path');
const { runMigrations } = require('./migrations');
const { initializeRoleGrants } = require('./identity/role-grants');
function openStore(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;`);
  runMigrations(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,password TEXT NOT NULL,role TEXT NOT NULL,verified INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS listings(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES users(id),payload TEXT NOT NULL,approved INTEGER NOT NULL DEFAULT 0,available INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS bookings(id TEXT PRIMARY KEY,customer_id TEXT NOT NULL REFERENCES users(id),listing_id TEXT NOT NULL REFERENCES listings(id),tier TEXT NOT NULL,amount INTEGER NOT NULL,status TEXT NOT NULL,scheduled_at TEXT NOT NULL,driver_id TEXT REFERENCES users(id),created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY,booking_id TEXT UNIQUE NOT NULL REFERENCES bookings(id),amount INTEGER NOT NULL,status TEXT NOT NULL,reference TEXT UNIQUE,verified_by TEXT REFERENCES users(id),verified_at TEXT);
    CREATE TABLE IF NOT EXISTS payment_references(\n      reference TEXT PRIMARY KEY,\n      kind TEXT NOT NULL,\n      entity_id TEXT NOT NULL,\n      amount INTEGER NOT NULL CHECK(amount>=0),\n      currency TEXT NOT NULL,\n      created_at TEXT NOT NULL\n    );\n    CREATE TABLE IF NOT EXISTS financial_ledger_events(\n      id TEXT PRIMARY KEY,\n      event_type TEXT NOT NULL,\n      kind TEXT NOT NULL,\n      entity_id TEXT NOT NULL,\n      reference TEXT,\n      amount INTEGER NOT NULL CHECK(amount>=0),\n      currency TEXT NOT NULL,\n      direction TEXT NOT NULL CHECK(direction IN ('CREDIT','DEBIT')),\n      provider TEXT NOT NULL,\n      created_at TEXT NOT NULL,\n      UNIQUE(event_type,kind,entity_id)\n    );\n    CREATE TABLE IF NOT EXISTS reconciliation_records(\n      id TEXT PRIMARY KEY,\n      ledger_event_id TEXT UNIQUE NOT NULL REFERENCES financial_ledger_events(id),\n      expected_amount INTEGER NOT NULL CHECK(expected_amount>=0),\n      observed_amount INTEGER CHECK(observed_amount>=0),\n      currency TEXT NOT NULL,\n      status TEXT NOT NULL,\n      discrepancy INTEGER,\n      evidence_ref TEXT,\n      reconciled_by TEXT REFERENCES users(id),\n      reconciled_at TEXT,\n      created_at TEXT NOT NULL\n    );\n    CREATE TABLE IF NOT EXISTS provider_settlements(\n      id TEXT PRIMARY KEY,\n      provider TEXT NOT NULL,\n      provider_settlement_id TEXT NOT NULL,\n      reference TEXT NOT NULL,\n      amount INTEGER NOT NULL CHECK(amount>=0),\n      currency TEXT NOT NULL,\n      settled_at TEXT NOT NULL,\n      evidence_ref TEXT NOT NULL,\n      payload_hash TEXT NOT NULL,\n      ledger_event_id TEXT REFERENCES financial_ledger_events(id),\n      reconciliation_status TEXT NOT NULL,\n      created_at TEXT NOT NULL,\n      UNIQUE(provider,provider_settlement_id)\n    );\n    CREATE TABLE IF NOT EXISTS payment_intents(\n      id TEXT PRIMARY KEY,\n      payment_kind TEXT NOT NULL,\n      payment_id TEXT NOT NULL,\n      provider TEXT NOT NULL,\n      amount INTEGER NOT NULL CHECK(amount>=0),\n      currency TEXT NOT NULL,\n      customer_contact TEXT NOT NULL,\n      idempotency_key TEXT NOT NULL UNIQUE,\n      correlation_id TEXT UNIQUE NOT NULL,\n      provider_request_id TEXT,\n      status TEXT NOT NULL,\n      created_at TEXT NOT NULL,\n      updated_at TEXT NOT NULL,\n      UNIQUE(payment_kind,payment_id,provider)\n    );\n    CREATE TABLE IF NOT EXISTS payment_initiation_outbox(
      id TEXT PRIMARY KEY,
      payment_intent_id TEXT UNIQUE NOT NULL REFERENCES payment_intents(id),
      provider TEXT NOT NULL,
      payload TEXT NOT NULL,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      total_attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      provider_request_id TEXT,
      next_attempt_at TEXT,
      lease_owner TEXT,
      lease_expires_at TEXT,
      lease_version INTEGER NOT NULL DEFAULT 0,
      acceptance_ambiguous INTEGER NOT NULL DEFAULT 0,
      provider_acknowledgement TEXT,
      provider_acknowledged_at TEXT,
      provider_rejection_code TEXT,
      provider_rejection_reason TEXT,
      provider_rejected_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS payment_side_effect_outbox(
      id TEXT PRIMARY KEY,event_key TEXT NOT NULL UNIQUE,effect_type TEXT NOT NULL,payload TEXT NOT NULL,status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,last_error TEXT,next_attempt_at TEXT,lease_owner TEXT,lease_expires_at TEXT,
      created_at TEXT NOT NULL,updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS provider_callback_inbox(
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      provider_event_id TEXT NOT NULL,
      correlation_id TEXT NOT NULL,
      payment_kind TEXT NOT NULL,
      payment_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      reference TEXT,
      amount INTEGER CHECK(amount>=0),
      currency TEXT,
      payload_hash TEXT NOT NULL,
      normalized_event TEXT NOT NULL,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      next_attempt_at TEXT,
      lease_owner TEXT,
      lease_expires_at TEXT,
      lease_version INTEGER NOT NULL DEFAULT 0,
      received_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(provider,provider_event_id)
    );
    CREATE TABLE IF NOT EXISTS provider_payment_events(\n      id TEXT PRIMARY KEY,\n      provider TEXT NOT NULL,\n      provider_event_id TEXT NOT NULL,\n      correlation_id TEXT NOT NULL,\n      payment_kind TEXT NOT NULL,\n      payment_id TEXT NOT NULL,\n      event_type TEXT NOT NULL,\n      reference TEXT,\n      amount INTEGER CHECK(amount>=0),\n      currency TEXT,\n      payload_hash TEXT NOT NULL,\n      status TEXT NOT NULL,\n      created_at TEXT NOT NULL,\n      UNIQUE(provider,provider_event_id)\n    );\n    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,actor_id TEXT REFERENCES users(id),action TEXT NOT NULL,entity_id TEXT NOT NULL,details TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS notifications(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),message TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS dispatch_assignments(
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      driver_id TEXT NOT NULL REFERENCES users(id),
      status TEXT NOT NULL,
      lease_expires_at TEXT,
      idempotency_key TEXT NOT NULL UNIQUE,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS safety_decisions(
      id TEXT PRIMARY KEY,
      correlation_id TEXT,
      operation TEXT NOT NULL,
      subject_id TEXT,
      decision TEXT NOT NULL,
      reason TEXT NOT NULL,
      evidence TEXT NOT NULL,
      policy_version TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS logistics_shipments(
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      shipment_class TEXT NOT NULL,
      weight_kg REAL NOT NULL,
      pickup TEXT NOT NULL,
      destination TEXT NOT NULL,
      status TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS logistics_events(
      id TEXT PRIMARY KEY,
      shipment_id TEXT NOT NULL REFERENCES logistics_shipments(id),
      event_type TEXT NOT NULL,
      evidence_ref TEXT,
      actor_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS commerce_orders(
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      merchant_id TEXT NOT NULL,
      basket TEXT NOT NULL,
      total INTEGER NOT NULL CHECK(total>=0),
      currency TEXT NOT NULL,
      status TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS commerce_inventory(\n      merchant_id TEXT NOT NULL,\n      sku TEXT NOT NULL,\n      quantity INTEGER NOT NULL CHECK(quantity>=0),\n      unit_price INTEGER NOT NULL CHECK(unit_price>=0),\n      currency TEXT NOT NULL,\n      version INTEGER NOT NULL DEFAULT 1,\n      updated_at TEXT NOT NULL,\n      PRIMARY KEY(merchant_id,sku)\n    );\n    CREATE TABLE IF NOT EXISTS commerce_price_confirmations(
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES commerce_orders(id),
      merchant_id TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK(amount>=0),
      currency TEXT NOT NULL,
      inventory_versions TEXT NOT NULL,
      confirmed_by TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      supersedes_id TEXT REFERENCES commerce_price_confirmations(id),
      customer_acknowledged_at TEXT,
      customer_acknowledged_by TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS commerce_inventory_reservations(\n      id TEXT PRIMARY KEY,\n      order_id TEXT NOT NULL REFERENCES commerce_orders(id),\n      merchant_id TEXT NOT NULL,\n      sku TEXT NOT NULL,\n      quantity INTEGER NOT NULL CHECK(quantity>0),\n      status TEXT NOT NULL,\n      created_at TEXT NOT NULL,\n      UNIQUE(order_id,sku)\n    );\n    CREATE TABLE IF NOT EXISTS commerce_payments(\n      id TEXT PRIMARY KEY,\n      order_id TEXT UNIQUE NOT NULL REFERENCES commerce_orders(id),\n      amount INTEGER NOT NULL,\n      currency TEXT NOT NULL,\n      status TEXT NOT NULL,\n      reference TEXT UNIQUE,\n      verified_by TEXT REFERENCES users(id),\n      verified_at TEXT\n    );\n    CREATE TABLE IF NOT EXISTS commerce_refunds(\n      id TEXT PRIMARY KEY,\n      payment_id TEXT UNIQUE NOT NULL REFERENCES commerce_payments(id),\n      order_id TEXT UNIQUE NOT NULL REFERENCES commerce_orders(id),\n      amount INTEGER NOT NULL CHECK(amount>=0),\n      currency TEXT NOT NULL,\n      status TEXT NOT NULL,\n      reference TEXT UNIQUE,\n      verified_by TEXT REFERENCES users(id),\n      verified_at TEXT,\n      created_at TEXT NOT NULL\n    );\n    CREATE TABLE IF NOT EXISTS commerce_order_shipments(\n      order_id TEXT PRIMARY KEY REFERENCES commerce_orders(id),\n      shipment_id TEXT UNIQUE NOT NULL REFERENCES logistics_shipments(id),\n      created_at TEXT NOT NULL\n    );\n    CREATE TABLE IF NOT EXISTS commerce_cancellation_operations(\n      id TEXT PRIMARY KEY,\n      order_id TEXT UNIQUE NOT NULL REFERENCES commerce_orders(id),\n      status TEXT NOT NULL,\n      current_step TEXT NOT NULL,\n      last_error TEXT,\n      created_at TEXT NOT NULL,\n      updated_at TEXT NOT NULL\n    );\n    CREATE TABLE IF NOT EXISTS commerce_order_events(
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES commerce_orders(id),
      event_type TEXT NOT NULL,
      evidence_ref TEXT,
      actor_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reservations(
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL,
      status TEXT NOT NULL,
      hold_expires_at TEXT,
      idempotency_key TEXT NOT NULL UNIQUE,
      dependencies TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS booking_reservations(
      booking_id TEXT PRIMARY KEY REFERENCES bookings(id),
      reservation_id TEXT UNIQUE NOT NULL REFERENCES reservations(id),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reservation_events(
      id TEXT PRIMARY KEY,
      reservation_id TEXT NOT NULL REFERENCES reservations(id),
      event_type TEXT NOT NULL,
      evidence_ref TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reservation_revisions(
      id TEXT PRIMARY KEY,
      reservation_id TEXT NOT NULL REFERENCES reservations(id),
      previous_start_at TEXT NOT NULL,
      previous_end_at TEXT NOT NULL,
      new_start_at TEXT NOT NULL,
      new_end_at TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cancellation_operations(
      id TEXT PRIMARY KEY,
      booking_id TEXT UNIQUE NOT NULL REFERENCES bookings(id),
      status TEXT NOT NULL,
      current_step TEXT NOT NULL,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS support_cases(
      id TEXT PRIMARY KEY,
      customer_id TEXT,
      journey_id TEXT,
      incident_type TEXT NOT NULL,
      severity TEXT NOT NULL,
      affected_entity TEXT,
      correlation_id TEXT,
      status TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS support_case_events(
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL REFERENCES support_cases(id),
      event_type TEXT NOT NULL,
      evidence_ref TEXT,
      actor_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS support_recovery_actions(
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL REFERENCES support_cases(id),
      domain TEXT NOT NULL,
      action TEXT NOT NULL,
      authority_entity_id TEXT NOT NULL,
      evidence_ref TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS provider_settlement_reference ON provider_settlements(provider,reference);\n    CREATE INDEX IF NOT EXISTS provider_settlement_reconciliation ON provider_settlements(reconciliation_status);\n    CREATE INDEX IF NOT EXISTS payment_intent_target ON payment_intents(payment_kind,payment_id);\n    CREATE INDEX IF NOT EXISTS payment_intent_status ON payment_intents(status);\n    CREATE INDEX IF NOT EXISTS payment_initiation_outbox_status ON payment_initiation_outbox(status,created_at);
    CREATE INDEX IF NOT EXISTS payment_initiation_outbox_due ON payment_initiation_outbox(status,next_attempt_at,lease_expires_at);
    CREATE INDEX IF NOT EXISTS payment_side_effect_outbox_due ON payment_side_effect_outbox(status,next_attempt_at,lease_expires_at);
    CREATE INDEX IF NOT EXISTS provider_callback_inbox_status ON provider_callback_inbox(status,received_at);
    CREATE INDEX IF NOT EXISTS provider_callback_inbox_due ON provider_callback_inbox(status,next_attempt_at,lease_expires_at);
    CREATE INDEX IF NOT EXISTS provider_callback_inbox_lease ON provider_callback_inbox(status,lease_expires_at);
    CREATE INDEX IF NOT EXISTS provider_callback_inbox_correlation ON provider_callback_inbox(correlation_id);
    CREATE INDEX IF NOT EXISTS provider_payment_correlation ON provider_payment_events(correlation_id);\n    CREATE INDEX IF NOT EXISTS provider_payment_target ON provider_payment_events(payment_kind,payment_id);\n    CREATE INDEX IF NOT EXISTS ledger_reference ON financial_ledger_events(reference);\n    CREATE INDEX IF NOT EXISTS ledger_entity ON financial_ledger_events(kind,entity_id);\n    CREATE INDEX IF NOT EXISTS reconciliation_status ON reconciliation_records(status);\n    CREATE INDEX IF NOT EXISTS payment_reference_entity ON payment_references(kind,entity_id);\n    CREATE INDEX IF NOT EXISTS cancellation_status ON cancellation_operations(status);
    CREATE INDEX IF NOT EXISTS support_customer ON support_cases(customer_id);
    CREATE INDEX IF NOT EXISTS support_journey ON support_cases(journey_id);
    CREATE INDEX IF NOT EXISTS support_correlation ON support_cases(correlation_id);
    CREATE INDEX IF NOT EXISTS support_case_events_case ON support_case_events(case_id);
    CREATE INDEX IF NOT EXISTS booking_reservations_reservation ON booking_reservations(reservation_id);
    CREATE INDEX IF NOT EXISTS reservation_resource_time ON reservations(resource_id,start_at,end_at,status);
    CREATE INDEX IF NOT EXISTS reservation_customer ON reservations(customer_id);
    CREATE INDEX IF NOT EXISTS reservation_events_reservation ON reservation_events(reservation_id);
    CREATE INDEX IF NOT EXISTS commerce_cancellation_status ON commerce_cancellation_operations(status);\n    CREATE INDEX IF NOT EXISTS commerce_price_confirmation_order ON commerce_price_confirmations(order_id,created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS commerce_price_confirmation_active ON commerce_price_confirmations(order_id) WHERE status='ACTIVE';
    CREATE INDEX IF NOT EXISTS commerce_inventory_reservation_order ON commerce_inventory_reservations(order_id);\n    CREATE INDEX IF NOT EXISTS commerce_refund_payment ON commerce_refunds(payment_id);\n    CREATE INDEX IF NOT EXISTS commerce_refund_order ON commerce_refunds(order_id);\n    CREATE INDEX IF NOT EXISTS commerce_payment_order ON commerce_payments(order_id);\n    CREATE INDEX IF NOT EXISTS commerce_shipment_order ON commerce_order_shipments(order_id);\n    CREATE INDEX IF NOT EXISTS commerce_customer ON commerce_orders(customer_id);
    CREATE INDEX IF NOT EXISTS commerce_merchant_status ON commerce_orders(merchant_id,status);
    CREATE INDEX IF NOT EXISTS commerce_events_order ON commerce_order_events(order_id);
    CREATE INDEX IF NOT EXISTS logistics_customer ON logistics_shipments(customer_id);
    CREATE INDEX IF NOT EXISTS logistics_events_shipment ON logistics_events(shipment_id);
    CREATE INDEX IF NOT EXISTS safety_correlation ON safety_decisions(correlation_id);
    CREATE INDEX IF NOT EXISTS booking_customer ON bookings(customer_id);
    CREATE INDEX IF NOT EXISTS dispatch_booking ON dispatch_assignments(booking_id);
    CREATE INDEX IF NOT EXISTS dispatch_driver_status ON dispatch_assignments(driver_id,status);`);
  initializeRoleGrants(db);
  return db;
}
module.exports = { openStore };
