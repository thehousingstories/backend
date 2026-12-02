import { Router } from 'express';
import crypto from 'node:crypto';
import {
  createFamGatewayOrder,
  verifyFamGatewayOrder,
} from '../utils/famgateway.js';

import {
  fulfillFamGatewayOrder,
} from '../utils/famgatewayFulfillment.js';
import rateLimit from 'express-rate-limit';
import QuickPayment from '../models/QuickPayment.js';
import { requireAdmin } from '../middleware/auth.js';

const router = Router();
const fee = () => Number(process.env.QUICK_PAY_FEE_INR) || 99;
const clean = (v) => String(v ?? '').trim();
const normPhone = (v) => { const s = clean(v).replace(/[\s()-]/g, ''); return /^\+?\d{10,14}$/.test(s) ? s : null; };
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many attempts. Please try again in a few minutes.' } });


const summary = (p) => ({
  id: p._id,
  ref: String(p._id).slice(-6).toUpperCase(),
  name: p.name,
  phone: p.phone,
  amount: p.payableAmount ?? p.amount,
  paymentId: p.paymentId,
  utr: p.utr,
  paidAt: p.paidAt,
  token: p.token,
});

// Step 1: customer gives name + phone, we create the Razorpay order
router.post('/order', limiter, async (req, res, next) => {
  try {
    const name = clean(req.body.name).slice(0, 80);
    const phone = normPhone(req.body.phone);

    if (name.length < 2) {
      return res.status(400).json({
        message: 'Please enter your name.',
      });
    }

    if (!phone) {
      return res.status(400).json({
        message: 'Enter a valid mobile number.',
      });
    }

    if (!process.env.FAMGATEWAY_API_KEY) {
      return res.status(503).json({
        message: 'FamGateway is not configured.',
      });
    }

    const amount = fee();

    const order = await createFamGatewayOrder({
      amount,
      customer: {
        name,
        phone,
      },
    });

    await QuickPayment.create({
      name,
      phone,
      amount,
      payableAmount: order.payableAmount,
      orderId: order.orderId,
      token: crypto.randomBytes(16).toString('hex'),
    });

    res.status(201).json(order);
  } catch (e) {
    next(e);
  }
});

// Step 2: verify the payment signature and record it
router.post('/verify', limiter, async (req, res, next) => {
  try {
    const orderId = clean(req.body.orderId);

    const payment = await QuickPayment.findOne({ orderId });

    if (!payment) {
      return res.status(400).json({
        message: 'Invalid payment session.',
      });
    }

    if (payment.status === 'paid') {
      return res.json({
        status: 'paid',
        payment: summary(payment),
      });
    }

    const result = await verifyFamGatewayOrder(orderId);

    if (result.status === 'pending') {
      return res.json({ status: 'pending' });
    }

    if (result.status === 'expired') {
      payment.status = 'failed';
      await payment.save();

      return res.json({ status: 'expired' });
    }

    if (result.order_id && result.order_id !== orderId) {
      return res.status(400).json({
        message: 'Payment order mismatch.',
      });
    }

    await fulfillFamGatewayOrder(orderId, result);

    const updated = await QuickPayment.findOne({ orderId });

    res.json({
      status: 'paid',
      payment: summary(updated),
    });
  } catch (e) {
    next(e);
  }
});

// Public receipt (opened from the WhatsApp message). The secret token in the link is the only way to find it.
router.get('/receipt/:token', limiter, async (req, res, next) => {
  try {
    const token = clean(req.params.token);
    if (!/^[a-f0-9]{32}$/.test(token)) return res.status(404).json({ message: 'Receipt not found.' });
    const payment = await QuickPayment.findOne({ token, status: 'paid' });
    if (!payment) return res.status(404).json({ message: 'Receipt not found.' });
    res.json({ payment: summary(payment) });
  } catch (e) { next(e); }
});

router.get('/admin/all', requireAdmin, async (_req, res, next) => {
  try { res.json(await QuickPayment.find({ status: 'paid' }).sort({ paidAt: -1 })); } catch (e) { next(e); }
});

router.patch('/admin/:id/handled', requireAdmin, async (req, res, next) => {
  try {
    const item = await QuickPayment.findByIdAndUpdate(req.params.id, { handled: !!req.body.handled }, { new: true });
    if (!item) return res.status(404).json({ message: 'Not found' });
    res.json(item);
  } catch (e) { next(e); }
});

export default router;
