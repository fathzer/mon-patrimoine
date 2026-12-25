import { I18n } from '../core/I18n.js';
import { UiState } from '../core/UiState.js';
import { todayString } from '../core/DatedHistory.js';
import { EARLIEST_FISCAL_DATE } from '../fiscality/rates.js';
import { bindDatedInput } from './datedInput.js';
import { ToggleSwitch } from './ToggleSwitch.js';
import type { Category } from '../core/Categories.js';
import type { Comparison, ComparisonGroup, ComparisonRow, ComparisonSide } from '../core/AppStore.js';

type Compare = (from: string, to: string) => Comparison;

const currency = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const signedCurrency = new Intl.NumberFormat('fr-FR', {
  style: 'currency', currency: 'EUR', maximumFractionDigits: 0, signDisplay: 'exceptZero'
});
const signedPercent = new Intl.NumberFormat('fr-FR', {
  style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero'
});
const formatDate = (iso: string): string => new Date(iso + 'T00:00:00').toLocaleDateString('fr-FR');
const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

const deltaCls = (v: number): string => {
  if (Math.round(v) > 0) return 'delta-pos';
  if (Math.round(v) < 0) return 'delta-neg';
  return '';
};

/** Stacked gross/net amounts, followed by the date of the state used. */
const valueCell = (side: Pick<ComparisonSide, 'gross' | 'net'> | null, recordedOn?: string): string => {
  if (side == null) return '<td>—</td>';
  const date = recordedOn
    ? `<div class="compare-sub">${esc(I18n.t('history.compareRecordedOn', { date: formatDate(recordedOn) }))}</div>`
    : '';
  return `<td><div class="val-gross">${currency.format(side.gross)}</div>` +
    `<div class="val-net">${currency.format(side.net)}</div>${date}</td>`;
};

/** Relative change, or a dash when there is no positive starting amount. */
const percent = (delta: number, base: number): string =>
  base > 0 ? signedPercent.format(delta / base) : '—';

/**
 * The difference and percentage cells. Wide screens show both columns;
 * narrow ones show one of them at a time, a tap switching between the two.
 */
const deltaCells = (gross: number, net: number, base: { gross: number; net: number } | null): string =>
  `<td class="compare-delta"><div class="${deltaCls(gross)}">${signedCurrency.format(gross)}</div>` +
  `<div class="${deltaCls(net)}">${signedCurrency.format(net)}</div></td>` +
  `<td class="compare-pct"><div class="${deltaCls(gross)}">${percent(gross, base?.gross ?? 0)}</div>` +
  `<div class="${deltaCls(net)}">${percent(net, base?.net ?? 0)}</div></td>`;

const assetRow = (row: ComparisonRow): string => {
  let badge = '';
  if (row.status === 'new') badge = I18n.t('history.compareNew');
  if (row.status === 'closed') badge = I18n.t('history.compareClosed');
  const details = [row.institution, badge].filter(Boolean).join(' · ');
  return `<tr><td>${esc(row.label)}<div class="compare-sub">${esc(details)}</div></td>` +
    valueCell(row.before, row.before?.recordedOn) +
    valueCell(row.after, row.after?.recordedOn) +
    deltaCells(row.grossDelta, row.netDelta, row.before) + '</tr>';
};

/** A category's foldable header line followed by its placements. */
const groupBody = (group: ComparisonGroup, collapsed: boolean): string =>
  `<tbody class="compare-group${collapsed ? ' collapsed' : ''}">` +
  `<tr class="compare-group-row"><td><button type="button" class="compare-group-toggle" ` +
  `data-category="${group.category}" aria-expanded="${!collapsed}">` +
  `${esc(I18n.t(`categories.${group.category}`))}</button></td>` +
  valueCell(group.from) + valueCell(group.to) + deltaCells(group.grossDelta, group.netDelta, group.from) + '</tr>' +
  group.rows.map(assetRow).join('') + '</tbody>';

/**
 * Two-date comparison block of the history panel: totals and per-placement
 * differences, gross/net, with the date of the recorded state used on each
 * side — a jump often comes from a state entered long after the fact.
 */
export class HistoryCompareView {
  _open = UiState.load().historyCompareOpen;
  /** Selected dates, kept across re-renders (not persisted). */
  _from = `${todayString().slice(0, 4)}-01-01`;
  _to = todayString();
  _grouped = UiState.load().historyCompareGrouped;
  /** Unfolded categories, kept across re-renders (not persisted); all start folded. */
  _expanded = new Set<Category>();
  /** Narrow screens only: percentages shown in place of the differences. */
  _showPercent = false;

  /** `constantEuros`: whether `compare` returns inflation-adjusted amounts. */
  _constantEuros = false;

