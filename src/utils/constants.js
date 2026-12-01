export const DEFAULT_TIMEZONE = 'America/Lima';

export const TH = {
  rosa: ['Rosa romántico', '#fbe9df', '#b83a5a', 'th-rosa'],
  navidad: ['Navidad clásica', '#e3efe0', '#b3202a', 'th-navidad'],
  noche: ['Noche estrellada', '#222b52', '#f2c14e', 'th-noche'],
  crema: ['Minimal crema', '#efe7d6', '#6b5a3e', 'th-crema']
};

const F = (k, l, t) => ({ k, l, t });

export const T = {
  photo: ['Foto con pie', [F('img', 'Foto', 'file'), F('cap', 'Pie de foto', 'text')]],
  gallery: ['Galería', [F('imgs', 'Fotos', 'files')]],
  video: ['Vídeo', [F('vid', 'Vídeo', 'vfile'), F('cap', 'Texto', 'text')]],
  audio: ['Audio o nota de voz', [F('aud', 'Audio', 'afile'), F('cap', 'Texto', 'text')]],
  spotify: ['Spotify (canción o playlist)', [F('url', 'Enlace', 'url'), F('cap', 'Dedicatoria', 'text')]],
  apple: ['Apple Music', [F('url', 'Enlace', 'url'), F('cap', 'Dedicatoria', 'text')]],
  youtube: ['YouTube', [F('url', 'Enlace', 'url'), F('cap', 'Dedicatoria', 'text')]],
  tiktok: ['TikTok', [F('url', 'Enlace', 'url'), F('cap', 'Dedicatoria', 'text')]],
  letter: ['Carta', [F('title', 'Título', 'text'), F('body', 'Tu carta', 'area')]],
  voucher: ['Vale canjeable', [F('title', 'Vale por…', 'text'), F('body', 'Condiciones', 'area')]],
  quiz: ['Quiz de pareja', [F('body', 'Una pregunta por línea: pregunta | correcta | falsa | falsa', 'area')]],
  puzzle: ['Puzzle con vuestra foto', [F('img', 'Foto', 'file')]],
  map: ['Mapa de vuestros sitios', [F('body', 'Un sitio por línea: nombre - recuerdo', 'area')]],
  reasons: ['Razones por las que te quiero', [F('body', 'Una razón por línea', 'area')]],
  ba: ['Antes y después', [F('a', 'Antes', 'file'), F('b', 'Después', 'file'), F('cap', 'Texto', 'text')]],
  open: ['Sobre «Ábrelo cuando…»', [F('title', 'Ábrelo cuando…', 'text'), F('body', 'Mensaje', 'area')]],
  count: ['Cuenta atrás', [F('date', 'Fecha', 'date'), F('cap', 'Texto', 'text')]],
  gif: ['GIF', [F('img', 'Archivo GIF', 'gfile'), F('cap', 'Texto', 'text')]],
  link: ['Enlace con tarjeta', [F('url', 'Enlace', 'url'), F('title', 'Título', 'text'), F('body', 'Descripción', 'area')]]
};

export const IDEAS = [
  ['Vale para una cena', 'voucher', { title: 'Vale para una cena' }],
  ['Vale para cancelar un enfado', 'voucher', { title: 'Vale para cancelar un enfado' }],
  ['Razones por las que te quiero', 'reasons'],
  ['Nuestra primera foto juntos', 'photo', { cap: 'Nuestra primera foto juntos' }],
  ['Audio de buenos días', 'audio', { cap: 'Buenos días' }],
  ['Audio de buenas noches', 'audio', { cap: 'Buenas noches' }],
  ['Vuestra canción', 'spotify'],
  ['Carta de amor', 'letter', { title: 'Mi carta para ti' }],
  ['¿Cuánto me conoces?', 'quiz'],
  ['Ábrelo cuando estés triste', 'open', { title: 'Ábrelo cuando estés triste' }],
  ['Foto recreada (antes y después)', 'ba'],
  ['Cuenta atrás para vernos', 'count', { cap: 'Falta poco para vernos' }],
  ['Nuestros sitios', 'map']
];

export const EM = ['❤️', '🎁', '⭐', '✉️', '🧦', '🔔'];

export const LOCAL_STORAGE_KEY = 'cdt';
export const DRAFT_STORAGE_KEY = 'cdt_wizard_draft';
export const MIGRATION_RECEIPT_KEY = 'cdt_migrated_receipt';
export const MEDIA_FIELDS = new Set(['img', 'imgs', 'vid', 'aud', 'a', 'b']);

export function createDefaultDraft() {
  return {
    step: 1,
    to: 'Daleth',
    from: 'Elias',
    start: '2026-12-01',
    days: 31,
    hour: '08:00',
    timezone: DEFAULT_TIMEZONE,
    theme: 'rosa',
    simple: false,
    sel: 1,
    cells: {},
    red: {}
  };
}
