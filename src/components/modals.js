import { esc } from '../utils/formatters.js';

export function closeOverlay() {
  const ov = document.querySelector('#ov');
  if (ov) ov.innerHTML = '';
}

export function showShareModal({ to, privateUrl, onCopyLink, onOpenPreview }) {
  const ov = document.querySelector('#ov');
  ov.innerHTML = `<div class="ov" id="ov-share">
    <div class="md">
      <h2>Tu calendario ya vive en la nube ✨</h2>
      <p>
        Todo lo que preparas para <b>${esc(to)}</b> se guarda automáticamente en Supabase.
      </p>
      <p style="font-size:13px;opacity:.85">
        <b>Tu enlace privado de edición:</b> guárdalo en un lugar seguro para seguir editando desde otro navegador o celular. No lo compartas públicamente.
      </p>
      <div class="link-box">
        <input type="text" readonly id="share-private-url" value="${esc(privateUrl)}" />
        <button type="button" class="btn sm" id="btn-copy-modal">Copiar</button>
      </div>
      <p style="font-size:13px;opacity:.78">
        El enlace público especial para ${esc(to)} con desbloqueo definitivo por servidor llegará en la siguiente etapa. Mientras tanto, usa la vista previa para probar cada día.
      </p>
      <div class="row">
        <button type="button" class="btn alt" id="btn-close-share">Cerrar</button>
        <button type="button" class="btn" id="btn-go-prev">Ver vista previa</button>
      </div>
    </div>
  </div>`;

  ov.querySelector('#ov-share').addEventListener('click', (e) => {
    if (e.target.id === 'ov-share') closeOverlay();
  });
  ov.querySelector('#btn-close-share').addEventListener('click', closeOverlay);
  ov.querySelector('#btn-copy-modal').addEventListener('click', (e) => onCopyLink(e.currentTarget));
  ov.querySelector('#btn-go-prev').addEventListener('click', () => {
    closeOverlay();
    onOpenPreview();
  });
}

