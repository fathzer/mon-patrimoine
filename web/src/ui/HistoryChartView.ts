import { I18n } from '../core/I18n.js';
import { compareDates } from '../core/DatedHistory.js';
import { EARLIEST_FISCAL_DATE } from '../fiscality/rates.js';
import { commentIcon } from './icons.js';
import type { ChartAnnotation } from '../core/AppStore.js';

export interface ChartPoint {
  date: string;
  gross: number;
  net: number;
}

interface HistoryChartOptions {
  onPickDate?: (date: string) => void;
}

/** Minimal contract the chart needs from a placement to collect sample dates. */
interface DatedPlacement {
  getHistoryDates(): string[];
  closedAt?: string | null;
}

const CHART_HEIGHT = 200;
const PAD = { top: 12, right: 12, bottom: 26, left: 56 };
const LONG_PRESS_MS = 400;
/** Safety bound on rendered points — beyond this, samples are stride-picked. */
const MAX_SAMPLES = 2000;

const currencyFmt = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const axisFmt = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', notation: 'compact', maximumFractionDigits: 1 });
const yearFmt = new Intl.DateTimeFormat('fr-FR', { year: 'numeric' });
const monthYearFmt = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: 'numeric' });
const dayMonthFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const fullDateFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

const ts = (date: string): number => Date.parse(date);
const dateString = (t: number): string => new Date(t).toISOString().slice(0, 10);
const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

/**
 * Collects the dates at which the chart samples the history: every recorded
 * point of the given placements, plus January 1st of each covered year
 * (fiscal-year changes can move net values between recorded points), plus
 * `today`. Sorted ascending, stride-thinned if beyond MAX_SAMPLES.
 * Dates before EARLIEST_FISCAL_DATE are excluded — the app cannot evaluate
 * taxation before that date; when the history starts earlier, the curve
 * begins at EARLIEST_FISCAL_DATE with the state resolved at that date.
 * `monthly` also samples every covered month-start: with an inflation
 * index active the display factor changes monthly and must step there,
 * not accumulate into a single jump at the next recorded point.
 */
export function collectChartDates(placements: readonly DatedPlacement[], today: string, monthly = false): string[] {
  const set = new Set<string>();
  let hasPreFiscalPoints = false;
  for (const p of placements) {
    hasPreFiscalPoints = collectPlacementDates(p, set, today) || hasPreFiscalPoints;
  }
  if (hasPreFiscalPoints) set.add(EARLIEST_FISCAL_DATE);
  set.add(today);
  addYearBoundaries(set);
  if (monthly) addMonthBoundaries(set);
  return thinSamples([...set].sort(compareDates), today);
}

/**
 * Adds a placement's recorded dates (points and closure) to `set`; returns
 * whether it had points predating the fiscal coverage.
 */
function collectPlacementDates(p: DatedPlacement, set: Set<string>, today: string): boolean {
  let preFiscal = false;
  for (const d of p.getHistoryDates()) {
    if (d < EARLIEST_FISCAL_DATE) {
      preFiscal = true;
    } else {
      set.add(d);
    }
  }
  // The closure date is a recorded event too: the step must drop exactly
  // there, not at the next unrelated sample.
  if (p.closedAt != null && p.closedAt >= EARLIEST_FISCAL_DATE && p.closedAt <= today) {
    set.add(p.closedAt);
  }
  return preFiscal;
}

/**
 * Adds January 1st of each covered year to the sample set — fiscal-year
 * changes can move net values between recorded points.
 */
function addYearBoundaries(set: Set<string>): void {
  const dates = [...set].sort(compareDates);
  if (dates.length < 2) return;
  for (let y = Number(dates[0].slice(0, 4)) + 1; y <= Number(dates.at(-1)!.slice(0, 4)); y++) {
    const jan1 = `${y}-01-01`;
    if (jan1 > dates[0] && jan1 < dates.at(-1)!) set.add(jan1);
  }
}

