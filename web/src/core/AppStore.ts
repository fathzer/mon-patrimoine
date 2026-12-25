import { EventBus } from './EventBus.js';
import { compareDates, todayString } from './DatedHistory.js';
import { Household } from '../fiscality/Household.js';
import type { HouseholdData } from '../fiscality/Household.js';
import { PlacementFactory } from '../placements/PlacementFactory.js';
import type { BasePlacement, PlacementData, Evaluation } from '../placements/BasePlacement.js';
import type { FiscalProfile } from '../fiscality/TaxCalculator.js';
import type { Category } from './Categories.js';
import type { StorageManager, SyncStatus } from 'ts-cloud-storage-manager';
import { ReadOnlyProvider } from 'ts-cloud-storage-manager';

/** Public Gist URL serving the demo dataset. */
export const DEMO_DATA_URL =
  'https://gist.githubusercontent.com/fathzer/3f2d318a89d09dac58e57b2989eaaddd/raw/demo.json';

export interface EvaluationEntry {
  instance: BasePlacement;
  evaluation: Evaluation & { netValue: number };
}

/** A placement's value at one side of a comparison. */
export interface ComparisonSide {
  gross: number;
  net: number;
  /** Date of the recorded state in force at the compared date. */
  recordedOn: string;
}

export interface ComparisonRow {
  id: string;
  label: string;
  institution: string;
  category: Category;
  /** Null when the placement had no state at that date (not tracked yet, or closed). */
  before: ComparisonSide | null;
  after: ComparisonSide | null;
  status: 'new' | 'closed' | 'changed';
  grossDelta: number;
  netDelta: number;
}

/** One asset category of a comparison. */
export interface ComparisonGroup {
  category: Category;
  /** Category totals, unchanged placements included. */
  from: { gross: number; net: number };
  to: { gross: number; net: number };
  grossDelta: number;
  netDelta: number;
  /** Differing placements of the category, largest gross increase first. */
  rows: ComparisonRow[];
}

export interface Comparison {
  from: { date: string; gross: number; net: number };
  to: { date: string; gross: number; net: number };
  /** Placements whose value differs, largest gross difference first. */
  rows: ComparisonRow[];
  /** Categories holding a difference, largest gross increase first. */
  groups: ComparisonGroup[];
  unchangedCount: number;
}

export interface BreakdownEntry {
  gross: number;
  percentage: number;
}

export interface GlobalSummary {
  isAuthenticated: boolean;
  /** View date (YYYY-MM-DD) when this summary is a historical reconstruction. */
  asOfDate?: string;
  totalGross?: number;
  finalNetValue?: number;
  categories?: string[];
  breakdown?: Record<string, BreakdownEntry>;
  evaluations?: EvaluationEntry[];
  /**
   * Presentation-only multiplier applied to displayed amounts (asset list,
   * totals, breakdown) to express them in current euros. Defaults to 1
   * (nominal euros of the time). Never affects stored values or calculations.
   */
  priceLevelFactor?: number;
  /** Latest published month of the selected inflation series, when known. */
  priceLevelBaseMonth?: string;
}

export interface TaxProfileHistoryEntry {
  /** Income year this profile applies to (and later years until the next entry). */
  year: number;
  profile: FiscalProfile;
}

/**
 * The tax profile as a dated entity — the same (state, asOf, history) triplet
 * as a placement, but keyed by income year: a tax profile describes a whole
 * income year (one declaration per year), so no finer granularity applies.
 * The state stays nested under `profile` so `FiscalProfile` remains a plain
 * value shared with the tax calculator, forms and tests.
 */
export interface TaxProfileEntity {
  profile: FiscalProfile;
  /** Income year `profile` was recorded for. */
  year?: number;
  /** Past profiles, sorted by `year`; omitted while empty. */
  history?: TaxProfileHistoryEntry[];
}

