import Payment from '../models/Payment.js';
import QuickPayment from '../models/QuickPayment.js';
import Customer from '../models/Customer.js';
import Booking from '../models/Booking.js';

export async function fulfillRazorpayOrder(orderId, details) {
  const actualAmount = Number(details.amount);
  if (!Number.isFinite(actualAmount) || actualAmount <= 0) throw new Error('Invalid verified payment amount.');

  const payment = await Payment.findOne({ orderId });
  if (payment) {
    if (payment.status === 'paid') return { type: payment.type, alreadyPaid: true };
    const expected = Number(payment.payableAmount ?? payment.amount);
    if (Math.round(actualAmount * 100) !== Math.round(expected * 100)) throw new Error('Payment amount mismatch.');

    const updated = await Payment.findOneAndUpdate(
      { _id: payment._id, status: { $ne: 'paid' } },
      { $set: { status: 'paid', paymentId: details.paymentId, paidAt: new Date() } },
      { new: true },
    );
    if (!updated) return { type: payment.type, alreadyPaid: true };

    if (payment.type === 'pass') {
      await Customer.findByIdAndUpdate(payment.customer, {
        $set: { schedulingPaid: true, paidAt: updated.paidAt, amountPaid: actualAmount },
      });
    } else if (payment.booking) {
      await Booking.updateOne(
        { _id: payment.booking },
        { $set: { paymentStatus: 'Paid', bookingStatus: 'Confirmed', amountPaid: actualAmount } },
      );
    }
    return { type: payment.type, alreadyPaid: false };
  }

  const quick = await QuickPayment.findOne({ orderId });
  if (!quick) throw new Error('Payment order not found.');
  if (quick.status === 'paid') return { type: 'quick', alreadyPaid: true };
  const expected = Number(quick.payableAmount ?? quick.amount);
  if (Math.round(actualAmount * 100) !== Math.round(expected * 100)) throw new Error('Payment amount mismatch.');

  await QuickPayment.findOneAndUpdate(
    { _id: quick._id, status: { $ne: 'paid' } },
    { $set: { status: 'paid', paymentId: details.paymentId, paidAt: new Date() } },
  );
  return { type: 'quick', alreadyPaid: false };
}
