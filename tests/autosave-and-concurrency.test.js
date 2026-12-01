import test from 'node:test';
import assert from 'node:assert/strict';

import { createEditorAutoSaver } from '../src/services/editorService.js';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

test('editorAutoSaver agrupa ediciones rápidas con debounce y actualiza versiones secuencialmente', async () => {
  const requests = [];
  const statuses = [];
  const state = {
    id: 'cal-123',
    version: 1,
    to: 'Daleth',
    from: 'Elias',
    days: 31,
    cells: { 1: { type: 'letter', d: { body: '' } } },
    dayVersions: {}
  };

  let serverDayVersion = 0;
  const cleanup = setupMockEnv(async (url, init) => {
    const body = JSON.parse(init.body);
    requests.push({ url, headers: init.headers, body });
    if (body.action === 'upsert_day') {
      serverDayVersion += 1;
      return new Response(
        JSON.stringify({
          day: {
            id: 'day-1',
            calendar_id: 'cal-123',
            day_number: body.day_number,
            content_type: body.content_type,
            content_data: body.content_data,
            version: serverDayVersion
          },
          signedUrls: {}
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({}), { status: 200 });
  });

  try {
    const saver = createEditorAutoSaver({
      getEditToken: () => 'token-privado-de-prueba-con-alta-entropia-123456',
      getState: () => state,
      onStatusChange: (s) => statuses.push(s.status),
      debounceMs: 30
    });

    saver.scheduleDaySave(1, 'letter', { body: 'H' });
    saver.scheduleDaySave(1, 'letter', { body: 'Ho' });
    saver.scheduleDaySave(1, 'letter', { body: 'Hola amor' });

    assert.equal(saver.hasPendingWork(), true);
    assert.equal(requests.length, 0);

    await sleep(70);
    await saver.flushAll();

    // Solo se envió 1 petición para las 3 pulsaciones rápidas
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.content_data.body, 'Hola amor');
    assert.equal(requests[0].headers['X-Editor-Token'], 'token-privado-de-prueba-con-alta-entropia-123456');
    assert.equal(state.dayVersions[1], 1);
    assert.equal(statuses.at(-1), 'saved');
  } finally {
    cleanup();
  }
});

test('editorAutoSaver detecta conflictos de versión (409) sin sobrescribir silenciosamente', async () => {
  const statuses = [];
  const state = {
    id: 'cal-123',
    version: 1,
    cells: {},
    dayVersions: {}
  };

  const cleanup = setupMockEnv(async () => {
    return new Response(
      JSON.stringify({
        code: 'VERSION_CONFLICT',
        error: 'Existe una versión más reciente en la nube.'
      }),
      { status: 409, headers: { 'Content-Type': 'application/json' } }
    );
  });

  try {
    const saver = createEditorAutoSaver({
      getEditToken: () => 'token-privado-de-prueba-con-alta-entropia-123456',
      getState: () => state,
      onStatusChange: (s) => statuses.push(s),
      debounceMs: 10
    });

    await assert.rejects(
      () => saver.scheduleSettingsSave({ theme: 'noche' }, { immediate: true }),
      (err) => err.code === 'VERSION_CONFLICT'
    );
    assert.equal(statuses.at(-1).status, 'conflict');
  } finally {
    cleanup();
  }
});

test('editorAutoSaver reporta error de red de forma controlada', async () => {
  const statuses = [];
  const state = { id: 'cal-123', version: 1, cells: {}, dayVersions: {} };

  const cleanup = setupMockEnv(async () => {
    throw new Error('Failed to fetch');
  });

  try {
    const saver = createEditorAutoSaver({
      getEditToken: () => 'token-privado-de-prueba-con-alta-entropia-123456',
      getState: () => state,
      onStatusChange: (s) => statuses.push(s),
      debounceMs: 10
    });

    await assert.rejects(
      () => saver.scheduleSettingsSave({ to: 'Daleth' }, { immediate: true }),
      (err) => err.code === 'NETWORK_ERROR'
    );
    assert.equal(statuses.at(-1).status, 'error');
    assert.match(statuses.at(-1).message, /conexión/i);
  } finally {
    cleanup();
  }
});
