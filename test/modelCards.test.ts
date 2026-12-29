import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { ModelCardStore } from '../src/modelCardStore';
import { converseCacheModelIds, MODEL_CARD_INDEX_URL, modelCardNames, modelCardUrl, parseCardPricing, parseModelCard, parseTokenCount, PROMPT_CACHING_URL } from '../src/modelCards';
import * as proxy from '../src/proxy';
import { FileSharedModelCardBacking, MODEL_CARD_MIGRATION_MARKER_KEY, SHARED_MODEL_CARDS_FILE } from '../src/sharedStorage';

/**
 * Fixtures are excerpts of the markdown versions of AWS model cards and the user-guide index, fetched on 2026-10-01
 * from https://docs.aws.amazon.com/bedrock/latest/userguide/. Expected values are the figures printed on those pages.
 */

const YES = '![supported](https://docs.aws.amazon.com/bedrock/latest/userguide/images/icons/icon-yes.png)';
const NO = '![not-supported](https://docs.aws.amazon.com/bedrock/latest/userguide/images/icons/icon-no.png)';

// model-card-anthropic-claude-haiku-4-5: no bare runtime model ID, only geo and global profile IDs.
const HAIKU_45 = `
+ **Model lifecycle:** Active
+ **Context window:** 200K tokens
+ **Max output tokens:** 64K
+ **Reasoning:** Supported


| **Input Modalities** | **Output Modalities** | 
| --- | --- | 
| ${YES} Image | ${NO} Image | 
| ${YES} Text | ${YES} Text | 

**Endpoint support**


| **Endpoint** | **Supported** | 
| --- | --- | 
| bedrock-runtime | ${YES} | 
| bedrock-mantle | ${YES} | 

**APIs supported on \`bedrock-runtime\` endpoint**


| **Messages** | **Responses** | **Chat Completions** | **Converse** | **Invoke** | 
| --- | --- | --- | --- | --- | 
| ${YES} | ${NO} | ${NO} | ${YES} | ${YES} | 

**APIs supported on \`bedrock-mantle\` endpoint**


| **Messages** | **Responses** | **Chat Completions** | **Converse** | **Invoke** | 
| --- | --- | --- | --- | --- | 
| ${YES} | ${NO} | ${NO} | ${NO} | ${NO} | 

## Programmatic Access

| **Endpoint** | **Model ID** | **In-Region endpoint URL** | **Geo inference ID** | **Global inference ID** | 
| --- | --- | --- | --- | --- | 
| bedrock-runtime | N/A | N/A | \`us.anthropic.claude-haiku-4-5-20251001-v1:0\`<br />\`eu.anthropic.claude-haiku-4-5-20251001-v1:0\`<br />\`jp.anthropic.claude-haiku-4-5-20251001-v1:0\` | global.anthropic.claude-haiku-4-5-20251001-v1:0 | 
| bedrock-mantle | anthropic.claude-haiku-4-5 | https://bedrock-mantle.{region}.api.aws/anthropic/v1/messages | N/A | N/A | 
`;

// model-card-openai-gpt-6-astra: bedrock-mantle row first, then bedrock-runtime; comma-separated figures.
const GPT_6_ASTRA = `
+ **Context window:** 1,050,000 tokens
+ **Max output tokens:** 128,000

| **Input Modalities** | **Output Modalities** | 
| --- | --- | 
| ${YES} Text | ${YES} Text | 

| **Endpoint** | **Model ID** | **In-Region endpoint URL** | **Geo inference ID** | **Global inference ID** | 
| --- | --- | --- | --- | --- | 
| bedrock-mantle | openai.gpt-6-astra | \`https://bedrock-mantle.us-east-1.api.aws/openai/v1\`<br />\`https://bedrock-mantle.us-west-2.api.aws/openai/v1\` (Standard only) | Not supported | Not supported | 
| bedrock-runtime | openai.gpt-6-astra | Not supported | us.openai.gpt-6-astra | global.openai.gpt-6-astra | 
`;

// model-card-openai-gpt-54: bedrock-mantle only.
const GPT_54 = `
+ **Context window:** 1,050,000 tokens
+ **Max output tokens:** 128,000

| **Endpoint** | **Model ID** | **In-Region endpoint URL** | **Geo inference ID** | **Global inference ID** | 
| --- | --- | --- | --- | --- | 
| bedrock-mantle | openai.gpt-5.4 | https://bedrock-mantle.{region}.api.aws/openai/v1 | Not supported | Not supported | 
`;

// model-card-meta-llama-3-3-70b-instruct: four-column modality table that also lists APIs and endpoints.
const LLAMA_33 = `
+ **Context window:** 128K tokens
+ **Max output tokens:** 4K

| **Input Modalities** | **Output Modalities** | **[APIs supported](apis.html)** | **[Endpoints supported](endpoints.html)** | 
| --- | --- | --- | --- | 
| ${NO} Audio | ${NO} Embedding | ${NO} Responses | ${YES} bedrock-runtime | 
| ${YES} Text | ${YES} Text | ${YES} Converse |  | 

| **Endpoint** | **Model ID** | **In-Region endpoint URL** | **Geo inference ID** | **Global inference ID** | 
| --- | --- | --- | --- | --- | 
| bedrock-runtime | meta.llama3-3-70b-instruct-v1:0 | https://bedrock-runtime.{region}.amazonaws.com | us.meta.llama3-3-70b-instruct-v1:0 | Not supported | 
`;

