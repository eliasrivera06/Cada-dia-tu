import { TH } from '../utils/constants.js';
import { esc } from '../utils/formatters.js';

export function renderWizard({
  state,
  supabaseConfigured,
  legacyCandidate,
  creating,
  createError,
  onInput,
  onGoStep,
  onSelectTheme,
  onCreateCalendar,
  onOpenMigration
}) {
  const app = document.querySelector('#app');

  const configNotice = !supabaseConfigured
    ? `<div class="notice-err">
        <b>Configuración pendiente:</b> agrega <code>VITE_SUPABASE_URL</code> y <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> en tu archivo <code>.env</code> para guardar calendarios en Supabase.
      </div>`
    : '';

  const legacyBanner =
    state.step === 1 && legacyCandidate
      ? `<div class="notice">
          <div style="font-weight:700;margin-bottom:4px">💌 Calendario local detectado</div>
          <div style="font-size:13px;opacity:.85">
            Tienes un calendario guardado en este navegador para <b>${esc(legacyCandidate.summary.to)}</b>
            (${legacyCandidate.summary.filledDays}/${legacyCandidate.summary.days} casillas listas).
            ${legacyCandidate.alreadyMigrated ? 'Ya fue migrado anteriormente.' : 'Puedes migrarlo a la nube sin perder tus datos.'}
          </div>
          <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn sm" id="btn-open-migration">
              ${legacyCandidate.alreadyMigrated ? 'Ver estado de migración' : 'Migrar a Supabase'}
            </button>
          </div>
        </div>`
      : '';

  if (state.step === 1) {
    app.innerHTML = `
      <div class="wiz">
        ${legacyBanner}
        ${configNotice}
        <div class="eb">Cada Día Tú · Paso 1 de 3</div>
        <h1>¿Para quién es?</h1>
        <label>Nombre de tu pareja</label>
        <input id="wiz-to" value="${esc(state.to)}" maxlength="120" />
        <label>Tu nombre</label>
        <input id="wiz-from" value="${esc(state.from)}" maxlength="120" />
        ${createError ? `<div class="notice-err">${esc(createError)}</div>` : ''}
        <div class="row">
          <button type="button" class="btn" id="wiz-next-2">Siguiente</button>
        </div>
      </div>
    `;

    app.querySelector('#wiz-to').addEventListener('input', (e) => onInput('to', e.target.value));
    app.querySelector('#wiz-from').addEventListener('input', (e) => onInput('from', e.target.value));
    app.querySelector('#wiz-next-2').addEventListener('click', () => onGoStep(2));
    app.querySelector('#btn-open-migration')?.addEventListener('click', onOpenMigration);
    return;
  }

  if (state.step === 2) {
    app.innerHTML = `
      <div class="wiz">
        ${configNotice}
        <div class="eb">Cada Día Tú · Paso 2 de 3</div>
        <h1>¿Cuándo empieza?</h1>
        <label>Fecha de inicio</label>
        <input id="wiz-start" type="date" value="${esc(state.start)}" />
        <label>Número de días (1 a 31)</label>
        <input id="wiz-days" type="number" min="1" max="31" value="${esc(state.days)}" />
        <label>Hora de desbloqueo (Perú, 24 h)</label>
        <input id="wiz-hour" type="time" value="${esc(state.hour)}" />
        ${createError ? `<div class="notice-err">${esc(createError)}</div>` : ''}
        <div class="row">
          <button type="button" class="btn alt" id="wiz-back-1">Atrás</button>
          <button type="button" class="btn" id="wiz-next-3">Siguiente</button>
        </div>
      </div>
    `;

    app.querySelector('#wiz-start').addEventListener('input', (e) => onInput('start', e.target.value));
    app.querySelector('#wiz-days').addEventListener('input', (e) => {
      const clamped = Math.min(31, Math.max(1, Number(e.target.value) || 1));
      onInput('days', clamped);
    });
    app.querySelector('#wiz-hour').addEventListener('input', (e) => onInput('hour', e.target.value || '08:00'));
    app.querySelector('#wiz-back-1').addEventListener('click', () => onGoStep(1));
    app.querySelector('#wiz-next-3').addEventListener('click', () => onGoStep(3));
    return;
  }

  app.innerHTML = `
    <div class="wiz">
      ${configNotice}
      <div class="eb">Cada Día Tú · Paso 3 de 3</div>
      <h1>Elige un estilo</h1>
      <div class="themes">
        ${Object.entries(TH)
          .map(
            ([k, v]) => `
            <div class="tc ${state.theme === k ? 'on' : ''}"
                 data-theme="${k}"
                 style="--c:${v[1]};--a:${v[2]};color:${k === 'noche' ? '#eef0ff' : '#3a2a2a'}">
              <i>${'<b></b>'.repeat(6)}</i>${v[0]}
            </div>`
          )
          .join('')}
      </div>
      ${createError ? `<div class="notice-err">${esc(createError)}</div>` : ''}
      <div class="row">
        <button type="button" class="btn alt" id="wiz-back-2" ${creating ? 'disabled' : ''}>Atrás</button>
        <button type="button" class="btn" id="wiz-create" ${creating ? 'disabled' : ''}>
          ${creating ? 'Creando en la nube...' : 'Ir al editor'}
        </button>
      </div>
    </div>
  `;

  app.querySelectorAll('.tc').forEach((el) => {
    el.addEventListener('click', () => onSelectTheme(el.dataset.theme));
  });
  app.querySelector('#wiz-back-2').addEventListener('click', () => onGoStep(2));
  app.querySelector('#wiz-create').addEventListener('click', onCreateCalendar);
}
