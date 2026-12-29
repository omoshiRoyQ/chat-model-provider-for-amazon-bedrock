import {
    BedrockRuntimeClient,
    ConverseStreamCommand,
    type Message,
    type SystemContentBlock,
    type ToolConfiguration,
} from '@aws-sdk/client-bedrock-runtime';
import * as vscode from 'vscode';
import type { Document } from './convert';
import { BEDROCK_CLIENT_SECURITY, createAwsRequestHandler, createNamedProfileCredentials, type AwsRequestHandler } from './proxy';

/** Token usage reported in Bedrock's final stream metadata event. */
export interface TokenUsage {
    /** Uncached input only; AWS prompt-caching docs: total input = inputTokens + cacheReadTokens + cacheWriteTokens. */
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly cacheReadTokens: number;
    readonly cacheWriteTokens: number;
}

/** Content reported to the caller while streaming. */
export type StreamPart =
    | { kind: 'text'; text: string }
    | { kind: 'toolCall'; callId: string; name: string; input: object };

/**
 * Native path: calls the Bedrock Converse API through the AWS SDK.
 *
 * Credentials are provided by `fromIni({ profile })` and resolved by the SDK for every request.
 * The SDK refreshes credentials five minutes before expiration. Failed provider results are not cached,
 * so the next request can succeed after the user runs `aws sso login`; VS Code does not need to be restarted.
 * Only the client object is cached here; accessKeyId, secretAccessKey, and sessionToken are never stored.
 */
export class NativeConverseClient implements vscode.Disposable {
    private client: BedrockRuntimeClient | undefined;
    private requestHandler: AwsRequestHandler | undefined;
    private clientKey = '';

    constructor(private readonly log: vscode.LogOutputChannel) { }

    dispose(): void {
        this.client?.destroy();
        this.requestHandler?.destroy();
        this.client = undefined;
        this.requestHandler = undefined;
        this.clientKey = '';
    }

    private getClient(profile: string, region: string, proxyUrl: string): BedrockRuntimeClient {
        const key = JSON.stringify([profile, region, proxyUrl]);
        if (!this.client || this.clientKey !== key) {
            const nextHandler = createAwsRequestHandler(proxyUrl);
            this.client?.destroy();
            this.requestHandler?.destroy();
            this.requestHandler = nextHandler;
            const client: BedrockRuntimeClient = new BedrockRuntimeClient({
                // `profile` lets the SDK read the region from the profile when region is empty.
                ...BEDROCK_CLIENT_SECURITY,
                profile,
                region: region || undefined,
                requestHandler: nextHandler,
                credentials: createNamedProfileCredentials(profile, nextHandler, () => client.config.region()),
            });
            this.client = client;
            this.clientKey = key;
            this.log.info(`Created BedrockRuntimeClient: profile=${profile}, region=${region || '(from profile)'}, proxy=${proxyUrl ? 'configured' : 'direct'}`);
        }
        return this.client;
    }