// model-card-amazon-nova-2-sonic: speech model on bedrock-runtime without Converse.
const NOVA_2_SONIC = `
+ **Context window:** 1M tokens
+ **Max output tokens:** 64K

| **Input Modalities** | **Output Modalities** | **[APIs supported](apis.html)** | **[Endpoints supported](endpoints.html)** | 
| --- | --- | --- | --- | 
| ${NO} Audio | ${NO} Embedding | ${NO} Responses | ${YES} bedrock-runtime | 
| ${YES} Speech | ${YES} Speech | ${NO} Invoke |  | 
| ${YES} Text | ${YES} Text | ${NO} Converse |  | 
| ${NO} Video | ${NO} Video | ${YES} InvokeModelWithBidirectionalStream |  | 

| **Endpoint** | **Model ID** | **In-Region endpoint URL** | **Geo inference ID** | **Global inference ID** | 
| --- | --- | --- | --- | --- | 
| bedrock-runtime | amazon.nova-2-sonic-v1:0 | https://bedrock-runtime.{region}.amazonaws.com | Not supported | Not supported | 
`;

// Excerpt of toc-contents.json, plus a name outside the accepted character set.
const INDEX = `{ "title" : "Anthropic", "href" : "model-cards-anthropic.html", "contents" : [ { "title" : "Claude Haiku 4.5", "href" : "model-card-anthropic-claude-haiku-4-5.html" }, { "title" : "Llama 3.3 70B Instruct", "href" : "model-card-meta-llama-3-3-70b-instruct.html" }, { "title" : "x", "href" : "model-card-../evil.html" } ] }`;

describe('parseTokenCount', () => {
    it.each([
        ['1M tokens', 1_000_000],
        ['10M tokens', 10_000_000],
        ['128K', 128_000],
        ['1,050,000 tokens', 1_050_000],
        ['131,072', 131_072],
        ['N/A', undefined],
    ])('%s', (text, expected) => {
        expect(parseTokenCount(text)).toBe(expected);
    });
});

