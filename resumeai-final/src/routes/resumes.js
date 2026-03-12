const express = require('express');
const router  = express.Router();
const { query }       = require('../db/pool');
const { requireAuth } = require('../middleware/auth');

// NOTE: Static routes (/stats/count, /stats/increment, /user/latest) MUST come before /:id

// GET /api/resumes/stats/count — public
router.get('/stats/count', async (req, res) => {
  try {
    const stat   = await query(`SELECT value FROM site_stats WHERE key='resume_count'`);
    const actual = await query(`SELECT COUNT(*) FROM resumes`);
    const total  = parseInt(stat.rows[0]?.value || 0) + parseInt(actual.rows[0].count);
    return res.json({ success: true, count: total });
  } catch {
    return res.json({ success: true, count: 0 });
  }
});

// POST /api/resumes/stats/increment — auth required
router.post('/stats/increment', requireAuth, async (req, res) => {
  try {
    await query(
      `INSERT INTO site_stats (key, value) VALUES ('resume_count', 1)
       ON CONFLICT (key) DO UPDATE SET value = site_stats.value + 1, updated_at = NOW()`
    );
    return res.json({ success: true });
  } catch {
    return res.json({ success: true });
  }
});

// GET /api/resumes/user/latest — get most recent resume data for auto-fill in builder
router.get('/user/latest', requireAuth, async (req, res) => {
  try {
    const result = await query(
      `SELECT id, resume_data, template, updated_at
       FROM resumes WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 1`,
      [req.user.id]
    );
    if (!result.rows.length)
      return res.json({ success: false, error: 'No resume found.', code: 'NOT_FOUND' });

    const row = result.rows[0];
    // Merge template into the data object
    const data = { ...(row.resume_data || {}), template: row.template };
    return res.json({ success: true, data, resumeId: row.id, savedAt: row.updated_at });
  } catch (err) {
    console.error('Get latest resume error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load resume.' });
  }
});

// GET /api/resumes — all user's resumes (list)
router.get('/', requireAuth, async (req, res) => {
  try {
    const result = await query(
      `SELECT id, title, template, updated_at,
              resume_data->>'fname'  AS first_name,
              resume_data->>'lname'  AS last_name,
              resume_data->>'ptitle' AS job_title
       FROM resumes WHERE user_id=$1 ORDER BY updated_at DESC`,
      [req.user.id]
    );
    return res.json({ success: true, resumes: result.rows });
  } catch {
    return res.status(500).json({ success: false, error: 'Failed to load resumes.' });
  }
});

// GET /api/resumes/:id — single resume
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const result = await query('SELECT * FROM resumes WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
    if (!result.rows.length) return res.status(404).json({ success: false, error: 'Resume not found.' });
    return res.json({ success: true, resume: result.rows[0] });
  } catch {
    return res.status(500).json({ success: false, error: 'Failed to load resume.' });
  }
});

// POST /api/resumes — save new resume
router.post('/', requireAuth, async (req, res) => {
  const { title, template, resume_data } = req.body;
  if (!resume_data || typeof resume_data !== 'object')
    return res.status(400).json({ success: false, error: 'resume_data is required.' });
  try {
    const result = await query(
      `INSERT INTO resumes (user_id, title, template, resume_data) VALUES ($1,$2,$3,$4)
       RETURNING id, title, template, created_at, updated_at`,
      [req.user.id, title || 'My Resume', template || 'modern', JSON.stringify(resume_data)]
    );
    return res.status(201).json({ success: true, resume: result.rows[0] });
  } catch (err) {
    console.error('Save resume error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to save resume.' });
  }
});

// PUT /api/resumes/:id — update resume
router.put('/:id', requireAuth, async (req, res) => {
  const { title, template, resume_data } = req.body;
  try {
    const sets = [], vals = [];
    let i = 1;
    if (title)       { sets.push(`title=$${i++}`);       vals.push(title); }
    if (template)    { sets.push(`template=$${i++}`);    vals.push(template); }
    if (resume_data) { sets.push(`resume_data=$${i++}`); vals.push(JSON.stringify(resume_data)); }
    if (!sets.length) return res.status(400).json({ success: false, error: 'Nothing to update.' });
    sets.push('updated_at=NOW()');
    vals.push(req.params.id, req.user.id);

    const result = await query(
      `UPDATE resumes SET ${sets.join(',')} WHERE id=$${i++} AND user_id=$${i} RETURNING id, title, template, updated_at`,
      vals
    );
    if (!result.rowCount) return res.status(404).json({ success: false, error: 'Resume not found.' });
    return res.json({ success: true, resume: result.rows[0] });
  } catch (err) {
    console.error('Update resume error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to update resume.' });
  }
});

// DELETE /api/resumes/:id
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const result = await query('DELETE FROM resumes WHERE id=$1 AND user_id=$2 RETURNING id', [req.params.id, req.user.id]);
    if (!result.rowCount) return res.status(404).json({ success: false, error: 'Resume not found.' });
    return res.json({ success: true, message: 'Resume deleted.' });
  } catch {
    return res.status(500).json({ success: false, error: 'Failed to delete resume.' });
  }
});

module.exports = router;
