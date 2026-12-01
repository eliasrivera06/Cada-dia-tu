import './styles/main.css';
import { isSupabaseConfigured } from './config/supabase.js';
import {
  createCalendar,
  loadCalendarByToken,
  mapServerResponseToState,
  setVoucherRedemption
} from './services/calendarService.js';
import { createEditorAutoSaver } from './services/editorService.js';
import {
  clearLegacyLocalCalendar,
  detectLegacyMigrationCandidate,
  migrateLegacyCalendar
} from './services/migrationService.js';
import { deleteUnusedMedia, refreshSignedUrls, uploadMediaFile } from './services/storageService.js';
import {
  bindStatusActionButtons,
  renderEditor,
  renderStatusBadge,
  updateEditorCounters
} from './components/editor.js';
import {
  renderErrorScreen,
  renderLoadingScreen,
  showMigrationModal,
  showShareModal
} from './components/modals.js';
import { renderPreview } from './components/preview.js';
import { renderWizard } from './components/wizard.js';
import {
  createDefaultDraft,
  DRAFT_STORAGE_KEY,
  IDEAS,
  MEDIA_FIELDS,
  TH
} from './utils/constants.js';
import { fieldTypeToMediaKind } from './utils/fileValidation.js';
import { extractPathsFromContentData, isMediaRef } from './utils/formatters.js';

let S = loadDraft();
let editToken = '';
let view = '';
let sim = '';
let creating = false;
let createError = '';
let saveStatus = { status: 'saved', message: '' };
let legacyCandidate = null;
const uploadState = {};
const localObjectUrlCache = {};

const autoSaver = createEditorAutoSaver({
  getEditToken: () => editToken,
  getState: () => S,
  onStatusChange: (next) => {
    saveStatus = next;
    if (S.step === 4 && view !== 'prev') {
      renderStatusBadge(saveStatus);
      bindStatusActionButtons({
        onRetrySave: () => autoSaver.flushAll(),
        onReloadFromServer: () => openEditorRoute(editToken)
      });
    }
  }
});

function loadDraft() {
  try {
    const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...createDefaultDraft(), ...parsed };
    }
  } catch {
    // ignore
  }
  return createDefaultDraft();
}

function saveDraft() {
  if (S.id) return;
  try {
    sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(S));
  } catch {
    // ignore
  }
}

function applyTheme() {
  const themeKey = TH[S.theme] ? S.theme : 'rosa';
  document.documentElement.className = TH[themeKey][3];
}

function parseTokenFromPath(pathname = window.location.pathname) {
  const match = /^\/editar\/([A-Za-z0-9_-]{20,128})\/?$/.exec(pathname);
  return match ? match[1] : '';
}

function getPrivateUrl() {
  return editToken ? `${window.location.origin}/editar/${editToken}` : window.location.href;
}

function resolveMediaUrl(path) {
  if (!path) return '';
  return S.signedUrls?.[path] || localObjectUrlCache[path] || '';
}

async function ensureSignedUrlsForCell(cell) {
  if (!editToken || !cell?.d) return;
  const paths = extractPathsFromContentData(cell.d);
  const missing = paths.filter((p) => !S.signedUrls?.[p]);
  if (missing.length === 0) return;
  try {
    const fresh = await refreshSignedUrls(editToken, missing);
    S.signedUrls = { ...(S.signedUrls || {}), ...fresh };
  } catch {
    // fallback to existing URLs if offline
  }
}

async function copyPrivateLink(buttonEl) {
  const url = getPrivateUrl();
  try {
    await navigator.clipboard.writeText(url);
    if (buttonEl) {
      const prev = buttonEl.textContent;
      buttonEl.textContent = '¡Enlace copiado! ✓';
      setTimeout(() => {
        if (buttonEl) buttonEl.textContent = prev;
      }, 2200);
    }
  } catch {
    window.prompt('Copia y guarda este enlace privado de edición:', url);
  }
}