/** Format-1.1 profile entity — entry dates fold into income years on load. */
interface LegacyTaxProfileEntity {
  profile: FiscalProfile;
  asOf?: string;
  history?: { date: string; profile: FiscalProfile }[];
}

/** A user comment pinned to a date, shown as a marker on the history chart. */
export interface ChartAnnotation {
  date: string;
  text: string;
}

export interface ExportPayload {
  version: string;
  /** 1.2 payloads nest a year-keyed TaxProfileEntity; a 1.1 dated entity or a bare FiscalProfile (1.0) is accepted on load. Absent while the profile was never provided — onboarding pending. */
  taxProfile?: FiscalProfile | TaxProfileEntity | LegacyTaxProfileEntity;
  placements: PlacementData[];
  /** User annotations on the history chart — omitted while empty. */
  annotations?: ChartAnnotation[];
}

export type AppStoreEvents = {
  'state:changed': GlobalSummary;
  'state:loading': boolean;
  'save:error': Error;
  'load:error': Error;
};

export interface TaxProfileInput {
  household?: Household | HouseholdData;
  taxableIncome?: number;
  usePfu?: boolean;
}

/** The income year of an ISO date (YYYY-MM-DD). */
function yearOf(date: string): number {
  return Number.parseInt(date.slice(0, 4), 10);
}

/** recordAt() for year-keyed entries — a year appears at most once. */
function recordYearEntry(
  entries: readonly TaxProfileHistoryEntry[],
  entry: TaxProfileHistoryEntry
): TaxProfileHistoryEntry[] {
  const rest = entries.filter(e => e.year !== entry.year);
  rest.push(entry);
  return rest.sort((a, b) => a.year - b.year);
}

export interface AppState {
  isAuthenticated: boolean;
  isLoading: boolean;
  taxProfile: FiscalProfile;
  /** Income year the current tax profile was recorded for. */
  taxProfileYear: number;
  /** Past tax profiles, sorted by year (the profile for year Y is the last entry with `year <= Y`). */
  taxProfileHistory: TaxProfileHistoryEntry[];
  placements: BasePlacement[];
  /** User annotations on the history chart, sorted by date (one per date). */
  annotations: ChartAnnotation[];
  /**
   * Whether the tax profile was explicitly provided — false while the file
   * carries no `taxProfile` (fresh or legacy-less data), true after the
   * first `updateTaxProfile`. Drives the mandatory onboarding form.
   */
  profileConfigured: boolean;
}

export class AppStore extends EventBus<AppStoreEvents> {
  static readonly DEFAULT_TAX_PROFILE: FiscalProfile = {
    household: new Household(),
    taxableIncome: 0,
    usePfu: true
  };

  storageManager: StorageManager;
  state: AppState;
  /** Latest sync status, kept by subscription for init decisions. */
  _syncStatus?: SyncStatus;

  constructor(storageManager: StorageManager) {
    super();
    this.storageManager = storageManager;
    if (storageManager.syncEngine) {
      storageManager.onStatus(s => { this._syncStatus = s; });
      storageManager.onData(d => this._applySyncedData(d));
    }
    this.state = {
      isAuthenticated: false,
      isLoading: true,
      taxProfile: AppStore.DEFAULT_TAX_PROFILE,
      taxProfileYear: new Date().getFullYear(),
      taxProfileHistory: [],
      placements: [],
      annotations: [],
      profileConfigured: false
    };
  }

  async init(): Promise<void> {
    this.emit('state:loading', true);
    await this.storageManager.initialize();
    const status = await this.storageManager.getStatus();

    this.state.isAuthenticated = status.isConnected;

    if (this.state.isAuthenticated) {
      const rawData = await this._loadInitialData();
      if (rawData != null && typeof rawData === 'object') {
        this._hydrateState(rawData);
      }
    }

    this.state.isLoading = false;
    this.emit('state:loading', false);
    this.emit('state:changed', this.getGlobalSummary());
  }

