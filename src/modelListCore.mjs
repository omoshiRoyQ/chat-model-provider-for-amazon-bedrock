// Loaded directly by Node strip-only TypeScript via scripts/*.mts; keep transitive .ts imports strip-only compatible.
import {
    BedrockClient,
    ListFoundationModelsCommand,
    ListInferenceProfilesCommand,
} from '@aws-sdk/client-bedrock';
import operationErrorContext from './operationErrorContext.cjs';
import { BEDROCK_CLIENT_SECURITY, createAwsRequestHandler, createNamedProfileCredentials } from './proxy.ts';

const { withOperationContext } = operationErrorContext;

/**
 * Fetches inference profiles and foundation models with control-plane APIs; neither API incurs a charge.
 * Credentials are provided by `fromIni({ profile })`; no keys are stored.
 */
export async function fetchModelSources(profile, region, options = {}) {
    const requestHandler = createAwsRequestHandler(options.proxyUrl);
    const client = new BedrockClient({
        ...BEDROCK_CLIENT_SECURITY,
        profile,
        region: region || undefined,
        requestHandler,
        credentials: createNamedProfileCredentials(profile, requestHandler, () => client.config.region()),
    });
    try {
        let resolvedRegion;
        try {
            resolvedRegion = await client.config.region();
            if (!resolvedRegion) {
                throw new Error('Region is missing');
            }
        } catch (error) {
            throw withOperationContext(error, 'ResolveRegion');
        }

        const summaries = [];
        let nextToken;
        do {
            let page;
            try {
                page = await client.send(
                    new ListInferenceProfilesCommand({ typeEquals: 'SYSTEM_DEFINED', maxResults: 100, nextToken }),
                );
            } catch (error) {
                throw withOperationContext(error, 'ListInferenceProfiles', resolvedRegion);
            }
            summaries.push(...(page.inferenceProfileSummaries ?? []));
            nextToken = page.nextToken;
        } while (nextToken);

        // ListFoundationModels does not paginate. By default it is optional: without it, models come from profiles only.
        // Developer tools can request a fatal error so a partial source set does not produce misleading probe results.
        let foundation;
        let foundationsDenied = false;
        try {
            foundation = await client.send(new ListFoundationModelsCommand({}));
        } catch (error) {
            if (error?.name !== 'AccessDeniedException' || options.onFoundationModelsAccessDenied === 'throw') {
                throw withOperationContext(error, 'ListFoundationModels', resolvedRegion);
            }
            foundationsDenied = true;
        }

        return {
            region: resolvedRegion,
            foundationsDenied,
            profiles: summaries.flatMap((p) => (p.inferenceProfileId ? [{
                id: p.inferenceProfileId,
                name: p.inferenceProfileName ?? p.inferenceProfileId,
                active: p.status === 'ACTIVE',
            }] : [])),
            foundations: (foundation?.modelSummaries ?? []).flatMap((m) => (m.modelId ? [{
                id: m.modelId,
                name: m.modelName ?? m.modelId,
                textOutput: m.outputModalities?.includes('TEXT') ?? false,
                streaming: m.responseStreamingSupported ?? false,
                onDemand: m.inferenceTypesSupported?.includes('ON_DEMAND') ?? false,
                imageInput: m.inputModalities?.includes('IMAGE') ?? false,
            }] : [])),
        };
    } finally {
        client.destroy();
        requestHandler.destroy();
    }
}