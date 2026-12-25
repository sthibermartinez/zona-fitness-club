-- Diagnóstico del corte de caja (solo lectura: no cambia nada).
-- Ejecutar en Supabase > SQL Editor. Antes de compartir el resultado,
-- reemplaza por *** cualquier contraseña o PIN que aparezca escrito.

-- 1. Definición de las funciones del corte
SELECT p.proname AS funcion, pg_get_functiondef(p.oid) AS definicion
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('modificar_corte_privado', 'puede_usar_corte');

-- 2. Tablas cuyo nombre sugiere dónde se guarda la contraseña (solo nombres y columnas)
SELECT table_name, column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (table_name ILIKE '%corte%' OR table_name ILIKE '%config%'
       OR column_name ILIKE '%pin%' OR column_name ILIKE '%contrase%' OR column_name ILIKE '%clave%')
ORDER BY table_name, ordinal_position;
