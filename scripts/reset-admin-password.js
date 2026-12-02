
import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import readline from 'node:readline';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

const ask = (question) =>
  new Promise((resolve) => rl.question(question, resolve));

async function main() {
  try {
    const email = (await ask('Admin email: ')).trim().toLowerCase();
    const newPassword = await ask('New password: ');

    if (!email || newPassword.length < 12) {
      throw new Error('Enter an email and a password of at least 12 characters.');
    }

    if (!process.env.MONGODB_URI) {
      throw new Error('MONGODB_URI is missing from your backend .env file.');
    }

    // CHANGE THIS IMPORT to your actual admin/user model.
    const { default: User } = await import('../src/models/User.js');

    await mongoose.connect(process.env.MONGODB_URI);

    // CHANGE "email" and "password" if your schema uses different fields.
    const admin = await User.findOne({ email });

    if (!admin) {
      throw new Error(`No account found for ${email}`);
    }

    // Only reset the intended administrator account.
    if (admin.role && admin.role !== 'admin') {
      throw new Error('The specified account is not an admin.');
    }

    admin.password = await bcrypt.hash(newPassword, 12);
    await admin.save();

    console.log(`Password updated successfully for ${email}`);
  } catch (error) {
    console.error('Password reset failed:', error.message);
    process.exitCode = 1;
  } finally {
    rl.close();
    await mongoose.disconnect().catch(() => {});
  }
}

main();
