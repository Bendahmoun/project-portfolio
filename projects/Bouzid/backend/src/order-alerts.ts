/**
 * Optional push alert for new website orders, e.g. through ntfy (https://ntfy.sh).
 * Set ORDER_ALERT_URL in Render to a hard-to-guess topic URL such as
 * https://ntfy.sh/bouzid-orders-<random>. Without it, nothing is sent.
 * The message carries no customer name, phone or address: only the reference, count and total.
 */
export function orderAlertText(order: { reference: string; subtotal: number; pairs: number }) {
  const pairs = order.pairs === 1 ? '1 pair' : `${order.pairs} pairs`;
  return `${order.reference.slice(0, 11)} · ${pairs} · ${order.subtotal.toFixed(2)} MAD. Open bouzid.online/admin to confirm.`;
}

export async function sendOrderAlert(order: { reference: string; subtotal: number; pairs: number }, url = process.env.ORDER_ALERT_URL, send: typeof fetch = fetch) {
  if (!url) return false;
  try {
    const target = new URL(url);
    if (target.protocol !== 'https:') return false;
    const r = await send(target, {
      method: 'POST',
      headers: { Title: 'New Bouzid website order', Tags: 'shoe', Priority: 'high' },
      body: orderAlertText(order),
      signal: AbortSignal.timeout(5000)
    });
    return r.ok;
  } catch {
    console.error('Order alert could not be sent; the order itself is saved');
    return false;
  }
}
