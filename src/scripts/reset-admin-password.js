
import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import readline from 'node:readline';
import User from '../models/User.js';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

const ask = (question) =>
  new Promise((resolve) => rl.question(question, resolve));

try {
  const email = (await ask('Admin email: ')).trim().toLowerCase();
  const password = await ask('New password (minimum 12 characters): ');

  if (!email || !password) {
  throw new Error('Email and password are required.');
}

  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is missing from .env');
  }

  await mongoose.connect(process.env.MONGODB_URI);

  const user = await User.findOne({ email });

  if (!user) {
    throw new Error(`No user found for ${email}`);
  }

  if (user.role !== 'admin') {
    throw new Error('This account does not have the admin role.');
  }

  user.passwordHash = await bcrypt.hash(password, 12);
  await user.save();

  console.log(`Admin password updated successfully for ${email}`);
} catch (error) {
  console.error('Password reset failed:', error.message);
  process.exitCode = 1;
} finally {
  rl.close();
  await mongoose.disconnect().catch(() => {});
}