  /**
   * The data to hydrate from on init. Through the engine when one is
   * managed (it already pulled remote + local state inside initialize()),
   * seeding a default file only when the remote is confirmed absent — a
   * load failure must never seed over an existing remote file. Read-only
   * demo sessions take the raw load path: nothing is ever seeded.
   */
  async _loadInitialData(): Promise<Partial<ExportPayload> | null> {
    const engine = this.storageManager.currentProvider.isReadOnly() ? null : this.storageManager.syncEngine;
    if (engine) {
      const local = engine.getLocal() as Partial<ExportPayload> | null;
      if (local == null) {
        if (this._syncStatus?.lastError) {
          const error = new Error(this._syncStatus.lastError);
          console.error('Failed to load data:', error);
          this.emit('load:error', error);
        } else {
          const seeded = this._getDefaultData();
          await this.storageManager.save(seeded);
          return seeded;
        }
      }
      return local;
    }
    try {
      const remote = await this.storageManager.load();
      return remote?.data as Partial<ExportPayload> | null;
    } catch (error) {
      console.error('Failed to load data:', error);
      this.emit('load:error', error as Error);
      return null;
    }
  }

  async login(): Promise<void> {
    const ok = await this.storageManager.authenticate();
    if (ok) await this.init();
  }

  /**
   * Enters demo mode: swaps in the read-only Gist-backed provider, then
   * runs the regular init flow. Nothing is persisted; a page reload
   * restores the demo data.
   */
  async loginDemo(): Promise<void> {
    this.storageManager.useProvider(new ReadOnlyProvider(DEMO_DATA_URL));
    await this.init();
  }

  async logout(): Promise<void> {
    await this.storageManager.disconnect();
    // Leaving demo mode must not leak its provider into the next login.
    this.storageManager.restoreDefaultProvider();
    this.state.isAuthenticated = false;
    this.state.placements = [];
    this.emit('state:changed', this.getGlobalSummary());
  }

  addPlacement(placementData: PlacementData): void {
    const instance = PlacementFactory.create(placementData);
    this.state.placements.push(instance);
    this._persistAndEmit();
  }

  /**
   * Replaces a placement's current state with `placementData`.
   *
   * When `placementData.asOf` is in the past relative to the previous state,
   * the new evolving values become a history entry at that date (a
   * retroactive correction) and the current evolving values are preserved;
   * absolute fields still apply globally. Otherwise the previous current
   * state is pushed into history at its own `asOf` and the new data becomes
   * the current state.
   */
  updatePlacement(id: string, placementData: PlacementData): void {
    const index = this.state.placements.findIndex(p => p.id === id);
    if (index === -1) {
      return;
    }
    const previous = this.state.placements[index];
    const data = { ...placementData, id };
    const effectiveDate = data.asOf || todayString();
    const instance = PlacementFactory.create(data);

    if (effectiveDate < previous.asOf) {
      const evolvingKeys = Object.keys(instance.getEvolvingValues());
      const previousData = previous.toJSON() as Record<string, unknown>;
      // previousData first: serialized fields absent from the form payload
      // (nested histories — priceHistory, sharesHistory...) must survive a
      // retroactive save. Evolving keys are then restored to the previous
      // current values — the retro save only writes a history entry.
      const merged = {
        ...previousData,
        ...data,
        asOf: previous.asOf,
        closedAt: data.closedAt ?? previous.closedAt,
        history: previous.history
      } as Record<string, unknown>;
      for (const key of evolvingKeys) {
        merged[key] = previousData[key];
      }
      const corrected = PlacementFactory.create(merged as PlacementData);
      corrected.insertHistoryEntry(effectiveDate, instance.getEvolvingValues());
      this.state.placements[index] = corrected;
    } else {
      // closedAt is a global field: a payload that omits it keeps the
      // previous value, while an explicit null reopens the placement.
      if (data.closedAt === undefined) {
        instance.closedAt = previous.closedAt;
      }
      instance.recordState(previous, effectiveDate);
      this.state.placements[index] = instance;
    }
    this._persistAndEmit();
  }

