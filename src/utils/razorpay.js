import crypto from 'node:crypto';

const API = 'https://api.razorpay.com/v1';

function credentials() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new Error('Razorpay is not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.');
  return { keyId, keySecret };
}

function authHeader(keyId, keySecret) {
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
}

export async function createRazorpayOrder({ amount, customer = {}, receipt, notes = {} }) {
  const { keyId, keySecret } = credentials();
  const paise = Math.round(Number(amount) * 100);
  if (!Number.isInteger(paise) || paise < 100) throw new Error('Invalid payment amount.');
  const response = await fetch(`${API}/orders`, {
    method: 'POST',
    headers: {
      Authorization: authHeader(keyId, keySecret),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: paise,
      currency: 'INR',
      receipt: String(receipt || `ths_${Date.now()}`).slice(0, 40),
      notes: {
        customer_name: String(customer.name || '').slice(0, 100),
        customer_phone: String(customer.phone || '').slice(0, 20),
        ...notes,
      },
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.id) {
    throw new Error(data.error?.description || 'Could not create Razorpay order.');
  }
  return {
    keyId,
    orderId: data.id,
    amount: data.amount,
    payableAmount: data.amount / 100,
    currency: data.currency,
    customer: {
      name: customer.name || '',
      email: customer.email || '',
      phone: customer.phone || '',
    },
  };
}

export function verifyRazorpaySignature({ orderId, paymentId, signature }) {
  const { keySecret } = credentials();
  if (!orderId || !paymentId || !signature) return false;
  const expected = crypto.createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(signature, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function fetchCapturedPayment(paymentId, expectedOrderId) {
  const { keyId, keySecret } = credentials();
  const response = await fetch(`${API}/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: authHeader(keyId, keySecret) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.description || 'Unable to verify Razorpay payment.');
  if (data.order_id !== expectedOrderId) throw new Error('Razorpay order mismatch.');
  if (data.status !== 'captured') return { status: 'pending' };
  return { status: 'paid', paymentId: data.id, amount: data.amount / 100, orderId: data.order_id };
}

export function verifyRazorpayWebhook(rawBody, signature) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signature || !rawBody) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}
