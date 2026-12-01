import { ApiError, callCalendarApi } from '../config/supabase.js';
import { computeFileChecksum } from '../utils/crypto.js';
import { validateMediaFile } from '../utils/fileValidation.js';

function uploadWithXhr(signedUrl, file, mimeType, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', signedUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType);
    xhr.setRequestHeader('x-upsert', 'true');

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && typeof onProgress === 'function') {
        const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        if (typeof onProgress === 'function') onProgress(100);
        resolve();
      } else {
        reject(
          new ApiError('No se pudo completar la subida del archivo a Storage.', {
            status: xhr.status,
            code: 'STORAGE_UPLOAD_FAILED'
          })
        );
      }
    };

    xhr.onerror = () => {
      reject(
        new ApiError('Error de red al subir el archivo. Verifica tu conexión.', {
          status: 0,
          code: 'NETWORK_ERROR'
        })
      );
    };

    xhr.send(file);
  });
}

async function uploadToSignedUrl(signedUrl, file, mimeType, onProgress) {
  if (typeof XMLHttpRequest !== 'undefined') {
    return uploadWithXhr(signedUrl, file, mimeType, onProgress);
  }
  const res = await fetch(signedUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': mimeType,
      'x-upsert': 'true'
    },
    body: file
  });
  if (!res.ok) {
    throw new ApiError('No se pudo subir el archivo al almacenamiento.', {
      status: res.status,
      code: 'STORAGE_UPLOAD_FAILED'
    });
  }
  if (typeof onProgress === 'function') onProgress(100);
}

/**
 * Valida, deduplica y sube un archivo multimedia al bucket privado `calendar-media`
 * mediante una URL firmada autorizada por el servidor.
 */
export async function uploadMediaFile({
  editToken,
  dayNumber,
  fieldKey,
  file,
  kind,
  onProgress
}) {
  const check = validateMediaFile(file, kind);
  if (!check.valid) {
    throw new ApiError(check.error, { status: 400, code: 'INVALID_FILE' });
  }

  if (typeof onProgress === 'function') onProgress(2);
  const checksum = await computeFileChecksum(file);

  const prep = await callCalendarApi(
    {
      action: 'create_upload_url',
      day_number: dayNumber,
      field_key: fieldKey,
      kind,
      mime_type: check.mimeType,
      file_size: check.size,
      checksum,
      extension: check.extension
    },
    editToken
  );

  let signedUrl = prep.signedReadUrl || '';
  if (prep.alreadyExists) {
    if (typeof onProgress === 'function') onProgress(100);
  } else {
    await uploadToSignedUrl(prep.signedUrl, file, check.mimeType, onProgress);
    const signedRes = await refreshSignedUrls(editToken, [prep.path]);
    signedUrl = signedRes[prep.path] || '';
  }

  return {
    ref: {
      path: prep.path,
      mimeType: check.mimeType,
      size: check.size,
      name: check.name,
      checksum
    },
    signedUrl,
    deduplicated: Boolean(prep.alreadyExists)
  };
}

export async function refreshSignedUrls(editToken, paths) {
  const clean = Array.from(new Set((paths || []).filter(Boolean)));
  if (clean.length === 0) return {};
  const res = await callCalendarApi(
    {
      action: 'get_signed_urls',
      paths: clean
    },
    editToken
  );
  return res.signedUrls || {};
}

export async function deleteUnusedMedia(editToken, paths) {
  const clean = Array.from(new Set((paths || []).filter(Boolean)));
  if (clean.length === 0) return [];
  const res = await callCalendarApi(
    {
      action: 'delete_media',
      paths: clean
    },
    editToken
  );
  return res.deleted || [];
}
