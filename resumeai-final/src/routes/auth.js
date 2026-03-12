// Auth Routes: Signup, Login, Refresh, Logout, /me
// Security model:
//   - Access token (15min JWT) → stored in JS memory only (never localStorage)
//   - Refresh token (7d opaque) → stored in httpOnly cookie only (JS cannot read)

const express = require('express');
const router  = express.Router();
const bcrypt  = require('bcryptjs');
const { query } = require('../db/pool');
const { generateAccessToken, generateRefreshToken, hashRefreshToken, verifyRefreshTokenHash } = require('../utils/jwt');
const { loginLimiter, signupLimiter, speedLimiter } = require('../middleware/rateLimiter');
const { signupRules, loginRules, validate }          = require('../middleware/validate');
const { requireAuth }                                 = require('../middleware/auth');

const AVATAR_COLORS = ['#00c48c','#ff6b6b','#7c3aed','#f0b429','#e040a0','#0f1f3d','#10b981','#f97316'];
function pickColor(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = name.charCodeAt(i) + ((h << 5) - h);
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
}

function setRefreshCookie(res, token) {
  res.cookie('refresh_token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'strict',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/api/auth',
  });
}

function clearRefreshCookie(res) {
  res.clearCookie('refresh_token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'strict',
    path: '/api/auth',
  });
}

async function auditLog(userId, action, req, details = {}) {
  try {
    await query(
      `INSERT INTO audit_log (user_id, action, ip_address, user_agent, details) VALUES ($1,$2,$3,$4,$5)`,
      [userId || null, action, req.ip, req.get('user-agent') || '', JSON.stringify(details)]
    );
  } catch {}
}

// ─── POST /api/auth/signup ────────────────────────────────────────
router.post('/signup', signupLimiter, speedLimiter, signupRules, validate, async (req, res) => {
  const { name, email, password } = req.body;
  try {
    const existing = await query('SELECT id FROM users WHERE email=$1', [email]);
    if (existing.rows.length > 0)
      return res.status(409).json({ success: false, error: 'An account with this email already exists.', code: 'EMAIL_EXISTS' });

    const passwordHash = await bcrypt.hash(password, parseInt(process.env.BCRYPT_ROUNDS) || 12);
    const avatarColor  = pickColor(name);

    const result = await query(
      `INSERT INTO users (name, email, password_hash, avatar_color) VALUES ($1,$2,$3,$4)
       RETURNING id, name, email, is_admin, avatar_color`,
      [name, email, passwordHash, avatarColor]
    );
    const user = result.rows[0];

    const accessToken  = generateAccessToken(user);
    const refreshToken = generateRefreshToken();
    const refreshHash  = await hashRefreshToken(refreshToken);
    const expiresAt    = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await query(
      `INSERT INTO refresh_tokens (user_id, token_hash, device_info, ip_address, expires_at) VALUES ($1,$2,$3,$4,$5)`,
      [user.id, refreshHash, req.get('user-agent') || '', req.ip, expiresAt]
    );

    setRefreshCookie(res, refreshToken);
    await auditLog(user.id, 'signup', req, { email });

    return res.status(201).json({
      success: true,
      accessToken,
      user: { id: user.id, name: user.name, email: user.email, isAdmin: user.is_admin, avatarColor: user.avatar_color },
    });
  } catch (err) {
    console.error('Signup error:', err.message);
    return res.status(500).json({ success: false, error: 'Server error. Please try again.' });
  }
});

