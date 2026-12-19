/**
 * Regression test for issue #100 date-only timezone drift.
 *
 * Runs under TZ=Europe/Berlin (see jest.dst.config.js), i.e. the browser is
 * east of the dashboard timezone (UTC). The old implementation parsed
 * date-only strings as local midnight and formatted the instant in the
 * dashboard timezone, subtracting one calendar day.
 */
import {
  formatDate,
  formatReverseShiftDate,
  getLibraryStartDate,
  reverseShift,
  shiftHeatMapData,
} from '../utils/dateHelpers';
import { HeatmapValue } from '../types';

describe('issue #100 date-only timezone regression (browser TZ Europe/Berlin)', () => {
  beforeAll(() => {
    expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(-60);
    expect(new Date(2026, 6, 1).getTimezoneOffset()).toBe(-120);
  });

  it('shiftHeatMapData keeps calendar days when dashboard timezone is UTC', () => {
    const input: HeatmapValue[] = [
      { date: '2026/12/13', originalDate: '2026/12/13', count: 1 },
      { date: '2026/12/14', originalDate: '2026/12/14', count: 2 },
    ];

    expect(shiftHeatMapData('monday', input, 'UTC')).toEqual([
      { date: '2026/12/12', originalDate: '2026/12/13', count: 1 },
      { date: '2026/12/13', originalDate: '2026/12/14', count: 2 },
    ]);
    expect(shiftHeatMapData('saturday', input, 'UTC')).toEqual([
      { date: '2026/12/14', originalDate: '2026/12/13', count: 1 },
      { date: '2026/12/15', originalDate: '2026/12/14', count: 2 },
    ]);
  });

  it('shiftHeatMapData is immune to the autumn DST transition in the browser timezone', () => {
    const input: HeatmapValue[] = [{ date: '2026/10/25', originalDate: '2026/10/25', count: 1 }];

    expect(shiftHeatMapData('monday', input, 'UTC')).toEqual([
      { date: '2026/10/24', originalDate: '2026/10/25', count: 1 },
    ]);
    expect(shiftHeatMapData('saturday', input, 'UTC')).toEqual([
      { date: '2026/10/26', originalDate: '2026/10/25', count: 1 },
    ]);
  });

  it('tooltip fallback formats date-only strings without dashboard timezone conversion', () => {
    expect(formatReverseShiftDate('monday', '2026/12/11')).toBe('2026/12/12');
    expect(formatReverseShiftDate('saturday', '2026/12/16')).toBe('2026/12/15');
    expect(formatReverseShiftDate('sunday', '2026/12/13')).toBe('2026/12/13');
  });

  it('reverseShift preserves the calendar date in local components', () => {
    const reversed = reverseShift('monday', '2026/12/13');

    expect(reversed.getFullYear()).toBe(2026);
    expect(reversed.getMonth()).toBe(11);
    expect(reversed.getDate()).toBe(14);
    expect(formatDate(reversed)).toBe('2026/12/14');
  });

  describe('getLibraryStartDate across DST transitions', () => {
    const expectExactLocalMidnight = (date: Date, year: number, monthIndex: number, day: number) => {
      expect(date.getFullYear()).toBe(year);
      expect(date.getMonth()).toBe(monthIndex);
      expect(date.getDate()).toBe(day);
      expect(date.getHours()).toBe(0);
      expect(date.getMinutes()).toBe(0);
      expect(date.getSeconds()).toBe(0);
      expect(date.getMilliseconds()).toBe(0);
      expect(date.getDay()).toBe(0);
    };

    it('snaps Wed Apr 1 2026 to exact local-midnight Sunday Mar 29 during EU spring-forward', () => {
      const result = getLibraryStartDate(new Date(2026, 3, 1));

      expectExactLocalMidnight(result, 2026, 2, 29);
    });

    it('keeps Sun Mar 29 2026 as exact local-midnight Sunday during EU spring-forward', () => {
      const result = getLibraryStartDate(new Date(2026, 2, 29));

      expectExactLocalMidnight(result, 2026, 2, 29);
    });

    it('keeps Sun Oct 25 2026 as exact local-midnight Sunday during EU fall-back', () => {
      const result = getLibraryStartDate(new Date(2026, 9, 25));

      expectExactLocalMidnight(result, 2026, 9, 25);
    });
  });
});
