import mongoose from 'mongoose';

const paymentSchema = new mongoose.Schema({
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
  guestName: { type: String, trim: true, default: '' },
  guestPhone: { type: String, trim: true, default: '' },
  type: { type: String, enum: ['pass', 'visit'], required: true },
  booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking' },
  amount: { type: Number, required: true }, // INR
  payableAmount: Number,
  orderId: { type: String, required: true, unique: true },
  paymentId: String,
  status: { type: String, enum: ['created', 'paid', 'failed'], default: 'created' },
  paidAt: Date,
}, { timestamps: true });

export default mongoose.model('Payment', paymentSchema);
