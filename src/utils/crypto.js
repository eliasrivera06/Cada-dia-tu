async function sha256Buffer(buffer) {
  if (!globalThis.crypto || !globalThis.crypto.subtle) {
    throw new Error('Tu navegador no soporta criptografía Web Crypto necesaria para validar archivos.');
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeFileChecksum(file) {
  const buffer = await file.arrayBuffer();
  return sha256Buffer(buffer);
}

export async function computeTextHash(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  return sha256Buffer(bytes.buffer);
}
