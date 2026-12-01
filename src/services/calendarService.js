import { callCalendarApi } from '../config/supabase.js';
import { DEFAULT_TIMEZONE, TH } from '../utils/constants.js';
import { normalizeHour } from '../utils/formatters.js';

export function mapServerResponseToState(res, currentSel = 1) {
  const cal = res.calendar;
  const cells = {};
  const dayVersions = {};
  const dayIdToNumber = {};

  for (const row of res.days || []) {
    dayIdToNumber[row.id] = row.day_number;
    cells[row.day_number] = {
      type: row.content_type || '',
      d: row.content_data && typeof row.content_data === 'object' ? { ...row.content_data } : {}
    };
    dayVersions[row.day_number] = row.version || 1;
  }

  const red = {};
  for (const r of res.redemptions || []) {
    const dayNum = dayIdToNumber[r.calendar_day_id];
    if (dayNum && r.redeemed) {
      red[dayNum] = true;
    }
  }

  const days = Math.min(31, Math.max(1, Number(cal.number_of_days) || 31));
  return {
    id: cal.id,
    step: 4,
    to: cal.recipient_name || '',
    from: cal.creator_name || '',
    start: cal.start_date || '2026-12-01',
    days,
    hour: normalizeHour(cal.unlock_time),
    timezone: cal.timezone || DEFAULT_TIMEZONE,
    theme: TH[cal.theme] ? cal.theme : 'rosa',
    simple: Boolean(cal.simple_view),
    sel: Math.min(days, Math.max(1, Number(currentSel) || 1)),
    version: cal.version || 1,
    cells,
    dayVersions,
    red,
    signedUrls: { ...(res.signedUrls || {}) }
  };
}

export async function createCalendar(draft, migrationKey = null) {
  return callCalendarApi({
    action: 'create_calendar',
    creator_name: draft.from,
    recipient_name: draft.to,
    start_date: draft.start,
    number_of_days: Math.min(31, Math.max(1, Number(draft.days) || 31)),
    unlock_time: normalizeHour(draft.hour),
    timezone: draft.timezone || DEFAULT_TIMEZONE,
    theme: TH[draft.theme] ? draft.theme : 'rosa',
    simple_view: Boolean(draft.simple),
    migration_key: migrationKey || undefined
  });
}

export async function loadCalendarByToken(editToken) {
  return callCalendarApi({ action: 'get_calendar' }, editToken);
}

export async function updateCalendarSettings(editToken, patch, expectedVersion) {
  const body = { action: 'update_calendar', expected_version: expectedVersion };
  if (patch.from !== undefined) body.creator_name = patch.from;
  if (patch.to !== undefined) body.recipient_name = patch.to;
  if (patch.start !== undefined) body.start_date = patch.start;
  if (patch.days !== undefined) body.number_of_days = patch.days;
  if (patch.hour !== undefined) body.unlock_time = normalizeHour(patch.hour);
  if (patch.timezone !== undefined) body.timezone = patch.timezone;
  if (patch.theme !== undefined) body.theme = patch.theme;
  if (patch.simple !== undefined) body.simple_view = Boolean(patch.simple);
  return callCalendarApi(body, editToken);
}

export async function saveCalendarDay(
  editToken,
  dayNumber,
  contentType,
  contentData,
  expectedVersion = null,
  cleanupPaths = []
) {
  return callCalendarApi(
    {
      action: 'upsert_day',
      day_number: dayNumber,
      content_type: contentType || '',
      content_data: contentData || {},
      expected_version: expectedVersion,
      cleanup_paths: cleanupPaths
    },
    editToken
  );
}

export async function setVoucherRedemption(editToken, dayNumber, redeemed) {
  return callCalendarApi(
    {
      action: 'set_redemption',
      day_number: dayNumber,
      redeemed: Boolean(redeemed)
    },
    editToken
  );
}
