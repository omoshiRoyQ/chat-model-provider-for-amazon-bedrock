import type * as vscode from 'vscode';
import { converseCacheModelIds, MODEL_CARD_INDEX_URL, modelCardNames, modelCardUrl, parseModelCard, PROMPT_CACHING_URL, type ModelCard } from './modelCards';
import { fetchHttpsText } from './proxy';
import { MODEL_CARD_MIGRATION_MARKER_KEY, type CachedModelCards, type SharedModelCardBacking } from './sharedStorage';

/** Key of the cache saved in `globalState` by older versions; read only for the one-time migration. */
const LEGACY_KEY = 'modelCardCache';
const MIN_READABLE_VERSION = 2;
const VERSION = 3;
/** Cached pages are fetched again after this age so later corrections in AWS documentation are picked up. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const CONCURRENCY = 6;
const TIMEOUT_MS = 15_000;
const MAX_DOWNLOAD_BYTES = 8 * 1024 * 1024;

/**
 * Caches token limits and prices from public AWS model-card pages in Default Profile's shared storage,
 * so every VS Code Profile reuses one download.
 * Sends only HTTPS GET requests to fixed AWS documentation URLs, with no account information.
 * `memento` is read only to migrate a cache saved by older versions; nothing new is written to it except the migration marker.
 */
export class ModelCardStore {
    private inFlight: {
        promise: Promise<{ fetched: number; failed: string[] }>;
        force: boolean;
        proxyUrl: string | undefined;
    } | undefined;

    constructor(
        private readonly memento: vscode.Memento,
        private readonly sharedBacking?: SharedModelCardBacking,
    ) { }

    private empty(): CachedModelCards {
        return { version: VERSION, checkedAt: 0, searched: [], cards: {}, promptCacheIds: [] };
    }

    /** Version 2 caches remain readable until refreshed so limits and prices stay available; pre-pricing or malformed caches are ignored. */
    private readable(cache: CachedModelCards | undefined): CachedModelCards | undefined {
        if (
            cache?.version === undefined || cache.version < MIN_READABLE_VERSION || cache.version > VERSION
            || typeof cache.checkedAt !== 'number' || !Number.isFinite(cache.checkedAt)
            || !Array.isArray(cache.searched) || !cache.searched.every((id) => typeof id === 'string')
            || typeof cache.cards !== 'object' || cache.cards === null || Array.isArray(cache.cards)
        ) {
            return undefined;
        }
        return cache;
    }

    private cached(): CachedModelCards {
        if (!this.sharedBacking) {
            return this.empty();
        }
        const shared = this.sharedBacking.readCache();
        if (shared) {
            return this.readable(shared) ?? this.empty();
        }
        // Until the one-time migration has run, a cache saved by an older version is still used.
        if (this.memento.get<boolean>(MODEL_CARD_MIGRATION_MARKER_KEY)) {
            return this.empty();
        }
        return this.readable(this.memento.get<CachedModelCards>(LEGACY_KEY)) ?? this.empty();
    }

    /** Copies an older per-Profile cache into shared storage once, without replacing a cache another Profile already saved. */
    async migrateLegacy(): Promise<void> {
        if (!this.sharedBacking || this.memento.get<boolean>(MODEL_CARD_MIGRATION_MARKER_KEY)) {
            return;
        }
        const legacy = this.readable(this.memento.get<CachedModelCards>(LEGACY_KEY));
        if (legacy) {
            await this.sharedBacking.writeCache((current) => current ?? legacy);
        }
        await this.memento.update(MODEL_CARD_MIGRATION_MARKER_KEY, true);
    }

    /** Cached cards keyed by foundation model ID. */
    limits(): Map<string, ModelCard> {
        const byId = new Map<string, ModelCard>();
        for (const card of Object.values(this.cached().cards)) {
            if (!Array.isArray(card?.runtimeIds)) {
                continue;
            }
            const thinking = card.thinking === 'adaptive' || card.thinking === 'adaptiveAlways' ? card.thinking : undefined;
            const defaultEffort = card.defaultEffort === 'low' || card.defaultEffort === 'medium' || card.defaultEffort === 'high' || card.defaultEffort === 'xhigh' || card.defaultEffort === 'max'
                ? card.defaultEffort
                : undefined;
            const sanitized = (card.thinking !== undefined && thinking === undefined) || (card.defaultEffort !== undefined && defaultEffort === undefined)
                ? { ...card, thinking, defaultEffort }
                : card;
            for (const id of card.runtimeIds) {
                if (typeof id === 'string' && !byId.has(id)) {
                    byId.set(id, sanitized);
                }
            }
        }
        return byId;
    }

