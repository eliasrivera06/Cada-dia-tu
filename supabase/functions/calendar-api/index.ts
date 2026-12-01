import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const BUCKET = 'calendar-media';
const SIGNED_URL_TTL_SECONDS = 3600;
const MAX_VIDEO_BYTES = 150 * 1024 * 1024;
const MAX_AUDIO_BYTES = 30 * 1024 * 1024;
const MAX_GIF_BYTES = 25 * 1024 * 1024;
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

const VALID_THEMES = new Set(['rosa', 'navidad', 'noche', 'crema']);
const VALID_TYPES = new Set([
  '',
  'photo',
  'gallery',
  'video',
  'audio',
  'spotify',
  'apple',
  'youtube',
  'tiktok',
  'letter',
  'voucher',
  'quiz',
  'puzzle',
  'map',
  'reasons',
  'ba',
  'open',
  'count',
  'gif',
  'link'
]);

const ALLOWED_MIME_BY_KIND: Record<string, { mimes: Set<string>; maxBytes: number }> = {
  photo: {
    mimes: new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
    maxBytes: MAX_PHOTO_BYTES
  },
  gif: {
    mimes: new Set(['image/gif']),
    maxBytes: MAX_GIF_BYTES
  },
  video: {
    mimes: new Set(['video/mp4', 'video/webm', 'video/quicktime']),
    maxBytes: MAX_VIDEO_BYTES
  },
  audio: {
    mimes: new Set(['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/webm']),
    maxBytes: MAX_AUDIO_BYTES
  }
};

function getCorsHeaders(): Record<string, string> {
  const origin = Deno.env.get('ALLOWED_ORIGIN') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-editor-token',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store'
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(),
      'Content-Type': 'application/json; charset=utf-8'
    }
  });
}

function generatePrivateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function sanitizeSegment(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'file';
}

function sanitizeExtension(ext: string): string {
  const clean = ext.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
  return clean || 'bin';
}

function extractStoragePaths(contentData: unknown): string[] {
  if (!contentData || typeof contentData !== 'object') return [];
  const data = contentData as Record<string, unknown>;
  const paths: string[] = [];

  for (const val of Object.values(data)) {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const p = (val as Record<string, unknown>).path;
      if (typeof p === 'string' && p.length > 0) paths.push(p);
    } else if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item === 'object') {
          const p = (item as Record<string, unknown>).path;
          if (typeof p === 'string' && p.length > 0) paths.push(p);
        }
      }
    }
  }
  return paths;
}

function validateContentData(contentData: unknown, calendarId: string, dayNumber: number): string | null {
  if (!contentData || typeof contentData !== 'object' || Array.isArray(contentData)) {
    return 'Formato inválido de content_data.';
  }
  const serialized = JSON.stringify(contentData);
  if (serialized.includes('data:image/') || serialized.includes('data:video/') || serialized.includes('data:audio/') || serialized.includes('blob:')) {
    return 'No se permite guardar archivos Base64 ni URLs temporales en la base de datos.';
  }
  const expectedPrefix = `${calendarId}/day-${dayNumber}/`;
  const paths = extractStoragePaths(contentData);
  for (const p of paths) {
    if (p.includes('..') || !p.startsWith(expectedPrefix)) {
      return 'Ruta de almacenamiento inválida para este calendario o día.';
    }
  }
  return null;
}

