# Personal AI Request Router

A stateless TypeScript API for Vercel: Gemini models in your configured order, then Puter.js, then free OpenRouter models. Send a prompt by URL or send conversation history as JSON. It does not edit files or run commands.

## Local setup

Use **Node.js 22** (`nvm use` if available).

```sh
npm ci
cp .env.example .env.local
# Edit .env.local with your credentials and ordered model lists.
npm run dev
```

Set at least one provider's credential **and** nonempty model list. Keys and tokens stay on the server. Missing provider configuration disables that provider. No model is selected implicitly.

| Variable | Meaning |
| --- | --- |
| `GEMINI_API_KEY` | Google AI Studio project API key |
| `GEMINI_MODELS` | Comma-separated Gemini model IDs, fastest preferred model first |
| `PUTER_AUTH_TOKEN` | Your Puter account token |
| `PUTER_MODELS` | Comma-separated Puter model IDs, in fallback order |
| `OPENROUTER_API_KEY` | OpenRouter API key (server-only) |
| `OPENROUTER_MODELS` | Ordered free OpenRouter model IDs; paid IDs are excluded |
| `PORT` | Local server port, default 3000 |

The example Gemini order uses model IDs listed in Google's [current model catalog](https://ai.google.dev/gemini-api/docs/models), checked December 11, 2026. This confirms published IDs, **not your project's access or free quota**. Verify and adjust the list in [AI Studio](https://aistudio.google.com/rate-limit). Quotas change and can be shared across models; changing API keys within a project does not create new quota. The router does not rotate accounts or keys.

For free-only operation, use a Gemini project without paid billing and Puter account controls that prevent paid usage. The router cannot determine billing eligibility from a model ID or guarantee zero charges. Puter's [user-pays model](https://docs.puter.com/user-pays-model/) consumes the token owner's allowance. The example Puter order is `deepseek/deepseek-v4.1-flash-1017`, `openai/gpt-6-luna`, `anthropic/claude-haiku-5-5`, `recursive/flint-v1.1:free`, then `meta/muse-ember-1.1:free`. GPT Luna and Claude Haiku add lightweight OpenAI and Anthropic options through Puter, using the same Puter token and account allowance; separate OpenAI/Anthropic API keys are unnecessary. These model IDs were verified in the [Puter catalog](https://developer.puter.com/ai/models/). DeepSeek Flash is the first coding fallback and consumes your account allowance: its [model page](https://developer.puter.com/ai/deepseek/deepseek-v4.1-flash-1017/) lists $0.12 per million input tokens and $0.48 per million output tokens. It can be tried using the included free allowance; free integration does not mean unlimited zero-priced inference. Flint and Ember are listed at $0 per million input/output tokens in the [Puter model catalog](https://developer.puter.com/ai/models/), checked December 11, 2026. Availability and rate limits still depend on the account and provider. To stay free-only, configure the Puter account to prevent paid usage; this router cannot enforce account billing settings.

### Gemini coding model order

The configured order follows your supplied AI Studio allowance snapshot, with speed and request allowance first. These are account-specific limits, not guarantees or independent quota pools.

| Order | Model ID | RPM | Input TPM | RPD |
| --- | --- | --- | --- | --- |
| 1 | `gemini-3.5-flash-lite` | 15 | 250K | 500 |
| 2 | `gemini-3.1-flash-lite` | 15 | 250K | 500 |
| 3 | `gemini-3.6-flash` | 5 | 250K | 20 |
| 4 | `gemini-3.8-flash` | 5 | 250K | 20 |
| 5 | `gemini-4-hydrogen` | 5 | 250K | 20 |
| 6 | `gemini-3-flash-preview` | 5 | 250K | 20 |

The higher-allowance Flash-Lite models handle routine code questions first. Flash and Hydrogen add coding-capable alternatives; the preview model comes last because availability can change. Preview model requests use `v1beta`; stable models use `v1`. Gemini 2.5 Flash-Lite was removed after the live API reported it unavailable to new users. The router then tries your Puter list. Zero-quota models and specialized audio, image, Live, embedding, robotics, decisions, and agent endpoints are excluded. Gemma is also excluded from the default chain because it needs separate compatibility handling for system instructions and has a much smaller token allowance. No quota counts are hardcoded into the router; actual upstream quota errors drive fallback.

### Puter browser usage versus server usage

The browser example on [Puter's documentation homepage](https://docs.puter.com/) needs no manually supplied API key or token: Puter.js handles the user's browser sign-in/session. That session is not automatically available to a Vercel function. This project's JSON API runs in Node.js, where [Puter documents initializing with an account token](https://docs.puter.com/supported-platforms/#nodejs).

A browser-only integration could use `puter.ai.chat(prompt, { model: 'gpt-6-luna' })` directly after browser authentication, but it would execute in the visiting browser rather than provide an unattended server fallback for curl or other API callers. See the [chat documentation](https://docs.puter.com/AI/chat/) for model examples and [`listModels()`](https://docs.puter.com/AI/listModels/) for model discovery. Model availability does not establish a free allowance.

### Puter token setup

On your own computer, run the SDK's documented browser login helper. It opens a login page and prints the token locally:

```sh
node --input-type=module -e 'import { getAuthToken } from "@heyputer/puter.js/src/init.cjs"; console.log(await getAuthToken());'
```

Copy the token into `PUTER_AUTH_TOKEN` in `.env.local` and later into Vercel's environment variables. Treat it as a password; do not commit it or place it in a URL. Renew it locally if authentication expires. See [Puter's Node.js setup](https://docs.puter.com/supported-platforms/). Set `PUTER_MODELS` using model IDs available to your account from [Puter's model catalog](https://developer.puter.com/ai/models/).

## Calling the API

Open this URL (replace the origin after deployment):

```text
http://localhost:3000/api/chat?chat=Explain%20TypeScript%20generics
```

```sh
curl --get 'http://localhost:3000/api/chat' \
  --data-urlencode 'chat=Write a TypeScript binary search function'

curl 'http://localhost:3000/api/chat' \
  -H 'Content-Type: application/json' \
  -d '{"chat":"Explain this code:\nconst x = 1;"}'

curl 'http://localhost:3000/api/chat?format=text' \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"system","content":"You are a coding assistant."},{"role":"user","content":"Explain recursion"},{"role":"assistant","content":"A function calls itself."},{"role":"user","content":"Show a TypeScript example"}]}'
```

Core success fields (quota metadata is described below):

```json
{"response":"The answer...","provider":"gemini","model":"your-selected-model"}
```

Use `format=text` in the query or POST body for only the answer. GET requires one `chat` query parameter. POST requires exactly one of `chat` or `messages` in its JSON body. Formats supplied in both places must agree. Text messages support `system`, `user`, and `assistant`; system messages must come first, and history must include a user message. Limits: 200 messages, 1 MB of JSON input. Prefer POST for code: URLs have deployment/browser length limits and appear in browser history and access logs.

Errors always return JSON, even in text mode:

```json
{"error":{"code":"PROVIDERS_EXHAUSTED","message":"All configured models are unavailable or exhausted."}}
```

| HTTP | Codes |
| --- | --- |
| 400 | `INVALID_INPUT`, `PROVIDER_INVALID_INPUT` |
| 405 / 413 / 415 | `METHOD_NOT_ALLOWED`, `INPUT_TOO_LARGE`, `UNSUPPORTED_MEDIA_TYPE` |
| 422 | `SAFETY_REFUSAL` |
| 499 | `CANCELLED` (caller disconnected) |
| 503 | `CONFIGURATION_ERROR`, `PROVIDERS_EXHAUSTED` |
| 504 | `TIMEOUT` |
| 500 | `INTERNAL_ERROR` |

## List and select models

`GET /api/models` lists every model enabled by server credentials and model lists, in automatic fallback order. It does not make AI calls or verify current availability. Each entry includes `code`, `model` (the native ID), `provider`, `fallbackOrder`, and `configuredLimits` (RPM/RPD snapshot or `null`). No credentials are returned.

```sh
curl 'http://localhost:3000/api/models'
curl --get 'http://localhost:3000/api/chat' \
  --data-urlencode 'chat=Write a TypeScript debounce function' \
  --data-urlencode 'model=puter:openai/gpt-6-luna'
curl 'http://localhost:3000/api/chat' \
  -H 'Content-Type: application/json' \
  -d '{"chat":"Explain closures","model":"gemini:gemini-3.5-flash-lite"}'
```

Use the exact `code` from the catalog. A native model ID also works if it uniquely identifies a configured option. For POST, `model` may be in the JSON body or query; values must agree if both are supplied. A selected model is tried exclusively: provider failures and cooldowns return errors instead of silently switching models. Omit `model` to retain automatic fallback. Unsupported IDs return HTTP 400 `UNKNOWN_MODEL`; ambiguous native IDs return HTTP 400 `AMBIGUOUS_MODEL`. The endpoint accepts only configured models, not arbitrary upstream IDs. Model selection works with history and `format=text` too.

Example catalog entry:

```json
{"code":"gemini:gemini-3.5-flash-lite","model":"gemini-3.5-flash-lite","provider":"gemini","fallbackOrder":1,"configuredLimits":{"rpm":15,"rpd":500}}
```

## Remaining quota in responses

JSON responses now include `quota` for configured Gemini models. It reports `requestsPerMinute` and `requestsPerDay`, each with `limit`, `observed`, and `estimatedRemaining`. Limits come from your AI Studio snapshot in `src/quota.ts`. Each attempted request is counted conservatively, including failed attempts. Daily counts reset at midnight Pacific time; minute counts use a rolling 60-second window.

These are explicitly labeled `source: "local-estimate"` and `scope: "instance"`. They are not provider-reported balances: other clients, shared model quotas, Vercel parallel instances, cold starts, and redeploys prevent accurate account-wide counting. Counts start with this instance's first tracked attempt (`trackedSince`). Treat estimated remaining values as an approximate upper bound, not a promise of available capacity. They do not change routing or quota enforcement. `remainingInputTokens` is `null` because this implementation does not track token allowance. Puter and unknown models return `quota: null`, meaning unknown, not unlimited. Plain-text responses remain answer-only.

For example, the first request observed by a new instance for a 500-RPD/15-RPM model reports estimated remaining values of 499/day and 14/minute, even if other clients already consumed quota. Use [AI Studio](https://aistudio.google.com/rate-limit) for project-wide monitoring. Persistent shared tracking would require additional storage and would still exclude requests made outside this service.

## Fallback behavior

Each configured model gets at most one attempt per request. Quota failures, temporary errors, missing models, and attempt timeouts advance to the next model. Invalid credentials skip the remaining models for that provider. Invalid input and explicit safety refusals stop fallback. Natural-language refusals without provider safety metadata are returned as ordinary answers.

Provider retry delays create per-model cooldown hints, returned as `Retry-After` if the chain is exhausted. The router tries other models immediately rather than waiting on an exhausted one. Cooldowns are best effort within one warm instance; cold starts and parallel instances can retry independently. There is no persistent quota database.

The overall generation deadline is 240 seconds, with at most 45 seconds per attempt. Abort signals are passed to both SDK transports on timeout or disconnect. Cancellation cannot guarantee the upstream provider stops generation or consumption already in progress. Responses are buffered and never cached. Attempt logs contain only provider, configured model, status category, and duration; no prompt, response, credential, or raw provider diagnostic is logged by this application.

## Deploy to Vercel

1. Push this project to your Git repository and import it into Vercel, or run `npx vercel` from this directory.
2. Select **Other** as the framework preset, **Node.js 22.x**, build command `npm run build`, and use `public` as the output directory (configured in `vercel.json`). It contains a minimal API landing page. Functions are served from `api/`; `dist/` is only TypeScript build verification output.
3. Add credentials and model lists as Vercel environment variables for the intended environments. Do not upload `.env.local`.
4. Deploy and call `https://YOUR-PROJECT.vercel.app/api/chat?chat=Hello`.

`vercel.json` reserves 300 seconds for the function and includes installed runtime dependencies. Puter's initializer is loaded with native Node require to preserve runtime file paths. An npm override pins its `open` dependency to CommonJS-compatible 8.4.2: the SDK's initializer requires that module, and Vercel rejects requiring the newer ESM-only release. The browser-opening helper is not invoked on the server. Vercel must use Fluid compute for the documented Hobby duration; see [function limits](https://vercel.com/docs/functions/limitations). The endpoint uses Vercel's Web Standard `fetch` export and enables `supportsCancellation` so disconnects propagate through `Request.signal`.

There is no application authentication, as requested. The deployed endpoint is publicly callable and consumes your configured allowance. Vercel deployment protection, if enabled on your account, may separately restrict access.

## Verification and future work

```sh
npm run typecheck
npm test
npm run build
```

Tests mock provider requests and exercise validation, history preservation, model/provider fallback, credentials, safety, cooldowns, deadlines, cancellation, and error sanitization. Live smoke testing requires your credentials and consumes allowance. Deploying or live provider testing is not part of the offline checks.

Provider adapters implement `Provider` in `src/types.ts`, making a later browser worker possible. Browser automation, UI, streaming, databases, and OpenAI-compatible endpoints are deferred.

## OpenRouter fallback

OpenRouter is tried after all configured Gemini and Puter models. The defaults, checked against the live OpenRouter catalog on December 11, 2026, are `recursive/flint-v1.1:free` (coding-agent specialist, first choice for this workload), `meta/muse-ember-1.1:free` (lightweight coding/chat alternative), then `nvidia/nemotron-3-ultra-550b-a55b:free` (reasoning and planning alternative). This is a workload-based selection, not a universal benchmark ranking. See [Flint](https://openrouter.ai/recursive/flint-v1.1:free), [Muse Ember](https://openrouter.ai/meta/muse-ember-1.1:free), and [Nemotron Ultra](https://openrouter.ai/nvidia/nemotron-3-ultra-550b-a55b:free).

Set `OPENROUTER_API_KEY` and `OPENROUTER_MODELS` locally and in the Vercel production environment. Only `:free` IDs are included in this provider's catalog and sent upstream; there is no automatic fallback to paid model IDs. Free model availability and account-wide request caps still apply. See [OpenRouter limits](https://openrouter.ai/docs/api/reference/limits). OpenRouter quota metadata is `null` because an account-wide remaining free-request balance is not tracked locally.

Use `model=openrouter:recursive/flint-v1.1:free` or `model=openrouter:nvidia/nemotron-3-ultra-550b-a55b:free` to select an OpenRouter model explicitly. Because Puter also exposes Flint and Muse Ember, use provider-qualified codes from `/api/models` to avoid ambiguity. The request history, deadlines, cancellation, safety handling, and Retry-After cooldown behavior remain shared with the other adapters.
