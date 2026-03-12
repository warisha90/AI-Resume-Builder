require('dotenv').config();
const { pool } = require('./pool');

async function migrate() {
  const client = await pool.connect();
  try {
    console.log('Running migrations...');
    await client.query(`
      CREATE EXTENSION IF NOT EXISTS "pgcrypto";

      CREATE TABLE IF NOT EXISTS users (
        id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name              VARCHAR(100) NOT NULL,
        email             VARCHAR(255) NOT NULL UNIQUE,
        password_hash     TEXT NOT NULL,
        avatar_color      VARCHAR(20) DEFAULT '#0f1f3d',
        is_admin          BOOLEAN DEFAULT FALSE,
        is_active         BOOLEAN DEFAULT TRUE,
        failed_login_count INT DEFAULT 0,
        locked_until      TIMESTAMPTZ,
        login_count       INT DEFAULT 0,
        last_login_at     TIMESTAMPTZ,
        last_login_ip     VARCHAR(50),
        created_at        TIMESTAMPTZ DEFAULT NOW(),
        updated_at        TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS refresh_tokens (
        id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash  TEXT NOT NULL,
        device_info TEXT DEFAULT '',
        ip_address  VARCHAR(50) DEFAULT '',
        expires_at  TIMESTAMPTZ NOT NULL,
        created_at  TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_rt_user ON refresh_tokens(user_id);
      CREATE INDEX IF NOT EXISTS idx_rt_exp  ON refresh_tokens(expires_at);

      CREATE TABLE IF NOT EXISTS reviews (
        id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
        reviewer_name VARCHAR(100) NOT NULL,
        reviewer_role VARCHAR(100) DEFAULT '',
        rating        INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
        review_text   TEXT NOT NULL,
        template_used VARCHAR(50) DEFAULT '',
        verified      BOOLEAN DEFAULT FALSE,
        created_at    TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS resumes (
        id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id     UUID REFERENCES users(id) ON DELETE CASCADE,
        title       VARCHAR(200) DEFAULT 'My Resume',
        template    VARCHAR(50) DEFAULT 'modern',
        resume_data JSONB NOT NULL DEFAULT '{}',
        created_at  TIMESTAMPTZ DEFAULT NOW(),
        updated_at  TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_res_user ON resumes(user_id);
      CREATE INDEX IF NOT EXISTS idx_res_upd  ON resumes(updated_at DESC);

      CREATE TABLE IF NOT EXISTS site_stats (
        key        VARCHAR(100) PRIMARY KEY,
        value      BIGINT DEFAULT 0,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      INSERT INTO site_stats (key, value) VALUES ('resume_count', 0)
        ON CONFLICT (key) DO NOTHING;

      CREATE TABLE IF NOT EXISTS audit_log (
        id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
        action     VARCHAR(100) NOT NULL,
        ip_address VARCHAR(50) DEFAULT '',
        user_agent TEXT DEFAULT '',
        details    JSONB DEFAULT '{}',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);
    console.log('✅ Migration complete! Tables: users, refresh_tokens, reviews, resumes, site_stats, audit_log');
  } catch (err) {
    console.error('❌ Migration failed:', err.message);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch(() => process.exit(1));
