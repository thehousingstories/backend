import { Router } from 'express';
import Booking from '../models/Booking.js';
import Customer from '../models/Customer.js';
import Payment from '../models/Payment.js';
import Property from '../models/Property.js';
import { requireAdmin } from '../middleware/auth.js';
import { optionalCustomer, requireCustomer } from '../middleware/customerAuth.js';
import { nowIST, OPEN_MIN, CLOSE_MIN } from '../utils/slots.js';
import { createRazorpayOrder, fetchCapturedPayment, verifyRazorpaySignature } from '../utils/razorpay.js';
import { fulfillRazorpayOrder } from '../utils/razorpayFulfillment.js';

const router = Router();
const passFee = () => Number(process.env.SCHEDULING_FEE_INR) || 299;
const singleFee = () => Number(process.env.SINGLE_VISIT_FEE_INR) || 149;
const clean = (v) => String(v ?? '').trim();
function normPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");

  const mobileNumber =
    digits.length === 12 && digits.startsWith("91")
      ? digits.slice(2)
      : digits;

  return /^[6-9]\d{9}$/.test(mobileNumber)
    ? mobileNumber
    : "";
}

function parseTime(hhmm) {
  const m = /^([01]\\d|2[0-3]):([0-5]\\d)$/.exec(hhmm);
  if (!m) return null;
  const h = Number(m[1]);
  return {
    label: `${String(h % 12 || 12).padStart(2, '0')}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`,
    minutes: h * 60 + Number(m[2]),
  };
}

router.get('/fee', (_req, res) => res.json({ fee: passFee(), singleFee: singleFee(), currency: 'INR' }));

router.post('/pass-order', requireCustomer, async (req, res, next) => {
  try {
    const customer = req.customer;
    if (customer.schedulingPaid) return res.status(400).json({ message: 'Your unlimited visit pass is already active.' });
    const amount = passFee();
    const order = await createRazorpayOrder({ amount, customer: { name: customer.name, email: customer.email, phone: customer.phone }, notes: { purpose: 'unlimited_visit_pass' } });
    await Payment.create({ customer: customer._id, guestName: customer.name, guestPhone: customer.phone, type: 'pass', amount, payableAmount: order.payableAmount, orderId: order.orderId });
    res.status(201).json(order);
  } catch (e) { next(e); }
});

// Login is optional. Guests provide their name and mobile number and pay the normal single-visit fee.
router.post('/schedule', optionalCustomer, async (req, res, next) => {
  let booking;
  try {
    const customer = req.customer;
    const { propertyId, preferredDate, preferredTime } = req.body;
    const note = clean(req.body.note).slice(0, 1000);
    const name = customer?.name || clean(req.body.name).slice(0, 80);
    const phone = normPhone(customer?.phone || req.body.phone);
    const email = customer?.email || '';
    if (!propertyId || !preferredDate || !preferredTime) return res.status(400).json({ message: 'Please choose a date and a time slot.' });
    if (name.length < 2) return res.status(400).json({ message: 'Please enter your name.' });
    if (!phone) return res.status(400).json({ message: 'Enter a valid mobile number.' });

    const property = await Property.findOne({ _id: propertyId, isPublished: true, status: 'Available' });
    if (!property) return res.status(404).json({ message: 'This property is no longer available.' });

    const hasPass = !!customer?.schedulingPaid;
    const dateStr = clean(preferredDate);
    const now = nowIST();
    const dayMs = 24 * 60 * 60 * 1000;
    if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(dateStr) || Number.isNaN(new Date(dateStr).getTime()) || dateStr < now.date || new Date(dateStr) - new Date(now.date) > 90 * dayMs) {
      return res.status(400).json({ message: 'Choose a valid visit date within the next 90 days.' });
    }
    const t = parseTime(clean(preferredTime));
    if (!t || t.minutes < OPEN_MIN || t.minutes > CLOSE_MIN) return res.status(400).json({ message: 'Choose a time between 8:00 AM and 9:00 PM.' });
    if (dateStr === now.date && t.minutes < now.minutes + 30) return res.status(400).json({ message: 'Please choose a time at least 30 minutes from now.' });

    const date = new Date(dateStr);
    const duplicateFilter = {
      property: property._id, preferredDate: date, preferredTime: t.label,
      bookingStatus: { $ne: 'Cancelled' }, paymentStatus: 'Paid',
      ...(customer ? { customer: customer._id } : { customerPhone: phone }),
    };
    if (await Booking.findOne(duplicateFilter)) return res.status(409).json({ message: 'You already have a visit scheduled for this property at that time.' });

    booking = await Booking.create({
      property: property._id,
      customer: customer?._id || null,
      customerName: name,
      customerEmail: email,
      customerPhone: phone,
      preferredDate: date,
      preferredTime: t.label,
      note,
      plan: hasPass ? 'pass' : 'single',
      paymentStatus: hasPass ? 'Paid' : 'Pending',
      bookingStatus: hasPass ? 'Confirmed' : 'Requested',
    });

    if (hasPass) return res.status(201).json({ requiresPayment: false, booking });

    const amount = singleFee();
    const order = await createRazorpayOrder({
      amount,
      customer: { name, email, phone },
      receipt: `visit_${String(booking._id).slice(-24)}`,
      notes: { purpose: 'single_property_visit', booking_id: String(booking._id), property_id: String(property._id) },
    });
    await Payment.create({
      customer: customer?._id || null,
      guestName: name,
      guestPhone: phone,
      type: 'visit',
      booking: booking._id,
      amount,
      payableAmount: order.payableAmount,
      orderId: order.orderId,
    });
    return res.status(201).json({ requiresPayment: true, booking, ...order });
  } catch (e) {
    if (booking?._id && booking.paymentStatus === 'Pending') await Booking.deleteOne({ _id: booking._id }).catch(() => {});
    next(e);
  }
});

