// db.js — CRUD Supabase
// Todas las operaciones de base de datos pasan por aquí.

const DB = (() => {
  let db = null;

  function init() {
    const { url, anonKey } = window.SUPABASE_CONFIG || {};
    db = supabase.createClient(url, anonKey);
  }

  // Fila → objeto boda (mismo formato que antes)
  function _aBoda(fila) {
    return { ...fila.data, id: fila.id, creadoEn: fila.creado_en, actualizadoEn: fila.actualizado_en, archivada: !!fila.archivada };
  }

  // Quita campos que no se guardan dentro de data
  function _limpiar(datos) {
    const { id, creadoEn, actualizadoEn, archivada, ...resto } = datos;
    return resto;
  }

  // Crear nueva boda — devuelve el ID generado
  async function crearBoda(datos) {
    const { data, error } = await db.from('weddings')
      .insert({ data: _limpiar(datos) })
      .select('id')
      .single();
    if (error) throw error;
    return data.id;
  }

  // Guardar boda existente por ID
  async function guardarBoda(id, datos) {
    const { error } = await db.from('weddings')
      .upsert({ id, data: _limpiar(datos), actualizado_en: new Date().toISOString() });
    if (error) throw error;
  }

  // ── Guardado con control de versión (editor) ──
  // La "versión" es actualizado_en: solo se guarda si nadie la cambió desde que la leímos.

  async function crearBodaSegura(datos) {
    const { data, error } = await db.from('weddings')
      .insert({ data: _limpiar(datos) })
      .select('id, actualizado_en')
      .single();
    if (error) throw error;
    return { id: data.id, version: data.actualizado_en };
  }

  async function guardarBodaSegura(id, datos, version) {
    let q = db.from('weddings')
      .update({ data: _limpiar(datos), actualizado_en: new Date().toISOString() })
      .eq('id', id);
    if (version) q = q.eq('actualizado_en', version);
    const { data, error } = await q.select('actualizado_en');
    if (error) throw error;
    if (!data || !data.length) {
      const e = new Error('La boda se ha modificado en otro sitio');
      e.conflicto = true;
      throw e;
    }
    return data[0].actualizado_en;
  }

  // Cargar una boda por ID
  async function cargarBoda(id) {
    const { data, error } = await db.from('weddings').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    return data ? _aBoda(data) : null;
  }

  // Cargar una boda para la invitación pública (sin login, solo por ID)
  async function cargarBodaPublica(id) {
    const { data, error } = await db.rpc('get_wedding_public', { p_id: id }).maybeSingle();
    if (error) throw error;
    return data ? _aBoda(data) : null;
  }

  // Listar todas las bodas (para index.html)
  async function listarBodas() {
    const { data, error } = await db.from('weddings')
      .select('*')
      .order('creado_en', { ascending: false });
    if (error) throw error;
    return data.map(_aBoda);
  }

  // Eliminar boda
  async function eliminarBoda(id) {
    const { error } = await db.from('weddings').delete().eq('id', id);
    if (error) throw error;
  }

  // Archivar / desarchivar
  async function archivarBoda(id, archivada) {
    const { error } = await db.from('weddings').update({ archivada }).eq('id', id);
    if (error) throw error;
  }

  // Duplicar como plantilla — devuelve el ID de la copia
  async function duplicarBoda(id) {
    const original = await cargarBoda(id);
    if (!original) throw new Error('Boda no encontrada');
    const copia = JSON.parse(JSON.stringify(original));
    copia.meta = { ...(copia.meta || {}), titulo: ((original.meta && original.meta.titulo) || 'Boda') + ' (copia)' };
    return crearBoda(copia);
  }

  // ── Fotos (Storage, carpeta por boda) ──

  // Reduce fotos grandes antes de subir (máx. 2400px, JPEG 85%)
  async function _comprimir(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400 * 1024) return file;
    try {
      const img = await createImageBitmap(file);
      const escala = Math.min(1, 2400 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * escala);
      canvas.height = Math.round(img.height * escala);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.85));
      return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
    } catch (e) {
      return file;
    }
  }

  // Tipo de archivo por extensión cuando el navegador no lo indica (algunos .m4a/.mp3)
  const TIPOS = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', wav: 'audio/wav', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

  // Sube una foto o una canción a <bodaId>/ y devuelve su URL pública
  async function subirFoto(bodaId, file) {
    if (!bodaId) throw new Error('Guarda la boda antes de subir archivos.');
    if (file.size > 20 * 1024 * 1024) throw new Error('El archivo pesa más de 20 MB.');
    let final = await _comprimir(file);
    const ext = (final.name.split('.').pop() || '').toLowerCase();
    if (!final.type && TIPOS[ext]) final = new File([final], final.name, { type: TIPOS[ext] });
    const nombre = final.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9.]+/g, '-');
    const ruta = bodaId + '/' + Date.now() + '-' + nombre;
    const { error } = await db.storage.from('bodas').upload(ruta, final, { contentType: final.type, cacheControl: '31536000' });
    if (error) throw error;
    return db.storage.from('bodas').getPublicUrl(ruta).data.publicUrl;
  }

  // ── Respuestas de invitados ──

  async function listarRespuestas(bodaId) {
    const [rsvps, formularios] = await Promise.all([
      db.from('rsvps').select('*').eq('boda_id', bodaId).order('enviado_en', { ascending: false }),
      db.from('formularios').select('*').eq('boda_id', bodaId).order('enviado_en', { ascending: false })
    ]);
    if (rsvps.error) throw rsvps.error;
    if (formularios.error) throw formularios.error;
    return { rsvps: rsvps.data, formularios: formularios.data };
  }

  // RSVP de invitado
  // detalles: { adultos, ninos, autobus } (preguntas extra). Si la base de datos aún no tiene
  // la columna "detalles" (falta fase7_rsvp_detalles.sql), se guardan dentro del mensaje.
  async function enviarRSVP(bodaId, { nombre, asistencia, mensaje, detalles }) {
    const fila = { boda_id: bodaId, nombre, asistencia, mensaje };
    const hayDetalles = detalles && Object.keys(detalles).length > 0;
    if (!hayDetalles) {
      const { error } = await db.from('rsvps').insert(fila);
      if (error) throw error;
      return;
    }
    const { error } = await db.from('rsvps').insert({ ...fila, detalles });
    if (!error) return;
    if (!/detalles/i.test(error.message || '')) throw error;
    const resumen = [
      detalles.adultos != null ? 'Adultos: ' + detalles.adultos : '',
      detalles.ninos != null ? 'Niños: ' + detalles.ninos : '',
      detalles.autobus ? 'Autobús: ' + detalles.autobus : ''
    ].filter(Boolean).join(' · ');
    const { error: e2 } = await db.from('rsvps').insert({ ...fila, mensaje: '[' + resumen + ']' + (mensaje ? ' ' + mensaje : '') });
    if (e2) throw e2;
  }

  // Respuestas del formulario personalizado
  async function enviarFormulario(bodaId, respuestas) {
    const { error } = await db.from('formularios').insert({ boda_id: bodaId, respuestas });
    if (error) throw error;
  }

  // ── Auth ──

  async function login(email, password) {
    const { error } = await db.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (!(await esSuperadmin())) {
      await db.auth.signOut();
      throw new Error('Este usuario no tiene acceso de administrador.');
    }
  }

  async function logout(destino) {
    await db.auth.signOut();
    if (destino !== false) window.location.href = destino || 'login.html'; // false = sin redirigir
  }

  // ── Solicitudes de información (web pública) ──

  async function enviarSolicitud(datos) {
    const { error } = await db.from('solicitudes').insert(datos);
    if (error) throw error;
  }

  async function listarSolicitudes() {
    const { data, error } = await db.from('solicitudes').select('*').order('creado_en', { ascending: false });
    if (error) throw error;
    return data;
  }

  async function actualizarSolicitud(id, cambios) {
    const { error } = await db.from('solicitudes').update(cambios).eq('id', id);
    if (error) throw error;
  }

  async function eliminarSolicitud(id) {
    const { error } = await db.from('solicitudes').delete().eq('id', id);
    if (error) throw error;
  }

  async function contarSolicitudesNuevas() {
    const { count, error } = await db.from('solicitudes').select('id', { count: 'exact', head: true }).eq('estado', 'nueva');
    return error ? 0 : count;
  }

  // ── Novios ──

  // Envía enlace de entrada. Solo funciona para emails dados de alta (no crea cuentas).
  async function enlaceNovios(email) {
    const { error } = await db.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: window.location.origin + '/novios' }
    });
    if (error) console.warn(error.message); // no se revela si el email existe
  }

  async function sesion() {
    const { data } = await db.auth.getSession();
    return data.session;
  }

  async function miPerfil() {
    const s = await sesion();
    if (!s) return null;
    const { data } = await db.from('profiles').select('role, wedding_id').eq('id', s.user.id).maybeSingle();
    return data ? { ...data, email: s.user.email } : { role: null, email: s.user.email };
  }

  // Gestión de accesos de novios (panel) → /api/novios
  async function apiNovios(metodo, datos) {
    const s = await sesion();
    if (!s) throw new Error('Sesión caducada');
    const opciones = { method: metodo, headers: { Authorization: 'Bearer ' + s.access_token } };
    let url = '/api/novios';
    if (metodo === 'GET') url += '?boda=' + encodeURIComponent(datos.boda);
    else { opciones.headers['Content-Type'] = 'application/json'; opciones.body = JSON.stringify(datos); }
    const res = await fetch(url, opciones);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'Error ' + res.status);
    return json;
  }

  async function esSuperadmin() {
    const { data, error } = await db.rpc('is_superadmin');
    return !error && data === true;
  }

  // Protege páginas de administración: sin sesión de superadmin → login
  async function requireAdmin() {
    const { data } = await db.auth.getSession();
    if (data.session && (await esSuperadmin())) return data.session.user;
    const volver = encodeURIComponent(window.location.pathname.replace(/^\//, '') + window.location.search);
    window.location.replace('login.html?next=' + volver);
    return new Promise(() => {}); // detiene la carga mientras redirige
  }

  return { init, crearBoda, guardarBoda, cargarBoda, cargarBodaPublica, listarBodas, eliminarBoda, archivarBoda, duplicarBoda, subirFoto, listarRespuestas, enviarRSVP, enviarFormulario, login, logout, requireAdmin,
    crearBodaSegura, guardarBodaSegura,
    enviarSolicitud, listarSolicitudes, actualizarSolicitud, eliminarSolicitud, contarSolicitudesNuevas,
    enlaceNovios, sesion, miPerfil, apiNovios };
})();
