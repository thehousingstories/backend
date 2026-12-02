
const BASE_URL =
  process.env.FAMGATEWAY_BASE_URL || 'https://famgateway.in';

function getApiKey() {
  const key = process.env.FAMGATEWAY_API_KEY;

  if (!key) {
    throw new Error('FamGateway API key is missing.');
  }

  return key;
}

// Create a new FamGateway payment order
export async function createFamGatewayOrder({
  amount,
  customer,
}) {
  const payload = {
    amount: Number(amount).toFixed(2),
    customer_name: customer.name || 'Customer',
    customer_email: customer.email || '',
    customer_phone: customer.phone || '',
  };

  if (process.env.FAMGATEWAY_WEBHOOK_URL) {
    payload.webhook_url = process.env.FAMGATEWAY_WEBHOOK_URL;
  }

  const response = await fetch(
    `${BASE_URL}/api/create-order`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'X-Api-Key': getApiKey(),
      },
      body: JSON.stringify(payload),
    }
  );

  const result = await response.json();

  if (!response.ok || result.status !== 'success' || !result.data?.order_id) {
    throw new Error(
      result.message || 'Unable to create FamGateway payment.'
    );
  }

  const data = result.data;

  return {
    orderId: data.order_id,
    amount: Number(data.amount),
    payableAmount: Number(data.payable_amount ?? data.amount),
    currency: 'INR',
    checkoutUrl: data.checkout_url,
    qrUrl: data.qr_url,
    upiIntent: data.upi_intent,
    expiresAt: data.expires_at_ist,
  };
}

// Verify order directly with FamGateway
export async function verifyFamGatewayOrder(orderId) {
  const url = new URL(
    `${BASE_URL}/api/verify-order.php`
  );

  url.searchParams.set('order_id', orderId);

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'Accept': 'application/json',
      'X-Api-Key': getApiKey(),
    },
  });

  const result = await response.json();

  if (response.status === 408 || result.status === 'expired') {
    return { status: 'expired' };
  }

  if (!response.ok) {
    throw new Error(
      result.message || 'FamGateway verification failed.'
    );
  }

  if (result.status === 'pending') {
    return { status: 'pending' };
  }

  if (result.status === 'success') {
    return {
      status: 'paid',
      ...(result.data || result),
    };
  }

  return { status: 'pending' };
}
