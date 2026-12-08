import { Router } from 'express';
import { verifyRazorpayWebhook } from '../utils/razorpay.js';
import { fulfillRazorpayOrder } from '../utils/razorpayFulfillment.js';

const router = Router();

router.post('/webhook', async (req, res, next) => {
  try {
    const signature = req.headers['x-razorpay-signature'];
    if (!verifyRazorpayWebhook(req.rawBody, signature)) return res.status(401).json({ message: 'Invalid Razorpay webhook signature.' });
    if (req.body.event !== 'payment.captured') return res.status(200).send('Ignored');
    const entity = req.body.payload?.payment?.entity;
    if (!entity?.order_id || !entity?.id || !Number.isFinite(Number(entity.amount))) return res.status(400).send('Missing captured payment details');
    await fulfillRazorpayOrder(entity.order_id, { paymentId: entity.id, amount: Number(entity.amount) / 100 });
    return res.status(200).send('OK');
  } catch (e) { next(e); }
});

export default router;
