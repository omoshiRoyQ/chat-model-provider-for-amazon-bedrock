# Changelog

[TW](CHANGELOG.zh-tw.md) | [JA](CHANGELOG.ja.md)

## 2.3.1 (2026-12-31)

- Credential expiration and invalid-credential errors now show only the **Bedrock: Sign in** status-bar button instead of also popping up an error notification that cannot dismiss automatically after signing in from the status bar, and Chat error messages now direct you to that status-bar button or `aws sso login`. Changing or clearing `amazonBedrockProvider.profile` now resets stale sign-in prompts so the status bar reflects the active profile.
- Hardened email redaction in error diagnostics against quadratic regex backtracking on long repeated-character error messages.

## 2.3.0 (2026-12-29)

- Added Claude Opus 5.6 and Claude Fable 5.2 to the built-in list with their published 1M context window, 128K maximum output, prompt caching, and always-on adaptive thinking support, and enabled Native Converse support for OpenAI GPT-5.4 and GPT-5.5 now that AWS supports them on `bedrock-runtime`. Recorded live tool and image capability results for newly probed models (including Fable 5/5.1/5.2, Opus 5.6, GPT-5.4/5.5, Qwen3 Coder Next, and Mistral Small) and excluded TwelveLabs Pegasus 1.5 as non-Converse.
- Usage totals are now grouped by AWS region in addition to profile, model, and route, and each row in the usage panel displays its region and is priced from that region's price table (legacy records without a region remain readable and fall back to the active region). Selecting **Update Prices** now downloads price tables for both the active region and any other regions present in the current period's usage.
- Fixed AWS public price-file parsing so `cached_input_tokens` entries (such as OpenAI GPT-5.5) map to cache-read pricing instead of overwriting standard input pricing, and updated price-table lookup so all OpenAI GPT models match their `OpenAI ...` entries in the public price file.
- The **Thinking Effort** picker now shows documented model default effort levels (such as `Default (Medium)` for Claude Opus 5.6 and `Default (High)` for Claude Fable 5.2) when stated on AWS model cards. Requests with required tool choice now avoid 400 errors on adaptive-thinking models by omitting forced `toolChoice` on always-on models and disabling thinking on toggleable adaptive models.
- Bedrock `data retention mode` errors now display localized guidance explaining the account-level `aws_review` (or approved ZDR) requirement while preserving diagnostic details. Forced **Update Prices** or proxy changes no longer reuse an in-flight non-forced model-card refresh, and already-cancelled chat requests stop before calling Bedrock.
- Updated the bundled AWS SDK packages to 3.1197.0 and updated AWS model-card parsing to handle sentence-case `Output modalities` headers and `on the bedrock-runtime endpoint` headings.

## 2.2.0 (2026-12-24)

- Added Claude Sonnet 5.6 to the built-in list with its published 1M context window, 128K maximum output, prompt caching, and adaptive thinking support. Its thinking cannot be turned off, so **Off** uses low effort.
- Models missing from the built-in list now get prompt caching and documented Claude adaptive thinking automatically from the public AWS model cards and prompt-caching page, in the background or right after **Update Prices**, without waiting for a new release. This adds one more HTTPS GET to `docs.aws.amazon.com` that contains no account information or credentials; models whose cards do not state a thinking format keep no thinking options.
- Updated AWS model-card parsing for the new Yes/No table labels and recorded live tool and image capability results for newly probed models (including Claude Sonnet 5.6, Amazon Ergo 1.0, Kimi K3.1, and recent GPT models).

## 2.1.2 (2026-12-17)

- Added GPT-6.3 Astra to the built-in list with its published context window, 130,000-token maximum output, 272K long-context threshold, and thinking effort support. Its reasoning effort cannot be `none`, so **Off** uses low effort.
- Updated the `amazonBedrockProvider.modelPresets` setting description, the README local-storage section, and the minimum-version prompt translations so they match current preset, shared storage, and model-visibility behavior.

## 2.1.1 (2026-11-28)

- Downloaded regional price tables and AWS model-card caches are now stored in the Default Profile's shared extension storage alongside usage totals, so VS Code Profiles sharing the same local path reuse one **Update Prices** download and refresh open usage panels automatically. When shared storage or its write lock is unavailable, downloads report an error instead of falling back to per-Profile storage.
- Previously downloaded price tables and model-card caches in VS Code `globalState` are migrated once to shared storage without overwriting newer shared data.

## 2.1.0 (2026-11-23)

- Added an explicit `amazonBedrockProvider.proxyUrl` setting for Bedrock and public AWS price/model-card downloads. The extension no longer reads generic HTTP proxy environment variables or configured Bedrock endpoint overrides, and it continues to verify TLS for the proxy and destination connections.
- Chat Session Info now shows Bedrock token usage without adding to Copilot credit totals. Hosts that share the same local usage storage coordinate writes safely; when that storage or its lock is unavailable, the local usage record is skipped and estimated totals may be lower without affecting Chat responses or your AWS bill.
- Added GPT-6.1 Terra, GPT-6.2 Astra, and GPT-6.2 Sol with their published context windows, output limits, and thinking support. Claude Sonnet 4.5 no longer receives unsupported prompt-cache points.
- Public price and model-card downloads now have bounded time and size limits, follow redirects only within the original HTTPS origin, and stream cancellation closes the underlying connection. Tool-argument parse failures and SSO logs continue to omit chat content and sensitive authorization values.

## 2.0.1 (2026-10-26)

- Updated the bundled AWS SDK to 3.1156.0.
- The README now includes instructions for using Configure Model Visibility and Manage Model Presets to filter models and create, edit, and remove presets.
- AWS SSO device authorization codes are now replaced with `[code redacted]` in extension logs.

## 2.0.0 (2026-10-25)