  /**
   * Marks a placement as closed at `closedAt` (default: today). The placement
   * and its history are preserved; it is excluded from the current summary
   * and resolves to no state after the closure date.
   * Pass null to reopen a placement that was closed by mistake.
   */
  closePlacement(id: string, closedAt: string | null = todayString()): void {
    const placement = this.state.placements.find(p => p.id === id);
    if (placement) {
      placement.closedAt = closedAt;
      this._persistAndEmit();
    }
  }

  deletePlacement(id: string): void {
    this.state.placements = this.state.placements.filter(p => p.id !== id);
    this._persistAndEmit();
  }

  /**
   * Deletes the state recorded at `date` on a placement — the undo path
   * for a wrong entry. Deleting the current point (asOf) rolls the
   * placement back to its previous recorded state.
   */
  deleteStateAt(id: string, date: string): void {
    const placement = this.state.placements.find(p => p.id === id);
    if (!placement) {
      return;
    }
    if (date === placement.asOf) {
      placement.deleteCurrentState();
    } else {
      placement.deleteHistoryEntry(date);
    }
    this._persistAndEmit();
  }

  getExportPayload(): ExportPayload {
    return {
      version: "1.2",
      // The taxProfile key is itself the persisted "profile provided" flag:
      // omit it until the profile was explicitly recorded once.
      ...(this.state.profileConfigured
        ? {
            taxProfile: {
              profile: this.state.taxProfile,
              year: this.state.taxProfileYear,
              // Omitted while empty, like the placements' `history`: a history
              // with no recorded change adds nothing to the serialized payload.
              ...(this.state.taxProfileHistory.length > 0
                ? { history: this.state.taxProfileHistory }
                : {})
            }
          }
        : {}),
      placements: this.state.placements.map(p => p.toJSON()),
      // Omitted while empty, like the placements' `history`.
      ...(this.state.annotations.length > 0 ? { annotations: this.state.annotations } : {})
    };
  }

  /**
   * Upserts the annotation at `date` — a single annotation per date keeps the
   * chart markers unambiguous. An empty text removes the annotation.
   */
  setAnnotation(date: string, text: string): void {
    const trimmed = text.trim();
    this.state.annotations = this.state.annotations.filter(a => a.date !== date);
    if (trimmed) {
      this.state.annotations.push({ date, text: trimmed });
      this.state.annotations.sort((a, b) => compareDates(a.date, b.date));
    }
    this._persistAndEmit();
  }

  removeAnnotation(date: string): void {
    this.state.annotations = this.state.annotations.filter(a => a.date !== date);
    this._persistAndEmit();
  }

  /**
   * Replaces the app state when the engine's working copy changed (merge,
   * pull adoption, conflict resolution to remote). Demo sessions and the
   * pre-login initial emit are ignored.
   */
  _applySyncedData(data: unknown): void {
    if (!this.state.isAuthenticated || this.storageManager.currentProvider?.isReadOnly?.()) return;
    this._hydrateState(data as Partial<ExportPayload>);
    this.emit('state:changed', this.getGlobalSummary());
  }

  _persistAndEmit(): void {
    const payload = this.getExportPayload();
    if (!this.storageManager.currentProvider?.isReadOnly?.()) {
      this.storageManager.save(payload)
        .then((verdict) => {
          // 'saved'/'queued' are durable successes; 'conflict' is handled by
          // the sync banner, not surfaced as an error.
          if (verdict === 'error') throw new Error('Save failed');
        })
        .catch((error: Error) => {
          console.error('Failed to save data:', error);
          this.emit('save:error', error);
        });
    }
    const globalSummary = this.getGlobalSummary();
    console.log('Emitting state:changed with:', globalSummary);
    this.emit('state:changed', globalSummary);
  }

