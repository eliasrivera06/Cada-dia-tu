import {
  DEFAULT_TIMEZONE,
  LOCAL_STORAGE_KEY,
  MIGRATION_RECEIPT_KEY,
  T,
  TH
} from '../utils/constants.js';
import { computeTextHash } from '../utils/crypto.js';
import { dataUrlToFile } from '../utils/fileValidation.js';
import { createCalendar, saveCalendarDay, setVoucherRedemption } from './calendarService.js';
import { uploadMediaFile } from './storageService.js';

export function readLegacyLocalData(storage = globalThis.localStorage) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;

    const hasCells = parsed.cells && Object.keys(parsed.cells).some((k) => {
      const c = parsed.cells[k];
      return c && c.type;
    });
    const customized =
      Boolean(hasCells) ||
      (parsed.to && parsed.to !== 'Daleth') ||
      (parsed.from && parsed.from !== 'Elias') ||
      Number(parsed.step) >= 4;

    if (!customized && !hasCells) return null;
    return { raw, data: parsed };
  } catch {
    return null;
  }
}

export function readMigrationReceipt(storage = globalThis.localStorage) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(MIGRATION_RECEIPT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function detectLegacyMigrationCandidate(storage = globalThis.localStorage) {
  const legacy = readLegacyLocalData(storage);
  if (!legacy) return null;
  const fingerprint = await computeTextHash(legacy.raw);
  const receipt = readMigrationReceipt(storage);
  const alreadyMigrated = Boolean(receipt && receipt.fingerprint === fingerprint);

  const cellCount = Object.values(legacy.data.cells || {}).filter((c) => c && c.type).length;
  return {
    data: legacy.data,
    fingerprint,
    alreadyMigrated,
    receipt: alreadyMigrated ? receipt : null,
    summary: {
      to: legacy.data.to || 'Tu pareja',
      from: legacy.data.from || 'Ti',
      days: Math.min(31, Math.max(1, Number(legacy.data.days) || 31)),
      filledDays: cellCount
    }
  };
}

/**
 * Migra un calendario antiguo guardado en localStorage ('cdt') a Supabase:
 * - Crea el calendario con migration_key para evitar duplicados
 * - Sube imágenes DataURL al bucket privado de Storage
 * - Guarda cada día y estado de vales canjeables
 * - Conserva localStorage['cdt'] intacto hasta confirmación
 */
export async function migrateLegacyCalendar({ storage = globalThis.localStorage, onProgress } = {}) {
  const legacy = readLegacyLocalData(storage);
  if (!legacy) {
    throw new Error('No se encontró un calendario local válido para migrar.');
  }

  const S = legacy.data;
  const fingerprint = await computeTextHash(legacy.raw);
  const migrationKey = `cdt-local-${fingerprint.slice(0, 32)}`;

  if (typeof onProgress === 'function') {
    onProgress({ phase: 'creating', message: 'Creando calendario en la nube...' });
  }

  const daysTotal = Math.min(31, Math.max(1, Number(S.days) || 31));
  const created = await createCalendar(
    {
      from: S.from || 'Elias',
      to: S.to || 'Daleth',
      start: S.start || '2026-12-01',
      days: daysTotal,
      hour: S.hour || '08:00',
      timezone: DEFAULT_TIMEZONE,
      theme: TH[S.theme] ? S.theme : 'rosa',
      simple: Boolean(S.simple)
    },
    migrationKey
  );

  const editToken = created.editToken;
  const calendarId = created.calendar.id;
  const warnings = [];
  let uploadedMediaCount = 0;
  let migratedDaysCount = 0;

  const entries = Object.entries(S.cells || {})
    .map(([k, v]) => [Number(k), v])
    .filter(([n, c]) => Number.isInteger(n) && n >= 1 && n <= 31 && c && (c.type || (c.d && Object.keys(c.d).length > 0)))
    .sort((a, b) => a[0] - b[0]);

  for (let idx = 0; idx < entries.length; idx++) {
    const [dayNumber, cell] = entries[idx];
    const type = T[cell.type] ? cell.type : '';
    const sourceData = cell.d && typeof cell.d === 'object' ? cell.d : {};
    const cleanData = {};

    if (typeof onProgress === 'function') {
      onProgress({
        phase: 'days',
        current: idx + 1,
        total: entries.length,
        message: `Migrando día ${dayNumber} (${idx + 1} de ${entries.length})...`
      });
    }

    for (const [fieldKey, val] of Object.entries(sourceData)) {
      if (fieldKey === 'imgs' && Array.isArray(val)) {
        const uploadedList = [];
        for (let i = 0; i < val.length; i++) {
          const item = val[i];
          if (typeof item === 'string' && item.startsWith('data:')) {
            const file = dataUrlToFile(item, `dia-${dayNumber}-galeria-${i + 1}`);
            if (file) {
              const up = await uploadMediaFile({
                editToken,
                dayNumber,
                fieldKey: `imgs-${i + 1}`,
                file,
                kind: 'photo'
              });
              uploadedList.push(up.ref);
              uploadedMediaCount++;
            }
          } else if (item && typeof item === 'object' && item.path) {
            uploadedList.push(item);
          }
        }
        cleanData.imgs = uploadedList;
      } else if (typeof val === 'string' && val.startsWith('data:')) {
        const kind = type === 'gif' ? 'gif' : 'photo';
        const file = dataUrlToFile(val, `dia-${dayNumber}-${fieldKey}`);
        if (file) {
          const up = await uploadMediaFile({
            editToken,
            dayNumber,
            fieldKey,
            file,
            kind
          });
          cleanData[fieldKey] = up.ref;
          uploadedMediaCount++;
        }
      } else if ((fieldKey === 'vid' || fieldKey === 'aud') && val === '1') {
        warnings.push(
          `Día ${dayNumber}: el ${fieldKey === 'vid' ? 'vídeo' : 'audio'} del prototipo anterior solo vivía en esa sesión y debes volver a seleccionarlo.`
        );
      } else if (val !== undefined && val !== null) {
        cleanData[fieldKey] = val;
      }
    }

    await saveCalendarDay(editToken, dayNumber, type, cleanData, null, []);
    migratedDaysCount++;

    if (type === 'voucher' && S.red && S.red[dayNumber]) {
      await setVoucherRedemption(editToken, dayNumber, true);
    }
  }

  if (storage) {
    storage.setItem(
      MIGRATION_RECEIPT_KEY,
      JSON.stringify({
        fingerprint,
        calendarId,
        migratedAt: new Date().toISOString(),
        migratedDaysCount,
        uploadedMediaCount
      })
    );
  }

  return {
    editToken,
    calendar: created.calendar,
    migratedDaysCount,
    uploadedMediaCount,
    warnings
  };
}

export function clearLegacyLocalCalendar(storage = globalThis.localStorage) {
  if (!storage) return;
  storage.removeItem(LOCAL_STORAGE_KEY);
}