router.post('/verify-payment', optionalCustomer, async (req, res, next) => {
  try {
    const orderId = clean(req.body.razorpay_order_id);
    const paymentId = clean(req.body.razorpay_payment_id);
    const signature = clean(req.body.razorpay_signature);
    const payment = await Payment.findOne({ orderId });
    if (!payment) return res.status(400).json({ message: 'Invalid payment session.' });
    if (payment.customer && String(payment.customer) !== String(req.customer?._id || '')) {
      return res.status(403).json({ message: 'This payment belongs to another customer.' });
    }
    if (payment.status === 'paid') return res.json({ status: 'paid', type: payment.type });
    if (!verifyRazorpaySignature({ orderId, paymentId, signature })) return res.status(400).json({ message: 'Razorpay payment signature verification failed.' });
    const verified = await fetchCapturedPayment(paymentId, orderId);
    if (verified.status !== 'paid') return res.json({ status: 'pending' });
    await fulfillRazorpayOrder(orderId, verified);
    res.json({ status: 'paid', type: payment.type });
  } catch (e) { next(e); }
});

router.get('/admin/all', requireAdmin, async (_req, res, next) => {
  try {
    res.json(await Booking.find().populate('property', 'title locality rent').sort({ createdAt: -1 }));
  } catch (e) { next(e); }
});

router.get('/admin/customers', requireAdmin, async (_req, res, next) => {
  try { res.json(await Customer.find().sort({ createdAt: -1 })); } catch (e) { next(e); }
});

router.get('/admin/payments', requireAdmin, async (_req, res, next) => {
  try {
    res.json(await Payment.find({ status: 'paid' })
      .populate('customer', 'name email')
      .populate({ path: 'booking', select: 'property', populate: { path: 'property', select: 'title' } })
      .sort({ paidAt: -1 }));
  } catch (e) { next(e); }
});

router.patch('/:id/status', requireAdmin, async (req, res, next) => {
  try {
    const allowed = ['Requested', 'Confirmed', 'Completed', 'Cancelled'];
    if (!allowed.includes(req.body.bookingStatus)) return res.status(400).json({ message: 'Invalid booking status' });
    const item = await Booking.findByIdAndUpdate(req.params.id, { bookingStatus: req.body.bookingStatus }, { new: true });
    if (!item) return res.status(404).json({ message: 'Booking not found' });
    res.json(item);
  } catch (e) { next(e); }
});

export default router;