  _hydrateState(rawData: Partial<ExportPayload>): void {
    // 1.2 nests the year-keyed profile entity ({profile, year, history});
    // 1.1 stored it by date ({asOf, history[].date}) — dates fold into their
    // income year, the last entry of a same-year group wins; 1.0 stores the
    // bare profile. getTaxProfileForYear falls back to the earliest entry
    // for years preceding every recorded point.
    // A file without a taxProfile key was never onboarded — the mandatory
    // profile form shows until the first updateTaxProfile.
    this.state.profileConfigured = rawData.taxProfile != null;
    const entity = rawData.taxProfile != null && 'profile' in rawData.taxProfile
      ? rawData.taxProfile as TaxProfileEntity | LegacyTaxProfileEntity
      : { profile: rawData.taxProfile as FiscalProfile } as TaxProfileEntity;
    this.state.taxProfile = this._normalizeTaxProfile(entity.profile);
    const currentYear = new Date().getFullYear();
    let recordedYear: number | undefined;
    if ('year' in entity && entity.year != null) {
      recordedYear = entity.year;
    } else if ('asOf' in entity && entity.asOf) {
      recordedYear = yearOf(entity.asOf);
    }
    this.state.taxProfileYear = Math.min(recordedYear ?? currentYear, currentYear);
    const entries = Array.isArray(entity.history)
      ? entity.history
          .map(e => ({
            year: 'year' in e && e.year != null ? e.year : yearOf((e as { date: string }).date),
            sortKey: 'date' in e ? (e as { date: string }).date : `${'year' in e ? e.year : 0}-01-01`,
            profile: this._normalizeTaxProfile(e.profile)
          }))
          .sort((a, b) => compareDates(a.sortKey, b.sortKey))
      : [];
    // One profile per year: entries of the same year keep the latest record,
    // and the current point owns its own year (a 1.1 history entry folded
    // into the current year drops silently).
    const byYear = new Map<number, FiscalProfile>();
    for (const e of entries) {
      byYear.set(e.year, e.profile);
    }
    this.state.taxProfileHistory = [...byYear.entries()]
      .map(([year, profile]) => ({ year, profile }))
      .filter(e => e.year < this.state.taxProfileYear)
      .sort((a, b) => a.year - b.year);
    this.state.placements = (Array.isArray(rawData.placements) ? rawData.placements : [])
      .map(pData => PlacementFactory.create(pData));
    this.state.annotations = (Array.isArray(rawData.annotations) ? rawData.annotations : [])
      .filter(a => a && typeof a.date === 'string' && typeof a.text === 'string' && a.text.trim())
      .map(a => ({ date: a.date, text: a.text.trim() }))
      .sort((a, b) => compareDates(a.date, b.date));
  }

  _normalizeTaxProfile(taxProfile: TaxProfileInput = {}): FiscalProfile {
    const current = this.getTaxProfile();
    const household = taxProfile.household ?? current.household;
    const taxableIncome = Number.isFinite(taxProfile.taxableIncome) ? taxProfile.taxableIncome! : current.taxableIncome;
    const usePfu = typeof taxProfile.usePfu === 'boolean' ? taxProfile.usePfu : current.usePfu;

    return {
      household: Household.from(household as HouseholdData),
      taxableIncome,
      usePfu
    };
  }

  getGlobalSummary(): GlobalSummary {
    return this._buildSummary(null);
  }

  /**
   * Builds the summary at a view date. `viewDate === null` means the current
   * view (live instances, current tax profile); otherwise every placement is
   * reconstructed via `getDataAt(viewDate)` and evaluated with the tax
   * profile effective at that date. Placements without a state at the view
   * date (closed, or not yet tracked) are absent from `evaluations` — the UI
   * derives them as `state.placements` minus the evaluated ids.
   */
  getSummaryAt(viewDate: string | null): GlobalSummary {
    return this._buildSummary(viewDate);
  }

