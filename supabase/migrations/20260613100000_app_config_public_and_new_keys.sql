-- Allow public read of app_config so banner, ai_enabled, etc. work for all users
DROP POLICY IF EXISTS "app_config_select" ON app_config;
CREATE POLICY "app_config_select" ON app_config FOR SELECT USING (true);

-- Seed new keys
INSERT INTO app_config (key, value) VALUES
  ('banner_enabled',        'false'),
  ('banner_text',           ''),
  ('ai_enabled',            'true'),
  ('daily_verse_override',  '')
ON CONFLICT (key) DO NOTHING;
