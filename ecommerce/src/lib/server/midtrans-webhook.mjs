import { isBallqishSandboxOrder, PaymentError } from './midtrans-sandbox.mjs';

export async function applyMidtransNotification(notification, provider, database) {
  if (!provider.verifyNotification(notification)) throw new PaymentError('invalid_notification');
  if (!isBallqishSandboxOrder(notification.order_id)) return 'ignored';
  return reconcileSandboxPayment(notification.order_id,provider,database,true);
}

export async function reconcileSandboxPayment(externalId, provider, database, notified=false) {
  const payment = await provider.status(externalId);
  const rpc=notified ? 'apply_sandbox_payment_notification' : 'apply_sandbox_payment';
  const { data, error } = await database.rpc(rpc, {
    external_id: payment.externalId,
    transaction_id: payment.transactionId,
    observed_status: payment.status,
    verified_amount: payment.amount,
  });
  if (error) throw new PaymentError('payment_reconciliation_failed');
  return data;
}
