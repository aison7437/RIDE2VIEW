'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { openStore } = require('../server/store');
const { createPaymentSideEffectOutbox } = require('../server/payments/side-effect-outbox');
const { createBookingPaymentNotificationHandler } = require('../server/payments/booking-payment-notification');

test('booking payment notification remains single-delivery across a persisted outbox retry', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ride2view-v10c-outbox-'));
  const databasePath = join(directory, 'ride2view.sqlite');
  let db;

  try {
    db = openStore(databasePath);
    db.prepare("INSERT INTO users VALUES('customer','customer@example.test','Customer','x','customer',1)").run();

    const initialOutbox = createPaymentSideEffectOutbox({ db });
    db.exec('BEGIN IMMEDIATE');
    let queued;
    try {
      queued = initialOutbox.enqueueInsideTransaction({
        eventKey: 'booking-payment:payment-001:verified',
        effectType: 'BOOKING_PAYMENT_VERIFIED',
        payload: { customerId: 'customer', paymentId: 'payment-001', bookingId: 'booking-001' }
      });
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    db.close();
    db = null;

    // Simulate interruption after the notification is committed but before the
    // outbox delivery can be acknowledged. The next attempt must be idempotent.
    db = openStore(databasePath);
    const notifyOnce = createBookingPaymentNotificationHandler({ db });
    let interruptAfterEffect = true;
    const interruptedOutbox = createPaymentSideEffectOutbox({
      db,
      retryMs: 0,
      handlers: {
        BOOKING_PAYMENT_VERIFIED: (payload, row) => {
          notifyOnce(payload, row);
          if (interruptAfterEffect) {
            interruptAfterEffect = false;
            throw new Error('simulated interruption after notification commit');
          }
        }
      }
    });

    assert.throws(
      () => interruptedOutbox.process({ id: queued.id, workerId: 'worker-before-restart' }),
      /simulated interruption/
    );
    assert.equal(db.prepare('SELECT status FROM payment_side_effect_outbox WHERE id=?').get(queued.id).status, 'FAILED');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id=?').get('customer').n, 1);
    db.close();
    db = null;

    // A new database connection/worker resumes the durable event.
    db = openStore(databasePath);
    const restartedOutbox = createPaymentSideEffectOutbox({
      db,
      handlers: { BOOKING_PAYMENT_VERIFIED: createBookingPaymentNotificationHandler({ db }) }
    });
    const recovered = restartedOutbox.processDue({ workerId: 'worker-after-restart', limit: 10 });
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0].status, 'DELIVERED');
    assert.equal(recovered[0].attempts, 2);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id=?').get('customer').n, 1);

    const duplicate = restartedOutbox.process({ id: queued.id, workerId: 'worker-after-restart' });
    assert.equal(duplicate.duplicate, true);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id=?').get('customer').n, 1);
  } finally {
    if (db) db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
