/**
 * TokenPlus provider —— API Key 登录后自动同步模型目录，走 OpenAI Chat Completions 兼容接口。
 *
 * 用法：
 *   /login tokenplus                     保存 API Key（~/.pi/agent/auth.json）
 *   /logout tokenplus                    删除已保存的 key
 *   pi auth login tokenplus --api-key    CLI 等价入口
 *   pi auth check --provider tokenplus   检查是否就绪
 *   export TOKENPLUS_API_KEY=sk-...      环境变量（已保存的 key 优先）
 *
 * 模型目录：GET /v1/models（按 API Key 所属项目过滤），缓存到 models-store.json；
 * 每次 session_start 后台刷新；/tp-models-refresh 手动强制刷新。
 */
import {
	createProvider,
	envApiKeyAuth,
	openAICompletionsApi,
	type Model,
	type RefreshModelsContext,
} from "@earendil-works/pi-ai/compat";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const PROVIDER_ID = "tokenplus";
const PROVIDER_NAME = "TokenPlus";
const BASE_URL = "https://api.tokenplus.cn/v1";
const MODELS_URL = `${BASE_URL}/models`;
const ENV_API_KEY = "TOKENPLUS_API_KEY";

/** 目录缺 context_length 时的保守兜底。 */
const DEFAULT_CONTEXT_WINDOW = 128_000;
/** 目录未提供最大输出时的统一默认；可用 models.json modelOverrides 覆盖。 */
const DEFAULT_MAX_TOKENS = 8_192;
/** 单页拉取上限（接口最大 1000）。 */
const PAGE_LIMIT = 1_000;

type TokenPlusModel = Model<"openai-completions">;

interface TokenPlusModelEntry {
	id?: string;
	name?: string;
	context_length?: number;
	architecture?: {
		input_modalities?: string[];
		output_modalities?: string[];
	};
	supported_parameters?: string[];
}

interface TokenPlusModelsPayload {
	object?: string;
	data?: TokenPlusModelEntry[];
	total_count?: number;
	links?: { next?: string };
}

function resolveApiKey(context: RefreshModelsContext): string | undefined {
	const stored = context.credential?.type === "api_key" ? context.credential.key : undefined;
	return stored ?? process.env[ENV_API_KEY];
}

function supportsReasoningParameters(parameters: readonly string[]): boolean {
	for (const name of parameters) {
		if (name === "reasoning_effort" || name === "thinking" || name === "enable_thinking") return true;
	}
	return false;
}

function hasImageInput(entry: TokenPlusModelEntry): boolean {
	const modalities = entry.architecture?.input_modalities ?? [];
	for (const modality of modalities) {
		if (modality.toLowerCase() === "image") return true;
	}
	return false;
}

/** 单条目录 → Pi chat model。 */
function modelFromEntry(entry: TokenPlusModelEntry, id: string): TokenPlusModel {
	const supported = entry.supported_parameters ?? [];
	const reasoning = supportsReasoningParameters(supported);
	return {
		id,
		api: "openai-completions",
		provider: PROVIDER_ID,
		baseUrl: BASE_URL,
		name: entry.name?.trim() || id,
		reasoning,
		input: hasImageInput(entry) ? ["text", "image"] : ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow:
			typeof entry.context_length === "number" && entry.context_length > 0
				? entry.context_length
				: DEFAULT_CONTEXT_WINDOW,
		maxTokens: DEFAULT_MAX_TOKENS,
		compat: {
			supportsStore: false,
			supportsDeveloperRole: false,
			maxTokensField: "max_tokens",
			supportsReasoningEffort: reasoning,
			thinkingFormat: "openai",
		},
	};
}

/** 分页拉取当前 Key 可用的文本输出 chat 模型。 */
async function fetchModelCatalog(context: RefreshModelsContext): Promise<TokenPlusModel[]> {
	const apiKey = resolveApiKey(context);
	if (!apiKey) {
		throw new Error("TokenPlus API key is not configured");
	}

	const seen = new Set<string>();
	const models: TokenPlusModel[] = [];
	let offset = 0;

	for (;;) {
		const url = new URL(MODELS_URL);
		url.searchParams.set("output_modalities", "text");
		url.searchParams.set("limit", String(PAGE_LIMIT));
		url.searchParams.set("offset", String(offset));

		const response = await fetch(url, {
			headers: { accept: "application/json", authorization: `Bearer ${apiKey}` },
			signal: context.signal,
		});
		if (!response.ok) {
			const body = await response.text();
			throw new Error(`TokenPlus /v1/models: HTTP ${response.status}${body ? `: ${body.slice(0, 200)}` : ""}`);
		}

		const payload = (await response.json()) as TokenPlusModelsPayload;
		const page = payload.data ?? [];
		for (const entry of page) {
			const id = entry.id?.trim();
			if (!id || seen.has(id)) continue;
			seen.add(id);
			models.push(modelFromEntry(entry, id));
		}

		const total = payload.total_count;
		if (page.length === 0) break;
		if (typeof total === "number" && models.length >= total) break;
		if (page.length < PAGE_LIMIT) break;
		offset += page.length;
	}

	if (models.length === 0) {
		throw new Error("TokenPlus /v1/models returned no chat models");
	}
	return models;
}

async function refreshCatalog(context: RefreshModelsContext): Promise<TokenPlusModel[]> {
	if (!context.allowNetwork) return [];
	return fetchModelCatalog(context);
}

export default function (pi: ExtensionAPI) {
	pi.registerProvider(
		createProvider({
			id: PROVIDER_ID,
			name: PROVIDER_NAME,
			baseUrl: BASE_URL,
			auth: {
				apiKey: envApiKeyAuth(`${PROVIDER_NAME} API key`, [ENV_API_KEY]),
			},
			models: [],
			api: openAICompletionsApi(),
			fetchModels: refreshCatalog,
		}),
	);

	pi.on("session_start", (_event, ctx) => {
		if (!ctx.modelRegistry.getProvider(PROVIDER_ID)) return;
		void ctx.modelRegistry.refresh({ force: true, providers: [PROVIDER_ID] }).catch(() => {
			// 保留 models-store.json 缓存目录。
		});
	});

	pi.registerCommand("tp-models-refresh", {
		description: "强制刷新 TokenPlus 模型目录",
		handler: async (_args, ctx) => {
			try {
				const result = await ctx.modelRegistry.refresh({
					force: true,
					providers: [PROVIDER_ID],
				});
				const error = [...result.errors.entries()][0];
				if (error) {
					ctx.ui.notify(`TokenPlus 目录刷新失败（保留缓存）：${error[1].message}`, "error");
				} else if (result.aborted) {
					ctx.ui.notify("TokenPlus 目录刷新超时，保留缓存", "warning");
				} else {
					const count = ctx.modelRegistry.getModelsOfType("chat", PROVIDER_ID).length;
					ctx.ui.notify(`TokenPlus 目录已刷新：${count} 个 chat 模型`, "info");
				}
			} catch (error_) {
				ctx.ui.notify(
					`TokenPlus 目录刷新失败（保留缓存）：${
						error_ instanceof Error ? error_.message : String(error_)
					}`,
					"error",
				);
			}
		},
	});
}