/**
 * Adds the 1st of each covered month to the sample set — the inflation
 * index is published monthly, so its factor can only change there.
 */
function addMonthBoundaries(set: Set<string>): void {
  const dates = [...set].sort(compareDates);
  if (dates.length < 2) return;
  let year = Number(dates[0].slice(0, 4));
  let month = Number(dates[0].slice(5, 7)) + 1;
  const last = dates.at(-1)!;
  while (true) {
    if (month > 12) { year++; month = 1; }
    const first = `${year}-${String(month).padStart(2, '0')}-01`;
    if (first >= last) break;
    set.add(first);
    month++;
  }
}

/** Stride-picks samples beyond MAX_SAMPLES, always keeping `today`. */
function thinSamples(dates: string[], today: string): string[] {
  if (dates.length <= MAX_SAMPLES) return dates;
  const stride = Math.ceil(dates.length / MAX_SAMPLES);
  const thinned = dates.filter((_, i) => i % stride === 0);
  if (thinned.at(-1) !== today) thinned.push(today);
  return thinned;
}

/**
 * SVG line chart of the gross and net totals over the full history. Drawn as
 * step curves (a value holds until the next recorded state). Hover shows a
 * dashed cursor and a tooltip with the date and both values; a click picks
 * the date under the cursor into the history date field. On touch screens a
 * long press enters the same exploration mode while dragging.
 */
type ChartPeriod = '3M' | '6M' | 'YTD' | '1A' | '5A' | '10A' | 'MAX';
const CHART_PERIODS: ChartPeriod[] = ['3M', '6M', 'YTD', '1A', '5A', '10A', 'MAX'];

export class HistoryChartView {
  _onPickDate: (date: string) => void;
  _exploring: boolean;
  _suppressClick: boolean;
  _pressTimer: ReturnType<typeof setTimeout> | null;
  /** The currently displayed (period-sliced) points — used for scales/tooltip. */
  _points: ChartPoint[];
  /** The full series, kept to re-slice on period change. */
  _fullPoints: ChartPoint[];
  _selectedDate: string | null;
  /** User annotations drawn as markers; kept for re-renders (resize, period). */
  _annotations: ChartAnnotation[];
  _container: HTMLElement | null;
  _lastWidth: number;
  _resizeTimer: ReturnType<typeof setTimeout> | null;
  _period: ChartPeriod;
  _t0: number;
  _t1: number;
  /** Horizontal projection of the last render — reused by the selection marker. */
  _x: (date: string) => number;
  _axisY: number;

