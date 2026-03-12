const express = require('express');
const router  = express.Router();
const { query }       = require('../db/pool');
const { requireAuth } = require('../middleware/auth');
const { reviewRules, validate } = require('../middleware/validate');

// GET /api/reviews — public
router.get('/', async (req, res) => {
  try {
    const result = await query(`
      SELECT r.id, r.reviewer_name AS name, r.reviewer_role AS role,
             r.rating, r.review_text AS text, r.template_used AS tpl,
             r.verified, r.created_at AS "createdAt",
             r.user_id AS "userId", u.avatar_color AS "avatarColor"
      FROM reviews r
      LEFT JOIN users u ON u.id = r.user_id
      ORDER BY r.created_at DESC LIMIT 200
    `);
    return res.json({ success: true, reviews: result.rows });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to load reviews.' });
  }
});

// POST /api/reviews — auth required, one review per user
router.post('/', requireAuth, reviewRules, validate, async (req, res) => {
  const { name, role, rating, text, tpl } = req.body;
  try {
    const existing = await query('SELECT id FROM reviews WHERE user_id=$1', [req.user.id]);
    if (existing.rows.length > 0)
      return res.status(409).json({ success: false, error: 'You already submitted a review.', code: 'ALREADY_REVIEWED' });

    const result = await query(`
      INSERT INTO reviews (user_id, reviewer_name, reviewer_role, rating, review_text, template_used, verified)
      VALUES ($1,$2,$3,$4,$5,$6,TRUE)
      RETURNING id, reviewer_name AS name, reviewer_role AS role, rating,
                review_text AS text, template_used AS tpl, verified,
                created_at AS "createdAt", user_id AS "userId"
    `, [req.user.id, name, role || '', parseInt(rating), text, tpl || '']);

    const review = result.rows[0];
    const u = await query('SELECT avatar_color FROM users WHERE id=$1', [req.user.id]);
    review.avatarColor = u.rows[0]?.avatar_color || '#0f1f3d';

    return res.status(201).json({ success: true, review });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to submit review.' });
  }
});

// DELETE /api/reviews/:id — own review only
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const result = await query('DELETE FROM reviews WHERE id=$1 AND user_id=$2 RETURNING id', [req.params.id, req.user.id]);
    if (!result.rowCount) return res.status(404).json({ success: false, error: 'Review not found or not yours.' });
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ success: false, error: 'Failed to delete review.' });
  }
});

module.exports = router;
