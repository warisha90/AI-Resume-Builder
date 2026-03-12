const { body, validationResult } = require('express-validator');

const signupRules = [
  body('name').trim().notEmpty().withMessage('Name required.').isLength({ min: 2, max: 100 }).escape(),
  body('email').trim().isEmail().withMessage('Valid email required.').normalizeEmail(),
  body('password').isLength({ min: 8 }).withMessage('Password must be 8+ characters.'),
];

const loginRules = [
  body('email').trim().isEmail().normalizeEmail(),
  body('password').notEmpty(),
];

const reviewRules = [
  body('name').trim().notEmpty().withMessage('Name required.').isLength({ max: 100 }).escape(),
  body('rating').isInt({ min: 1, max: 5 }).withMessage('Rating must be 1–5.'),
  body('text').trim().isLength({ min: 10, max: 2000 }).withMessage('Review must be 10–2000 chars.').escape(),
  body('role').optional().trim().isLength({ max: 100 }).escape(),
  body('tpl').optional().trim().isLength({ max: 50 }).escape(),
];

function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty())
    return res.status(400).json({ success: false, error: errors.array()[0].msg, errors: errors.array(), code: 'VALIDATION_ERROR' });
  next();
}

module.exports = { signupRules, loginRules, reviewRules, validate };
