'use strict';

function createBookingPaymentNotificationHandler({ db, now = () => new Date().toISOString() }) {
  return function deliverBookingPaymentNotification(payload, outboxRow) {
    if (!payload?.customerId || !outboxRow?.event_key) {
      throw Object.assign(new Error('INVALID_PAYMENT_NOTIFICATION_EVENT'), {
        code: 'INVALID_PAYMENT_NOTIFICATION_EVENT'
      });
    }
    // The outbox is at-least-once. Use its stable event key as the notification ID
    // so a crash after INSERT but before marking the outbox row DELIVERED is safe.
    const id = 'payment-side-effect:' + outboxRow.event_key;
    db.prepare('INSERT OR IGNORE INTO notifications(id,user_id,message,created_at) VALUES(?,?,?,?)')
      .run(id, payload.customerId, 'Payment verified. Viewing confirmed; driver assignment pending.', now());
  };
}

module.exports = { createBookingPaymentNotificationHandler };