    /** Model IDs listed in the cached AWS prompt-caching page as supporting Converse system, messages, and tools cache points. */
    promptCacheIds(): ReadonlySet<string> {
        const ids = this.cached().promptCacheIds;
        return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []);
    }

    /** Fetch again when the cache version is older, expired, or new uncataloged models appear. */
    needsRefresh(unknownIds: readonly string[], now = Date.now()): boolean {
        const cached = this.cached();
        return cached.version !== VERSION || now - cached.checkedAt >= MAX_AGE_MS || unknownIds.some((id) => !cached.searched.includes(id));
    }

    /**
     * Downloads the page index and every model card not cached yet; `force` downloads every card again (Update Prices).
     * Throws if the index cannot be read or shared storage is unavailable (checked before any request).
     * Pages that fail are skipped and the searched list is cleared, so the next model-list load tries again.
     */
    refresh(unknownIds: readonly string[], now = Date.now(), force = false, proxyUrl?: string): Promise<{ fetched: number; failed: string[] }> {
        const active = this.inFlight;
        if (active && active.proxyUrl === proxyUrl && (!force || active.force)) {
            return active.promise;
        }
        const run = (): Promise<{ fetched: number; failed: string[] }> => this.download(unknownIds, now, force, proxyUrl);
        const promise = (active ? active.promise.then(run, run) : run()).finally(() => {
            if (this.inFlight?.promise === promise) {
                this.inFlight = undefined;
            }
        });
        this.inFlight = { promise, force, proxyUrl };
        return promise;
    }

    private async download(unknownIds: readonly string[], now: number, force: boolean, proxyUrl?: string): Promise<{ fetched: number; failed: string[] }> {
        const backing = this.sharedBacking;
        if (!backing) {
            throw new Error('Shared model card storage is unavailable; model cards were not downloaded.');
        }
        const previous = this.cached();
        const reusable = !force && previous.version === VERSION && now - previous.checkedAt < MAX_AGE_MS ? previous.cards : {};
        const downloadOptions = { timeoutMs: TIMEOUT_MS, maxBytes: MAX_DOWNLOAD_BYTES, proxyUrl };
        const [indexText, promptCachingResult] = await Promise.all([
            fetchHttpsText(MODEL_CARD_INDEX_URL, downloadOptions),
            fetchHttpsText(PROMPT_CACHING_URL, downloadOptions).then(
                (markdown) => converseCacheModelIds(markdown),
                () => undefined,
            ),
        ]);
        const names = modelCardNames(indexText);
        if (names.length === 0) {
            throw new Error(`No model cards were found in ${MODEL_CARD_INDEX_URL}`);
        }
        const cards: Record<string, ModelCard> = {};
        for (const name of names) {
            if (reusable[name]) {
                cards[name] = reusable[name];
            }
        }
        const pending = names.filter((name) => !cards[name]);
        const failed: string[] = [];
        if (promptCachingResult === undefined) {
            failed.push('prompt-caching');
        }
        let next = 0;
        await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
            while (next < pending.length) {
                const name = pending[next++];
                try {
                    cards[name] = parseModelCard(name, await fetchHttpsText(modelCardUrl(name), downloadOptions));
                } catch {
                    failed.push(name);
                    // Keep the last good copy so one failed page does not drop a model's price; cards removed from the index are not kept.
                    if (previous.cards[name]) {
                        cards[name] = previous.cards[name];
                    }
                }
            }
        }));
        const cardFailures = failed.filter((name) => name !== 'prompt-caching').length;
        await backing.writeCache(() => ({
            version: VERSION,
            checkedAt: now,
            searched: failed.length > 0 ? [] : [...new Set([...previous.searched, ...unknownIds])],
            cards,
            promptCacheIds: promptCachingResult ?? previous.promptCacheIds ?? [],
        }));
        return { fetched: pending.length - cardFailures, failed };
    }
}
