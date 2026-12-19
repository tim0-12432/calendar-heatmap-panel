import React, { useCallback, useMemo } from 'react';
import { DataFrame, Field, FieldConfig, getLinksSupplier, LinkModel, PanelProps } from '@grafana/data';
import { useTheme2, Tooltip, DataLinksContextMenu } from '@grafana/ui';
import HeatMap from '@uiw/react-heat-map';
import { CalendarHeatmapOptions, HeatmapValue } from '../types';
import { processTimeSeriesData } from '../utils/dataProcessor';
import { getColorPalette } from '../utils/colorHelpers';
import {
  shiftHeatMapData,
  splitCsv,
  shiftDates,
  rotateWeek,
  getWeekCount,
  formatReverseShiftDate,
  toLocalMidnight,
  getLibraryStartDate,
  endOfDay,
} from '../utils/dateHelpers';
import { css } from '@emotion/css';
import { t } from '@grafana/i18n';
import { formatValue } from '../utils/unitHelpers';

interface Props extends PanelProps<CalendarHeatmapOptions> {}

const maxRectSize = 64;
const minRectSize = 8;
const rectSizeBuffer = 0.2; // To allow some smaller and higher values when auto-sizing

function getDefaultNumberOrCustom(
  showLabels: boolean,
  labelMode: string,
  customLabels: string,
  defaultLabels: string[]
): string[] | false {
  if (!showLabels) {
    return false as const;
  }

  const defaultLength = defaultLabels.length;

  if (labelMode === 'number') {
    return defaultLabels.map((_, i) => String(i + 1).padStart(2, '0')); // 01..12 or 01..07
  }

  if (labelMode === 'custom') {
    const custom = splitCsv(customLabels);
    if (custom.length === defaultLength) {
      return custom;
    }
    // fall through to default if invalid
  }

  // default
  return defaultLabels;
}