describe('parseModelCard', () => {
    it('Claude layout: IDs come from geo and global columns with the prefix removed; mantle IDs are ignored', () => {
        expect(parseModelCard('model-card-anthropic-claude-haiku-4-5', HAIKU_45)).toEqual({
            card: 'model-card-anthropic-claude-haiku-4-5',
            runtimeIds: ['anthropic.claude-haiku-4-5-20251001-v1:0'],
            contextWindow: 200_000,
            maxOutputTokens: 64_000,
            textOutput: true,
            converse: true,
        });
    });

    it('reads the bedrock-runtime row even when it is not the first row', () => {
        expect(parseModelCard('model-card-openai-gpt-6-astra', GPT_6_ASTRA)).toMatchObject({
            runtimeIds: ['openai.gpt-6-astra'],
            contextWindow: 1_050_000,
            maxOutputTokens: 128_000,
        });
    });

    it('a mantle-only card has no runtime IDs', () => {
        expect(parseModelCard('model-card-openai-gpt-54', GPT_54).runtimeIds).toEqual([]);
    });

    it('four-column modality table: text output is read from the output column', () => {
        expect(parseModelCard('model-card-meta-llama-3-3-70b-instruct', LLAMA_33)).toEqual({
            card: 'model-card-meta-llama-3-3-70b-instruct',
            runtimeIds: ['meta.llama3-3-70b-instruct-v1:0'],
            contextWindow: 128_000,
            maxOutputTokens: 4_000,
            textOutput: true,
            converse: true,
        });
    });

    it('reads a missing Converse API from the modality table', () => {
        expect(parseModelCard('model-card-amazon-nova-2-sonic', NOVA_2_SONIC)).toMatchObject({
            runtimeIds: ['amazon.nova-2-sonic-v1:0'],
            converse: false,
        });
    });

    it('reads Yes/No suffixes added to modality and API cells (observed 2026-12-22)', () => {
        const modern = `
+ **Context window:** 1M tokens
+ **Max output tokens:** 64K

| **Input Modalities** | **Output Modalities** | **[APIs supported](apis.html)** | **[Endpoints supported](endpoints.html)** | 
| --- | --- | --- | --- | 
| ${YES} Text — Yes | ${YES} Text — Yes | ${YES} Converse — Yes | ${YES} bedrock-runtime — Yes | 

| **Endpoint** | **Model ID** | **In-Region endpoint URL** | **Geo inference ID** | **Global inference ID** | 
| --- | --- | --- | --- | --- | 
| bedrock-runtime | amazon.nova-2-lite-v1:0 | https://bedrock-runtime.{region}.amazonaws.com | us.amazon.nova-2-lite-v1:0 | global.amazon.nova-2-lite-v1:0 | 
`;
        expect(parseModelCard('model-card-amazon-nova-2-lite', modern)).toEqual({
            card: 'model-card-amazon-nova-2-lite',
            runtimeIds: ['amazon.nova-2-lite-v1:0'],
            contextWindow: 1_000_000,
            maxOutputTokens: 64_000,
            textOutput: true,
            converse: true,
        });
        expect(parseModelCard('model-card-amazon-nova-2-sonic', modern.replace(`${YES} Converse — Yes`, `${NO} Converse — No`))).toMatchObject({
            textOutput: true,
            converse: false,
        });
    });

    it('reads sentence-case modality headers and "on the bedrock-runtime endpoint" headings (observed 2026-12-28)', () => {
        // Excerpt of model-card-openai-gpt-6-luna / model-card-openai-gpt-6-sol fetched on 2026-12-28.
        const gpt6 = `
+ **Context window:** 1,050,000 tokens
+ **Max output tokens:** 128,000

| **Input modalities** | **Output modalities** | 
| --- | --- | 
| ${YES} Image — Yes | ${NO} Image — No | 
| ${YES} Text — Yes | ${YES} Text — Yes | 

**APIs supported on the \`bedrock-runtime\` endpoint**

| **Messages** | **Responses** | **Chat Completions** | **Converse** | **Invoke** | 
| --- | --- | --- | --- | --- | 
| ${NO} No | ${YES} Yes | ${YES} Yes | ${YES} Yes | ${YES} Yes | 

| **Endpoint** | **Model ID** | **In-Region endpoint URL** | **Geo inference ID** | **Global inference ID** | 
| --- | --- | --- | --- | --- | 
| bedrock-runtime | openai.gpt-6-luna | Not supported | us.openai.gpt-6-luna | global.openai.gpt-6-luna | 
`;
        expect(parseModelCard('model-card-openai-gpt-6-luna', gpt6)).toEqual({
            card: 'model-card-openai-gpt-6-luna',
            runtimeIds: ['openai.gpt-6-luna'],
            contextWindow: 1_050_000,
            maxOutputTokens: 128_000,
            textOutput: true,
            converse: true,
        });
    });

    it('missing fields stay undefined', () => {
        expect(parseModelCard('model-card-x', 'no tables here')).toEqual({ card: 'model-card-x', runtimeIds: [], contextWindow: undefined, maxOutputTokens: undefined, textOutput: false });
    });

    it('conservatively parses Anthropic adaptive thinking styles from model cards without guessing other vendors', () => {
        const claudeCard = (reasoning: string, id = 'anthropic.claude-next') => `
+ **Context window:** 1M tokens
+ **Max output tokens:** 128K
+ **Reasoning:** ${reasoning}

| **Endpoint** | **Model ID** | **In-Region endpoint URL** | **Geo inference ID** | **Global inference ID** |
| --- | --- | --- | --- | --- |
| bedrock-runtime | ${id} | N/A | us.${id} | global.${id} |
`;
        // Exact AWS model-card phrasing observed on 2026-12-24:
        // Opus 4.7 mentions both `"disabled"` accepted and `budget_tokens` not supported in separate semicolon clauses.
        expect(parseModelCard('model-card-opus-4-7', claudeCard(
            'Supported (off by default; set `thinking.type: "adaptive"` to turn on adaptive thinking; `"disabled"` is also accepted; manual extended thinking with `budget_tokens` is not supported)',
        )).thinking).toBe('adaptive');
        expect(parseModelCard('model-card-haiku-5-5', claudeCard(
            'Supported (adaptive thinking is on by default and can be turned off; effort level configurable — low, medium, high, xhigh, max; default: medium)',
        ))).toMatchObject({ thinking: 'adaptive', defaultEffort: 'medium' });
        expect(parseModelCard('model-card-sonnet-5-5', claudeCard(
            'Supported (adaptive thinking is on by default; `thinking.type: "disabled"` is not supported, so use `"between_tools"` to turn off up-front thinking)',
        )).thinking).toBe('adaptiveAlways');
        expect(parseModelCard('model-card-sonnet-5-6', claudeCard(
            'Supported (adaptive thinking is always on and cannot be disabled; effort level configurable — low, medium, high, xhigh, max; default: medium)',
        ))).toMatchObject({ thinking: 'adaptiveAlways', defaultEffort: 'medium' });
        expect(parseModelCard('model-card-fable-5-2', claudeCard(
            'Supported (adaptive thinking is always on and cannot be disabled; effort level configurable — low, medium, high, xhigh, max; default: high)',
        ))).toMatchObject({ thinking: 'adaptiveAlways', defaultEffort: 'high' });
        // Plain Supported (extended thinking) and non-Anthropic cards stay undefined.
        expect(parseModelCard('model-card-haiku-4-5', claudeCard('Supported')).thinking).toBeUndefined();
        expect(parseModelCard('model-card-haiku-4-5', claudeCard('Supported')).defaultEffort).toBeUndefined();
        expect(parseModelCard('model-card-other', claudeCard(
            'Supported (adaptive thinking is always on and cannot be disabled; default: high)',
            'vendor.other-model',
        )).defaultEffort).toBeUndefined();
        expect(parseModelCard('model-card-other', claudeCard(
            'Supported (adaptive thinking is always on and cannot be disabled)',
            'vendor.other-model',
        )).thinking).toBeUndefined();
        // Repeated `disabled` without a matching keyword in the same clause must stay linear-time.
        const start = performance.now();
        expect(parseModelCard('model-card-repeat', claudeCard(`Supported (adaptive thinking; ${'disabled '.repeat(4_000)})`)).thinking).toBeUndefined();
        expect(performance.now() - start).toBeLessThan(100);
    });
});

/** Pricing sections copied from the markdown model cards fetched on 2026-10-04; expected values are the printed prices. */
const ASTRA_PRICING = `
## Pricing
<a name="model-card-openai-gpt-6-astra-pricing"></a>

All prices are in USD per 1 million tokens. The following tables list Standard and Ultrafast prices.

### Standard — Commercial Regions, short context (272K input tokens or fewer)
<a name="model-card-openai-gpt-6-astra-pricing-commercial-short"></a>


| **Inference option** | **Input** | **Input — 30m cache write** | **Input — cache read** | **Output** | 
| --- | --- | --- | --- | --- | 
| In-Region | $11.00 | $13.75 | $1.10 | $55.00 | 
| Geo CRIS | $11.00 | $13.75 | $1.10 | $55.00 | 
| Global CRIS | $10.00 | $12.50 | $1.00 | $50.00 | 

### Standard — Commercial Regions, long context (more than 272K input tokens)
<a name="model-card-openai-gpt-6-astra-pricing-commercial-long"></a>


| **Inference option** | **Input** | **Input — 30m cache write** | **Input — cache read** | **Output** | 
| --- | --- | --- | --- | --- | 
| In-Region | $22.00 | $27.50 | $2.20 | $82.50 | 
| Geo CRIS | $22.00 | $27.50 | $2.20 | $82.50 | 
| Global CRIS | $20.00 | $25.00 | $2.00 | $75.00 | 

### Ultrafast — Commercial Regions, short context (272K input tokens or fewer)
<a name="model-card-openai-gpt-6-astra-pricing-ultrafast-short"></a>


| **Inference option** | **Input** | **Input — 30m cache write** | **Input — cache read** | **Output** | 
| --- | --- | --- | --- | --- | 
| In-Region (us-east-1) | $66.00 | $82.50 | $6.60 | $330.00 | 
| Geo CRIS (US) | $66.00 | $82.50 | $6.60 | $330.00 | 
| Global CRIS | $60.00 | $75.00 | $6.00 | $300.00 | 

## Programmatic Access
`;

