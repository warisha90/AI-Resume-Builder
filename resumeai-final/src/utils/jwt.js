const jwt    = require('jsonwebtoken');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const ACCESS_SECRET  = process.env.JWT_ACCESS_SECRET  || 'fallback_access_dev_secret';
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'fallback_refresh_dev_secret';

function generateAccessToken(user) {
  return jwt.sign(
    { id: user.id || user.uid, email: user.email, isAdmin: user.is_admin },
    ACCESS_SECRET,
    { expiresIn: '15m', algorithm: 'HS256' }
  );
}

function verifyAccessToken(token) {
  return jwt.verify(token, ACCESS_SECRET, { algorithms: ['HS256'] });
}

function generateRefreshToken() {
  return crypto.randomBytes(48).toString('hex');
}

async function hashRefreshToken(token)          { return bcrypt.hash(token, 10); }
async function verifyRefreshTokenHash(raw, hash) { return bcrypt.compare(raw, hash); }

module.exports = { generateAccessToken, verifyAccessToken, generateRefreshToken, hashRefreshToken, verifyRefreshTokenHash };
