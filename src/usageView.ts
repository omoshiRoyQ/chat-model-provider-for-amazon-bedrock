import { estimateModelCost, lookupPrice, type CustomPrices, type PriceSource, type PriceTable, type RoutePrices } from './pricing';
import { resolveUsageEntry, totalInputTokens, type UsagePeriod } from './usage';

export interface UsageRow {
    readonly invokeId: string;
    readonly name: string;
    readonly route: string;
    /** AWS region where these tokens were used; undefined for legacy totals recorded before per-region tracking. */
    readonly region?: string;
    readonly requests: number;
    /** Uncached input; with cache reads and writes it adds up to the total input. */
    readonly inputTokens: number;
    readonly cacheReadTokens: number;
    readonly cacheWriteTokens: number;
    readonly outputTokens: number;
    /** Undefined when no price is available. */
    readonly cost?: number;
    readonly priceSource?: PriceSource;
    /** A price exists, but part of it (cache or long-context tier) is unknown, so no cost is estimated. */
    readonly missingPrice?: 'cachePrice' | 'longContextPrice';
}

export interface UsageTableInfo {
    readonly region: string;
    readonly publicationDate: string;
    readonly source: string;
}

export interface UsageView {
    readonly profile: string;
    readonly region: string;
    readonly periodStart: string;
    readonly nextReset: string;
    readonly manualResetAt?: string;
    readonly rows: readonly UsageRow[];
    /** Total input including cache reads and writes. */
    readonly totalInput: number;
    readonly totalUncachedInput: number;
    readonly totalCacheRead: number;
    readonly totalCacheWrite: number;
    readonly totalOutput: number;
    /** Sum for models with prices. */
    readonly totalCost: number;
    /** False when any model has no price. */
    readonly pricedAll: boolean;
    /** Price table for the currently active region, if downloaded. */
    readonly table?: { readonly publicationDate: string; readonly source: string };
    /** Downloaded price tables covering the active region and any regions recorded in this period, sorted by region. */
    readonly tables?: readonly UsageTableInfo[];
    /** Active region and/or recorded usage regions that do not have a downloaded price table yet, sorted by region. */
    readonly missingTableRegions?: readonly string[];
}

/** Single price table (active region) or per-region lookup function. */
export type PriceTableLookup = PriceTable | ((region: string) => PriceTable | undefined);

/**
 * Builds view data from period totals and regional price tables (pure function). Sorts by total input tokens.
 * Rows with a recorded `region` use that region's price table; legacy rows without `region` fall back to the active `region`.
 */
export function buildUsageView(
    profile: string,
    region: string,
    period: UsagePeriod,
    nextReset: Date,
    table: PriceTableLookup | undefined,
    custom: CustomPrices,
    cards: ReadonlyMap<string, { readonly pricing?: RoutePrices }>,
): UsageView {
    const activeRegion = region.trim();
    const resolveTable = (targetRegion: string | undefined): PriceTable | undefined => {
        if (!table) {
            return undefined;
        }
        if (typeof table === 'function') {
            return targetRegion ? table(targetRegion) : undefined;
        }
        if (!targetRegion || !table.region || table.region === targetRegion) {
            return table;
        }
        return undefined;
    };

    const relevantRegions = new Set<string>();
    if (activeRegion) {
        relevantRegions.add(activeRegion);
    }

    const rows: UsageRow[] = Object.entries(period.models).map(([key, m]) => {
        const { invokeId, region: rowRegion } = resolveUsageEntry(key, m);
        if (rowRegion) {
            relevantRegions.add(rowRegion);
        }
        const effectiveRegion = rowRegion ?? (activeRegion || undefined);
        const rowTable = resolveTable(effectiveRegion);
        const found = lookupPrice(rowTable, custom, cards, m.baseId, m.name, m.route);
        const cacheReadTokens = m.cacheReadTokens ?? 0;
        const cacheWriteTokens = m.cacheWriteTokens ?? 0;
        const estimate = found ? estimateModelCost(m, found.price) : undefined;
        return {
            invokeId,
            name: m.name,
            route: m.route,
            ...(rowRegion ? { region: rowRegion } : {}),
            requests: m.requests,
            inputTokens: m.inputTokens,
            cacheReadTokens,
            cacheWriteTokens,
            outputTokens: m.outputTokens,
            cost: estimate && 'cost' in estimate ? estimate.cost : undefined,
            priceSource: found?.source,
            missingPrice: estimate && 'missing' in estimate ? estimate.missing : undefined,
        };
    });
    rows.sort((a, b) => totalInputTokens(b) - totalInputTokens(a));

    const tables: UsageTableInfo[] = [];
    const missingTableRegions: string[] = [];
    for (const r of [...relevantRegions].sort()) {
        const found = resolveTable(r);
        if (found) {
            tables.push({ region: r, publicationDate: found.publicationDate, source: found.source });
        } else {
            missingTableRegions.push(r);
        }
    }
    const activeTable = resolveTable(activeRegion || undefined);

    return {
        profile,
        region,
        periodStart: period.periodStart,
        nextReset: nextReset.toISOString(),
        manualResetAt: period.manualResetAt,
        rows,
        totalInput: rows.reduce((s, r) => s + totalInputTokens(r), 0),
        totalUncachedInput: rows.reduce((s, r) => s + r.inputTokens, 0),
        totalCacheRead: rows.reduce((s, r) => s + r.cacheReadTokens, 0),
        totalCacheWrite: rows.reduce((s, r) => s + r.cacheWriteTokens, 0),
        totalOutput: rows.reduce((s, r) => s + r.outputTokens, 0),
        totalCost: rows.reduce((s, r) => s + (r.cost ?? 0), 0),
        pricedAll: rows.every((r) => r.cost !== undefined),
        table: activeTable ? { publicationDate: activeTable.publicationDate, source: activeTable.source } : undefined,
        tables,
        missingTableRegions,
    };
}