function render() {
  applyTheme();

  if (view === 'prev') {
    renderPreview({
      state: S,
      sim,
      resolveMediaUrl,
      ensureSignedUrlsForCell,
      onExitPreview: () => {
        view = '';
        sim = '';
        render();
      },
      onChangeSim: (val) => {
        sim = val;
        render();
      },
      onToggleRedeem: async (dayNumber) => {
        const nextVal = !Boolean(S.red?.[dayNumber]);
        S.red[dayNumber] = nextVal;
        if (editToken) {
          try {
            await autoSaver.flushAll();
            await setVoucherRedemption(editToken, dayNumber, nextVal);
            saveStatus = { status: 'saved', message: '' };
          } catch (err) {
            saveStatus = { status: 'error', message: err?.message || 'No se pudo guardar el canje' };
          }
        }
      }
    });
    return;
  }

  if (S.step < 4) {
    renderWizard({
      state: S,
      supabaseConfigured: isSupabaseConfigured(),
      legacyCandidate,
      creating,
      createError,
      onInput: (key, val) => {
        S[key] = val;
        createError = '';
        saveDraft();
      },
      onGoStep: (step) => {
        S.step = step;
        createError = '';
        saveDraft();
        render();
      },
      onSelectTheme: (themeKey) => {
        if (!TH[themeKey]) return;
        S.theme = themeKey;
        saveDraft();
        render();
      },
      onCreateCalendar: handleCreateCalendar,
      onOpenMigration: openMigrationDialog
    });
    return;
  }

  renderEditor({
    state: S,
    saveStatus,
    uploadState,
    legacyCandidate,
    resolveMediaUrl,
    onPickDay: (dayNumber) => {
      S.sel = dayNumber;
      render();
    },
    onToggleSimple: (simple) => {
      S.simple = Boolean(simple);
      autoSaver.scheduleSettingsSave({ simple: S.simple }, { immediate: true });
      render();
    },
    onSettingChange: (key, val, { rerender = false } = {}) => {
      S[key] = val;
      if (key === 'days' && S.sel > val) {
        S.sel = val;
      }
      if (key === 'theme') {
        applyTheme();
      }
      autoSaver.scheduleSettingsSave({ [key]: val });
      if (rerender) render();
      else if (key === 'to') {
        const h1 = document.querySelector('.hdr h1');
        if (h1) h1.textContent = `Calendario para ${S.to}`;
      }
    },
    onSetType: (newType) => {
      const dayNumber = S.sel;
      const cell = S.cells[dayNumber] || (S.cells[dayNumber] = { type: '', d: {} });
      if (cell.type === newType) return;

      const oldPaths = extractPathsFromContentData(cell.d);
      cell.type = newType;
      cell.d = {};
      if (S.red?.[dayNumber]) {
        delete S.red[dayNumber];
      }
      autoSaver.scheduleDaySave(dayNumber, cell.type, cell.d, {
        cleanupPaths: oldPaths,
        immediate: true
      });
      render();
    },
    onApplyIdea: (idx) => {
      const idea = IDEAS[idx];
      if (!idea) return;
      const dayNumber = S.sel;
      const cell = S.cells[dayNumber] || (S.cells[dayNumber] = { type: '', d: {} });
      const oldPaths = extractPathsFromContentData(cell.d);
      cell.type = idea[1];
      cell.d = { ...(idea[2] || {}) };
      autoSaver.scheduleDaySave(dayNumber, cell.type, cell.d, {
        cleanupPaths: oldPaths,
        immediate: true
      });
      render();
    },
    onFieldChange: (fieldKey, value) => {
      const dayNumber = S.sel;
      const cell = S.cells[dayNumber] || (S.cells[dayNumber] = { type: '', d: {} });
      cell.d[fieldKey] = value;
      updateEditorCounters(S);
      autoSaver.scheduleDaySave(dayNumber, cell.type, cell.d);
    },
    onUploadFiles: handleUploadFiles,
    onRemoveMedia: handleRemoveMedia,
    onRemoveGalleryItem: handleRemoveGalleryItem,
    onCopyPrivateLink: copyPrivateLink,
    onOpenPreview: async () => {
      await autoSaver.flushAll();
      view = 'prev';
      render();
    },
    onOpenShare: () => {
      showShareModal({
        to: S.to,
        privateUrl: getPrivateUrl(),
        onCopyLink: copyPrivateLink,
        onOpenPreview: async () => {
          await autoSaver.flushAll();
          view = 'prev';
          render();
        }
      });
    },
    onOpenMigration: openMigrationDialog,
    onRetrySave: () => autoSaver.flushAll(),
    onReloadFromServer: () => openEditorRoute(editToken)
  });
}

