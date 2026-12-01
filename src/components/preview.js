import { EM, T } from '../utils/constants.js';
import {
  esc,
  fmtUnlockDate,
  isCellReady,
  isMediaRef,
  isOpenDay,
  safeExternalUrl,
  sz
} from '../utils/formatters.js';

export function renderPreview({
  state,
  sim,
  resolveMediaUrl,
  ensureSignedUrlsForCell,
  onExitPreview,
  onChangeSim,
  onToggleRedeem
}) {
  const app = document.querySelector('#app');

  let gridHtml = '';
  for (let n = 1; n <= state.days; n++) {
    const lk = !isOpenDay(state.start, state.hour, n, sim);
    gridHtml += `<div class="c ${sz(n)} ${lk ? 'lock' : ''}" data-open-day="${n}">
      <span class="e">${EM[n % 6]}</span>
      <span class="n">${lk ? '🔒 ' : ''}${n}</span>
    </div>`;
  }

  app.innerHTML = `
    <div class="wrap">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <button type="button" class="btn alt" id="btn-back-editor">← Volver al editor</button>
        <select id="sim-select" style="width:auto">
          <option value="">Hoy (real)</option>
          ${Array.from({ length: state.days }, (_, i) => `<option value="${i + 1}" ${Number(sim) === i + 1 ? 'selected' : ''}>Simular día ${i + 1}</option>`).join('')}
        </select>
      </div>
      <div style="text-align:center;margin:24px 0">
        <div class="eb">De ${esc(state.from)}</div>
        <h1 style="font-size:34px">Para ${esc(state.to)}</h1>
        <div style="opacity:.7">Una casilla al día, ni una antes.</div>
      </div>
      <div class="g" id="prev-grid" style="grid-auto-rows:74px;max-height:none">${gridHtml}</div>
    </div>
  `;

  app.querySelector('#btn-back-editor').addEventListener('click', onExitPreview);
  app.querySelector('#sim-select').addEventListener('change', (e) => onChangeSim(e.target.value));
  app.querySelector('#prev-grid').addEventListener('click', (e) => {
    const card = e.target.closest('[data-open-day]');
    if (card) {
      openPreviewDay({
        n: Number(card.dataset.openDay),
        state,
        sim,
        resolveMediaUrl,
        ensureSignedUrlsForCell,
        onToggleRedeem
      });
    }
  });
}

async function openPreviewDay({
  n,
  state,
  sim,
  resolveMediaUrl,
  ensureSignedUrlsForCell,
  onToggleRedeem
}) {
  const c = state.cells[n];
  const open = isOpenDay(state.start, state.hour, n, sim);
  const ov = document.querySelector('#ov');

  if (!open) {
    showOverlay(`<h2>Día ${n}</h2><p>🔒 Aún no. Se abre el ${fmtUnlockDate(state.start, state.hour, n)} (hora Perú).</p>`);
    return;
  }

  if (!isCellReady(c)) {
    showOverlay(`<h2>Día ${n}</h2><p>Esta casilla aún está en preparación 💌</p>`);
    return;
  }

  if (ensureSignedUrlsForCell) {
    await ensureSignedUrlsForCell(c);
  }

  const contentHtml = buildDayBodyHtml(n, c, state, resolveMediaUrl);
  const modal = showOverlay(`<h2>Día ${n}</h2>${contentHtml}`);

  if (c.type === 'voucher') {
    const btn = modal.querySelector('#btn-redeem');
    btn?.addEventListener('click', async () => {
      btn.disabled = true;
      await onToggleRedeem(n);
      openPreviewDay({ n, state, sim, resolveMediaUrl, ensureSignedUrlsForCell, onToggleRedeem });
    });
  }

  if (c.type === 'ba') {
    const img = modal.querySelector('#ba');
    const urlA = isMediaRef(c.d.a) ? resolveMediaUrl(c.d.a.path) : '';
    const urlB = isMediaRef(c.d.b) ? resolveMediaUrl(c.d.b.path) : '';
    img?.addEventListener('click', () => {
      if (!urlA || !urlB) return;
      const showingB = img.dataset.f === '1';
      img.src = showingB ? urlA : urlB;
      img.dataset.f = showingB ? '' : '1';
    });
  }

  if (c.type === 'quiz') {
    modal.querySelectorAll('.opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.answered) return;
        btn.dataset.answered = '1';
        btn.textContent += btn.dataset.correct === '1' ? ' ✓' : ' ✗';
      });
    });
  }

  if (c.type === 'puzzle') {
    const imgUrl = isMediaRef(c.d.img) ? resolveMediaUrl(c.d.img.path) : '';
    if (imgUrl) initPuzzle(modal, imgUrl);
  }
}

function showOverlay(innerHtml) {
  const ov = document.querySelector('#ov');
  ov.innerHTML = `<div class="ov" id="ov-backdrop">
    <div class="md" id="ov-modal">
      ${innerHtml}
      <div class="row"><button type="button" class="btn alt" id="ov-close">Cerrar</button></div>
    </div>
  </div>`;
  ov.querySelector('#ov-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'ov-backdrop') ov.innerHTML = '';
  });
  ov.querySelector('#ov-close').addEventListener('click', () => {
    ov.innerHTML = '';
  });
  return ov.querySelector('#ov-modal');
}

