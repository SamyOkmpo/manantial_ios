-- Elimina la función "Libro completado": se retira por completo (se rehará más
-- adelante). La tabla completed_books solo guardaba qué libros ya se habían
-- CELEBRADO; el dato real de lectura vive en reading_progress (un libro está
-- completo si todos sus capítulos están ahí), así que borrarla no pierde nada
-- que no se pueda recomputar.

drop table if exists public.completed_books;