const SOL_61_PRICING = `
## Pricing

Long-context rates apply to the full request when input exceeds 272,000 tokens.

### Commercial Regions — short context (272K input tokens or fewer)


| **Inference option** | **Input** | **Input — cache write** | **Input — cache read** | **Output** | 
| --- | --- | --- | --- | --- | 
| Regional (Mantle in IAD) | $2.20 | $2.75 | $0.11 | $11.00 | 
| US CRIS (bedrock-runtime) | $2.20 | $2.75 | $0.11 | $11.00 | 
| Global CRIS (bedrock-runtime) | $2.00 | $2.50 | $0.10 | $10.00 | 

### Commercial Regions — long context (more than 272K input tokens)


| **Inference option** | **Input** | **Input — cache write** | **Input — cache read** | **Output** | 
| --- | --- | --- | --- | --- | 
| Regional (Mantle in IAD) | $4.40 | $5.50 | $0.22 | $16.50 | 
| US CRIS (bedrock-runtime) | $4.40 | $5.50 | $0.22 | $16.50 | 
| Global CRIS (bedrock-runtime) | $4.00 | $5.00 | $0.20 | $15.00 | 
`;

const LUNA_56_PRICING = `
## Pricing

### Commercial Regions — short context (272K input tokens or fewer)


| **Inference option** | **Input** | **Input — 30m cache write** | **Input — cache read** | **Output** | 
| --- | --- | --- | --- | --- | 
| In-Region | $0.22 | $0.275 | $0.022 | $1.32 | 
| Geo CRIS | $0.22 | $0.275 | $0.022 | $1.32 | 
| Global CRIS | $0.20 | $0.25 | $0.02 | $1.20 | 

### Commercial Regions — long context (more than 272K input tokens)


| **Inference option** | **Input** | **Input — 30m cache write** | **Input — cache read** | **Output** | 
| --- | --- | --- | --- | --- | 
| In-Region | $0.44 | $0.55 | $0.044 | $1.98 | 
| Geo CRIS | $0.44 | $0.55 | $0.044 | $1.98 | 
| Global CRIS | $0.40 | $0.50 | $0.04 | $1.80 | 

### AWS GovCloud (US-East and US-West)

#### Short context (272K input tokens or fewer)


| **Inference option** | **Input** | **Input — 30m cache write** | **Input — cache read** | **Output** | 
| --- | --- | --- | --- | --- | 
| In-Region | $0.27 | $0.3375 | $0.027 | $1.62 | 
`;

const CLAUDE_PRICING = `
## Pricing

This model is a third-party model offered and billed through AWS Marketplace. For pricing, see the [Amazon Bedrock Pricing](https://aws.amazon.com/bedrock/pricing/) page.
`;

const KIMI_K3_PRICING = `
## Pricing
<a name="model-card-moonshot-ai-kimi-k3-pricing"></a>


| **Inference option** | **Input** | **Output** | **Cache read** | **Cache write (30 min)** | 
| --- | --- | --- | --- | --- | 
| Global CRIS | $3.00 | $15.00 | $0.30 | $3.75 | 
| US CRIS | $3.30 | $16.50 | $0.33 | $4.125 | 

*All prices are per 1 million tokens. Pricing shown is for the Standard tier.*
`;

const GROK_43_PRICING = `
## Pricing
<a name="model-card-xai-grok-4-3-pricing"></a>


| **Inference option** | **Input** | **Output** | **Cache read** | 
| --- | --- | --- | --- | 
| In-Region | $1.25 | $2.50 | $0.20 | 

**AWS GovCloud (US-West)**


| **Inference option** | **Input** | **Output** | **Cache read** | 
| --- | --- | --- | --- | 
| In-Region | $1.50 | $3.00 | $0.24 | 
`;