  _buildSummary(viewDate: string | null): GlobalSummary {
    if (!this.state.isAuthenticated) {
      return { isAuthenticated: false };
    }

    const effectiveDate = viewDate ?? todayString();
    const now = viewDate == null ? new Date() : new Date(`${viewDate}T12:00:00`);
    const profile = viewDate == null ? this.state.taxProfile : this.getTaxProfileAt(viewDate);
    let totalGross = 0;
    let totalNet = 0;
    const breakdown: Record<string, BreakdownEntry> = {};
    const categoriesSet = new Set<string>();
    const evaluations: EvaluationEntry[] = [];

    for (const placement of this.state.placements) {
      const instance = this._resolveInstanceAt(placement, viewDate, effectiveDate);
      if (instance == null) continue;
      const evaluation = instance.getEvaluation(profile, now);
      const netValue = (evaluation.netValueBeforeIR ?? 0) - (evaluation.imposition ?? 0);
      totalGross += evaluation.grossValue;
      totalNet += netValue;

      const cat = instance.getCategory();
      categoriesSet.add(cat);
      if (!breakdown[cat]) breakdown[cat] = { gross: 0, percentage: 0 };
      breakdown[cat].gross += evaluation.grossValue;

      evaluations.push({ instance, evaluation: { ...evaluation, netValue } });
    }

    Object.keys(breakdown).forEach(cat => {
      breakdown[cat].percentage = totalGross > 0
        ? Math.round((breakdown[cat].gross / totalGross) * 10000) / 100
        : 0;
    });

    return {
      isAuthenticated: true,
      ...(viewDate != null ? { asOfDate: viewDate } : {}),
      totalGross,
      finalNetValue: totalNet,
      categories: Array.from(categoriesSet),
      breakdown,
      evaluations
    };
  }

  /**
   * The instance contributing to a summary: the live placement in the current
   * view (same exclusion rule as history mode — closed from `effectiveDate`
   * onward, the closure day included), or a reconstruction of the state at
   * `viewDate` in history mode. Null when the placement has no state at
   * that date.
   */
  _resolveInstanceAt(placement: BasePlacement, viewDate: string | null, effectiveDate: string): BasePlacement | null {
    if (viewDate == null) {
      return placement.closedAt == null || placement.closedAt > effectiveDate ? placement : null;
    }
    const data = placement.getDataAt(effectiveDate);
    return data == null ? null : PlacementFactory.create(data);
  }

  getTaxProfile(): FiscalProfile {
    return this.state.taxProfile;
  }

  /**
   * Resolves the profile effective for `year` together with the year it was
   * actually recorded for: the last entry with `entry.year <= year` —
   * history entries plus the current profile as an implicit last point at
   * `taxProfileYear`. The earliest entry applies when `year` precedes all
   * recorded points.
   */
  resolveTaxProfileForYear(year: number): { profile: FiscalProfile; recordedYear: number } {
    const entries = [
      ...this.state.taxProfileHistory,
      { year: this.state.taxProfileYear, profile: this.state.taxProfile }
    ];
    let resolved = entries[0];
    for (const entry of entries) {
      if (entry.year <= year) {
        resolved = entry;
      } else {
        break;
      }
    }
    return { profile: resolved.profile, recordedYear: resolved.year };
  }

  /** The tax profile effective for an income year. */
  getTaxProfileForYear(year: number): FiscalProfile {
    return this.resolveTaxProfileForYear(year).profile;
  }

  /** The tax profile effective at `date` — the profile of its income year. */
  getTaxProfileAt(date: string): FiscalProfile {
    return this.getTaxProfileForYear(yearOf(date));
  }