export function showMigrationModal({
  candidate,
  onRunMigration,
  onClearLegacy,
  onOpenMigratedUrl
}) {
  const ov = document.querySelector('#ov');

  if (candidate.alreadyMigrated) {
    ov.innerHTML = `<div class="ov" id="ov-mig">
      <div class="md">
        <h2>Calendario local ya migrado ✓</h2>
        <p>
          Este calendario para <b>${esc(candidate.summary.to)}</b> ya fue subido a Supabase
          (${candidate.receipt?.migratedDaysCount || 0} días migrados) para evitar duplicados.
        </p>
        <p style="font-size:13px;opacity:.8">
          Conservamos tu copia local por seguridad. Si ya tienes tu enlace privado guardado, puedes limpiar la copia local antigua cuando quieras.
        </p>
        <div class="row">
          <button type="button" class="btn alt" id="btn-mig-close">Cerrar</button>
          <button type="button" class="btn" id="btn-mig-clear">Limpiar copia local</button>
        </div>
      </div>
    </div>`;

    ov.querySelector('#ov-mig').addEventListener('click', (e) => {
      if (e.target.id === 'ov-mig') closeOverlay();
    });
    ov.querySelector('#btn-mig-close').addEventListener('click', closeOverlay);
    ov.querySelector('#btn-mig-clear').addEventListener('click', () => {
      onClearLegacy();
      closeOverlay();
    });
    return;
  }

  ov.innerHTML = `<div class="ov" id="ov-mig">
    <div class="md">
      <h2>Migrar calendario a la nube</h2>
      <p>
        Encontramos un calendario local de <b>${esc(candidate.summary.from)}</b> para <b>${esc(candidate.summary.to)}</b>
        (${candidate.summary.filledDays} de ${candidate.summary.days} días configurados).
      </p>
      <p style="font-size:13px;opacity:.85">
        Subiremos tus textos, configuraciones e imágenes a Supabase Storage. No borraremos los datos locales hasta confirmar que todo terminó bien.
      </p>
      <div id="mig-progress" style="font-size:13px;margin:10px 0"></div>
      <div id="mig-error"></div>
      <div class="row" id="mig-actions">
        <button type="button" class="btn alt" id="btn-mig-cancel">Cancelar</button>
        <button type="button" class="btn" id="btn-mig-start">Iniciar migración</button>
      </div>
    </div>
  </div>`;

  const progEl = ov.querySelector('#mig-progress');
  const errEl = ov.querySelector('#mig-error');
  const actionsEl = ov.querySelector('#mig-actions');

  ov.querySelector('#ov-mig').addEventListener('click', (e) => {
    if (e.target.id === 'ov-mig' && !ov.dataset.busy) closeOverlay();
  });
  ov.querySelector('#btn-mig-cancel').addEventListener('click', closeOverlay);
  ov.querySelector('#btn-mig-start').addEventListener('click', async () => {
    ov.dataset.busy = '1';
    errEl.innerHTML = '';
    actionsEl.querySelectorAll('button').forEach((b) => (b.disabled = true));

    try {
      const result = await onRunMigration((info) => {
        progEl.textContent = info.message || 'Migrando...';
      });

      const privateUrl = `${window.location.origin}/editar/${result.editToken}`;
      const warningsHtml =
        result.warnings && result.warnings.length > 0
          ? `<div class="notice-err" style="margin-top:10px"><b>Notas:</b><ul>${result.warnings
              .map((w) => `<li>${esc(w)}</li>`)
              .join('')}</ul></div>`
          : '';

      ov.querySelector('.md').innerHTML = `
        <h2>¡Migración completada! ✓</h2>
        <p>
          Se migraron <b>${result.migratedDaysCount}</b> días y <b>${result.uploadedMediaCount}</b> archivos a Supabase.
        </p>
        <p style="font-size:13px;opacity:.85">
          Guarda tu nuevo enlace privado de edición:
        </p>
        <div class="link-box">
          <input type="text" readonly id="mig-private-url" value="${esc(privateUrl)}" />
          <button type="button" class="btn sm" id="btn-mig-copy">Copiar</button>
        </div>
        ${warningsHtml}
        <div class="row">
          <button type="button" class="btn alt" id="btn-mig-clear-after">Limpiar copia local</button>
          <button type="button" class="btn" id="btn-mig-open">Abrir calendario</button>
        </div>
      `;

      ov.querySelector('#btn-mig-copy').addEventListener('click', async (e) => {
        try {
          await navigator.clipboard.writeText(privateUrl);
          e.currentTarget.textContent = '¡Copiado!';
        } catch {
          ov.querySelector('#mig-private-url').select();
        }
      });

      ov.querySelector('#btn-mig-clear-after').addEventListener('click', () => {
        onClearLegacy();
        ov.querySelector('#btn-mig-clear-after').textContent = 'Copia local eliminada ✓';
        ov.querySelector('#btn-mig-clear-after').disabled = true;
      });

      ov.querySelector('#btn-mig-open').addEventListener('click', () => {
        closeOverlay();
        onOpenMigratedUrl(result.editToken);
      });
    } catch (err) {
      errEl.innerHTML = `<div class="notice-err">${esc(err?.message || 'Ocurrió un error al migrar.')}</div>`;
      actionsEl.querySelectorAll('button').forEach((b) => (b.disabled = false));
    } finally {
      delete ov.dataset.busy;
    }
  });
}

export function renderLoadingScreen(message = 'Cargando tu calendario...') {
  document.querySelector('#app').innerHTML = `
    <div class="wiz" style="text-align:center">
      <div class="eb">Cada Día Tú</div>
      <h1 style="margin-top:10px">${esc(message)}</h1>
      <p style="opacity:.75">Verificando acceso privado en la nube...</p>
    </div>
  `;
}

export function renderErrorScreen({ title, message, showRetry, onRetry, onGoHome }) {
  const app = document.querySelector('#app');
  app.innerHTML = `
    <div class="wiz">
      <div class="eb">Cada Día Tú</div>
      <h1>${esc(title)}</h1>
      <div class="notice-err" style="margin:16px 0">${esc(message)}</div>
      <div class="row">
        ${showRetry ? '<button type="button" class="btn alt" id="btn-err-retry">Reintentar</button>' : ''}
        <button type="button" class="btn" id="btn-err-home">Crear nuevo calendario</button>
      </div>
    </div>
  `;
  app.querySelector('#btn-err-retry')?.addEventListener('click', onRetry);
  app.querySelector('#btn-err-home').addEventListener('click', onGoHome);
}
