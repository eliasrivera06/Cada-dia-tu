export function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;'
  }[c]));
}

export function safeExternalUrl(raw) {
  const val = String(raw || '').trim();
  if (!val) return '#';
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    // Si el usuario escribió sin protocolo (ej. open.spotify.com/...), anteponer https://
    if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(val)) {
      return `https://${val}`;
    }
  }
  return '#';
}

export function sz(n) {
  if (n === 1 || n % 10 === 0) return 'big';
  if (n % 7 === 3) return 'tall';
  if (n % 5 === 1) return 'wide';
  return '';
}

export function normalizeHour(hour) {
  const str = String(hour || '08:00').trim();
  return str.slice(0, 5) || '08:00';
}

export function unlockAt(start, hour, n) {
  const [y, m, d] = String(start || '2026-12-01').split('-').map(Number);
  const [h, mi] = normalizeHour(hour).split(':').map(Number);
  // Hora de Perú (UTC-5 sin horario de verano)
  return Date.UTC(y, m - 1, d + n - 1, (h || 0) + 5, mi || 0);
}

export function isOpenDay(start, hour, n, sim = '') {
  if (sim) return n <= Number(sim);
  return Date.now() >= unlockAt(start, hour, n);
}

export function fmtUnlockDate(start, hour, n) {
  return new Date(unlockAt(start, hour, n) - 5 * 36e5).toLocaleString('es-PE', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function isMediaRef(val) {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val) && typeof val.path === 'string' && val.path.length > 0);
}

export function hasFieldValue(v) {
  if (!v) return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'object') return isMediaRef(v);
  return String(v).trim().length > 0;
}

export function isCellReady(cell) {
  return Boolean(cell && cell.type && cell.d && Object.values(cell.d).some(hasFieldValue));
}

export function countReadyDays(cells, days) {
  let r = 0;
  for (let i = 1; i <= days; i++) {
    if (isCellReady(cells[i])) r++;
  }
  return r;
}

export function extractPathsFromContentData(d) {
  if (!d || typeof d !== 'object') return [];
  const paths = [];
  for (const val of Object.values(d)) {
    if (isMediaRef(val)) {
      paths.push(val.path);
    } else if (Array.isArray(val)) {
      for (const item of val) {
        if (isMediaRef(item)) paths.push(item.path);
      }
    }
  }
  return paths;
}
