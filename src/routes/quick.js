import { Router } from "express";
import crypto from "node:crypto";
import rateLimit from "express-rate-limit";
import QuickPayment from "../models/QuickPayment.js";
import { requireAdmin } from "../middleware/auth.js";
import {
  createRazorpayOrder,
  fetchCapturedPayment,
  verifyRazorpaySignature,
} from "../utils/razorpay.js";
import { fulfillRazorpayOrder } from "../utils/razorpayFulfillment.js";

const router = Router();
const fee = () => Number(process.env.QUICK_PAY_FEE_INR) || 99;
const clean = (v) => String(v ?? "").trim();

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

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many attempts. Please try again in a few minutes." },
});

const summary = (p) => ({
  id: p._id,
  ref: String(p._id).slice(-6).toUpperCase(),
  name: p.name,
  phone: p.phone,
  amount: p.payableAmount ?? p.amount,
  paymentId: p.paymentId,
  paidAt: p.paidAt,
  token: p.token,
});

router.post("/order", limiter, async (req, res, next) => {
  try {
    const name = clean(req.body.name).slice(0, 80);
    const phone = normPhone(req.body.phone);
    if (name.length < 2)
      return res.status(400).json({ message: "Please enter your name." });
    if (!phone)
      return res.status(400).json({ message: "Enter a valid mobile number." });
    const amount = fee();
    const order = await createRazorpayOrder({
      amount,
      customer: { name, phone },
      notes: { purpose: "quick_property_visit_charge" },
    });
    await QuickPayment.create({
      name,
      phone,
      amount,
      payableAmount: order.payableAmount,
      orderId: order.orderId,
      token: crypto.randomBytes(16).toString("hex"),
    });
    res.status(201).json(order);
  } catch (e) {
    next(e);
  }
});

router.post("/verify", limiter, async (req, res, next) => {
  try {
    const orderId = clean(req.body.razorpay_order_id);
    const paymentId = clean(req.body.razorpay_payment_id);
    const signature = clean(req.body.razorpay_signature);
    const payment = await QuickPayment.findOne({ orderId });
    if (!payment)
      return res.status(400).json({ message: "Invalid payment session." });
    if (payment.status === "paid")
      return res.json({ status: "paid", payment: summary(payment) });
    if (!verifyRazorpaySignature({ orderId, paymentId, signature }))
      return res
        .status(400)
        .json({ message: "Razorpay payment signature verification failed." });
    const verified = await fetchCapturedPayment(paymentId, orderId);
    if (verified.status !== "paid") return res.json({ status: "pending" });
    await fulfillRazorpayOrder(orderId, verified);
    const updated = await QuickPayment.findOne({ orderId });
    res.json({ status: "paid", payment: summary(updated) });
  } catch (e) {
    next(e);
  }
});

router.get("/receipt/:token", limiter, async (req, res, next) => {
  try {
    const token = clean(req.params.token);
    if (!/^[a-f0-9]{32}$/.test(token))
      return res.status(404).json({ message: "Receipt not found." });
    const payment = await QuickPayment.findOne({ token, status: "paid" });
    if (!payment)
      return res.status(404).json({ message: "Receipt not found." });
    res.json({ payment: summary(payment) });
  } catch (e) {
    next(e);
  }
});

router.get("/admin/all", requireAdmin, async (_req, res, next) => {
  try {
    res.json(await QuickPayment.find({ status: "paid" }).sort({ paidAt: -1 }));
  } catch (e) {
    next(e);
  }
});

router.patch("/admin/:id/handled", requireAdmin, async (req, res, next) => {
  try {
    const item = await QuickPayment.findByIdAndUpdate(
      req.params.id,
      { handled: !!req.body.handled },
      { new: true },
    );
    if (!item) return res.status(404).json({ message: "Not found" });
    res.json(item);
  } catch (e) {
    next(e);
  }
});

export default router;
