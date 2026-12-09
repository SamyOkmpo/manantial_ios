-- Configuración de la tarjeta del versículo del día (administrable desde
-- /admin/configuracion). Se guarda en app_config (clave/valor, lectura pública
-- ya habilitada por la policy app_config_select USING (true)). Estas filas solo
-- SIEMBRAN los valores por defecto; el código ya funciona si faltan, y el
-- `on conflict do nothing` evita pisar cualquier ajuste hecho por el admin.

insert into app_config (key, value) values
  -- Tipografía / velo del versículo
  ('verse_font',   'lora'),
  ('verse_italic', 'true'),
  ('verse_size',   '22'),
  ('verse_scrim',  '1'),
  -- Fondo por tema: watercolor | code | custom. Pizarra estrena el relieve por
  -- código; el resto mantiene su acuarela incluida.
  ('verse_bg_river',            'watercolor'),
  ('verse_bg_deep-blue',        'watercolor'),
  ('verse_bg_olive',            'watercolor'),
  ('verse_bg_bosque-cedros',    'watercolor'),
  ('verse_bg_warm-beige',       'watercolor'),
  ('verse_bg_gracia-carmesi',   'watercolor'),
  ('verse_bg_rosa-saron',       'watercolor'),
  ('verse_bg_piedra-pizarra',   'code'),
  ('verse_bg_spiritual-purple', 'watercolor')
on conflict (key) do nothing;