async function handleCreateCalendar() {
  if (creating) return;
  if (!String(S.to || '').trim() || !String(S.from || '').trim()) {
    createError = 'Completa tu nombre y el nombre de tu pareja en el Paso 1.';
    render();
    return;
  }

  creating = true;
  createError = '';
  render();

  try {
    const res = await createCalendar(S);
    editToken = res.editToken;
    S = mapServerResponseToState(res, 1);
    saveStatus = { status: 'saved', message: '' };
    sessionStorage.removeItem(DRAFT_STORAGE_KEY);
    window.history.replaceState({}, '', `/editar/${editToken}`);
    render();
  } catch (err) {
    createError = err?.message || 'No se pudo crear el calendario en Supabase.';
    render();
  } finally {
    creating = false;
  }
}

function updateUploadProgressDom(fieldKey, pct) {
  const wrap = document.querySelector(`[data-prog-field="${fieldKey}"]`);
  if (!wrap) return;
  const fill = wrap.querySelector('.prog-fill');
  const label = wrap.querySelector('.prog-label');
  if (fill) fill.style.width = `${pct}%`;
  if (label) label.textContent = `Subiendo... ${pct}%`;
}

async function handleUploadFiles(fieldKey, fieldType, files) {
  const dayNumber = S.sel;
  const cell = S.cells[dayNumber] || (S.cells[dayNumber] = { type: '', d: {} });
  const upKey = `${dayNumber}:${fieldKey}`;
  const kind = fieldTypeToMediaKind(fieldType);

  uploadState[upKey] = { uploading: true, progress: 0, error: '' };
  render();

  try {
    if (fieldType === 'files') {
      const current = Array.isArray(cell.d[fieldKey]) ? [...cell.d[fieldKey]] : [];
      const existingChecksums = new Set(current.map((x) => x.checksum).filter(Boolean));

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const uploaded = await uploadMediaFile({
          editToken,
          dayNumber,
          fieldKey: `${fieldKey}-${Date.now()}`,
          file,
          kind,
          onProgress: (pct) => {
            const overall = Math.round(((i + pct / 100) / files.length) * 100);
            uploadState[upKey] = { uploading: true, progress: overall, error: '' };
            updateUploadProgressDom(fieldKey, overall);
          }
        });

        if (!existingChecksums.has(uploaded.ref.checksum)) {
          existingChecksums.add(uploaded.ref.checksum);
          current.push(uploaded.ref);
          if (uploaded.signedUrl) {
            S.signedUrls[uploaded.ref.path] = uploaded.signedUrl;
          } else {
            localObjectUrlCache[uploaded.ref.path] = URL.createObjectURL(file);
          }
        }
      }

      cell.d[fieldKey] = current;
      uploadState[upKey] = { uploading: false, progress: 100, error: '' };
      await autoSaver.scheduleDaySave(dayNumber, cell.type, cell.d, { immediate: true });
      render();
      return;
    }

    const file = files[0];
    const oldRef = cell.d[fieldKey];
    const uploaded = await uploadMediaFile({
      editToken,
      dayNumber,
      fieldKey,
      file,
      kind,
      onProgress: (pct) => {
        uploadState[upKey] = { uploading: true, progress: pct, error: '' };
        updateUploadProgressDom(fieldKey, pct);
      }
    });

    if (uploaded.signedUrl) {
      S.signedUrls[uploaded.ref.path] = uploaded.signedUrl;
    } else {
      localObjectUrlCache[uploaded.ref.path] = URL.createObjectURL(file);
    }

    const cleanupPaths =
      isMediaRef(oldRef) && oldRef.path !== uploaded.ref.path ? [oldRef.path] : [];

    cell.d[fieldKey] = uploaded.ref;
    uploadState[upKey] = { uploading: false, progress: 100, error: '' };
    await autoSaver.scheduleDaySave(dayNumber, cell.type, cell.d, {
      cleanupPaths,
      immediate: true
    });
    render();
  } catch (err) {
    uploadState[upKey] = {
      uploading: false,
      progress: 0,
      error: err?.message || 'No se pudo subir el archivo.'
    };
    render();
  }
}

