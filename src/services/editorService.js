import { saveCalendarDay, updateCalendarSettings } from './calendarService.js';

/**
 * Coordina el autoguardado con debounce, cola secuencial y control de versión
 * para evitar sobrescrituras por respuestas tardías o ediciones simultáneas.
 */
export function createEditorAutoSaver({
  getEditToken,
  getState,
  onStatusChange,
  onServerSync,
  debounceMs = 550
}) {
  let settingsTimer = null;
  let pendingSettings = {};
  let settingsDirtySeq = 0;

  const dayTimers = new Map();
  const pendingDays = new Map();
  const dayDirtySeq = new Map();

  let queue = Promise.resolve();
  let inFlightCount = 0;

  function hasPendingWork() {
    return (
      Object.keys(pendingSettings).length > 0 ||
      pendingDays.size > 0 ||
      inFlightCount > 0
    );
  }

  function emitStatus(status, message = '') {
    if (typeof onStatusChange === 'function') {
      onStatusChange({ status, message });
    }
  }

  function enqueue(task) {
    inFlightCount++;
    emitStatus('saving');
    const runTask = async () => {
      let succeeded = false;
      try {
        const res = await task();
        succeeded = true;
        return res;
      } finally {
        inFlightCount = Math.max(0, inFlightCount - 1);
        if (succeeded && !hasPendingWork()) {
          emitStatus('saved');
        }
      }
    };
    const next = queue.then(runTask, runTask);
    // Evita unhandledRejection en la cola interna cuando una petición falla y el llamador la maneja
    queue = next.catch(() => {});
    return next;
  }

  async function commitSettings(snapshot) {
    const token = getEditToken();
    const state = getState();
    if (!token || !state || !state.id) return;

    try {
      const res = await updateCalendarSettings(token, snapshot, state.version);
      if (res && res.calendar) {
        state.version = res.calendar.version;
        if (typeof onServerSync === 'function') {
          onServerSync({ type: 'calendar', calendar: res.calendar });
        }
      }
    } catch (err) {
      if (err?.code === 'VERSION_CONFLICT') {
        emitStatus('conflict', err.message || 'Se detectó una versión más reciente en la nube.');
      } else {
        emitStatus('error', err?.message || 'Error al guardar');
      }
      throw err;
    }
  }

  async function commitDay(dayNumber, payload) {
    const token = getEditToken();
    const state = getState();
    if (!token || !state || !state.id) return;

    const expectedVersion = state.dayVersions?.[dayNumber] ?? null;
    try {
      const res = await saveCalendarDay(
        token,
        dayNumber,
        payload.type,
        payload.d,
        expectedVersion,
        payload.cleanupPaths
      );

      if (res && res.day) {
        if (!state.dayVersions) state.dayVersions = {};
        state.dayVersions[dayNumber] = res.day.version;
        if (res.signedUrls) {
          state.signedUrls = { ...(state.signedUrls || {}), ...res.signedUrls };
        }
        if (typeof onServerSync === 'function') {
          onServerSync({ type: 'day', dayNumber, day: res.day, signedUrls: res.signedUrls });
        }
      }
    } catch (err) {
      if (err?.code === 'VERSION_CONFLICT') {
        emitStatus('conflict', err.message || 'El día tiene una versión más reciente en la nube.');
      } else {
        emitStatus('error', err?.message || 'Error al guardar');
      }
      throw err;
    }
  }

  function scheduleSettingsSave(patch, { immediate = false } = {}) {
    pendingSettings = { ...pendingSettings, ...patch };
    settingsDirtySeq++;
    emitStatus('saving');

    if (settingsTimer) {
      clearTimeout(settingsTimer);
      settingsTimer = null;
    }

    const run = () => {
      settingsTimer = null;
      const snapshot = { ...pendingSettings };
      pendingSettings = {};
      if (Object.keys(snapshot).length === 0) return Promise.resolve();
      return enqueue(() => commitSettings(snapshot));
    };

    if (immediate) return run();
    settingsTimer = setTimeout(() => {
      run().catch(() => {});
    }, debounceMs);
    return Promise.resolve();
  }

  function scheduleDaySave(dayNumber, contentType, contentData, { cleanupPaths = [], immediate = false } = {}) {
    const prev = pendingDays.get(dayNumber);
    const mergedCleanup = Array.from(
      new Set([...(prev?.cleanupPaths || []), ...(cleanupPaths || [])])
    );

    pendingDays.set(dayNumber, {
      type: contentType || '',
      d: structuredCloneSafe(contentData || {}),
      cleanupPaths: mergedCleanup
    });
    const nextSeq = (dayDirtySeq.get(dayNumber) || 0) + 1;
    dayDirtySeq.set(dayNumber, nextSeq);
    emitStatus('saving');

    if (dayTimers.has(dayNumber)) {
      clearTimeout(dayTimers.get(dayNumber));
      dayTimers.delete(dayNumber);
    }

    const run = () => {
      dayTimers.delete(dayNumber);
      const payload = pendingDays.get(dayNumber);
      pendingDays.delete(dayNumber);
      if (!payload) return Promise.resolve();
      return enqueue(() => commitDay(dayNumber, payload));
    };

    if (immediate) return run();
    const timer = setTimeout(() => {
      run().catch(() => {});
    }, debounceMs);
    dayTimers.set(dayNumber, timer);
    return Promise.resolve();
  }

  async function flushAll() {
    const promises = [];
    if (settingsTimer) {
      clearTimeout(settingsTimer);
      settingsTimer = null;
      const snapshot = { ...pendingSettings };
      pendingSettings = {};
      if (Object.keys(snapshot).length > 0) {
        promises.push(enqueue(() => commitSettings(snapshot)));
      }
    }

    for (const [dayNumber, timer] of dayTimers.entries()) {
      clearTimeout(timer);
      dayTimers.delete(dayNumber);
      const payload = pendingDays.get(dayNumber);
      pendingDays.delete(dayNumber);
      if (payload) {
        promises.push(enqueue(() => commitDay(dayNumber, payload)));
      }
    }

    await Promise.allSettled(promises);
    await queue.catch(() => {});
  }

  function cancelAll() {
    if (settingsTimer) {
      clearTimeout(settingsTimer);
      settingsTimer = null;
    }
    pendingSettings = {};
    for (const timer of dayTimers.values()) {
      clearTimeout(timer);
    }
    dayTimers.clear();
    pendingDays.clear();
  }

  return {
    scheduleSettingsSave,
    scheduleDaySave,
    flushAll,
    cancelAll,
    hasPendingWork
  };
}

function structuredCloneSafe(obj) {
  return JSON.parse(JSON.stringify(obj));
}
