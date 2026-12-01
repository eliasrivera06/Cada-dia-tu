import { EM, IDEAS, T, TH } from '../utils/constants.js';
import { formatBytes } from '../utils/fileValidation.js';
import { countReadyDays, esc, isCellReady, isMediaRef, sz } from '../utils/formatters.js';

export function renderStatusBadge(saveStatus) {
  const el = document.querySelector('#st');
  if (!el) return;

  const { status, message } = saveStatus || { status: 'saved', message: '' };
  el.className = `st-badge st-${status}`;

  if (status === 'saving') {
    el.innerHTML = 'Guardando...';
  } else if (status === 'error') {
    el.innerHTML = `<span>Error al guardar${message ? `: ${esc(message)}` : ''}</span>
      <button type="button" class="btn alt sm" id="btn-retry-save">Reintentar</button>`;
  } else if (status === 'conflict') {
    el.innerHTML = `<span>Versión más reciente detectada</span>
      <button type="button" class="btn alt sm" id="btn-reload-cloud">Actualizar</button>`;
  } else {
    el.innerHTML = 'Guardado ✓';
  }
}

export function buildGridHtml(state, { preview = false } = {}) {
  let html = '';
  for (let n = 1; n <= state.days; n++) {
    const cell = state.cells[n];
    const ready = isCellReady(cell);
    const selected = !preview && state.sel === n;
    html += `<div class="c ${sz(n)} ${selected ? 'sel' : ''} ${!preview && ready ? 'done' : ''}" data-day="${n}">
      <span class="e">${EM[n % 6]}</span>
      <span class="n">${n}</span>
      ${preview ? '' : `<small>${selected ? 'Editando' : ready ? 'Lista' : 'Vacío'}</small>`}
    </div>`;
  }
  return html;
}

function renderMediaField(f, c, { state, uploadState, resolveMediaUrl }) {
  const v = c.d?.[f.k];
  const k = f.k;
  const upKey = `${state.sel}:${k}`;
  const up = uploadState[upKey];

  const accept =
    f.t === 'gfile'
      ? 'image/gif'
      : f.t === 'vfile'
        ? 'video/mp4,video/webm,video/quicktime'
        : f.t === 'afile'
          ? 'audio/*'
          : 'image/jpeg,image/png,image/webp,image/gif';

  let previewHtml = '';

  if (f.t === 'files') {
    const items = Array.isArray(v) ? v : [];
    if (items.length > 0) {
      previewHtml = `<div class="media-list">
        ${items
          .map((item, idx) => {
            const url = isMediaRef(item) ? resolveMediaUrl(item.path) : '';
            const label = isMediaRef(item) ? item.name || `Foto ${idx + 1}` : `Foto ${idx + 1}`;
            return `<div class="media-item">
              ${url ? `<img class="th" src="${esc(url)}" alt="${esc(label)}" />` : '<div class="th" style="display:flex;align-items:center;justify-content:center;font-size:11px">Cargando...</div>'}
              <button type="button" class="btn alt sm" data-remove-gallery="${k}" data-idx="${idx}">Quitar</button>
            </div>`;
          })
          .join('')}
      </div>`;
    }
  } else if (isMediaRef(v)) {
    const url = resolveMediaUrl(v.path);
    const metaLabel = `${esc(v.name || 'Archivo')} (${formatBytes(v.size || 0)})`;
    if (f.t === 'vfile') {
      previewHtml = `<div class="media-meta">
        <span>✓ ${metaLabel}</span>
        <button type="button" class="btn alt sm" data-remove-media="${k}">Quitar</button>
      </div>
      ${url ? `<video controls style="max-width:100%;border-radius:10px;margin-top:8px" src="${esc(url)}"></video>` : ''}`;
    } else if (f.t === 'afile') {
      previewHtml = `<div class="media-meta">
        <span>✓ ${metaLabel}</span>
        <button type="button" class="btn alt sm" data-remove-media="${k}">Quitar</button>
      </div>
      ${url ? `<audio controls style="width:100%;margin-top:8px" src="${esc(url)}"></audio>` : ''}`;
    } else {
      previewHtml = `<div class="media-list">
        <div class="media-item">
          ${url ? `<img class="th" src="${esc(url)}" alt="${esc(v.name || 'Imagen')}" />` : '<div style="font-size:12px">Cargando vista...</div>'}
          <button type="button" class="btn alt sm" data-remove-media="${k}">Quitar</button>
        </div>
      </div>`;
    }
  }

  const progressHtml = up?.uploading
    ? `<div class="prog-wrap" data-prog-field="${k}">
        <div class="prog-label" style="font-size:12px;margin-bottom:4px">Subiendo... ${up.progress || 0}%</div>
        <div class="prog-bar"><div class="prog-fill" style="width:${up.progress || 0}%"></div></div>
      </div>`
    : '';

  const errorHtml = up?.error ? `<div class="notice-err">${esc(up.error)}</div>` : '';

  return `<div class="media-box">
    <input type="file"
           accept="${accept}"
           ${f.t === 'files' ? 'multiple' : ''}
           data-upload-field="${k}"
           data-upload-type="${f.t}" />
    ${progressHtml}
    ${errorHtml}
    ${previewHtml}
  </div>`;
}