  /**
   * Gross/net totals at each given date for `placements`. A placement
   * contributes only when it has a state at that date. Used by the
   * history chart; a placement whose module fails to load is skipped.
   * @param dates query dates (YYYY-MM-DD), ascending — each placement
   *   resolves its states in a single merge-join pass over them.
   * @param placements placements to total; defaults to all.
   * @returns one `{ date, gross, net }` point per input date, aligned by index.
   */
  getValueSeries(dates: string[], placements: BasePlacement[] = this.state.placements): { date: string; gross: number; net: number }[] {
    const perPlacement = placements.map(p => p.getDataSeriesAt(dates));
    return dates.map((date, j) => {
      const profile = this.getTaxProfileAt(date);
      const now = new Date(`${date}T12:00:00`);
      let gross = 0;
      let net = 0;
      for (const series of perPlacement) {
        const value = this._evaluateState(series[j], profile, now);
        if (value == null) continue;
        gross += value.gross;
        net += value.net;
      }
      return { date, gross, net };
    });
  }

  /** Gross/net value of a reconstructed state, or null when there is none. */
  _evaluateState(data: PlacementData | null, profile: FiscalProfile, now: Date): { gross: number; net: number } | null {
    if (data == null) return null;
    try {
      const evaluation = PlacementFactory.create(data).getEvaluation(profile, now);
      return {
        gross: evaluation.grossValue || 0,
        net: (evaluation.netValueBeforeIR ?? 0) - (evaluation.imposition ?? 0)
      };
    } catch {
      // A placement whose module failed to load is skipped, not fatal.
      return null;
    }
  }

  /**
   * Per-placement differences between two dates (given in any order), valued
   * like the history chart so the totals match it. Differences are raw: no
   * attempt is made to tell transfers or deposits from performance.
   * @param first one date (YYYY-MM-DD).
   * @param second the other date (YYYY-MM-DD).
   * @param placements placements to compare; defaults to all.
   * @param factorFor display factor applied to the amounts of a date, to
   *   compare in constant euros; a value unchanged in nominal terms then
   *   differs. Defaults to nominal amounts.
   */
  compareValues(
    first: string,
    second: string,
    placements: BasePlacement[] = this.state.placements,
    factorFor: (date: string) => number = () => 1
  ): Comparison {
    const dates = [first, second].sort(compareDates);
    const context = dates.map(date => ({ profile: this.getTaxProfileAt(date), now: new Date(`${date}T12:00:00`) }));
    const totals = dates.map(date => ({ date, gross: 0, net: 0 }));
    const rows: ComparisonRow[] = [];
    let unchangedCount = 0;
    const groups = new Map<Category, ComparisonGroup>();

    for (const placement of placements) {
      const series = placement.getDataSeriesAt(dates);
      const [before, after] = dates.map((date, j): ComparisonSide | null => {
        const nominal = this._evaluateState(series[j], context[j].profile, context[j].now);
        if (nominal == null) return null;
        const factor = factorFor(date);
        const value = { gross: nominal.gross * factor, net: nominal.net * factor };
        totals[j].gross += value.gross;
        totals[j].net += value.net;
        const recordedOn = placement.getHistoryDates().filter(d => d <= date).pop() ?? date;
        return { ...value, recordedOn };
      });
      if (before == null && after == null) continue;

      const category = placement.getCategory();
      let group = groups.get(category);
      if (group == null) {
        group = { category, from: { gross: 0, net: 0 }, to: { gross: 0, net: 0 }, grossDelta: 0, netDelta: 0, rows: [] };
        groups.set(category, group);
      }
      group.from.gross += before?.gross ?? 0;
      group.from.net += before?.net ?? 0;
      group.to.gross += after?.gross ?? 0;
      group.to.net += after?.net ?? 0;

      const grossDelta = (after?.gross ?? 0) - (before?.gross ?? 0);
      const netDelta = (after?.net ?? 0) - (before?.net ?? 0);
      let status: ComparisonRow['status'] = 'changed';
      if (before == null) status = 'new';
      else if (after == null) status = 'closed';
      // Half a cent: below that, a difference is floating-point noise.
      if (status === 'changed' && Math.abs(grossDelta) < 0.005 && Math.abs(netDelta) < 0.005) {
        unchangedCount++;
        continue;
      }
      const row: ComparisonRow = {
        id: placement.id, label: placement.label, institution: placement.institution, category,
        before, after, status, grossDelta, netDelta
      };
      rows.push(row);
      group.rows.push(row);
    }

    rows.sort((a, b) => Math.abs(b.grossDelta) - Math.abs(a.grossDelta) || Math.abs(b.netDelta) - Math.abs(a.netDelta));
    // Signed order (unlike `rows`): the biggest increase comes first, the
    // biggest decrease last.
    const byIncrease = (a: { grossDelta: number; netDelta: number }, b: { grossDelta: number; netDelta: number }): number =>
      b.grossDelta - a.grossDelta || b.netDelta - a.netDelta;
    const changedGroups = [...groups.values()].filter(g => g.rows.length > 0);
    for (const group of changedGroups) {
      group.grossDelta = group.to.gross - group.from.gross;
      group.netDelta = group.to.net - group.from.net;
      group.rows.sort(byIncrease);
    }
    changedGroups.sort(byIncrease);

    return { from: totals[0], to: totals[1], rows, groups: changedGroups, unchangedCount };
  }