async function handleRemoveMedia(fieldKey) {
  const dayNumber = S.sel;
  const cell = S.cells[dayNumber];
  if (!cell || !cell.d) return;
  const oldRef = cell.d[fieldKey];
  const cleanupPaths = isMediaRef(oldRef) ? [oldRef.path] : [];

  delete cell.d[fieldKey];
  await autoSaver.scheduleDaySave(dayNumber, cell.type, cell.d, {
    cleanupPaths,
    immediate: true
  });
  render();
}

async function handleRemoveGalleryItem(fieldKey, idx) {
  const dayNumber = S.sel;
  const cell = S.cells[dayNumber];
  if (!cell || !Array.isArray(cell.d?.[fieldKey])) return;

  const list = [...cell.d[fieldKey]];
  const [removed] = list.splice(idx, 1);
  cell.d[fieldKey] = list;

  const stillReferenced = list.some((item) => isMediaRef(item) && item.path === removed?.path);
  const cleanupPaths = isMediaRef(removed) && !stillReferenced ? [removed.path] : [];

  await autoSaver.scheduleDaySave(dayNumber, cell.type, cell.d, {
    cleanupPaths,
    immediate: true
  });
  render();
}

function openMigrationDialog() {
  if (!legacyCandidate) return;
  showMigrationModal({
    candidate: legacyCandidate,
    onRunMigration: async (onProgress) => {
      const res = await migrateLegacyCalendar({ onProgress });
      legacyCandidate = await detectLegacyMigrationCandidate();
      return res;
    },
    onClearLegacy: async () => {
      clearLegacyLocalCalendar();
      legacyCandidate = null;
      render();
    },
    onOpenMigratedUrl: (token) => {
      window.history.pushState({}, '', `/editar/${token}`);
      openEditorRoute(token);
    }
  });
}

async function openEditorRoute(token) {
  editToken = token;
  view = '';
  sim = '';
  autoSaver.cancelAll();
  renderLoadingScreen();

  try {
    const res = await loadCalendarByToken(token);
    S = mapServerResponseToState(res, S.sel || 1);
    saveStatus = { status: 'saved', message: '' };
    render();
  } catch (err) {
    const isAuthError = err?.status === 401 || err?.code === 'UNAUTHORIZED';
    renderErrorScreen({
      title: isAuthError ? 'Enlace privado inválido o no autorizado' : 'No pudimos abrir tu calendario',
      message:
        err?.message ||
        'Verifica tu conexión o asegúrate de haber pegado completo el enlace privado de edición.',
      showRetry: !isAuthError,
      onRetry: () => openEditorRoute(token),
      onGoHome: () => {
        editToken = '';
        S = createDefaultDraft();
        window.history.pushState({}, '', '/');
        render();
      }
    });
  }
}

async function bootstrap() {
  legacyCandidate = await detectLegacyMigrationCandidate();
  const routeToken = parseTokenFromPath();

  if (routeToken) {
    await openEditorRoute(routeToken);
    return;
  }

  if (window.location.pathname.startsWith('/editar')) {
    renderErrorScreen({
      title: 'Enlace privado incompleto',
      message: 'Este enlace no contiene un token de edición válido.',
      showRetry: false,
      onGoHome: () => {
        S = createDefaultDraft();
        window.history.pushState({}, '', '/');
        render();
      }
    });
    return;
  }

  render();
}

window.addEventListener('popstate', () => {
  bootstrap();
});

window.addEventListener('beforeunload', (e) => {
  if (autoSaver.hasPendingWork()) {
    autoSaver.flushAll();
    e.preventDefault();
    e.returnValue = '';
  }
});

// Evita advertencia de import no usado en utilidades futuras
void MEDIA_FIELDS;
void deleteUnusedMedia;

bootstrap();