  render(container: HTMLElement, compare: Compare, constantEuros = false): void {
    this._constantEuros = constantEuros;
    container.innerHTML = `
      <details class="variations"${this._open ? ' open' : ''}>
        <summary class="variations-summary">${esc(I18n.t('history.compareTitle'))}
          (<span class="val-gross">${esc(I18n.t('history.varGross'))}</span> /
          <span class="val-net">${esc(I18n.t('history.varNet'))}</span>)${constantEuros
            ? `<span class="variations-const-note"> — ${esc(I18n.t('history.varConstEuros'))}</span>`
            : ''}</summary>
        <div class="compare-dates">
          <span class="compare-date">
            <label for="compare-from">${esc(I18n.t('history.compareFrom'))}</label>
            <input type="date" id="compare-from" class="form-control" value="${this._from}">
          </span>
          <span class="compare-date">
            <label for="compare-to">${esc(I18n.t('history.compareTo'))}</label>
            <input type="date" id="compare-to" class="form-control" value="${this._to}">
          </span>
          ${ToggleSwitch.create({
            name: 'compare-grouped',
            label: I18n.t('history.compareGroup'),
            checked: this._grouped,
            containerClass: 'compare-grouped'
          })}
        </div>
        <div id="compare-result"></div>
      </details>`;

    const details = container.querySelector<HTMLDetailsElement>('details')!;
    const result = container.querySelector<HTMLElement>('#compare-result')!;
    // Computed only while unfolded: a folded block costs nothing.
    const refresh = () => {
      result.innerHTML = this._open ? this._resultHtml(compare(this._from, this._to)) : '';
    };
    details.addEventListener('toggle', () => {
      this._open = details.open;
      UiState.save({ historyCompareOpen: details.open });
      refresh();
    });
    const bind = (id: string, assign: (value: string) => void) => {
      const input = container.querySelector<HTMLInputElement>(id)!;
      bindDatedInput(input, EARLIEST_FISCAL_DATE, todayString, (value) => {
        // An emptied field keeps the previous comparison.
        if (!value) return;
        assign(value);
        refresh();
      });
    };
    bind('#compare-from', value => { this._from = value; });
    bind('#compare-to', value => { this._to = value; });
    const grouped = container.querySelector<HTMLInputElement>('#compare-grouped')!;
    grouped.addEventListener('change', () => {
      this._grouped = grouped.checked;
      UiState.save({ historyCompareGrouped: grouped.checked });
      refresh();
    });
    // Delegated: the table is replaced on every refresh. Folding only flips
    // classes, so nothing is recomputed and the button keeps the focus.
    result.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      if (target.closest('.compare-delta, .compare-pct')) {
        this._showPercent = !this._showPercent;
        target.closest('table')!.classList.toggle('show-percent', this._showPercent);
        return;
      }
      const button = target.closest<HTMLButtonElement>('.compare-group-toggle');
      if (!button) return;
      const category = button.dataset.category as Category;
      const collapsed = this._expanded.has(category);
      if (collapsed) this._expanded.delete(category);
      else this._expanded.add(category);
      button.closest('tbody')!.classList.toggle('collapsed', collapsed);
      button.setAttribute('aria-expanded', String(!collapsed));
    });
    refresh();
  }

  _resultHtml({ from, to, rows, groups, unchangedCount }: Comparison): string {
    const total = `<tr class="compare-total"><td>${esc(I18n.t('history.compareTotal'))}</td>` +
      valueCell(from) + valueCell(to) + deltaCells(to.gross - from.gross, to.net - from.net, from) + '</tr>';
    const notes = [
      rows.length ? '' : I18n.t('history.compareNone'),
      unchangedCount ? I18n.t('history.compareUnchanged', { count: unchangedCount }) : '',
      I18n.t(this._constantEuros ? 'history.compareNoteConstant' : 'history.compareNote')
    ].filter(Boolean).map(n => `<p class="variations-foot">${esc(n)}</p>`).join('');
    return `<div class="variations-scroll"><table class="variations-table compare-table${this._showPercent ? ' show-percent' : ''}">
      <thead><tr><th>${esc(I18n.t('history.compareAsset'))}</th>
        <th>${formatDate(from.date)}</th><th>${formatDate(to.date)}</th>
        <th class="compare-delta">${esc(I18n.t('history.varDelta'))}</th>
        <th class="compare-pct">%</th></tr></thead>
      <tbody>${total}${this._grouped ? '' : rows.map(assetRow).join('')}</tbody>
      ${this._grouped ? groups.map(g => groupBody(g, !this._expanded.has(g.category))).join('') : ''}
    </table></div><p class="variations-foot compare-hint">${esc(I18n.t('history.comparePercentHint'))}</p>${notes}`;
  }
}
