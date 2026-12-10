-- Fase 7: confirmación de asistencia más completa (adultos, niños, autobús).
-- Ejecutar en Supabase → SQL Editor. Se puede ejecutar varias veces.
-- Mientras no se ejecute, la invitación sigue funcionando: esos datos se guardan dentro del mensaje.

alter table rsvps add column if not exists detalles jsonb;

alter table rsvps drop constraint if exists rsvps_detalles_tamano;
alter table rsvps add constraint rsvps_detalles_tamano
  check (detalles is null or (jsonb_typeof(detalles) = 'object' and pg_column_size(detalles) < 1000));
