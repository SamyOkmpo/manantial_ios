-- Add inspirations_custom key to app_config
INSERT INTO app_config (key, value)
VALUES ('inspirations_custom', '[]')
ON CONFLICT (key) DO NOTHING;
