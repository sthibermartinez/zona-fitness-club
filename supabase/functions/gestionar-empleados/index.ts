// Edge Function: gestionar-empleados
// Crea instructores, asigna su usuario y administra su acceso.
// Solo la puede usar una cuenta de administrador activa.
// La clave privada (service_role) vive aquí, en el servidor, nunca en la página.
import { createClient } from 'npm:@supabase/supabase-js@2'

// IMPORTANTE: debe ser EXACTAMENTE igual a DOMINIO_TELEFONO en src/identificadorAcceso.js
const DOMINIO_TELEFONO = 'instructores.zonafitness.app'

function normalizarUsuario(valor: unknown) {
  if (typeof valor !== 'string') return null
  const usuario = valor.trim().toLowerCase()
  return usuario.length >= 3 && usuario.length <= 32 && /^[a-z][a-z0-9]*([._-][a-z0-9]+)*$/.test(usuario)
    ? usuario : null
}

const errorUsuarioInvalido = 'El usuario debe tener de 3 a 32 caracteres y comenzar con una letra. Puedes separar letras y números con punto, guion o guion bajo.'

function correoDeUsuario(usuario: string) {
  return `u-${usuario}@${DOMINIO_TELEFONO}`
}

function esDuplicado(error: { code?: string; message: string } | null) {
  return ['email_exists', 'user_already_exists'].includes(error?.code ?? '') || /already (registered|exists)|already been registered/i.test(error?.message ?? '')
}

const cabecerasCors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
}

function responder(cuerpo: unknown, estado = 200) {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...cabecerasCors, 'Content-Type': 'application/json' }
  })
}