  constructor(options: HistoryChartOptions = {}) {
    this._onPickDate = options.onPickDate || (() => {});
    this._exploring = false;
    this._suppressClick = false;
    this._pressTimer = null;
    this._points = [];
    this._fullPoints = [];
    this._selectedDate = null;
    this._annotations = [];
    this._container = null;
    this._lastWidth = 0;
    this._resizeTimer = null;
    this._period = 'MAX';
    this._t0 = 0;
    this._t1 = 0;
    this._x = () => 0;
    this._axisY = 0;

    // The SVG is drawn at measured pixels: re-render on resize so text keeps
    // its size instead of being scaled down by the viewBox.
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', () => {
        if (this._resizeTimer) clearTimeout(this._resizeTimer);
        this._resizeTimer = setTimeout(() => this._rerenderOnResize(), 50);
      });
    }
  }

  _rerenderOnResize(): void {
    const c = this._container;
    if (c && c.isConnected && Math.abs((c.clientWidth || 0) - this._lastWidth) > 4) {
      this.render(c, this._fullPoints, this._selectedDate);
    }
  }

  /**
   * Renders the chart into `container` for the given series. `selectedDate`,
   * when in range, is marked with a vertical line.
   */
  render(container: HTMLElement, points: ChartPoint[], selectedDate: string | null = null, annotations?: ChartAnnotation[]): void {
    this._fullPoints = points;
    this._points = this._sliceForPeriod(points);
    this._selectedDate = selectedDate;
    if (annotations !== undefined) this._annotations = annotations;
    this._container = container;
    this._exploring = false;
    this._suppressClick = false;
    this._clearPressTimer();

    if (this._points.length < 2) {
      container.innerHTML = `<p class="text-muted" style="font-size: 0.85rem;">${I18n.t('history.chartEmpty')}</p>`;
      this._lastWidth = 0;
      return;
    }

    const visible = this._points;
    const width = Math.max(160, container.clientWidth || 640);
    this._lastWidth = width;
    const innerW = width - PAD.left - PAD.right;
    const innerH = CHART_HEIGHT - PAD.top - PAD.bottom;
    this._t0 = ts(visible[0].date);
    this._t1 = ts(visible.at(-1)!.date);
    if (this._t0 === this._t1) this._t1 += 86400000;
    // The y-axis spans the *visible* points' own [min, max] — a patrimoine
    // can go negative, and a 0-bound axis flattens every gap once values
    // grow. The range snaps to round steps so grid labels stay readable.
    const vMin = Math.min(...visible.map(p => Math.min(p.gross, p.net)));
    const vMax = Math.max(...visible.map(p => Math.max(p.gross, p.net)));
    const vSpan = Math.max(vMax - vMin, Math.abs(vMax) * 0.02, 1);
    const rawStep = vSpan / 4;
    const stepMag = 10 ** Math.floor(Math.log10(rawStep));
    const yStep = [1, 2, 5, 10].map(m => m * stepMag).find(s => s >= rawStep) ?? stepMag * 10;
    let yMin = Math.floor(vMin / yStep) * yStep;
    let yMax = Math.ceil(vMax / yStep) * yStep;
    if (yMin === yMax) { yMin -= yStep; yMax += yStep; }

    const x = (date: string): number => PAD.left + ((ts(date) - this._t0) / (this._t1 - this._t0)) * innerW;
    this._x = x;
    this._axisY = PAD.top + innerH;
    const y = (value: number): number => PAD.top + innerH - ((value - yMin) / (yMax - yMin)) * innerH;

    // Step curve: each point reaches the previous ordinate at its abscissa.
    const stepPath = (get: (p: ChartPoint) => number): string => {
      let d = `M ${x(visible[0].date).toFixed(1)} ${y(get(visible[0])).toFixed(1)}`;
      for (let i = 1; i < visible.length; i++) {
        d += ` L ${x(visible[i].date).toFixed(1)} ${y(get(visible[i - 1])).toFixed(1)} L ${x(visible[i].date).toFixed(1)} ${y(get(visible[i])).toFixed(1)}`;
      }
      return d;
    };

    const gridLines: string[] = [];
    const nTicks = Math.round((yMax - yMin) / yStep);
    for (let i = 0; i <= nTicks; i++) {
      const t = yMin + i * yStep;
      const gy = y(t).toFixed(1);
      // The bottom tick coincides with the axis line; a straddled zero gets
      // an emphasized gridline so negative stretches stay readable.
      const zeroCls = t === 0 ? ' chart-grid-zero' : '';
      const line = i === 0 ? '' : `<line x1="${PAD.left}" y1="${gy}" x2="${width - PAD.right}" y2="${gy}" class="chart-grid${zeroCls}" />`;
      gridLines.push(`${line}
        <text x="${PAD.left - 6}" y="${gy}" class="chart-axis-label" text-anchor="end" dominant-baseline="middle">${axisFmt.format(t)}</text>`);
    }

    const xTicks = this._xTicks(x, visible[0].date, visible.at(-1)!.date);

    // Selected view date: a dotted vertical line plus a tick hanging under the
    // x-axis so the position stays visible even where curves overlap the line.
    // Positioned by `_updateSelectedMarker` — also called on date-field changes.
    const selected = `<g class="chart-selected-group" style="display:none">
      <line class="chart-selected" y1="${PAD.top}" y2="${this._axisY}" />
      <polygon class="chart-selected-tick" />
    </g>`;

    // User annotations: a diamond on the net curve at each annotated date.
    const annoMarkers = this._annotations
      .filter(a => a.date >= visible[0].date && a.date <= visible.at(-1)!.date)
      .map(a => {
        let i = 0;
        while (i + 1 < visible.length && visible[i + 1].date <= a.date) i++;
        const ax = x(a.date);
        const ay = y(visible[i].net);
        return `<polygon class="chart-annotation" points="${ax.toFixed(1)},${(ay - 4.5).toFixed(1)} ${(ax + 4.5).toFixed(1)},${ay.toFixed(1)} ${ax.toFixed(1)},${(ay + 4.5).toFixed(1)} ${(ax - 4.5).toFixed(1)},${ay.toFixed(1)}" />`;
      }).join('');

    const periodButtons = this._periodButtons();

    container.innerHTML = `
      <div class="chart-periods">${periodButtons}</div>
      <div class="chart-wrap">
        <svg class="history-chart" viewBox="0 0 ${width} ${CHART_HEIGHT}" width="100%" height="${CHART_HEIGHT}" role="img" aria-label="${I18n.t('history.chartTitle')}">
          ${gridLines.join('')}
          <path d="${stepPath(p => p.gross)}" class="chart-line chart-gross" fill="none" />
          <path d="${stepPath(p => p.net)}" class="chart-line chart-net" fill="none" />
          ${selected}
          ${annoMarkers}
          <line class="chart-cursor" y1="${PAD.top}" y2="${PAD.top + innerH}" style="display:none" />
          <line x1="${PAD.left}" y1="${PAD.top + innerH}" x2="${width - PAD.right}" y2="${PAD.top + innerH}" class="chart-axis" />
          ${xTicks}
        </svg>
        <div class="chart-tooltip" style="display:none"></div>
      </div>
      <div class="chart-legend">
        <span class="chart-legend-item"><span class="chart-legend-swatch chart-gross-swatch"></span>${I18n.t('summary.totalGross')}</span>
        <span class="chart-legend-item"><span class="chart-legend-swatch chart-net-swatch"></span>${I18n.t('summary.totalNet')}</span>
      </div>
    `;

    container.querySelectorAll('.chart-period').forEach(btn => {
      btn.addEventListener('click', () => {
        const period = (btn as HTMLElement).dataset.period as ChartPeriod;
        if (period && period !== this._period) {
          this._period = period;
          this.render(container, this._fullPoints, this._selectedDate);
        }
      });
    });

    this._bindChart(container, width);
    this._updateSelectedMarker();
  }

  /**
   * X-axis tick labels: the first point, today and January 1st of each
   * covered year — year-only labels; neighbours closer than minTickGap are
   * dropped (the final "today" tick always wins over a crowding January
   * 1st). Edge labels get finer granularity on short ranges — bare "2026"
   * labels (or worse, a duplicated "oct. 2026") are unhelpful there.
   */
  _xTicks(x: (date: string) => number, firstDate: string, lastDate: string): string {
    const minTickGap = 44;
    const candidates: string[] = [firstDate];
    for (let y = Number(firstDate.slice(0, 4)) + 1; y <= Number(lastDate.slice(0, 4)); y++) {
      candidates.push(`${y}-01-01`);
    }
    candidates.push(lastDate);
    const kept: { d: string; tx: number }[] = [];
    for (const d of [...new Set(candidates)].sort(compareDates)) {
      const tx = x(d);
      const isLast = d === lastDate;
      if (kept.length && tx - kept.at(-1)!.tx < minTickGap) {
        if (!isLast) continue;
        kept.pop();
      }
      kept.push({ d, tx });
    }
    const spanDays = (this._t1 - this._t0) / 86400000;
    let edgeFmt = yearFmt;
    if (spanDays < 120) {
      edgeFmt = dayMonthFmt;
    } else if (spanDays < 548) {
      edgeFmt = monthYearFmt;
    }
    return kept.map(({ d, tx }) => {
      let anchor = 'middle';
      if (d === firstDate) {
        anchor = 'start';
      } else if (d === lastDate) {
        anchor = 'end';
      }
      const fmt = (d === firstDate || d === lastDate) ? edgeFmt : yearFmt;
      return `<text x="${tx.toFixed(1)}" y="${CHART_HEIGHT - 8}" class="chart-axis-label" text-anchor="${anchor}">${fmt.format(ts(d))}</text>`;
    }).join('');
  }

  /**
   * Period selector buttons. A button is only useful when data exists
   * before its window start — otherwise the slice would just duplicate Max.
   */
  _periodButtons(): string {
    const fullFirst = this._fullPoints[0].date;
    const fullLast = this._fullPoints.at(-1)!.date;
    return CHART_PERIODS.map(p => {
      const start = p === 'MAX' ? null : this._periodStart(p);
      const disabled = start != null && (start <= fullFirst || start >= fullLast);
      const activeCls = p === this._period ? ' active' : '';
      const disabledAttr = disabled ? ' disabled' : '';
      const label = I18n.t(`history.period${p === 'MAX' ? 'Max' : p}`);
      return `<button type="button" class="chart-period${activeCls}" data-period="${p}"${disabledAttr}>${label}</button>`;
    }).join('');
  }

  /** Moves/hides the selection marker without re-rendering the whole SVG. */
  setSelectedDate(date: string | null): void {
    this._selectedDate = date;
    this._updateSelectedMarker();
  }

  _updateSelectedMarker(): void {
    const g = this._container?.querySelector<SVGGElement>('.chart-selected-group');
    if (!g) return;
    const d = this._selectedDate;
    const visible = this._points;
    if (!d || visible.length < 2 || d < visible[0].date || d > visible.at(-1)!.date) {
      g.style.display = 'none';
      return;
    }
    const sx = this._x(d);
    const axisY = this._axisY;
    const line = g.querySelector<SVGLineElement>('.chart-selected')!;
    line.setAttribute('x1', sx.toFixed(1));
    line.setAttribute('x2', sx.toFixed(1));
    line.setAttribute('y2', axisY.toFixed(1));
    g.querySelector<SVGPolygonElement>('.chart-selected-tick')!.setAttribute(
      'points',
      `${sx.toFixed(1)},${axisY + 7} ${(sx - 4.5).toFixed(1)},${axisY} ${(sx + 4.5).toFixed(1)},${axisY}`
    );
    g.style.display = '';
  }

  /** Start date of `period`, or null for the whole range (Max). */
  _periodStart(period: ChartPeriod): string | null {
    const last = this._fullPoints.at(-1)?.date;
    if (!last) return null;
    const months: Partial<Record<ChartPeriod, number>> = { '3M': 3, '6M': 6, '1A': 12, '5A': 60, '10A': 120 };
    if (period === 'YTD') return `${last.slice(0, 4)}-01-01`;
    const n = months[period];
    if (n == null) return null;
    const d = new Date(ts(last));
    d.setUTCMonth(d.getUTCMonth() - n);
    return d.toISOString().slice(0, 10);
  }

  /**
   * Restricts the series to the selected period, prepending a boundary point
   * at the period start holding the last state known at that date (step
   * semantics — the curve starts at the right level even between records).
   */
  _sliceForPeriod(points: ChartPoint[]): ChartPoint[] {
    if (points.length === 0) return points;
    const start = this._periodStart(this._period);
    if (!start) return points;
    const last = points.at(-1)!.date;
    if (start >= last) return points.slice(-2);
    // The state in force at `start` includes a record dated `start` itself.
    let inForce: ChartPoint | undefined;
    for (const p of points) {
      if (p.date <= start) inForce = p;
    }
    const visible = points.filter(p => p.date > start);
    const head = inForce ?? visible[0];
    return [{ date: start, gross: head.gross, net: head.net }, ...visible];
  }

  _bindChart(container: HTMLElement, width: number): void {
    const svg = container.querySelector('svg')!;
    const cursor = svg.querySelector('.chart-cursor') as SVGLineElement;
    const tooltip = container.querySelector('.chart-tooltip') as HTMLElement;

    const dateAtX = (clientX: number): string => {
      const rect = svg.getBoundingClientRect();
      const svgX = (clientX - rect.left) * (width / rect.width);
      const t = this._t0 + ((svgX - PAD.left) / (width - PAD.left - PAD.right)) * (this._t1 - this._t0);
      const date = dateString(Math.min(Math.max(t, this._t0), this._t1));
      return date;
    };

    const showCursor = (clientX: number): void => {
      const rect = svg.getBoundingClientRect();
      const svgX = Math.min(Math.max((clientX - rect.left) * (width / rect.width), PAD.left), width - PAD.right);
      const date = dateAtX(clientX);
      cursor.setAttribute('x1', String(svgX));
      cursor.setAttribute('x2', String(svgX));
      cursor.style.display = 'block';

      // Values of the last sampled state at or before the cursor date.
      let i = 0;
      while (i + 1 < this._points.length && this._points[i + 1].date <= date) i++;
      const p = this._points[i];
      // Annotations within a few pixels of the cursor join the tooltip.
      const lastDate = this._points.at(-1)!.date;
      const annos = this._annotations
        .filter(a => a.date >= this._points[0].date && a.date <= lastDate && Math.abs(this._x(a.date) - svgX) < 10)
        .map(a => `<div class="chart-tooltip-annotation">${commentIcon(true, 11)} <span class="chart-tooltip-annotation-date">${fullDateFmt.format(ts(a.date))}</span> — ${esc(a.text)}</div>`)
        .join('');
      // Title = exact cursor date (what a click would pick); the data date is
      // shown too when the displayed state comes from an earlier record.
      const dataDate = p.date !== date
        ? `<div class="chart-tooltip-sub">${I18n.t('history.chartDataAsOf', { date: fullDateFmt.format(ts(p.date)) })}</div>`
        : '';
      tooltip.innerHTML = `<div class="chart-tooltip-date">${fullDateFmt.format(ts(date))}</div>
        ${dataDate}
        <div><span class="chart-legend-swatch chart-gross-swatch"></span>${I18n.t('summary.totalGross')} : ${currencyFmt.format(p.gross)}</div>
        <div><span class="chart-legend-swatch chart-net-swatch"></span>${I18n.t('summary.totalNet')} : ${currencyFmt.format(p.net)}</div>
        ${annos}`;
      tooltip.style.display = 'block';
      const tipW = tooltip.offsetWidth;
      tooltip.style.left = `${Math.min(Math.max(svgX + 10, 4), Math.max(4, rect.width - tipW - 4))}px`;
      tooltip.style.top = '6px';
    };

    const hideCursor = (): void => {
      cursor.style.display = 'none';
      tooltip.style.display = 'none';
    };

    svg.addEventListener('pointerdown', (e) => {
      this._suppressClick = false;
      if (e.pointerType !== 'touch') return;
      this._clearPressTimer();
      this._pressTimer = setTimeout(() => {
        this._exploring = true;
        showCursor(e.clientX);
      }, LONG_PRESS_MS);
    });

    svg.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') {
        if (this._exploring) showCursor(e.clientX);
      } else {
        showCursor(e.clientX);
      }
    });

    svg.addEventListener('pointerup', () => {
      this._clearPressTimer();
      if (this._exploring) {
        this._exploring = false;
        this._suppressClick = true;
        hideCursor();
      }
    });

    svg.addEventListener('pointercancel', () => {
      this._clearPressTimer();
      this._exploring = false;
      hideCursor();
    });

    svg.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'touch') hideCursor();
    });

    svg.addEventListener('click', (e) => {
      if (this._suppressClick) return;
      this._onPickDate(dateAtX(e.clientX));
    });
  }

  _clearPressTimer(): void {
    if (this._pressTimer) {
      clearTimeout(this._pressTimer);
      this._pressTimer = null;
    }
  }
}
