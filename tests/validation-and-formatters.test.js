import test from 'node:test';
import assert from 'node:assert/strict';

import { IDEAS, T, TH } from '../src/utils/constants.js';
import {
  countReadyDays,
  extractPathsFromContentData,
  isCellReady,
  safeExternalUrl,
  sz,
  unlockAt
} from '../src/utils/formatters.js';
import { dataUrlToFile, validateMediaFile } from '../src/utils/fileValidation.js';

test('conserva los 19 tipos de contenido, 4 temáticas y 13 ideas', () => {
  assert.equal(Object.keys(T).length, 19);
  assert.deepEqual(Object.keys(TH), ['rosa', 'navidad', 'noche', 'crema']);
  assert.equal(IDEAS.length, 13);
});

test('validación de archivos multimedia y límite de 150 MB para vídeo', () => {
  const validVideo = { name: 'recuerdo.mp4', type: 'video/mp4', size: 150 * 1024 * 1024 };
  assert.equal(validateMediaFile(validVideo, 'video').valid, true);

  const oversizedVideo = { name: 'largo.mp4', type: 'video/mp4', size: 150 * 1024 * 1024 + 1 };
  const overRes = validateMediaFile(oversizedVideo, 'video');
  assert.equal(overRes.valid, false);
  assert.match(overRes.error, /150 MB/);

  const badFormat = { name: 'script.exe', type: 'application/octet-stream', size: 1024 };
  assert.equal(validateMediaFile(badFormat, 'photo').valid, false);

  const windowsMovNoMime = { name: 'clip.mov', type: '', size: 2048 };
  const movRes = validateMediaFile(windowsMovNoMime, 'video');
  assert.equal(movRes.valid, true);
  assert.equal(movRes.mimeType, 'video/quicktime');

  const validAudio = { name: 'nota.m4a', type: 'audio/mp4', size: 4096 };
  assert.equal(validateMediaFile(validAudio, 'audio').valid, true);

  const validGif = { name: 'abrazo.gif', type: 'image/gif', size: 4096 };
  assert.equal(validateMediaFile(validGif, 'gif').valid, true);
});

test('convierte DataURL de imagen a archivo para migración a Storage', () => {
  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const file = dataUrlToFile(tinyPng, 'test');
  assert.ok(file);
  assert.equal(file.type, 'image/png');
  assert.ok(file.size > 0);
});

test('formateadores, estado de casillas, enlaces seguros y horario Perú (UTC-5)', () => {
  assert.equal(sz(1), 'big');
  assert.equal(sz(10), 'big');
  assert.equal(sz(3), 'tall');
  assert.equal(sz(6), 'wide');

  assert.equal(safeExternalUrl('https://open.spotify.com/track/123'), 'https://open.spotify.com/track/123');
  assert.equal(safeExternalUrl('javascript:alert(1)'), '#');

  // 2026-12-01 08:00 hora Perú = 13:00 UTC
  assert.equal(unlockAt('2026-12-01', '08:00', 1), Date.UTC(2026, 11, 1, 13, 0));

  const cells = {
    1: { type: 'letter', d: { title: 'Hola', body: 'Te quiero' } },
    2: { type: 'photo', d: { img: { path: 'cal-1/day-2/img-abc.jpg' } } },
    3: { type: 'letter', d: { title: '', body: '' } }
  };
  assert.equal(isCellReady(cells[1]), true);
  assert.equal(isCellReady(cells[2]), true);
  assert.equal(isCellReady(cells[3]), false);
  assert.equal(countReadyDays(cells, 5), 2);
  assert.deepEqual(extractPathsFromContentData(cells[2].d), ['cal-1/day-2/img-abc.jpg']);
});