function buildDayBodyHtml(n, c, state, resolveMediaUrl) {
  const d = c.d || {};
  const t = c.type;
  const cap = d.cap ? `<p>${esc(d.cap)}</p>` : '';

  if (t === 'photo' || t === 'gif') {
    const url = isMediaRef(d.img) ? resolveMediaUrl(d.img.path) : '';
    return `${url ? `<img src="${esc(url)}" alt="Recuerdo del día ${n}" />` : '<p>No se pudo cargar la imagen.</p>'}${cap}`;
  }
  if (t === 'gallery') {
    return (d.imgs || [])
      .map((x) => {
        const url = isMediaRef(x) ? resolveMediaUrl(x.path) : '';
        return url ? `<img src="${esc(url)}" alt="Foto de galería" />` : '';
      })
      .join('');
  }
  if (t === 'video') {
    const url = isMediaRef(d.vid) ? resolveMediaUrl(d.vid.path) : '';
    return url
      ? `<video controls src="${esc(url)}"></video>${cap}`
      : '<p>El vídeo aún no está disponible.</p>';
  }
  if (t === 'audio') {
    const url = isMediaRef(d.aud) ? resolveMediaUrl(d.aud.path) : '';
    return url
      ? `<audio controls style="width:100%" src="${esc(url)}"></audio>${cap}`
      : '<p>El audio aún no está disponible.</p>';
  }
  if (['spotify', 'apple', 'youtube', 'tiktok'].includes(t)) {
    return `${cap}<p><a class="btn" style="display:inline-block;text-decoration:none" target="_blank" rel="noopener noreferrer" href="${esc(safeExternalUrl(d.url))}">▶ Escuchar: ${esc(T[t][0])}</a></p>`;
  }
  if (t === 'letter') {
    return `<h3>${esc(d.title)}</h3><div class="paper">${esc(d.body)}</div>`;
  }
  if (t === 'open') {
    return `<h3>✉️ ${esc(d.title)}</h3><div class="paper">${esc(d.body)}</div>`;
  }
  if (t === 'voucher') {
    const redeemed = Boolean(state.red?.[n]);
    return `<h3>🎟 ${esc(d.title)}</h3><p>${esc(d.body)}</p><button type="button" class="btn" id="btn-redeem">${redeemed ? '✓ Canjeado' : 'Canjear vale'}</button>`;
  }
  if (t === 'reasons') {
    return `<ol>${String(d.body || '')
      .split('\n')
      .filter((x) => x.trim())
      .map((x) => `<li>${esc(x)}</li>`)
      .join('')}</ol>`;
  }
  if (t === 'map') {
    return String(d.body || '')
      .split('\n')
      .filter((x) => x.trim())
      .map((x) => {
        const [a, ...r] = x.split(' - ');
        return `<p>📍 <b>${esc(a)}</b>${r.length ? '<br>' + esc(r.join(' - ')) : ''}</p>`;
      })
      .join('');
  }
  if (t === 'count') {
    const D = Math.ceil((new Date(`${d.date}T00:00:00-05:00`) - Date.now()) / 864e5);
    return `<h3 style="font-size:46px;text-align:center">${D > 0 ? D : 0}</h3><p style="text-align:center">${D > 0 ? 'días' : '¡Hoy es el día!'}</p>${cap}`;
  }
  if (t === 'link') {
    return `<h3>${esc(d.title)}</h3><p>${esc(d.body)}</p><a class="btn" style="display:inline-block;text-decoration:none" target="_blank" rel="noopener noreferrer" href="${esc(safeExternalUrl(d.url))}">Abrir enlace</a>`;
  }
  if (t === 'ba') {
    const urlA = isMediaRef(d.a) ? resolveMediaUrl(d.a.path) : '';
    return `${urlA ? `<img id="ba" src="${esc(urlA)}" alt="Antes y después" style="cursor:pointer" />` : '<p>Falta subir la foto "Antes".</p>'}<p style="text-align:center;font-size:12px">Toca la foto para cambiar</p>${cap}`;
  }
  if (t === 'quiz') {
    return String(d.body || '')
      .split('\n')
      .filter((x) => x.includes('|'))
      .map((x) => {
        const [q, ...o] = x.split('|').map((s) => s.trim());
        const opts = o
          .map((a, i) => ({ a, correct: i === 0 }))
          .sort(() => Math.random() - 0.5);
        return `<p><b>${esc(q)}</b></p>${opts
          .map(
            (z) =>
              `<button type="button" class="opt" data-correct="${z.correct ? '1' : '0'}">${esc(z.a)}</button>`
          )
          .join('')}`;
      })
      .join('');
  }
  if (t === 'puzzle') {
    return `<p>Toca dos piezas para intercambiarlas.</p><div class="pz" id="pz"></div><p id="pzm" style="text-align:center"></p>`;
  }
  return '';
}

function initPuzzle(modal, imgUrl) {
  const pieces = [0, 1, 2, 3, 4, 5, 6, 7, 8].sort(() => Math.random() - 0.5);
  let selected = null;
  const board = modal.querySelector('#pz');
  const msg = modal.querySelector('#pzm');

  function draw() {
    board.innerHTML = pieces
      .map(
        (v, i) =>
          `<div class="${selected === i ? 's' : ''}" data-piece="${i}" style="background-image:url(${esc(imgUrl)});background-position:${(v % 3) * 50}% ${Math.floor(v / 3) * 50}%"></div>`
      )
      .join('');
  }

  board.addEventListener('click', (e) => {
    const tile = e.target.closest('[data-piece]');
    if (!tile) return;
    const i = Number(tile.dataset.piece);
    if (selected === null) {
      selected = i;
    } else {
      [pieces[i], pieces[selected]] = [pieces[selected], pieces[i]];
      selected = null;
    }
    draw();
    if (pieces.every((v, idx) => v === idx)) {
      msg.textContent = '¡Lo lograste! 💖';
    }
  });

  draw();
}