function renderField(f, c, ctx) {
  const v = c.d?.[f.k] ?? '';
  const k = f.k;
  let controlHtml = '';

  if (f.t === 'text' || f.t === 'url' || f.t === 'date') {
    const typeAttr = f.t === 'text' ? 'text' : f.t;
    controlHtml = `<input type="${typeAttr}" data-field="${k}" value="${esc(v)}" />`;
  } else if (f.t === 'area') {
    controlHtml = `<textarea data-field="${k}">${esc(v)}</textarea>`;
  } else {
    controlHtml = renderMediaField(f, c, ctx);
  }

  return `<label>${esc(f.l)}</label>${controlHtml}`;
}

export function renderEditor({
  state,
  saveStatus,
  uploadState,
  legacyCandidate,
  resolveMediaUrl,
  onPickDay,
  onToggleSimple,
  onSettingChange,
  onSetType,
  onApplyIdea,
  onFieldChange,
  onUploadFiles,
  onRemoveMedia,
  onRemoveGalleryItem,
  onCopyPrivateLink,
  onOpenPreview,
  onOpenShare,
  onOpenMigration,
  onRetrySave,
  onReloadFromServer
}) {
  const app = document.querySelector('#app');
  const n = state.sel;
  const c = state.cells[n] || { type: '', d: {} };
  const t = T[c.type];
  const readyCount = countReadyDays(state.cells, state.days);

  app.innerHTML = `
    <div class="top">
      <span>Guardado en la nube · Guarda tu enlace privado para volver desde otro dispositivo.</span>
      <button type="button" class="btn alt sm" id="btn-copy-top">Copiar enlace privado</button>
      ${legacyCandidate && !legacyCandidate.alreadyMigrated ? '<button type="button" class="btn alt sm" id="btn-migrate-top">Migrar copia local</button>' : ''}
    </div>
    <div class="wrap">
      <div class="hdr">
        <h1 style="font-size:30px">Calendario para ${esc(state.to)}</h1>
        <span id="st" class="st-badge">Guardado ✓</span>
      </div>
      <div style="font-size:13px;opacity:.7" id="cnt">${readyCount}/${state.days} días listos</div>

      <div class="ed">
        <div class="pn">
          <b class="serif">Tus casillas · <span id="cn2">${readyCount}/${state.days}</span> listas</b>
          <div class="seg" style="margin-top:8px">
            <button type="button" id="seg-deco" class="${state.simple ? '' : 'on'}">Decoradas</button>
            <button type="button" id="seg-simple" class="${state.simple ? 'on' : ''}">Simples</button>
          </div>
          <div style="font-size:12px;opacity:.7;margin-bottom:8px">
            Solo cambia cómo las ves mientras editas. Tu pareja siempre las verá decoradas.
          </div>
          <div class="g ${state.simple ? 'simple' : ''}" id="grid">
            ${buildGridHtml(state)}
          </div>
        </div>

        <div>
          <details>
            <summary>Ajustes del calendario</summary>
            <label>Tu nombre</label>
            <input id="set-from" value="${esc(state.from)}" maxlength="120" />
            <label>Nombre de tu pareja</label>
            <input id="set-to" value="${esc(state.to)}" maxlength="120" />
            <label>Fecha de inicio</label>
            <input id="set-start" type="date" value="${esc(state.start)}" />
            <label>Número de días (1 a 31)</label>
            <input id="set-days" type="number" min="1" max="31" value="${esc(state.days)}" />
            <label>Hora de desbloqueo (Perú)</label>
            <input id="set-hour" type="time" value="${esc(state.hour)}" />
            <label>Estilo</label>
            <select id="set-theme">
              ${Object.entries(TH)
                .map(([k, v]) => `<option value="${k}" ${state.theme === k ? 'selected' : ''}>${v[0]}</option>`)
                .join('')}
            </select>
          </details>

          <h2 style="font-size:26px">Día ${n}</h2>
          <div class="chips" id="type-chips">
            ${Object.entries(T)
              .map(([k, v]) => `<button type="button" class="chip ${c.type === k ? 'on' : ''}" data-type="${k}">${v[0]}</button>`)
              .join('')}
          </div>

          ${
            t
              ? `<div>${t[1].map((f) => renderField(f, c, { state, uploadState, resolveMediaUrl })).join('')}</div>`
              : `<div class="eb" style="margin:18px 0 6px">💡 Ideas para este día</div>
                 <div class="chips ch2" id="idea-chips">
                   ${IDEAS.map((x, i) => `<button type="button" class="chip" data-idea="${i}">${x[0]}</button>`).join('')}
                 </div>`
          }
        </div>
      </div>
    </div>

    <div class="bar">
      <button type="button" class="btn alt" id="btn-prev">👁 Vista previa</button>
      <button type="button" class="btn" id="btn-share">Compartir con mi pareja</button>
    </div>
  `;

  renderStatusBadge(saveStatus);
  bindStatusActionButtons({ onRetrySave, onReloadFromServer });

  app.querySelector('#btn-copy-top').addEventListener('click', (e) => onCopyPrivateLink(e.currentTarget));
  app.querySelector('#btn-migrate-top')?.addEventListener('click', onOpenMigration);

  app.querySelector('#seg-deco').addEventListener('click', () => onToggleSimple(false));
  app.querySelector('#seg-simple').addEventListener('click', () => onToggleSimple(true));

  app.querySelector('#grid').addEventListener('click', (e) => {
    const card = e.target.closest('[data-day]');
    if (card) onPickDay(Number(card.dataset.day));
  });

  app.querySelector('#set-from').addEventListener('input', (e) => onSettingChange('from', e.target.value));
  app.querySelector('#set-to').addEventListener('input', (e) => onSettingChange('to', e.target.value));
  app.querySelector('#set-start').addEventListener('input', (e) => onSettingChange('start', e.target.value));
  app.querySelector('#set-days').addEventListener('change', (e) => {
    const clamped = Math.min(31, Math.max(1, Number(e.target.value) || 1));
    onSettingChange('days', clamped, { rerender: true });
  });
  app.querySelector('#set-hour').addEventListener('input', (e) => onSettingChange('hour', e.target.value || '08:00'));
  app.querySelector('#set-theme').addEventListener('change', (e) =>
    onSettingChange('theme', e.target.value, { rerender: true })
  );

  app.querySelector('#type-chips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-type]');
    if (btn) onSetType(btn.dataset.type);
  });

  app.querySelector('#idea-chips')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-idea]');
    if (btn) onApplyIdea(Number(btn.dataset.idea));
  });

  app.querySelectorAll('[data-field]').forEach((input) => {
    input.addEventListener('input', (e) => onFieldChange(e.target.dataset.field, e.target.value));
  });

  app.querySelectorAll('[data-upload-field]').forEach((input) => {
    input.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        onUploadFiles(e.target.dataset.uploadField, e.target.dataset.uploadType, Array.from(e.target.files));
      }
    });
  });

  app.querySelectorAll('[data-remove-media]').forEach((btn) => {
    btn.addEventListener('click', () => onRemoveMedia(btn.dataset.removeMedia));
  });

  app.querySelectorAll('[data-remove-gallery]').forEach((btn) => {
    btn.addEventListener('click', () =>
      onRemoveGalleryItem(btn.dataset.removeGallery, Number(btn.dataset.idx))
    );
  });

  app.querySelector('#btn-prev').addEventListener('click', onOpenPreview);
  app.querySelector('#btn-share').addEventListener('click', onOpenShare);
}

export function bindStatusActionButtons({ onRetrySave, onReloadFromServer }) {
  document.querySelector('#btn-retry-save')?.addEventListener('click', onRetrySave);
  document.querySelector('#btn-reload-cloud')?.addEventListener('click', onReloadFromServer);
}

export function updateEditorCounters(state) {
  const ready = countReadyDays(state.cells, state.days);
  const cnt = document.querySelector('#cnt');
  const cn2 = document.querySelector('#cn2');
  const grid = document.querySelector('#grid');
  if (cnt) cnt.textContent = `${ready}/${state.days} días listos`;
  if (cn2) cn2.textContent = `${ready}/${state.days}`;
  if (grid) grid.innerHTML = buildGridHtml(state);
}
