import mongoose from 'mongoose';

const bookingSchema = new mongoose.Schema({
  property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true },
  // Optional for guest bookings; guest contact details are stored directly below.
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
  customerName: { type: String, required: true, trim: true },
  customerEmail: { type: String, lowercase: true, trim: true, default: '' },
  customerPhone: { type: String, required: true, trim: true },
  preferredDate: { type: Date, required: true },
  preferredTime: { type: String, required: true },
  note: { type: String, maxlength: 1000, default: '' },
  plan: { type: String, enum: ['pass', 'single'], default: 'single' },
  amountPaid: { type: Number, default: 0 },
  paymentStatus: { type: String, enum: ['Pending', 'Paid', 'Failed'], default: 'Pending' },
  bookingStatus: { type: String, enum: ['Requested', 'Confirmed', 'Completed', 'Cancelled'], default: 'Requested' },
}, { timestamps: true });

export default mongoose.model('Booking', bookingSchema);
