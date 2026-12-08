import mongoose from 'mongoose';

const quickPaymentSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, trim: true },
  amount: { type: Number, required: true },
  payableAmount: Number,
  orderId: { type: String, required: true, unique: true },
  paymentId: String,
  status: { type: String, enum: ['created', 'paid', 'failed'], default: 'created' },
  paidAt: Date,
  handled: { type: Boolean, default: false },
  token: { type: String, unique: true, sparse: true },
}, { timestamps: true });

export default mongoose.model('QuickPayment', quickPaymentSchema);
