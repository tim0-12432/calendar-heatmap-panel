import { dateTime, dateTimeFormat } from '@grafana/data';
import { HeatmapValue } from 'types';

const WEEK_START_INDEX: Record<string, number> = {
  sunday: 0,
  monday: 1,
  saturday: 6,
};

function getLastWeekStartDate(date: Date, weekStart: 'saturday' | 'sunday' | 'monday'): Date {
  const weekStartIndex = WEEK_START_INDEX[weekStart] ?? 0;
  const dow = date.getDay();
  const offset = (dow - weekStartIndex + 7) % 7;
  return addDays(date, -offset);
}

/**
 * Computes the start date we hand to @uiw/react-heat-map.
 * The library snaps any startDate back to the Sunday on or before it and is
 * DST-safe while doing so since 2.3.4 (it adjusts calendar components instead
 * of subtracting milliseconds, which used to produce a wrong date when the
 * subtraction crossed a DST transition, e.g. 2026-03-29 in Europe). We still
 * pass an explicit local-midnight Sunday so the grid origin is explicit and
 * does not depend on the library's internal normalisation.
 *
 * The caller passes an already render-shifted date (see shiftDates), so here we
 * only snap that date back to the Sunday on or before it. We do NOT snap to the
 * visual week start first — that double-snap can cross a week boundary backwards
 * (up to 7 days too early) and renders an extra empty leading column.
 */
export function getLibraryStartDate(date: Date): Date {
  return getLastWeekStartDate(date, 'sunday');
}

/**
 * End of day (23:59:59.999) in local time. The heat-map library keeps a cell
 * while its local-midnight timestamp is not after endDate, so ending the range
 * at the end of the final day keeps that whole day inside the inclusive range.
 */
export function endOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

export function formatDate(date: Date, timeZone?: string): string {
  return dateTimeFormat(dateTime(date), {
    format: 'YYYY/MM/DD',
    timeZone,
  });
}

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

const DATE_ONLY_PATTERN = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/;

/** Parse a date-only YYYY/MM/DD or YYYY-MM-DD string into calendar components. */
function parseDateOnly(dateStr: string): CalendarDate | null {
  const match = dateStr.trim().match(DATE_ONLY_PATTERN);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);

  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }

  return { year, month, day };
}

function addCalendarDays(date: CalendarDate, days: number): CalendarDate {
  // Use UTC arithmetic so DST transitions cannot drop or duplicate a day.
  const dateUtc = new Date(0);
  dateUtc.setUTCFullYear(date.year, date.month - 1, date.day + days);
  dateUtc.setUTCHours(0, 0, 0, 0);

  return {
    year: dateUtc.getUTCFullYear(),
    month: dateUtc.getUTCMonth() + 1,
    day: dateUtc.getUTCDate(),
  };
}

function formatCalendarDate(date: CalendarDate, padded: boolean): string {
  const month = padded ? String(date.month).padStart(2, '0') : String(date.month);
  const day = padded ? String(date.day).padStart(2, '0') : String(date.day);
  return `${date.year}/${month}/${day}`;
}

function addDays(date: Date, days: number): Date {
  // Operate on local calendar components directly to avoid DST-related
  // off-by-one errors when the shift crosses a DST transition.
  const y = date.getFullYear();
  const m = date.getMonth();
  const d = date.getDate();
  return new Date(y, m, d + days); // JS Date normalizes day overflow/underflow correctly
}

/** Parse either YYYY/MM/DD or YYYY-MM-DD */
export function parseAnyYMD(dateStr: string): Date | null {
  const parsed = parseDateOnly(dateStr);
  if (!parsed) {
    return null;
  }
  return new Date(parsed.year, parsed.month - 1, parsed.day);
}

export function splitCsv(input: string): string[] {
  return String(input)
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function rotateWeek(labelsSunFirst: string[], weekStart: 'saturday' | 'sunday' | 'monday'): string[] {
  // Input is always Sun..Sat
  if (labelsSunFirst.length !== 7) {
    return labelsSunFirst;
  }
  return weekStart === 'monday'
    ? [...labelsSunFirst.slice(1), labelsSunFirst[0]] // Mon..Sat + Sun
    : weekStart === 'saturday'
      ? [...labelsSunFirst.slice(6), ...labelsSunFirst.slice(0, 6)] // Sat + Sun..Fri
      : labelsSunFirst; // Sun..Sat
}

function getRenderShiftDays(weekStart: 'saturday' | 'sunday' | 'monday'): number {
  return weekStart === 'monday' ? -1 : weekStart === 'saturday' ? 1 : 0;
}

export function reverseShift(weekStart: 'saturday' | 'sunday' | 'monday', date: string): Date {
  const renderShiftDays = getRenderShiftDays(weekStart);
  const dateOnly = parseDateOnly(date);
  if (dateOnly) {
    const shifted = addCalendarDays(dateOnly, -renderShiftDays);
    return new Date(shifted.year, shifted.month - 1, shifted.day);
  }
  const dt = dateTime(date).toDate();
  return addDays(dt, -renderShiftDays);
}

/**
 * Format a date-only string as padded YYYY/MM/DD after reversing the render
 * shift for the active week start. Uses pure calendar arithmetic, so it is
 * independent of the browser or dashboard timezone.
 */
export function formatReverseShiftDate(weekStart: 'saturday' | 'sunday' | 'monday', date: string): string {
  const renderShiftDays = getRenderShiftDays(weekStart);
  const dateOnly = parseDateOnly(date);
  if (dateOnly) {
    return formatCalendarDate(addCalendarDays(dateOnly, -renderShiftDays), true);
  }
  return formatDate(addDays(dateTime(date).toDate(), -renderShiftDays));
}

export function shiftHeatMapData(
  weekstart: 'saturday' | 'sunday' | 'monday',
  heatmapData: HeatmapValue[],
  _timeZone?: string
): HeatmapValue[] {
  const renderShiftDays = getRenderShiftDays(weekstart);
  // Note: @uiw/react-heat-map no longer mutates value[].date in place (since
  // 2.3.4 its formatData copies each entry), so returning the original array
  // here leaves it unchanged for 'sunday' mode. All panel lookups key off
  // `originalDate`, never the shifted `date`.
  if (renderShiftDays === 0) {
    return heatmapData;
  }
  return heatmapData.map((d) => {
    const dateOnly = parseDateOnly(d.date);
    if (!dateOnly) {
      return d;
    }
    // Keep originalDate padded for Grafana/data-link lookups, but use the
    // exact key format expected by @uiw/react-heat-map for its cell match.
    return {
      ...d,
      date: formatCalendarDate(addCalendarDays(dateOnly, renderShiftDays), false),
    } as HeatmapValue;
  });
}

export function shiftDates(weekstart: 'saturday' | 'sunday' | 'monday', dates: Date[]): Date[] {
  const renderShiftDays = getRenderShiftDays(weekstart);
  if (renderShiftDays === 0) {
    return dates;
  }
  return dates.map((d) => addDays(d, renderShiftDays));
}

export function getWeekCount(start: Date, end: Date): number {
  const startDt = dateTime(start).startOf('day'); // Aligns to start of week
  const endDt = dateTime(end).startOf('day');
  // Get the difference in weeks and add 1 for inclusive count
  const weeks = Math.max(0, endDt.diff(startDt, 'weeks'));
  return Math.max(1, weeks + 1);
}

export function toLocalMidnight(ms: number, timeZone?: string): Date {
  const [y, m, d] = formatDate(new Date(ms), timeZone).split(/[/-]/).map(Number);
  return new Date(y, m - 1, d);
}