function getAdminClient() {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    throw new Error('Configuración incompleta del servidor Supabase.');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

async function authorizeCalendar(supabaseAdmin: ReturnType<typeof createClient>, req: Request) {
  const token = req.headers.get('x-editor-token')?.trim() || '';
  if (token.length < 32 || token.length > 128) {
    return { error: jsonResponse({ error: 'Enlace privado inválido o no autorizado.' }, 401), calendar: null };
  }
  const tokenHash = await sha256Hex(token);
  const { data: calendar, error } = await supabaseAdmin
    .from('calendars')
    .select('id, creator_name, recipient_name, start_date, number_of_days, unlock_time, timezone, theme, simple_view, version, created_at, updated_at')
    .eq('editor_token_hash', tokenHash)
    .maybeSingle();

  if (error) {
    console.error('authorizeCalendar db error:', error.code);
    return { error: jsonResponse({ error: 'No se pudo verificar el calendario.' }, 500), calendar: null };
  }
  if (!calendar) {
    return { error: jsonResponse({ error: 'No autorizado o calendario no encontrado.' }, 401), calendar: null };
  }
  return { error: null, calendar };
}

async function createSignedUrlMap(
  supabaseAdmin: ReturnType<typeof createClient>,
  paths: string[]
): Promise<Record<string, string>> {
  const uniquePaths = Array.from(new Set(paths.filter(Boolean)));
  if (uniquePaths.length === 0) return {};

  const { data, error } = await supabaseAdmin.storage
    .from(BUCKET)
    .createSignedUrls(uniquePaths, SIGNED_URL_TTL_SECONDS);

  if (error || !data) {
    console.error('createSignedUrls error:', error?.message);
    return {};
  }

  const map: Record<string, string> = {};
  for (const item of data) {
    if (item.path && item.signedUrl) {
      map[item.path] = item.signedUrl;
    }
  }
  return map;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: getCorsHeaders() });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método no permitido.' }, 405);
  }

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: 'Cuerpo JSON inválido.' }, 400);
  }

  const action = String(payload.action || '');
  const supabaseAdmin = getAdminClient();

  try {
    if (action === 'create_calendar') {
      const creatorName = String(payload.creator_name || '').trim();
      const recipientName = String(payload.recipient_name || '').trim();
      const startDate = String(payload.start_date || '').trim();
      const numberOfDays = Number(payload.number_of_days);
      const unlockTime = String(payload.unlock_time || '08:00').trim();
      const timezone = String(payload.timezone || 'America/Lima').trim();
      const theme = String(payload.theme || 'rosa').trim();
      const simpleView = Boolean(payload.simple_view);
      const migrationKey = payload.migration_key ? String(payload.migration_key).trim() : null;

      if (!creatorName || !recipientName) {
        return jsonResponse({ error: 'Ingresa tu nombre y el nombre de tu pareja.' }, 400);
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
        return jsonResponse({ error: 'Fecha de inicio inválida.' }, 400);
      }
      if (!Number.isInteger(numberOfDays) || numberOfDays < 1 || numberOfDays > 31) {
        return jsonResponse({ error: 'El número de días debe estar entre 1 y 31.' }, 400);
      }
      if (!VALID_THEMES.has(theme)) {
        return jsonResponse({ error: 'Temática no válida.' }, 400);
      }

      if (migrationKey) {
        const { data: existing } = await supabaseAdmin
          .from('calendars')
          .select('id')
          .eq('migration_key', migrationKey)
          .maybeSingle();
        if (existing) {
          return jsonResponse(
            {
              code: 'ALREADY_MIGRATED',
              error: 'Este calendario local ya fue migrado previamente para evitar duplicados.'
            },
            409
          );
        }
      }

      const editToken = generatePrivateToken();
      const tokenHash = await sha256Hex(editToken);

      const { data: calendar, error } = await supabaseAdmin
        .from('calendars')
        .insert({
          creator_name: creatorName.slice(0, 120),
          recipient_name: recipientName.slice(0, 120),
          start_date: startDate,
          number_of_days: numberOfDays,
          unlock_time: unlockTime.length === 5 ? `${unlockTime}:00` : unlockTime,
          timezone: timezone || 'America/Lima',
          theme,
          simple_view: simpleView,
          editor_token_hash: tokenHash,
          migration_key: migrationKey
        })
        .select('id, creator_name, recipient_name, start_date, number_of_days, unlock_time, timezone, theme, simple_view, version, created_at, updated_at')
        .single();

      if (error || !calendar) {
        if (error?.code === '23505' && migrationKey) {
          return jsonResponse(
            {
              code: 'ALREADY_MIGRATED',
              error: 'Este calendario local ya fue migrado previamente.'
            },
            409
          );
        }
        console.error('create_calendar error:', error?.code);
        return jsonResponse({ error: 'No se pudo crear el calendario.' }, 500);
      }

      return jsonResponse({
        calendar,
        days: [],
        redemptions: [],
        signedUrls: {},
        editToken
      }, 201);
    }

    // Todas las demás operaciones requieren token privado válido
    const auth = await authorizeCalendar(supabaseAdmin, req);
    if (auth.error || !auth.calendar) return auth.error!;
    const calendar = auth.calendar;

    if (action === 'get_calendar') {
      const { data: days, error: daysError } = await supabaseAdmin
        .from('calendar_days')
        .select('id, calendar_id, day_number, content_type, content_data, version, created_at, updated_at')
        .eq('calendar_id', calendar.id)
        .order('day_number', { ascending: true });

      if (daysError) {
        return jsonResponse({ error: 'No se pudieron cargar los días del calendario.' }, 500);
      }

      const dayIds = (days || []).map((d) => d.id);
      let redemptions: unknown[] = [];
      if (dayIds.length > 0) {
        const { data: redData, error: redError } = await supabaseAdmin
          .from('redemptions')
          .select('id, calendar_day_id, redeemed, redeemed_at')
          .in('calendar_day_id', dayIds);
        if (redError) {
          return jsonResponse({ error: 'No se pudo cargar el estado de los vales.' }, 500);
        }
        redemptions = redData || [];
      }

      const allPaths: string[] = [];
      for (const day of days || []) {
        allPaths.push(...extractStoragePaths(day.content_data));
      }
      const signedUrls = await createSignedUrlMap(supabaseAdmin, allPaths);

      return jsonResponse({
        calendar,
        days: days || [],
        redemptions,
        signedUrls
      });
    }

    if (action === 'update_calendar') {
      const expectedVersion = payload.expected_version !== undefined ? Number(payload.expected_version) : null;
      const updates: Record<string, unknown> = {};

      if (payload.creator_name !== undefined) {
        const v = String(payload.creator_name).trim();
        if (!v) return jsonResponse({ error: 'El nombre del creador no puede quedar vacío.' }, 400);
        updates.creator_name = v.slice(0, 120);
      }
      if (payload.recipient_name !== undefined) {
        const v = String(payload.recipient_name).trim();
        if (!v) return jsonResponse({ error: 'El nombre de tu pareja no puede quedar vacío.' }, 400);
        updates.recipient_name = v.slice(0, 120);
      }
      if (payload.start_date !== undefined) {
        const v = String(payload.start_date).trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return jsonResponse({ error: 'Fecha de inicio inválida.' }, 400);
        updates.start_date = v;
      }
      if (payload.number_of_days !== undefined) {
        const n = Number(payload.number_of_days);
        if (!Number.isInteger(n) || n < 1 || n > 31) {
          return jsonResponse({ error: 'El número de días debe estar entre 1 y 31.' }, 400);
        }
        updates.number_of_days = n;
      }
      if (payload.unlock_time !== undefined) {
        const t = String(payload.unlock_time).trim();
        updates.unlock_time = t.length === 5 ? `${t}:00` : t;
      }
      if (payload.timezone !== undefined) {
        updates.timezone = String(payload.timezone).trim() || 'America/Lima';
      }
      if (payload.theme !== undefined) {
        const th = String(payload.theme).trim();
        if (!VALID_THEMES.has(th)) return jsonResponse({ error: 'Temática no válida.' }, 400);
        updates.theme = th;
      }
      if (payload.simple_view !== undefined) {
        updates.simple_view = Boolean(payload.simple_view);
      }

      if (Object.keys(updates).length === 0) {
        return jsonResponse({ calendar });
      }

      if (expectedVersion !== null && calendar.version !== expectedVersion) {
        return jsonResponse(
          {
            code: 'VERSION_CONFLICT',
            error: 'Existe una versión más reciente del calendario en la nube.',
            calendar
          },
          409
        );
      }

      let query = supabaseAdmin
        .from('calendars')
        .update(updates)
        .eq('id', calendar.id);

      if (expectedVersion !== null) {
        query = query.eq('version', expectedVersion);
      }

      const { data: updated, error } = await query
        .select('id, creator_name, recipient_name, start_date, number_of_days, unlock_time, timezone, theme, simple_view, version, created_at, updated_at')
        .maybeSingle();

      if (error) {
        return jsonResponse({ error: 'No se pudo actualizar la configuración del calendario.' }, 500);
      }
      if (!updated) {
        return jsonResponse(
          {
            code: 'VERSION_CONFLICT',
            error: 'Existe una versión más reciente del calendario en la nube.'
          },
          409
        );
      }

      return jsonResponse({ calendar: updated });
    }

    if (action === 'upsert_day') {
      const dayNumber = Number(payload.day_number);
      const contentType = String(payload.content_type || '');
      const contentData = payload.content_data ?? {};
      const expectedVersion = payload.expected_version !== undefined && payload.expected_version !== null
        ? Number(payload.expected_version)
        : null;
      const cleanupPaths = Array.isArray(payload.cleanup_paths) ? payload.cleanup_paths.map(String) : [];

      if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) {
        return jsonResponse({ error: 'Número de día inválido (1 a 31).' }, 400);
      }
      if (!VALID_TYPES.has(contentType)) {
        return jsonResponse({ error: 'Tipo de contenido no soportado.' }, 400);
      }

      const dataErr = validateContentData(contentData, calendar.id, dayNumber);
      if (dataErr) {
        return jsonResponse({ error: dataErr }, 400);
      }

      const { data: existingDay } = await supabaseAdmin
        .from('calendar_days')
        .select('id, content_type, content_data, version')
        .eq('calendar_id', calendar.id)
        .eq('day_number', dayNumber)
        .maybeSingle();

      let savedDay;
      if (existingDay) {
        if (expectedVersion !== null && existingDay.version !== expectedVersion) {
          return jsonResponse(
            {
              code: 'VERSION_CONFLICT',
              error: `El día ${dayNumber} tiene una versión más reciente en la nube.`,
              day: existingDay
            },
            409
          );
        }

        let updateQuery = supabaseAdmin
          .from('calendar_days')
          .update({
            content_type: contentType,
            content_data: contentData
          })
          .eq('id', existingDay.id);

        if (expectedVersion !== null) {
          updateQuery = updateQuery.eq('version', expectedVersion);
        }

        const { data: updatedDay, error: upErr } = await updateQuery
          .select('id, calendar_id, day_number, content_type, content_data, version, created_at, updated_at')
          .maybeSingle();

        if (upErr) {
          return jsonResponse({ error: 'No se pudo guardar el día.' }, 500);
        }
        if (!updatedDay) {
          return jsonResponse(
            {
              code: 'VERSION_CONFLICT',
              error: `El día ${dayNumber} fue modificado recientemente.`
            },
            409
          );
        }
        savedDay = updatedDay;

        if (existingDay.content_type === 'voucher' && contentType !== 'voucher') {
          await supabaseAdmin
            .from('redemptions')
            .update({ redeemed: false, redeemed_at: null })
            .eq('calendar_day_id', existingDay.id);
        }
      } else {
        const { data: insertedDay, error: insErr } = await supabaseAdmin
          .from('calendar_days')
          .insert({
            calendar_id: calendar.id,
            day_number: dayNumber,
            content_type: contentType,
            content_data: contentData
          })
          .select('id, calendar_id, day_number, content_type, content_data, version, created_at, updated_at')
          .single();

        if (insErr || !insertedDay) {
          return jsonResponse({ error: 'No se pudo guardar el día.' }, 500);
        }
        savedDay = insertedDay;
      }

      const validCleanup = cleanupPaths.filter(
        (p) => !p.includes('..') && p.startsWith(`${calendar.id}/`)
      );
      if (validCleanup.length > 0) {
        await supabaseAdmin.storage.from(BUCKET).remove(validCleanup);
      }

      const signedUrls = await createSignedUrlMap(supabaseAdmin, extractStoragePaths(savedDay.content_data));
      return jsonResponse({ day: savedDay, signedUrls });
    }

    if (action === 'set_redemption') {
      const dayNumber = Number(payload.day_number);
      const redeemed = Boolean(payload.redeemed);

      if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) {
        return jsonResponse({ error: 'Día inválido.' }, 400);
      }

      const { data: dayRow, error: dayErr } = await supabaseAdmin
        .from('calendar_days')
        .select('id, content_type')
        .eq('calendar_id', calendar.id)
        .eq('day_number', dayNumber)
        .maybeSingle();

      if (dayErr || !dayRow) {
        return jsonResponse({ error: 'Guarda primero el vale antes de canjearlo.' }, 400);
      }

      const { data: redemption, error: redErr } = await supabaseAdmin
        .from('redemptions')
        .upsert(
          {
            calendar_day_id: dayRow.id,
            redeemed,
            redeemed_at: redeemed ? new Date().toISOString() : null
          },
          { onConflict: 'calendar_day_id' }
        )
        .select('id, calendar_day_id, redeemed, redeemed_at')
        .single();

      if (redErr) {
        return jsonResponse({ error: 'No se pudo actualizar el estado del vale.' }, 500);
      }

      return jsonResponse({ redemption });
    }

    if (action === 'create_upload_url') {
      const dayNumber = Number(payload.day_number);
      const fieldKey = sanitizeSegment(String(payload.field_key || 'file'));
      const kind = String(payload.kind || 'photo');
      const mimeType = String(payload.mime_type || '').toLowerCase();
      const fileSize = Number(payload.file_size || 0);
      const checksum = String(payload.checksum || '').toLowerCase();
      const ext = sanitizeExtension(String(payload.extension || 'bin'));

      if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) {
        return jsonResponse({ error: 'Día inválido para subir archivo.' }, 400);
      }

      const rule = ALLOWED_MIME_BY_KIND[kind];
      if (!rule) {
        return jsonResponse({ error: 'Tipo de archivo multimedia no válido.' }, 400);
      }
      if (!rule.mimes.has(mimeType)) {
        return jsonResponse({ error: `Formato no permitido (${mimeType || 'desconocido'}).` }, 400);
      }
      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > rule.maxBytes) {
        const maxMb = Math.round(rule.maxBytes / (1024 * 1024));
        return jsonResponse({ error: `El archivo supera el límite permitido de ${maxMb} MB.` }, 400);
      }
      if (!/^[a-f0-9]{16,64}$/.test(checksum)) {
        return jsonResponse({ error: 'Firma de archivo inválida.' }, 400);
      }

      const folder = `${calendar.id}/day-${dayNumber}`;
      const filename = `${fieldKey}-${checksum.slice(0, 16)}.${ext}`;
      const path = `${folder}/${filename}`;

      // Deduplicación: si el archivo exacto ya existe en Storage, evitamos subirlo de nuevo
      const { data: listed } = await supabaseAdmin.storage.from(BUCKET).list(folder, {
        search: filename
      });
      const alreadyExists = Array.isArray(listed) && listed.some((f) => f.name === filename);

      if (alreadyExists) {
        const signedUrls = await createSignedUrlMap(supabaseAdmin, [path]);
        return jsonResponse({
          path,
          alreadyExists: true,
          signedReadUrl: signedUrls[path] || ''
        });
      }

      const { data: uploadData, error: uploadErr } = await supabaseAdmin.storage
        .from(BUCKET)
        .createSignedUploadUrl(path, { upsert: true });

      if (uploadErr || !uploadData) {
        console.error('createSignedUploadUrl error:', uploadErr?.message);
        return jsonResponse({ error: 'No se pudo preparar la subida del archivo.' }, 500);
      }

      return jsonResponse({
        path,
        alreadyExists: false,
        signedUrl: uploadData.signedUrl,
        token: uploadData.token
      });
    }

    if (action === 'get_signed_urls') {
      const rawPaths = Array.isArray(payload.paths) ? payload.paths.map(String) : [];
      const validPaths = rawPaths.filter((p) => !p.includes('..') && p.startsWith(`${calendar.id}/`));
      const signedUrls = await createSignedUrlMap(supabaseAdmin, validPaths);
      return jsonResponse({ signedUrls });
    }

    if (action === 'delete_media') {
      const rawPaths = Array.isArray(payload.paths) ? payload.paths.map(String) : [];
      const validPaths = rawPaths.filter((p) => !p.includes('..') && p.startsWith(`${calendar.id}/`));
      if (validPaths.length > 0) {
        const { error: delErr } = await supabaseAdmin.storage.from(BUCKET).remove(validPaths);
        if (delErr) {
          return jsonResponse({ error: 'No se pudieron eliminar los archivos antiguos.' }, 500);
        }
      }
      return jsonResponse({ deleted: validPaths });
    }

    return jsonResponse({ error: 'Acción no reconocida.' }, 400);
  } catch (err) {
    console.error('calendar-api unexpected error:', err instanceof Error ? err.message : 'unknown');
    return jsonResponse({ error: 'Error interno al procesar la solicitud.' }, 500);
  }
});