    /**
    * Calls ConverseStream.
     *
    * Text is reported as soon as it arrives. A toolUse input is delivered as JSON string fragments,
    * so it is reported only after all fragments have been collected and contentBlockStop arrives.
    * Event order is based on 2026-09-25 testing: contentBlockStart(toolUse) → contentBlockDelta(toolUse.input)… → contentBlockStop.
     */
    async stream(
        params: {
            profile: string;
            region: string;
            proxyUrl?: string;
            modelId: string;
            messages: Message[];
            system?: SystemContentBlock[];
            toolConfig: ToolConfiguration | undefined;
            /** Model-specific parameters such as thinking, passed through in additionalModelRequestFields. */
            additionalFields?: Record<string, Document>;
            maxTokens?: number;
            /** Optional callback invoked with the resolved AWS region actually used for this request. */
            onRegion?: (region: string) => void;
        },
        onPart: (part: StreamPart) => void,
        token: vscode.CancellationToken,
    ): Promise<TokenUsage | undefined> {
        if (token.isCancellationRequested) {
            return undefined;
        }
        let usage: TokenUsage | undefined;
        const abort = new AbortController();
        const cancel = token.onCancellationRequested(() => abort.abort());
        // Store in-progress toolUse blocks by contentBlockIndex.
        const pendingTools = new Map<number, { callId: string; name: string; input: string }>();
        try {
            const client = this.getClient(params.profile, params.region, params.proxyUrl ?? '');
            if (params.onRegion) {
                const resolvedRegion = params.region || (await client.config.region().catch(() => ''));
                if (resolvedRegion) {
                    params.onRegion(resolvedRegion);
                }
            }
            const response = await client.send(
                new ConverseStreamCommand({
                    modelId: params.modelId,
                    messages: params.messages,
                    system: params.system,
                    toolConfig: params.toolConfig,
                    additionalModelRequestFields: params.additionalFields,
                    inferenceConfig: params.maxTokens !== undefined ? { maxTokens: params.maxTokens } : undefined,
                }),
                { abortSignal: abort.signal },
            );
            if (!response.stream) {
                throw new Error('ConverseStream response has no stream');
            }
            for await (const event of response.stream) {
                if (token.isCancellationRequested) {
                    break;
                }
                if (event.contentBlockStart) {
                    const toolUse = event.contentBlockStart.start?.toolUse;
                    const index = event.contentBlockStart.contentBlockIndex;
                    if (toolUse && index !== undefined) {
                        pendingTools.set(index, { callId: toolUse.toolUseId ?? '', name: toolUse.name ?? '', input: '' });
                    }
                } else if (event.contentBlockDelta) {
                    const delta = event.contentBlockDelta.delta;
                    const index = event.contentBlockDelta.contentBlockIndex;
                    if (delta?.text) {
                        onPart({ kind: 'text', text: delta.text });
                    } else if (delta?.toolUse && index !== undefined) {
                        const pending = pendingTools.get(index);
                        if (pending) {
                            pending.input += delta.toolUse.input ?? '';
                        }
                    }
                } else if (event.contentBlockStop) {
                    const index = event.contentBlockStop.contentBlockIndex;
                    const pending = index !== undefined ? pendingTools.get(index) : undefined;
                    if (pending && index !== undefined) {
                        pendingTools.delete(index);
                        onPart({ kind: 'toolCall', callId: pending.callId, name: pending.name, input: parseToolInput(pending.input, pending.name) });
                    }
                } else if (event.messageStop) {
                    const stopReason = event.messageStop.stopReason;
                    if (stopReason === 'max_tokens') {
                        this.log.warn(`model=${params.modelId} response truncated, stopReason=max_tokens, maxTokens=${params.maxTokens ?? '(model default)'}`);
                    } else {
                        this.log.info(`model=${params.modelId} completed, stopReason=${stopReason}`);
                    }
                } else if (event.metadata?.usage) {
                    const u = event.metadata.usage;
                    this.log.info(`model=${params.modelId} usage: ${JSON.stringify(u)}`);
                    if (u.inputTokens !== undefined && u.outputTokens !== undefined) {
                        usage = {
                            inputTokens: u.inputTokens,
                            outputTokens: u.outputTokens,
                            cacheReadTokens: u.cacheReadInputTokens ?? 0,
                            cacheWriteTokens: u.cacheWriteInputTokens ?? 0,
                        };
                    }
                }
            }
        } finally {
            cancel.dispose();
        }
        return usage;
    }
}

/**
 * Parses toolUse input. A model may send no delta for a tool without parameters, leaving an empty string; treat it as an empty object.
 * Throw on incomplete JSON instead of silently using an empty object, which could execute the tool with incorrect arguments.
 */
export function parseToolInput(raw: string, toolName: string): object {
    if (raw.trim() === '') {
        return {};
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        // V8 can include chat-derived input in a JSON parse error.
        throw new Error(`Failed to parse input for tool "${toolName}": Invalid JSON; length=${raw.length}`);
    }
    if (!parsed || typeof parsed !== 'object') {
        throw new Error(`Failed to parse input for tool "${toolName}": Tool input is not a JSON object; length=${raw.length}`);
    }
    return parsed;
}