export const CalendarHeatmapPanel: React.FC<Props> = ({
  data,
  width,
  height,
  options,
  timeRange,
  timeZone,
  title,
  replaceVariables,
}) => {
  const theme = useTheme2();

  const ContextMenu = DataLinksContextMenu as React.FC<{
    links: () => LinkModel[];
    config: FieldConfig;
    children: (api: { openMenu: React.MouseEventHandler<HTMLElement> }) => React.ReactNode;
  }>;

  const heatmapData = useMemo(() => {
    return processTimeSeriesData(data.series, options.aggregation, timeZone);
  }, [data.series, options.aggregation, timeZone]);

  const countByOriginalDate = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of heatmapData) {
      m.set(d.originalDate, d.count);
    }
    return m;
  }, [heatmapData]);

  const [rawStartDate, rawEndDate] = useMemo(() => {
    const rawStart = toLocalMidnight(timeRange.from.valueOf(), timeZone);
    const rawEnd = toLocalMidnight(timeRange.to.valueOf(), timeZone);
    if (!options.useTimeRangeOfData || data.series.length === 0) {
      return [rawStart, rawEnd];
    }

    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const frame of data.series) {
      const timeField = frame.fields.find((f) => f.type === 'time');
      if (!timeField) {
        continue;
      }
      for (const v of Array.from<unknown>(timeField.values as any)) {
        if (v == null) {
          continue;
        }
        const t = typeof v === 'number' ? v : new Date(v as any).getTime();
        if (!Number.isFinite(t) || t <= 0) {
          continue;
        }
        if (t < min) {
          min = t;
        }
        if (t > max) {
          max = t;
        }
      }
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      return [rawStart, rawEnd];
    }

    return [toLocalMidnight(min, timeZone), toLocalMidnight(max, timeZone)];
  }, [timeRange, data.series, options.useTimeRangeOfData, timeZone]);

  const availableWidth = useMemo(() => Math.max(0, width - 32), [width]);

  const availableHeight = useMemo(() => {
    const legendHeight = options.showLegend ? 40 : 0;
    const monthLabelHeight = options.showMonthLabels ? 20 : 0;
    return Math.max(0, height - legendHeight - monthLabelHeight);
  }, [height, options.showLegend, options.showMonthLabels]);

  const shiftedHeatmapData: HeatmapValue[] = useMemo(
    () => shiftHeatMapData(options.weekStart, heatmapData, timeZone),
    [heatmapData, options.weekStart, timeZone]
  );

  const [shiftedStartDate, shiftedEndDate] = useMemo(
    () => shiftDates(options.weekStart, [rawStartDate, rawEndDate]),
    [rawStartDate, rawEndDate, options.weekStart]
  );
  const libStartDate = useMemo(() => getLibraryStartDate(shiftedStartDate), [shiftedStartDate]);
  const weekCount = useMemo(() => getWeekCount(libStartDate, shiftedEndDate), [libStartDate, shiftedEndDate]);

  const computedRectSize = useMemo(() => {
    if (!options.autoRectSize) {
      return options.rectSize;
    }

    // Width constraint
    const leftPad = options.showWeekLabels ? 28 : 5;
    const usableWidth = Math.max(0, availableWidth - leftPad);
    const maxRectByWidth = Math.floor((usableWidth - (weekCount - 1) * options.space) / weekCount);

    // Height constraint
    const topBuffer = 20; // To prevent clipping of last row
    const usableHeight = Math.max(0, availableHeight - topBuffer);
    const maxRectByHeight = Math.floor((usableHeight - 6 * options.space) / 7);

    // Take the minimum to satisfy both constraints
    const raw = Math.min(maxRectByWidth, maxRectByHeight);
    const min = Math.floor(minRectSize * (1 - rectSizeBuffer));
    const max = Math.ceil(maxRectSize * (1 + rectSizeBuffer));
    return Math.max(min, Math.min(max, raw));
  }, [
    options.autoRectSize,
    options.rectSize,
    options.showWeekLabels,
    options.space,
    availableWidth,
    availableHeight,
    weekCount,
  ]);

  const weekLabels = useMemo(() => {
    // 1) Build base labels in Sun..Sat order
    const labelsSunFirst = getDefaultNumberOrCustom(
      options.showWeekLabels,
      options.weekLabelMode,
      options.weekLabelCustom,
      [
        t('panel.component.weekLabels.sun', 'Sun'),
        t('panel.component.weekLabels.mon', 'Mon'),
        t('panel.component.weekLabels.tue', 'Tue'),
        t('panel.component.weekLabels.wed', 'Wed'),
        t('panel.component.weekLabels.thu', 'Thu'),
        t('panel.component.weekLabels.fri', 'Fri'),
        t('panel.component.weekLabels.sat', 'Sat'),
      ]
    );
    // 2) Rotate for weekStart (Monday-first => Mon..Sun)
    return labelsSunFirst ? rotateWeek(labelsSunFirst, options.weekStart) : false;
  }, [options.showWeekLabels, options.weekStart, options.weekLabelMode, options.weekLabelCustom]);

  const monthLabels = useMemo(
    () =>
      getDefaultNumberOrCustom(options.showMonthLabels, options.monthLabelMode, options.monthLabelCustom, [
        t('panel.component.monthLabels.jan', 'Jan'),
        t('panel.component.monthLabels.feb', 'Feb'),
        t('panel.component.monthLabels.mar', 'Mar'),
        t('panel.component.monthLabels.apr', 'Apr'),
        t('panel.component.monthLabels.may', 'May'),
        t('panel.component.monthLabels.jun', 'Jun'),
        t('panel.component.monthLabels.jul', 'Jul'),
        t('panel.component.monthLabels.aug', 'Aug'),
        t('panel.component.monthLabels.sep', 'Sep'),
        t('panel.component.monthLabels.oct', 'Oct'),
        t('panel.component.monthLabels.nov', 'Nov'),
        t('panel.component.monthLabels.dec', 'Dec'),
      ]),
    [options.showMonthLabels, options.monthLabelMode, options.monthLabelCustom]
  );

  const maxValue = useMemo(() => {
    if (heatmapData.length === 0) {
      return 0;
    }
    return Math.max(...heatmapData.map((d) => d.count));
  }, [heatmapData]);

  const colors = useMemo(() => {
    return getColorPalette(
      options.colorScheme,
      theme,
      maxValue,
      options.emptyColor,
      options.customColor,
      options.gradientColorLow,
      options.gradientColorHigh
    );
  }, [
    options.colorScheme,
    options.emptyColor,
    options.customColor,
    options.gradientColorLow,
    options.gradientColorHigh,
    theme,
    maxValue,
  ]);

  // sample equally from color palette, making sure to include first and last element
  const legendEntries = useMemo(() => {
    const entries = Object.entries(colors)
      .map(([key, color]) => [Number(key), color] as const)
      .filter(([key]) => !Number.isNaN(key) && key !== 0 && key !== 1)
      .sort(([a], [b]) => a - b);

    const legendColorCount = 4;
    if (entries.length <= legendColorCount) {
      return entries;
    }

    return Array.from({ length: legendColorCount }, (_, i) => {
      const idx = Math.round((i * (entries.length - 1)) / (legendColorCount - 1));
      return entries[idx];
    });
  }, [colors]);

  const getLinksForCell = useCallback(
    (frame: DataFrame, field: Field<any>, tile: HeatmapValue): LinkModel[] => {
      const scopedVars = {
        ...(field.state?.scopedVars ?? {}),
        __rect: {
          value: {
            value: tile.count,
            date: tile.originalDate.replaceAll('/', '-'),
          },
          text: String(tile.count),
        },
      };
      const getLinks = getLinksSupplier(frame, field, scopedVars, replaceVariables, timeZone);
      return getLinks({
        valueRowIndex: tile.rowIndex,
      });
    },
    [replaceVariables, timeZone]
  );

  const linksByOriginalDate = useMemo(() => {
    const m = new Map<string, () => LinkModel[]>();
    for (const d of heatmapData) {
      if (d.frameIndex === undefined || d.fieldIndex === undefined || d.rowIndex === undefined) {
        continue;
      }
      const frame = data.series[d.frameIndex];
      const field = data.series[d.frameIndex]?.fields[d.fieldIndex];
      if (!frame || !field?.config.links?.length) {
        continue;
      }
      m.set(d.originalDate, () => {
        return getLinksForCell(frame, field, d);
      });
    }
    return m;
  }, [heatmapData, data.series, getLinksForCell]);

  const fieldConfigByOriginalDate = useMemo(() => {
    const m = new Map<string, FieldConfig>();
    for (const d of heatmapData) {
      if (d.frameIndex === undefined || d.fieldIndex === undefined) {
        continue;
      }
      const field = data.series[d.frameIndex]?.fields[d.fieldIndex];
      if (field) {
        m.set(d.originalDate, field.config);
      }
    }
    return m;
  }, [heatmapData, data.series]);

  // Styles
  const styles = useMemo(
    () => ({
      container: css`
        width: 100%;
        height: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: space-between;
        overflow: auto;
        padding: 16px;
        /* Remove top padding if title is shown to reduce unnecessary spacing */
        ${title && 'padding-top: 0;'}
      `,
      heatmap: css`
        /* @uiw/react-heat-map sets inline color: var(--rhm-text-color, ...) */
        --rhm-text-color: ${theme.colors.text.secondary};

        /* Weekday labels */
        .w-heatmap-week {
          font-size: 11px;
          font-weight: 600;
          fill: currentColor;
        }

        /* Month labels have no class, but include a data-size attribute */
        text[data-size] {
          font-size: 12px;
          font-weight: 600;
          fill: currentColor;
        }

        /*
         * Center week labels vertically in each row. The library places the
         * baseline at rowTop + rectSize + space - 5; with the 11px font's glyph
         * center ~4px above the baseline, the label center sits at
         * rowTop + rectSize + space - 9, while the row center is rowTop +
         * rectSize / 2. Keep the expression in this order so negative offsets
         * render as a single minus sign (e.g. -19px, not --19px).
         */
        > text.w-heatmap-week {
          transform: translateY(${9 - computedRectSize / 2 - options.space}px);
        }
      `,
      legend: css`
        display: flex;
        align-items: center;
        gap: 4px;
        margin-top: 12px;
        font-size: 11px;
        color: ${theme.colors.text.secondary};
      `,
      legendRect: css`
        width: 12px;
        height: 12px;
        border-radius: calc(${options.radius}px / 2);
      `,
      noData: css`
        color: ${theme.colors.text.secondary};
        font-size: 14px;
      `,
    }),
    [theme, options.radius, title, options.space, computedRectSize]
  );

  const libEndOfDayDate = useMemo(() => endOfDay(shiftedEndDate), [shiftedEndDate]);

  if (data.series.length === 0) {
    return (
      <div className={styles.container}>
        <span className={styles.noData}>{t('panel.component.noData', 'No data available')}</span>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <HeatMap
        className={styles.heatmap}
        value={shiftedHeatmapData}
        startDate={libStartDate}
        endDate={libEndOfDayDate}
        width={availableWidth}
        height={availableHeight}
        rectSize={computedRectSize}
        space={options.space}
        radius={options.radius}
        legendCellSize={0}
        weekLabels={weekLabels}
        monthLabels={monthLabels}
        panelColors={colors}
        rectRender={(props, cell) => {
          const typedCell = cell as unknown as HeatmapValue;
          const date = typedCell.originalDate ?? formatReverseShiftDate(options.weekStart, typedCell.date);
          const originalCount = countByOriginalDate.get(typedCell.originalDate);
          const tooltipContent =
            originalCount !== undefined
              ? `${date}: ${formatValue(originalCount, options.conversionUnit)}`
              : `${date}: ${t('panel.component.tooltip.noData', 'No data')}`;
          const getLinks = linksByOriginalDate.get(typedCell.originalDate);
          const fieldConfig = fieldConfigByOriginalDate.get(typedCell.originalDate) ?? {};
          const hasLinks = options.enableDataLinks !== false && Boolean(getLinks);

          const rect = (extra?: { onClick?: React.MouseEventHandler<SVGRectElement> }) => (
            <rect
              {...props}
              rx={options.radius}
              onClick={extra?.onClick}
              style={hasLinks ? { ...props.style, cursor: 'pointer' } : props.style}
            />
          );

          const withTooltip = (child: React.ReactElement) =>
            options.showTooltip ? (
              <Tooltip content={tooltipContent} placement="top">
                {child}
              </Tooltip>
            ) : (
              child
            );

          if (!hasLinks) {
            return withTooltip(rect());
          }

          return (
            <ContextMenu links={getLinks!} config={fieldConfig}>
              {(api) => (
                <g
                  onClick={api.openMenu as unknown as React.MouseEventHandler<SVGGElement>}
                  style={{ cursor: 'pointer' }}
                >
                  {withTooltip(rect())}
                </g>
              )}
            </ContextMenu>
          );
        }}
      />

      {options.showLegend && (
        <div className={styles.legend}>
          <span>{t('panel.component.legend.less', 'Less')}</span>
          {legendEntries.map(([key, color]) => (
            <div
              key={key}
              className={styles.legendRect}
              style={{ backgroundColor: color }}
              title={t('panel.component.legend.tooltip', 'Level {{level}}', { level: key })}
            />
          ))}
          <span>{t('panel.component.legend.more', 'More')}</span>
          {maxValue > 0 && (
            <span style={{ marginLeft: 8 }}>
              ({t('panel.component.legend.max', 'Max')}: {formatValue(maxValue, options.conversionUnit)})
            </span>
          )}
        </div>
      )}
    </div>
  );
};
