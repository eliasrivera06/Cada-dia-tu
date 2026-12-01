export const MEDIA_RULES = {
  photo: {
    label: 'fotografía',
    maxBytes: 15 * 1024 * 1024,
    mimes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
    exts: ['jpg', 'jpeg', 'png', 'webp', 'gif'],
    extFallbackMime: {
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
      gif: 'image/gif'
    }
  },
  gif: {
    label: 'GIF',
    maxBytes: 25 * 1024 * 1024,
    mimes: ['image/gif'],
    exts: ['gif'],
    extFallbackMime: {
      gif: 'image/gif'
    }
  },
  video: {
    label: 'vídeo',
    maxBytes: 150 * 1024 * 1024,
    mimes: ['video/mp4', 'video/webm', 'video/quicktime'],
    exts: ['mp4', 'webm', 'mov'],
    extFallbackMime: {
      mp4: 'video/mp4',
      webm: 'video/webm',
      mov: 'video/quicktime'
    }
  },
  audio: {
    label: 'audio',
    maxBytes: 30 * 1024 * 1024,
    mimes: [
      'audio/mpeg',
      'audio/mp4',
      'audio/x-m4a',
      'audio/aac',
      'audio/ogg',
      'audio/wav',
      'audio/webm'
    ],
    exts: ['mp3', 'm4a', 'aac', 'ogg', 'wav', 'webm'],
    extFallbackMime: {
      mp3: 'audio/mpeg',
      m4a: 'audio/mp4',
      aac: 'audio/aac',
      ogg: 'audio/ogg',
      wav: 'audio/wav',
      webm: 'audio/webm'
    }
  }
};

export function fieldTypeToMediaKind(fieldType) {
  if (fieldType === 'gfile') return 'gif';
  if (fieldType === 'vfile') return 'video';
  if (fieldType === 'afile') return 'audio';
  return 'photo';
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function getExtension(filename, mimeType = '') {
  const parts = String(filename || '').toLowerCase().split('.');
  if (parts.length > 1) {
    const ext = parts.pop().replace(/[^a-z0-9]/g, '');
    if (ext) return ext;
  }
  const mimeMap = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/aac': 'aac',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
    'audio/webm': 'webm'
  };
  return mimeMap[String(mimeType).toLowerCase()] || 'bin';
}

export function validateMediaFile(file, kind) {
  const rule = MEDIA_RULES[kind];
  if (!rule) {
    return { valid: false, error: 'Tipo de archivo no soportado.' };
  }
  if (!file) {
    return { valid: false, error: `Selecciona un archivo de ${rule.label}.` };
  }
  if (file.size <= 0) {
    return { valid: false, error: 'El archivo seleccionado está vacío.' };
  }
  if (file.size > rule.maxBytes) {
    const maxMb = Math.round(rule.maxBytes / (1024 * 1024));
    return {
      valid: false,
      error: `El archivo "${file.name}" pesa ${formatBytes(file.size)} y supera el máximo de ${maxMb} MB para ${rule.label}.`
    };
  }

  const ext = getExtension(file.name, file.type);
  let mime = String(file.type || '').toLowerCase();
  if (!mime && rule.extFallbackMime[ext]) {
    mime = rule.extFallbackMime[ext];
  }
  // Algunos navegadores en Windows asignan audio/x-m4a o video/mp4
  if (mime === 'audio/m4a') mime = 'audio/x-m4a';

  if (!rule.mimes.includes(mime) && !rule.exts.includes(ext)) {
    return {
      valid: false,
      error: `Formato no permitido para ${rule.label}. Formatos aceptados: ${rule.exts.map((e) => '.' + e).join(', ')}.`
    };
  }

  const resolvedMime = rule.mimes.includes(mime) ? mime : rule.extFallbackMime[ext];
  return {
    valid: true,
    mimeType: resolvedMime,
    extension: ext,
    size: file.size,
    name: file.name || `archivo.${ext}`
  };
}

export function dataUrlToFile(dataUrl, baseName = 'imagen') {
  const match = /^data:([^;]+);base64,(.+)$/.exec(String(dataUrl || ''));
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const base64 = match[2];
  const binStr = atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  const ext = getExtension('', mimeType);
  const FileCtor = typeof File !== 'undefined' ? File : null;
  if (FileCtor) {
    return new FileCtor([bytes], `${baseName}.${ext}`, { type: mimeType });
  }
  const blob = new Blob([bytes], { type: mimeType });
  blob.name = `${baseName}.${ext}`;
  return blob;
}
