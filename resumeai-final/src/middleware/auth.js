const { verifyAccessToken } = require('../utils/jwt');

function requireAuth(req, res, next) {
  const auth = req.headers['authorization'];
  if (!auth || !auth.startsWith('Bearer '))
    return res.status(401).json({ success: false, error: 'Authentication required.', code: 'NO_TOKEN' });
  try {
    req.user = verifyAccessToken(auth.slice(7));
    next();
  } catch {
    return res.status(401).json({ success: false, error: 'Invalid or expired token.', code: 'INVALID_TOKEN' });
  }
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (!req.user.isAdmin)
      return res.status(403).json({ success: false, error: 'Admin only.', code: 'FORBIDDEN' });
    next();
  });
}

module.exports = { requireAuth, requireAdmin };
