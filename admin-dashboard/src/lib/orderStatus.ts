export const orderWorkflow = [
  { id: 'new', label: 'Baru', tone: 'amber', statuses: ['Pesanan Baru', 'Belum Diproses'] },
  { id: 'processing', label: 'Diproses', tone: 'purple', statuses: ['Diproses', 'Siap Pickup'] },
  { id: 'shipping', label: 'Pengiriman', tone: 'blue', statuses: ['Dikirim', 'Diterima Ekspedisi', 'Dalam Pengiriman', 'Tiba di Tujuan'] },
  { id: 'completed', label: 'Selesai', tone: 'green', statuses: ['Selesai'] },
  { id: 'issues', label: 'Terkendala', tone: 'rose', statuses: ['Terkendala', 'Gagal Pickup', 'Pengiriman Gagal', 'Komplain / Retur', 'Komplain', 'Retur'] },
] as const;

type OrderStatus = { status?: string | null; fulfillment_status?: string | null; payment_status?: string | null };

export function orderStage(order: OrderStatus) {
  if (order.fulfillment_status === 'ready' && order.payment_status === 'paid') return orderWorkflow[0];
  if (order.fulfillment_status === 'pending_cod_review') return undefined;
  return orderWorkflow.find(stage => stage.statuses.some(status => status === order.status));
}