describe('parseCardPricing', () => {
    it('GPT-6 Astra: Standard short and long tiers, Ultrafast skipped', () => {
        const geo = { inputPerM: 11, outputPerM: 55, cacheReadPerM: 1.1, cacheWritePerM: 13.75, longContext: { inputPerM: 22, outputPerM: 82.5, cacheReadPerM: 2.2, cacheWritePerM: 27.5 } };
        expect(parseCardPricing(ASTRA_PRICING)).toEqual({
            longContextThreshold: 272_000,
            pricing: {
                geo,
                global: { inputPerM: 10, outputPerM: 50, cacheReadPerM: 1, cacheWritePerM: 12.5, longContext: { inputPerM: 20, outputPerM: 75, cacheReadPerM: 2, cacheWritePerM: 25 } },
                inRegion: geo,
            },
        });
    });

    it('Kimi K3: one table without tiers, "US CRIS" is Geo, 30-minute cache write column', () => {
        expect(parseCardPricing(KIMI_K3_PRICING)).toEqual({
            pricing: {
                geo: { inputPerM: 3.3, outputPerM: 16.5, cacheReadPerM: 0.33, cacheWritePerM: 4.125 },
                global: { inputPerM: 3, outputPerM: 15, cacheReadPerM: 0.3, cacheWritePerM: 3.75 },
            },
        });
    });

    it('Grok 4.3: In-Region only, no cache write column, GovCloud table after it is skipped', () => {
        expect(parseCardPricing(GROK_43_PRICING)).toEqual({ pricing: { inRegion: { inputPerM: 1.25, outputPerM: 2.5, cacheReadPerM: 0.2 } } });
    });

    it('GPT-5.4: "—" means the cache write price is not offered', () => {
        const gpt54 = `
## Pricing

### Commercial Regions — short context (272K input tokens or fewer)


| **Inference option** | **Input** | **Input — 30m cache write** | **Input — cache read** | **Output** | 
| --- | --- | --- | --- | --- | 
| In-Region | $2.75 | — | $0.275 | $16.50 | 
`;
        expect(parseCardPricing(gpt54).pricing?.inRegion).toEqual({ inputPerM: 2.75, outputPerM: 16.5, cacheReadPerM: 0.275 });
    });

    it('GPT-6.1 Sol: "US CRIS (bedrock-runtime)" is the Geo row; the Mantle row is skipped', () => {
        expect(parseCardPricing(SOL_61_PRICING).pricing?.geo).toEqual({
            inputPerM: 2.2, outputPerM: 11, cacheReadPerM: 0.11, cacheWritePerM: 2.75,
            longContext: { inputPerM: 4.4, outputPerM: 16.5, cacheReadPerM: 0.22, cacheWritePerM: 5.5 },
        });
    });

    it('GPT-5.6 Luna: GovCloud tables are skipped', () => {
        expect(parseCardPricing(LUNA_56_PRICING).pricing?.geo).toMatchObject({ inputPerM: 0.22, outputPerM: 1.32 });
    });

    it('Claude cards link to the pricing page and have no prices', () => {
        expect(parseCardPricing(CLAUDE_PRICING)).toEqual({});
    });

    it('an unreadable price cell drops the whole card price instead of using part of it', () => {
        expect(parseCardPricing(SOL_61_PRICING.replace('| $2.00 |', '| TBD |'))).toEqual({});
    });

    it('parseModelCard includes the pricing fields', () => {
        expect(parseModelCard('model-card-openai-gpt-6-astra', GPT_6_ASTRA + ASTRA_PRICING)).toMatchObject({ longContextThreshold: 272_000, pricing: { global: { inputPerM: 10 } } });
    });
});

describe('modelCardNames', () => {
    it('lists only model-card pages with safe names', () => {
        expect(modelCardNames(INDEX)).toEqual(['model-card-anthropic-claude-haiku-4-5', 'model-card-meta-llama-3-3-70b-instruct']);
    });
});

/** Excerpt of prompt-caching.md fetched on 2026-12-22. */
const PROMPT_CACHING = `
## Supported models, Regions, and explicit caching limits

| Model name | Model ID | Release Type | Minimum number of tokens per cache checkpoint | Maximum number of cache checkpoints per request | Supported TTL | Fields that accept prompt cache checkpoints | 
| --- | --- | --- | --- | --- | --- | --- | 
| Claude Sonnet 5.5 | anthropic.claude-sonnet-5-5 | Generally Available | 512 | 4 | 5 minutes, 1 hour | \`system\`, \`messages\`, and \`tools\` | 
| Claude Haiku 4.5 | anthropic.claude-haiku-4-5-20251001-v1:0 | Generally Available | 4,096 | 4 | 5 minutes, 1 hour | \`system\`, \`messages\`, and \`tools\` | 
| GPT-5.6 Sol | openai.gpt-5.6-sol | Generally Available | 1,024 | 4 | 30 minutes | \`prompt_cache_breakpoint\` on \`input_text\`, \`input_image\`, and \`input_file\` blocks (Responses API) | 
| Nova 2 Lite | amazon.nova-2-lite-v1:0 | Generally Available | 1K\\* | 4 | 5 minutes | \`system\` and \`messages\` | 
| Amazon Ergo-1.0 | amazon.ergo-1.0 | Generally Available | 1,024 | 4 | 30 minutes | \`system\` and \`tools\` | 

To use the 1-hour TTL option ...
`;

describe('converseCacheModelIds', () => {
    it('lists only models supporting all three Converse checkpoint fields (system, messages, tools); GPT, Nova, and Ergo are skipped', () => {
        expect(converseCacheModelIds(PROMPT_CACHING)).toEqual(['anthropic.claude-sonnet-5-5', 'anthropic.claude-haiku-4-5-20251001-v1:0']);
    });

    it('returns undefined when the table is missing', () => {
        expect(converseCacheModelIds('no table')).toBeUndefined();
    });

    it('skips earlier tables that mention Model ID but do not have the prompt-cache header', () => {
        const markdown = `
| Model ID | Notes |
| --- | --- |
| vendor.wrong-model | unrelated |

${PROMPT_CACHING}
`;
        expect(converseCacheModelIds(markdown)).toEqual(['anthropic.claude-sonnet-5-5', 'anthropic.claude-haiku-4-5-20251001-v1:0']);
    });
});