- You can create separate Chat model presets with a fixed thinking effort and route while keeping the original model available.
- Model Visibility lets you select providers and set minimum versions for Claude, regular GPT, and Grok. Unknown versions remain visible; setting a GPT minimum also hides GPT-OSS and Safeguard.
- **Breaking change**: `amazonBedrockProvider.modelFilter` has been removed. If you previously set it to `all`, use `amazonBedrockProvider.modelVisibility` with `mode: "all"` and an empty `providers` array to continue showing all eligible providers; otherwise the default remains Anthropic and OpenAI with no minimum version.
- Provider settings are ordered by profile, region, inference scope, model visibility, model presets, usage reset day, usage reset hour, and custom pricing.

## 1.4.1 (2026-10-11)

- The Sign in button in the status bar no longer disappears while the AWS SSO token is still expired. It was hidden whenever VS Code re-read the cached model list; now it is hidden only after a request to AWS succeeds or you sign in.

## 1.4.0 (2026-10-10)

- Requests now send the maximum output tokens published in the built-in list or the AWS model card, even when thinking effort is Default. Long responses from models such as Claude Haiku 5.5 were previously cut off at 4,096 tokens. Models without a published limit still send no maximum.
- When a response stops because it reached the maximum output tokens, the log now records a warning with the model ID and the maximum.
- Downloading the price table now times out after 60 seconds instead of waiting indefinitely.
- Models that a live test showed do not support tools are no longer listed.
- Image input support now uses live test results first, then the AWS input modalities.
- Known `stateful_marker` entries in chat history are skipped without logging a warning.

## 1.3.0 (2026-10-09)

- Added Claude Haiku 5.5 to the built-in list. Requests whose input exceeds 100K tokens, counting cache reads and writes, are priced at its long-context rates for the whole request, as stated on Anthropic's pricing page. Only usage recorded from this version on is classified.

## 1.2.1 (2026-10-06)

- Estimated costs in the usage panel now show whether the price came from custom settings, an AWS price table, or a model card.

## 1.2.0 (2026-10-04)

- Claude models listed as supporting prompt caching in the [AWS documentation](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html) now use Bedrock prompt caching: cache points are added after the tool definitions, the system prompt, and the latest message, with the default 5-minute TTL.
- Usage totals now include prompt cache reads and writes. The usage panel groups input into **Input** (uncached), **Cache read**, and **Cache write** columns under **Input tokens**; they add up to the total input, and the status bar input count now includes cache tokens.
- Cost estimates price cache reads and writes separately, using the cache prices in the AWS price table. Select **Update Prices** again to download them. Custom pricing accepts optional `cacheRead` and `cacheWrite` prices. A model with cache tokens but no cache price shows **No cache price** instead of an estimate.
- **Update Prices** also reads the price tables on AWS model cards, so models missing from the AWS price list but priced on their model card, such as most GPT models, now get cost estimates. Prices from model cards are marked **model card**, and are used only when neither custom prices nor the price list have the model.
- GPT long-context pricing: requests whose input exceeds 272K tokens, counting cache reads and writes, are priced at the long-context rates for the whole request, as stated on the model cards. Only usage recorded from this version on is classified.
- GPT-6 Astra's 30-minute cache write price in the AWS price list is now used.
- Added GPT-6.1 Sol to the built-in list. Its reasoning effort cannot be `none`, so **Off** uses low effort.

## 1.1.1 (2026-10-02)

- AWS CLI sign-in output in the logs now hides URL parameters, the organization name in the Start URL, and email addresses. If the browser does not open during sign-in, run `aws sso login --profile <profile>` in a terminal.

## 1.1.0 (2026-10-01)

- Chat instructions from VS Code are now sent as the Converse system prompt instead of being mixed into your message. Models that do not accept system prompts, such as Mistral 7B Instruct, automatically receive the instructions as message text instead.
- Amazon Nova responses no longer show the `<thinking>` text or the `<response>` and `<answer>` tags that Nova adds when tools are available.
- Models missing from the built-in list now use the context window and maximum output tokens from their public AWS model card. The card is read in the background; thinking parameters are still omitted for these models.
- Models whose AWS model card shows that `bedrock-runtime` does not support Converse, such as Nova 2 Sonic, are no longer listed.
- The conservative context window for models without any published limit is now 128K instead of 32K.
- Added Claude Sonnet 5.5 to the built-in list, so attached images are no longer dropped. Its thinking cannot be turned off, so **Off** uses low effort.
- Added gpt-oss 120b, gpt-oss 20b, gpt-oss-safeguard 120b, and gpt-oss-safeguard 20b to the built-in list with thinking effort support.
- Updated GPT-5.x and GPT-6 limits to match their current AWS model cards (1,050,000-token context window, 128,000 max output tokens).
- `bedrock:ListFoundationModels` is no longer required, though still recommended. Without it, models are loaded from inference profiles only, and image input is enabled for every model; models that do not support images return an error when you attach one.
- Models without foundation model information now allow image input instead of disabling it.
- The missing model list permission message now names `bedrock:ListInferenceProfiles`.

## 1.0.0 (2026-09-29)

First release.

- Use Amazon Bedrock models in VS Code Chat through an AWS named profile (AWS IAM Identity Center / SSO supported), using only the `bedrock-runtime` Native ConverseStream API.
- Load available models from your AWS account, with geo or global inference profile routing and a Claude/GPT-only or all-models filter.
- Agent tool calling and image input for models that support them.
- Per-model thinking effort.
- The status bar shows this period's input and output tokens; the usage panel shows per-model request counts, tokens, and cost estimates, with price table updates, custom pricing, and a monthly reset schedule.
- Sign-in button for expired SSO sessions; `aws sso login` runs only when you select it.
- No telemetry, and no analytics data is sent to the author.