// ─── POST /api/auth/login ─────────────────────────────────────────
router.post('/login', loginLimiter, speedLimiter, loginRules, validate, async (req, res) => {
  const { email, password } = req.body;
  try {
    const result = await query(
      `SELECT id, name, email, password_hash, is_active, is_admin, locked_until, failed_login_count, avatar_color
       FROM users WHERE email=$1`,
      [email]
    );

    const dummyHash = '$2a$12$dummyhashtopreventtimingattacks00000000000000000000000';
    const user = result.rows[0];

    if (user?.locked_until && new Date(user.locked_until) > new Date()) {
      const mins = Math.ceil((new Date(user.locked_until) - Date.now()) / 60000);
      return res.status(429).json({ success: false, error: `Account locked. Try again in ${mins} min.`, code: 'ACCOUNT_LOCKED' });
    }

    const match = await bcrypt.compare(password, user ? user.password_hash : dummyHash);

    if (!user || !match) {
      if (user) {
        const fails = (user.failed_login_count || 0) + 1;
        const lockUntil = fails >= 10 ? new Date(Date.now() + 30 * 60 * 1000) : null;
        await query(`UPDATE users SET failed_login_count=$1, locked_until=$2 WHERE id=$3`, [fails, lockUntil, user.id]);
      }
      return res.status(401).json({ success: false, error: 'Invalid email or password.', code: 'INVALID_CREDENTIALS' });
    }

    if (!user.is_active)
      return res.status(403).json({ success: false, error: 'Account disabled. Contact support.', code: 'ACCOUNT_DISABLED' });

    await query(
      `UPDATE users SET failed_login_count=0, locked_until=NULL, login_count=login_count+1, last_login_at=NOW(), last_login_ip=$1 WHERE id=$2`,
      [req.ip, user.id]
    );

    const accessToken  = generateAccessToken(user);
    const refreshToken = generateRefreshToken();
    const refreshHash  = await hashRefreshToken(refreshToken);

    await query('DELETE FROM refresh_tokens WHERE user_id=$1 AND expires_at < NOW()', [user.id]);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await query(
      `INSERT INTO refresh_tokens (user_id, token_hash, device_info, ip_address, expires_at) VALUES ($1,$2,$3,$4,$5)`,
      [user.id, refreshHash, req.get('user-agent') || '', req.ip, expiresAt]
    );

    setRefreshCookie(res, refreshToken);
    await auditLog(user.id, 'login_success', req);

    return res.status(200).json({
      success: true,
      accessToken,
      user: { id: user.id, name: user.name, email: user.email, isAdmin: user.is_admin, avatarColor: user.avatar_color },
    });
  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(500).json({ success: false, error: 'Server error. Please try again.' });
  }
});

// ─── POST /api/auth/refresh ───────────────────────────────────────
router.post('/refresh', async (req, res) => {
  const rawToken = req.cookies?.refresh_token;
  if (!rawToken)
    return res.status(401).json({ success: false, error: 'No refresh token.', code: 'NO_REFRESH_TOKEN' });

  try {
    const rows = await query(
      `SELECT rt.id, rt.token_hash, rt.user_id,
              u.id AS uid, u.name, u.email, u.is_admin, u.is_active, u.avatar_color
       FROM refresh_tokens rt
       JOIN users u ON u.id = rt.user_id
       WHERE rt.expires_at > NOW() LIMIT 500`
    );

    let matched = null;
    for (const row of rows.rows) {
      if (await verifyRefreshTokenHash(rawToken, row.token_hash)) { matched = row; break; }
    }

    if (!matched || !matched.is_active) {
      clearRefreshCookie(res);
      return res.status(401).json({ success: false, error: 'Invalid or expired refresh token.', code: 'INVALID_REFRESH' });
    }

    await query('DELETE FROM refresh_tokens WHERE id=$1', [matched.id]);

    const newAccess  = generateAccessToken(matched);
    const newRefresh = generateRefreshToken();
    const newHash    = await hashRefreshToken(newRefresh);
    const expiresAt  = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await query(
      `INSERT INTO refresh_tokens (user_id, token_hash, device_info, ip_address, expires_at) VALUES ($1,$2,$3,$4,$5)`,
      [matched.uid, newHash, req.get('user-agent') || '', req.ip, expiresAt]
    );

    setRefreshCookie(res, newRefresh);

    return res.status(200).json({
      success: true,
      accessToken: newAccess,
      user: { id: matched.uid, name: matched.name, email: matched.email, isAdmin: matched.is_admin, avatarColor: matched.avatar_color },
    });
  } catch (err) {
    console.error('Refresh error:', err.message);
    return res.status(500).json({ success: false, error: 'Server error.' });
  }
});

// ─── POST /api/auth/logout ────────────────────────────────────────
router.post('/logout', requireAuth, async (req, res) => {
  try {
    const rawToken = req.cookies?.refresh_token;
    if (rawToken) {
      const tokens = await query('SELECT id, token_hash FROM refresh_tokens WHERE user_id=$1 AND expires_at > NOW()', [req.user.id]);
      for (const row of tokens.rows) {
        if (await verifyRefreshTokenHash(rawToken, row.token_hash)) {
          await query('DELETE FROM refresh_tokens WHERE id=$1', [row.id]);
          break;
        }
      }
    }
    clearRefreshCookie(res);
    await auditLog(req.user.id, 'logout', req);
    return res.status(200).json({ success: true, message: 'Logged out.' });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Server error.' });
  }
});

// ─── GET /api/auth/me ─────────────────────────────────────────────
router.get('/me', requireAuth, async (req, res) => {
  try {
    const result = await query(
      `SELECT id, name, email, avatar_color, is_admin, login_count, created_at FROM users WHERE id=$1`,
      [req.user.id]
    );
    if (!result.rows.length) return res.status(404).json({ success: false, error: 'User not found.' });
    return res.status(200).json({ success: true, user: result.rows[0] });
  } catch {
    return res.status(500).json({ success: false, error: 'Server error.' });
  }
});

module.exports = router;