  /** All years holding a recorded profile point, ascending. */
  getTaxProfileYears(): number[] {
    return [...this.state.taxProfileHistory.map(e => e.year), this.state.taxProfileYear]
      .sort((a, b) => a - b);
  }

  hasTaxProfileHistoryEntry(year: number): boolean {
    return this.state.taxProfileHistory.some(e => e.year === year);
  }

  /**
   * Removes the profile point recorded for `year` — the year then resolves
   * from the previous recorded point. The current profile is not part of
   * `taxProfileHistory` and can never be deleted this way.
   */
  deleteTaxProfileHistoryEntry(year: number): void {
    this.state.taxProfileHistory = this.state.taxProfileHistory.filter(e => e.year !== year);
    this._persistAndEmit();
  }

  /**
   * Records the profile for `year` (default: the current income year; a
   * later year is clamped — a profile describes a whole income year, so no
   * point can be in the future). `year === taxProfileYear` updates the
   * current profile in place; a more recent `year` pushes the previous
   * profile into `taxProfileHistory`; a past `year` records a history
   * entry instead, leaving the current profile untouched.
   */
  updateTaxProfile(newTaxProfile: TaxProfileInput, year?: number): void {
    const currentYear = new Date().getFullYear();
    const targetYear = Math.min(year ?? currentYear, currentYear);
    const normalized = this._normalizeTaxProfile(newTaxProfile);

    if (targetYear < this.state.taxProfileYear) {
      this.state.taxProfileHistory = recordYearEntry(
        this.state.taxProfileHistory,
        { year: targetYear, profile: normalized }
      );
    } else {
      if (targetYear > this.state.taxProfileYear
        && JSON.stringify(this.state.taxProfile) !== JSON.stringify(normalized)) {
        this.state.taxProfileHistory = recordYearEntry(
          this.state.taxProfileHistory,
          { year: this.state.taxProfileYear, profile: this.state.taxProfile }
        );
      }
      this.state.taxProfile = normalized;
      this.state.taxProfileYear = targetYear;
    }
    this.state.profileConfigured = true;

    this._persistAndEmit();
  }

  importData(rawData: Partial<ExportPayload>): void {
    this._hydrateState(rawData);
    this._persistAndEmit();
  }

  _getDefaultData(): ExportPayload {
    // No taxProfile key: its absence marks the profile as never provided —
    // the mandatory onboarding form shows until it is recorded once.
    return {
      version: "1.2",
      placements: []
    };
  }
}
