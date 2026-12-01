import test from 'node:test';
import assert from 'node:assert/strict';

import { ApiError, callCalendarApi } from '../src/config/supabase.js';
import {
  clearLegacyLocalCalendar,
  detectLegacyMigrationCandidate,
  migrateLegacyCalendar,
  readLegacyLocalData
} from '../src/services/migrationService.js';

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
}

function setupMockEnv(fetchMock) {
  const prevFetch = globalThis.fetch;
  const prevEnv = globalThis.__CDT_TEST_ENV__;
  globalThis.fetch = fetchMock;
  globalThis.__CDT_TEST_ENV__ = {
    VITE_SUPABASE_URL: 'https://example-project.supabase.co',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key'
  };
  return () => {
    globalThis.fetch = prevFetch;
    globalThis.__CDT_TEST_ENV__ = prevEnv;
  };
}

test('callCalendarApi falla con mensaje claro cuando faltan credenciales en .env', async () => {
  await assert.rejects(
    () => callCalendarApi({ action: 'get_calendar' }, 'abc'),
    (err) => err instanceof ApiError && err.code === 'SUPABASE_NOT_CONFIGURED'
  );
});

test('callCalendarApi envía el token privado solo por cabecera y rechaza no autorizados', async () => {
  const calls = [];
  const cleanup = setupMockEnv(async (url, init) => {
    calls.push({ url, headers: init.headers });
    return new Response(
      JSON.stringify({ error: 'No autorizado o calendario no encontrado.' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  });

  try {
    const secretToken = 'super-secret-token-1234567890abcdef';
    await assert.rejects(
      () => callCalendarApi({ action: 'get_calendar' }, secretToken),
      (err) => err instanceof ApiError && err.status === 401
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url.includes(secretToken), false);
    assert.equal(calls[0].headers['X-Editor-Token'], secretToken);
  } finally {
    cleanup();
  }
});

test('migra datos locales a Supabase subiendo imágenes a Storage sin guardar Base64 en BD ni borrar copia local', async () => {
  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const legacyState = {
    step: 4,
    to: 'Daleth',
    from: 'Elias',
    start: '2026-12-01',
    days: 5,
    hour: '08:00',
    theme: 'noche',
    simple: true,
    cells: {
      1: { type: 'photo', d: { img: tinyPng, cap: 'Nuestra foto' } },
      2: { type: 'voucher', d: { title: 'Cena', body: 'Cuando quieras' } },
      3: { type: 'video', d: { vid: '1', cap: 'Video antiguo' } }
    },
    red: { 2: 1 }
  };

  const storage = createMemoryStorage({ cdt: JSON.stringify(legacyState) });
  const rawFound = readLegacyLocalData(storage);
  assert.ok(rawFound);

  const savedDays = [];
  let storageUploaded = 0;

  const cleanup = setupMockEnv(async (url, init) => {
    if (url.startsWith('https://storage.signed.local/upload')) {
      storageUploaded += 1;
      return new Response('', { status: 200 });
    }

    const body = JSON.parse(init.body);
    if (body.action === 'create_calendar') {
      return new Response(
        JSON.stringify({
          calendar: {
            id: 'cal-mig-1',
            creator_name: body.creator_name,
            recipient_name: body.recipient_name,
            start_date: body.start_date,
            number_of_days: body.number_of_days,
            unlock_time: '08:00:00',
            timezone: 'America/Lima',
            theme: body.theme,
            simple_view: body.simple_view,
            version: 1
          },
          editToken: 'token-generado-servidor-0123456789abcdef'
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (body.action === 'create_upload_url') {
      return new Response(
        JSON.stringify({
          path: `cal-mig-1/day-${body.day_number}/${body.field_key}-${body.checksum.slice(0, 16)}.${body.extension}`,
          alreadyExists: false,
          signedUrl: 'https://storage.signed.local/upload',
          token: 'up-tok'
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (body.action === 'get_signed_urls') {
      const signedUrls = {};
      for (const p of body.paths) signedUrls[p] = `https://storage.signed.local/read/${p}`;
      return new Response(JSON.stringify({ signedUrls }), { status: 200 });
    }
    if (body.action === 'upsert_day') {
      savedDays.push(body);
      return new Response(
        JSON.stringify({
          day: {
            id: `day-${body.day_number}`,
            calendar_id: 'cal-mig-1',
            day_number: body.day_number,
            content_type: body.content_type,
            content_data: body.content_data,
            version: 1
          },
          signedUrls: {}
        }),
        { status: 200 }
      );
    }
    if (body.action === 'set_redemption') {
      return new Response(JSON.stringify({ redemption: { redeemed: true } }), { status: 200 });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  });

  try {
    const result = await migrateLegacyCalendar({ storage });
    assert.equal(result.migratedDaysCount, 3);
    assert.equal(result.uploadedMediaCount, 1);
    assert.equal(storageUploaded, 1);
    assert.equal(result.warnings.length, 1);

    // Verifica que no se guardó Base64 en content_data de PostgreSQL
    const day1 = savedDays.find((d) => d.day_number === 1);
    assert.ok(day1.content_data.img.path.startsWith('cal-mig-1/day-1/'));
    assert.equal(JSON.stringify(day1.content_data).includes('data:image/'), false);

    // Verifica que localStorage['cdt'] NO se borró automáticamente
    assert.ok(storage.getItem('cdt'));

    // Verifica detección posterior como ya migrado para evitar duplicados
    const afterCandidate = await detectLegacyMigrationCandidate(storage);
    assert.equal(afterCandidate.alreadyMigrated, true);

    clearLegacyLocalCalendar(storage);
    assert.equal(storage.getItem('cdt'), null);
  } finally {
    cleanup();
  }
});