Deno.serve(async (solicitud) => {
  if (solicitud.method === 'OPTIONS') {
    return new Response('ok', { headers: cabecerasCors })
  }

  if (solicitud.method !== 'POST') {
    return responder({ error: 'Método no permitido' }, 405)
  }

  const token = (solicitud.headers.get('Authorization') ?? '').replace('Bearer ', '')

  if (!token) {
    return responder({ error: 'No autenticado' }, 401)
  }

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  // 1. Identificar quién hace la solicitud
  const { data: datosUsuario, error: errorUsuario } = await admin.auth.getUser(token)

  if (errorUsuario || !datosUsuario.user) {
    return responder({ error: 'Tu sesión no es válida. Vuelve a iniciar sesión.' }, 401)
  }

  // 2. Comprobar que es administrador activo
  const { data: perfilLlamador } = await admin
    .from('perfiles')
    .select('rol, activo')
    .eq('id', datosUsuario.user.id)
    .maybeSingle()

  if (!perfilLlamador || perfilLlamador.rol !== 'admin' || !perfilLlamador.activo) {
    return responder({ error: 'Solo el administrador puede realizar esta acción.' }, 403)
  }

  let cuerpo: Record<string, unknown>

  try {
    cuerpo = await solicitud.json()
    if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return responder({ error: 'Solicitud no válida.' }, 400)
  } catch {
    return responder({ error: 'Solicitud no válida.' }, 400)
  }

  const accion = cuerpo.accion

  // ---------------------------------------------------------------
  // CREAR INSTRUCTOR
  // ---------------------------------------------------------------
  if (accion === 'crear') {
    // Los formularios anteriores siguen enviando solo el teléfono durante el despliegue.
    const altaPorUsuario = Object.hasOwn(cuerpo, 'usuario')
    const usuario = normalizarUsuario(cuerpo.usuario)
    const nombre = String(cuerpo.nombre ?? '').trim() || usuario
    const telefono = String(cuerpo.telefono ?? '').replace(/[\s-]/g, '')
    const correoContacto = String(cuerpo.correo ?? '').trim()
    const contrasena = typeof cuerpo.contrasena === 'string' ? cuerpo.contrasena : ''

    if (altaPorUsuario && !usuario) return responder({ error: errorUsuarioInvalido }, 400)
    if (!nombre || nombre.length < 3) return responder({ error: 'Escribe el nombre completo del instructor.' }, 400)
    if ((!altaPorUsuario || telefono) && !/^[0-9]{8}$/.test(telefono)) {
      return responder({ error: 'El teléfono de contacto debe tener 8 dígitos.' }, 400)
    }
    if (correoContacto && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correoContacto) ||
      /^(502[0-9]{8}|u-[a-z0-9._-]+)@instructores\.zonafitness\.app$/i.test(correoContacto))) {
      return responder({ error: 'Escribe un correo de contacto válido.' }, 400)
    }
    if (contrasena.length < 8) return responder({ error: 'La contraseña debe tener al menos 8 caracteres.' }, 400)

    // Comprueba la migración antes de crear la identidad y ofrece un error claro si el dato ya existe.
    const { data: coincidencias, error: errorConsulta } = await admin.from('perfiles')
      .select('id, usuario').eq(telefono ? 'telefono' : 'usuario', telefono || usuario || '').limit(1)
    if (errorConsulta) return responder({ error: 'No se pudo comprobar el perfil. Verifica la instalación de usuarios de instructores.' }, 500)
    if (coincidencias?.length) return responder({ error: telefono ? 'Ese teléfono ya está en otra cuenta.' : 'Ese usuario ya está en uso.' }, 409)

    const { data: creado, error: errorCrear } = await admin.auth.admin.createUser({
      email: usuario ? correoDeUsuario(usuario) : `502${telefono}@${DOMINIO_TELEFONO}`,
      password: contrasena,
      email_confirm: true,
      app_metadata: { zfc_alta: 'instructor_v1' },
      user_metadata: { nombre_completo: nombre, telefono: telefono || null, correo_contacto: correoContacto || null }
    })
    if (errorCrear || !creado.user) {
      const duplicado = esDuplicado(errorCrear)
      return responder({ error: duplicado
        ? 'Ese acceso ya existe. Revisa la lista de instructores.'
        : 'No se pudo crear la cuenta. Revisa los datos y vuelve a intentarlo.' }, duplicado ? 409 : 400)
    }
    // El disparador crea el perfil dentro de la misma transacción de Auth.
    return responder({ ok: true, id: creado.user.id })
  }

  // Las demás acciones necesitan un instructor existente (nunca se toca a un administrador)
  const id = String(cuerpo.id ?? '')

  const { data: objetivo, error: errorObjetivo } = await admin
    .from('perfiles')
    .select(accion === 'asignar_usuario' ? 'id, rol, usuario' : 'id, rol')
    .eq('id', id)
    .maybeSingle()

  if (errorObjetivo) return responder({ error: 'No se pudo comprobar la cuenta del instructor.' }, 500)
  if (!objetivo || objetivo.rol !== 'empleado') {
    return responder({ error: 'Instructor no encontrado.' }, 404)
  }

  if (accion === 'asignar_usuario') {
    const usuario = normalizarUsuario(cuerpo.usuario)
    if (!usuario) return responder({ error: errorUsuarioInvalido }, 400)
    // Se cambia el identificador de la cuenta original. Se conserva su ID, contraseña y estado.
    const { error } = await admin.auth.admin.updateUserById(id, {
      email: correoDeUsuario(usuario), email_confirm: true
    })
    if (error) {
      // Algunas versiones de Auth devuelven un error genérico ante dos correos iguales.
      const { data: ocupado } = await admin.from('perfiles').select('id')
        .eq('usuario', usuario).neq('id', id).limit(1)
      return esDuplicado(error) || ocupado?.length
        ? responder({ error: 'Ese nombre de usuario ya está en uso.' }, 409)
        : responder({ error: 'No se pudo asignar el usuario. Actualiza la lista e inténtalo de nuevo.' }, 400)
    }
    return responder({ ok: true, usuario })
  }

  // ---------------------------------------------------------------
  // ACTIVAR / DESACTIVAR
  // ---------------------------------------------------------------
  if (accion === 'cambiar_estado') {
    const activo = cuerpo.activo === true

    // El perfil es el control principal: bloquea de inmediato todas las funciones
    const { error: errorEstado } = await admin
      .from('perfiles')
      .update({ activo })
      .eq('id', id)

    if (errorEstado) {
      return responder({ error: 'No se pudo cambiar el estado de la cuenta.' }, 500)
    }

    // Además se bloquea (o libera) el inicio de sesión de la cuenta
    const { error: errorBloqueo } = await admin.auth.admin.updateUserById(id, {
      ban_duration: activo ? 'none' : '876000h'
    })

    if (errorBloqueo) {
      return responder({
        ok: true,
        aviso: 'El estado cambió, pero no se pudo actualizar el bloqueo de inicio de sesión.'
      })
    }

    return responder({ ok: true })
  }

  // ---------------------------------------------------------------
  // RESTABLECER CONTRASEÑA
  // ---------------------------------------------------------------
  if (accion === 'restablecer') {
    const contrasena = String(cuerpo.contrasena ?? '')

    if (contrasena.length < 8) {
      return responder({ error: 'La contraseña debe tener al menos 8 caracteres.' }, 400)
    }

    const { error: errorContrasena } = await admin.auth.admin.updateUserById(id, {
      password: contrasena
    })

    if (errorContrasena) {
      return responder({ error: 'No se pudo cambiar la contraseña.' }, 500)
    }

    return responder({ ok: true })
  }

  return responder({ error: 'Acción no reconocida.' }, 400)
})