describe('ModelCardStore', () => {
    const memento = () => {
        const data = new Map<string, unknown>();
        return {
            get: (key: string) => data.get(key),
            update: async (key: string, value: unknown) => {
                data.set(key, value);
            },
        } as unknown as vscode.Memento;
    };
    const dirs: string[] = [];
    const backings: FileSharedModelCardBacking[] = [];
    const storageDir = () => {
        mkdirSync('.tmp', { recursive: true });
        const dir = mkdtempSync(resolve('.tmp', 'bedrock-cards-'));
        dirs.push(dir);
        return dir;
    };
    const backing = (dir = storageDir()) => {
        const created = new FileSharedModelCardBacking(dir);
        backings.push(created);
        return created;
    };
    const pages: Record<string, string> = {
        [MODEL_CARD_INDEX_URL]: INDEX,
        [PROMPT_CACHING_URL]: PROMPT_CACHING,
        [modelCardUrl('model-card-anthropic-claude-haiku-4-5')]: HAIKU_45,
        [modelCardUrl('model-card-meta-llama-3-3-70b-instruct')]: LLAMA_33,
    };
    const stubFetch = (failing: string[] = []) => {
        return vi.spyOn(proxy, 'fetchHttpsText').mockImplementation(async (url: string) => {
            const body = failing.includes(url) ? undefined : pages[url];
            if (body === undefined) {
                throw new Error(`HTTP 404 Not Found (${url})`);
            }
            return body;
        });
    };
    const LLAMA = 'meta.llama3-3-70b-instruct-v1:0';

    afterEach(() => {
        vi.restoreAllMocks();
        for (const created of backings.splice(0)) created.dispose();
        for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
    });

    it('fetches the index, prompt-caching table, and cards, then answers from the cache', async () => {
        const fetchMock = stubFetch();
        const store = new ModelCardStore(memento(), backing());
        expect(store.limits().size).toBe(0);
        expect(store.promptCacheIds().size).toBe(0);
        expect(store.needsRefresh([LLAMA], 0)).toBe(true);

        await expect(store.refresh([LLAMA], 1_000)).resolves.toEqual({ fetched: 2, failed: [] });
        expect(fetchMock).toHaveBeenCalledTimes(4);
        expect(store.limits().get(LLAMA)).toMatchObject({ contextWindow: 128_000, maxOutputTokens: 4_000 });
        expect(store.promptCacheIds().has('anthropic.claude-sonnet-5-5')).toBe(true);
        expect(store.promptCacheIds().has('amazon.nova-2-lite-v1:0')).toBe(false);
        expect(store.needsRefresh([LLAMA], 2_000)).toBe(false);
        expect(store.needsRefresh([LLAMA, 'vendor.new-model'], 2_000)).toBe(true);

        fetchMock.mockClear();
        await store.refresh([LLAMA, 'vendor.new-model'], 3_000);
        // Reuses cached model cards, but refreshes the index and prompt-caching page for the new model.
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('a failed page is retried on the next model-list load', async () => {
        stubFetch([modelCardUrl('model-card-meta-llama-3-3-70b-instruct')]);
        const store = new ModelCardStore(memento(), backing());
        const result = await store.refresh([LLAMA], 1_000);
        expect(result.failed).toEqual(['model-card-meta-llama-3-3-70b-instruct']);
        expect(store.limits().has(LLAMA)).toBe(false);
        expect(store.needsRefresh([LLAMA], 2_000)).toBe(true);
    });

    it('keeps previous promptCacheIds when prompt-caching.md fails to download, and marks it failed for retry', async () => {
        const store = new ModelCardStore(memento(), backing());
        stubFetch();
        await store.refresh([LLAMA], 1_000);
        expect(store.promptCacheIds().has('anthropic.claude-sonnet-5-5')).toBe(true);

        stubFetch([PROMPT_CACHING_URL]);
        await expect(store.refresh([], 2_000, true)).resolves.toEqual({ fetched: 2, failed: ['prompt-caching'] });
        expect(store.promptCacheIds().has('anthropic.claude-sonnet-5-5')).toBe(true);
        expect(store.needsRefresh([LLAMA], 3_000)).toBe(true);
    });

    it('throws when the index cannot be read', async () => {
        stubFetch([MODEL_CARD_INDEX_URL]);
        await expect(new ModelCardStore(memento(), backing()).refresh([LLAMA], 1_000)).rejects.toThrow('HTTP 404');
    });

    // User decision (2026-10-04): a page that fails keeps its last good copy; a card removed from the index is dropped.
    it('keeps the previous copy of a page that fails, but drops cards no longer in the index', async () => {
        const cards = new ModelCardStore(memento(), backing());
        stubFetch();
        await cards.refresh([LLAMA], 1_000);

        stubFetch([modelCardUrl('model-card-meta-llama-3-3-70b-instruct')]);
        await expect(cards.refresh([], 2_000, true)).resolves.toMatchObject({ failed: ['model-card-meta-llama-3-3-70b-instruct'] });
        expect(cards.limits().get(LLAMA)).toMatchObject({ contextWindow: 128_000 });

        const index = pages[MODEL_CARD_INDEX_URL];
        pages[MODEL_CARD_INDEX_URL] = index.replace('model-card-meta-llama-3-3-70b-instruct.html', 'removed.html');
        try {
            stubFetch();
            await cards.refresh([], 3_000, true);
            expect(cards.limits().has(LLAMA)).toBe(false);
        } finally {
            pages[MODEL_CARD_INDEX_URL] = index;
        }
    });

    it('ignores a cache written before pricing was parsed, and force downloads every card again', async () => {
        const store = memento();
        await store.update('modelCardCache', { checkedAt: 1_000, searched: [LLAMA], cards: { x: { card: 'x', runtimeIds: [LLAMA], textOutput: true } } });
        const cards = new ModelCardStore(store, backing());
        expect(cards.limits().size).toBe(0);
        expect(cards.needsRefresh([LLAMA], 2_000)).toBe(true);

        const fetchMock = stubFetch();
        await cards.refresh([LLAMA], 2_000);
        fetchMock.mockClear();
        await expect(cards.refresh([], 3_000, true, 'http://proxy.example:8080')).resolves.toEqual({ fetched: 2, failed: [] });
        expect(fetchMock).toHaveBeenCalledTimes(4);
        expect(fetchMock).toHaveBeenCalledWith(MODEL_CARD_INDEX_URL, { timeoutMs: 15_000, maxBytes: 8 * 1024 * 1024, proxyUrl: 'http://proxy.example:8080' });
        expect(fetchMock).toHaveBeenCalledWith(PROMPT_CACHING_URL, { timeoutMs: 15_000, maxBytes: 8 * 1024 * 1024, proxyUrl: 'http://proxy.example:8080' });
        expect(cards.needsRefresh([LLAMA], 4_000)).toBe(false);
    });

    it('keeps version 2 limits readable before upgrading to version 3 on refresh', async () => {
        const shared = backing();
        await shared.writeCache(() => ({
            version: 2,
            checkedAt: 1_000,
            searched: [LLAMA],
            cards: { 'model-card-meta-llama-3-3-70b-instruct': { card: 'model-card-meta-llama-3-3-70b-instruct', runtimeIds: [LLAMA], textOutput: true, contextWindow: 64_000 } },
        }));
        const store = new ModelCardStore(memento(), shared);
        expect(store.limits().get(LLAMA)).toMatchObject({ contextWindow: 64_000 });
        expect(store.needsRefresh([LLAMA], 2_000)).toBe(true);

        stubFetch();
        await expect(store.refresh([LLAMA], 2_000)).resolves.toEqual({ fetched: 2, failed: [] });
        expect(store.limits().get(LLAMA)).toMatchObject({ contextWindow: 128_000 });
        expect(store.promptCacheIds().has('anthropic.claude-sonnet-5-5')).toBe(true);
        expect(store.needsRefresh([LLAMA], 3_000)).toBe(false);
    });

    // User decision (2026-11-28): the cache lives in Default Profile shared storage, so a second Profile reuses the first Profile's download.
    it('shares one download between Profiles on the same directory and writes nothing to the Profile storage', async () => {
        const dir = storageDir();
        const fetchMock = stubFetch();
        const profileA = new Map<string, unknown>();
        const profileMemento = { get: (key: string) => profileA.get(key), update: async (key: string, value: unknown) => { profileA.set(key, value); } } as unknown as vscode.Memento;
        await new ModelCardStore(profileMemento, backing(dir)).refresh([LLAMA], 1_000);
        expect(profileA.size).toBe(0);

        fetchMock.mockClear();
        const profileB = new ModelCardStore(memento(), backing(dir));
        expect(profileB.limits().get(LLAMA)).toMatchObject({ contextWindow: 128_000, maxOutputTokens: 4_000 });
        expect(profileB.promptCacheIds().has('anthropic.claude-sonnet-5-5')).toBe(true);
        expect(profileB.needsRefresh([LLAMA], 2_000)).toBe(false);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects before any request without shared storage, and shows no cards', async () => {
        const fetchMock = stubFetch();
        const store = new ModelCardStore(memento());
        await expect(store.refresh([LLAMA], 1_000)).rejects.toThrow('Shared model card storage is unavailable');
        expect(fetchMock).not.toHaveBeenCalled();
        expect(store.limits().size).toBe(0);
        expect(store.needsRefresh([LLAMA], 2_000)).toBe(true);
    });

    // The version 2 shape is the cache format used before shared storage existed (modelCardStore.ts of 2.1.0).
    const legacyCache = { version: 2, checkedAt: 1_000, searched: [LLAMA], cards: { x: { card: 'x', runtimeIds: [LLAMA], textOutput: true, contextWindow: 64_000 } } };

    it('uses an old Profile cache before migration, then moves it to shared storage once', async () => {
        const dir = storageDir();
        const data = new Map<string, unknown>([['modelCardCache', legacyCache]]);
        const oldMemento = { get: (key: string) => data.get(key), update: async (key: string, value: unknown) => { data.set(key, value); } } as unknown as vscode.Memento;
        const store = new ModelCardStore(oldMemento, backing(dir));
        expect(store.limits().get(LLAMA)).toMatchObject({ contextWindow: 64_000 });

        await store.migrateLegacy();
        expect(data.get(MODEL_CARD_MIGRATION_MARKER_KEY)).toBe(true);
        expect(new ModelCardStore(memento(), backing(dir)).limits().get(LLAMA)).toMatchObject({ contextWindow: 64_000 });
    });

    it('keeps a cache another Profile already saved and only marks the old Profile as migrated', async () => {
        const dir = storageDir();
        const shared = backing(dir);
        const newer = { version: 2, checkedAt: 5_000, searched: [], cards: { y: { card: 'y', runtimeIds: [LLAMA], textOutput: true, contextWindow: 128_000 } } };
        await shared.writeCache(() => newer);
        const data = new Map<string, unknown>([['modelCardCache', legacyCache]]);
        const memento = { get: (key: string) => data.get(key), update: async (key: string, value: unknown) => { data.set(key, value); } } as unknown as vscode.Memento;
        const store = new ModelCardStore(memento, shared);

        await store.migrateLegacy();
        expect(store.limits().get(LLAMA)).toMatchObject({ contextWindow: 128_000 });
        expect(data.get(MODEL_CARD_MIGRATION_MARKER_KEY)).toBe(true);
    });

    it('does not mark anything migrated when shared storage is unavailable', async () => {
        const data = new Map<string, unknown>([['modelCardCache', legacyCache]]);
        const update = vi.fn();
        const memento = { get: (key: string) => data.get(key), update } as unknown as vscode.Memento;
        await new ModelCardStore(memento).migrateLegacy();
        expect(update).not.toHaveBeenCalled();
    });

    it('guards against malformed promptCacheIds, runtimeIds, and unrecognized thinking values in cached version 3 data', async () => {
        const shared = backing();
        await shared.writeCache(() => ({
            version: 3,
            checkedAt: 1_000,
            searched: [LLAMA],
            promptCacheIds: 'not-an-array' as unknown as string[],
            cards: {
                badThinking: {
                    card: 'badThinking',
                    runtimeIds: [LLAMA],
                    textOutput: true,
                    contextWindow: 128_000,
                    thinking: 'unknownStyle' as unknown as 'adaptive',
                },
                badRuntimeIds: {
                    card: 'badRuntimeIds',
                    runtimeIds: null as unknown as string[],
                    textOutput: true,
                },
            },
        }));
        const store = new ModelCardStore(memento(), shared);
        expect(() => store.promptCacheIds()).not.toThrow();
        expect(store.promptCacheIds().size).toBe(0);
        expect(store.limits().get(LLAMA)?.contextWindow).toBe(128_000);
        expect(store.limits().get(LLAMA)?.thinking).toBeUndefined();
    });

    it('falls back to an empty cache when shared-model-cards.json or legacy cache lacks valid cards/searched fields', async () => {
        const dir = storageDir();
        writeFileSync(join(dir, SHARED_MODEL_CARDS_FILE), JSON.stringify({ version: 1, cache: { version: 3, checkedAt: 1_000 } }), 'utf8');
        const store = new ModelCardStore(memento(), backing(dir));
        expect(store.limits().size).toBe(0);
        expect(store.needsRefresh([LLAMA], 2_000)).toBe(true);

        const legacy = memento();
        await legacy.update('modelCardCache', { version: 3, checkedAt: 1_000, searched: 'not-an-array', cards: null });
        const legacyStore = new ModelCardStore(legacy, backing());
        expect(legacyStore.limits().size).toBe(0);
        expect(legacyStore.needsRefresh([LLAMA], 2_000)).toBe(true);
    });

    it('merges concurrent refreshes with the same force and proxyUrl, but queues a forced or different-proxy refresh', async () => {
        let releaseFirst!: () => void;
        let firstStarted!: () => void;
        const firstGate = new Promise<void>((resolveGate) => {
            releaseFirst = resolveGate;
        });
        const started = new Promise<void>((resolveStart) => {
            firstStarted = resolveStart;
        });
        let indexCalls = 0;
        const fetchMock = vi.spyOn(proxy, 'fetchHttpsText').mockImplementation(async (url: string) => {
            if (url === MODEL_CARD_INDEX_URL) {
                indexCalls++;
                if (indexCalls === 1) {
                    firstStarted();
                    await firstGate;
                }
            }
            const body = pages[url];
            if (body === undefined) {
                throw new Error(`HTTP 404 Not Found (${url})`);
            }
            return body;
        });

        const store = new ModelCardStore(memento(), backing());
        const first = store.refresh([LLAMA], 1_000, false, 'http://proxy-a:8080');
        await started;

        const same = store.refresh([LLAMA], 1_500, false, 'http://proxy-a:8080');
        expect(same).toBe(first);

        const forced = store.refresh([], 2_000, true, 'http://proxy-a:8080');
        expect(forced).not.toBe(first);

        const otherProxy = store.refresh([], 2_500, true, 'http://proxy-b:8080');
        expect(otherProxy).not.toBe(forced);

        releaseFirst();
        await expect(Promise.all([first, same, forced, otherProxy])).resolves.toEqual([
            { fetched: 2, failed: [] },
            { fetched: 2, failed: [] },
            { fetched: 2, failed: [] },
            { fetched: 2, failed: [] },
        ]);

        const indexProxyCalls = fetchMock.mock.calls
            .filter(([url]) => url === MODEL_CARD_INDEX_URL)
            .map(([, opts]) => opts?.proxyUrl);
        expect(indexProxyCalls).toEqual(['http://proxy-a:8080', 'http://proxy-a:8080', 'http://proxy-b:8080']);
    });

    it('still runs a queued refresh with a new proxyUrl when the preceding refresh fails', async () => {
        let releaseFirst!: () => void;
        let firstStarted!: () => void;
        const firstGate = new Promise<void>((resolveGate) => {
            releaseFirst = resolveGate;
        });
        const started = new Promise<void>((resolveStart) => {
            firstStarted = resolveStart;
        });
        let indexCalls = 0;
        vi.spyOn(proxy, 'fetchHttpsText').mockImplementation(async (url: string) => {
            if (url === MODEL_CARD_INDEX_URL) {
                indexCalls++;
                if (indexCalls === 1) {
                    firstStarted();
                    await firstGate;
                    throw new Error('old proxy failed');
                }
            }
            const body = pages[url];
            if (body === undefined) {
                throw new Error(`HTTP 404 Not Found (${url})`);
            }
            return body;
        });

        const store = new ModelCardStore(memento(), backing());
        const first = store.refresh([LLAMA], 1_000, false, 'http://bad-proxy:8080');
        await started;
        const second = store.refresh([LLAMA], 2_000, false, 'http://good-proxy:8080');
        releaseFirst();

        await expect(first).rejects.toThrow('old proxy failed');
        await expect(second).resolves.toEqual({ fetched: 2, failed: [] });
        expect(store.limits().get(LLAMA)).toMatchObject({ contextWindow: 128_000 });
    });
});
