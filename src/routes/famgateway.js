
import { Router } from 'express';
import crypto from 'node:crypto';

import {
  verifyFamGatewayOrder,
} from '../utils/famgateway.js';

import {
  fulfillFamGatewayOrder,
} from '../utils/famgatewayFulfillment.js';

const router = Router();

router.post('/webhook', async (req, res, next) => {
  try {
    const signature = req.headers['x-famgateway-signature'];
    const apiKey = process.env.FAMGATEWAY_API_KEY;

    if (!apiKey || !signature || !req.rawBody) {
      return res.status(401).json({
        message: 'Invalid webhook request.',
      });
    }

    const expected = crypto
      .createHmac('sha256', apiKey)
      .update(req.rawBody)
      .digest();

    if (!/^[a-f0-9]{64}$/i.test(signature)) {
      return res.status(401).json({
        message: 'Invalid webhook signature.',
      });
    }

    const received = Buffer.from(signature, 'hex');

    if (
      received.length !== expected.length ||
      !crypto.timingSafeEqual(received, expected)
    ) {
      return res.status(401).json({
        message: 'Invalid webhook signature.',
      });
    }

    const event = req.body;

    if (
      event.event !== 'payment.success' &&
      event.status !== 'success'
    ) {
      return res.status(200).send('Ignored');
    }

    if (!event.order_id) {
      return res.status(400).send('Missing order ID');
    }

    // Confirm again through the authenticated server API.
    const verified = await verifyFamGatewayOrder(event.order_id);

    if (verified.status !== 'paid') {
      return res.status(503).send('Payment verification pending');
    }

    await fulfillFamGatewayOrder(event.order_id, verified);

    return res.status(200).send('OK');
  } catch (e) {
    next(e);
  }
});

export default router;
