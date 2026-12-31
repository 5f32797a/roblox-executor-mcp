import type { IncomingMessage, ServerResponse } from "http";
import { testEmbeddingProvider } from "../../../../semantic/embeddings.js";
import {
  loadSemanticSettings,
  normalizeOpenAIBaseUrl,
  normalizeOllamaBaseUrl,
  type SemanticSettings,
  type SemanticSettingsInput,
} from "../../../../semantic/settings.js";
import { readJsonBody } from "../../../body.js";

function respondJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function mergeSettings(settings: SemanticSettings, input: SemanticSettingsInput): SemanticSettings {
  const provider =
    input.provider === "openai" || input.provider === "ollama" ? input.provider : settings.provider;
  const savedOpenaiBaseUrl = normalizeOpenAIBaseUrl(
    settings.openaiBaseUrl,
    "https://api.openai.com/v1"
  );
  const requestedOpenaiBaseUrl =
    typeof input.openaiBaseUrl === "string" && input.openaiBaseUrl.trim()
      ? normalizeOpenAIBaseUrl(input.openaiBaseUrl, savedOpenaiBaseUrl)
      : savedOpenaiBaseUrl;
  const hasExplicitKey = typeof input.openaiApiKey === "string";
  const providedKey = hasExplicitKey ? (input.openaiApiKey as string).trim() : "";

  if (
    provider === "openai" &&
    requestedOpenaiBaseUrl !== savedOpenaiBaseUrl &&
    !providedKey
  ) {
    throw new Error(
      "Provide an API key explicitly when testing a different OpenAI-compatible base URL."
    );
  }

  return {
    enabled: typeof input.enabled === "boolean" ? input.enabled : settings.enabled,
    provider,
    openaiApiKey: hasExplicitKey ? providedKey : settings.openaiApiKey,
    openaiBaseUrl: requestedOpenaiBaseUrl,
    openaiModel:
      typeof input.openaiModel === "string" && input.openaiModel.trim()
        ? input.openaiModel.trim()
        : settings.openaiModel,
    ollamaBaseUrl:
      typeof input.ollamaBaseUrl === "string" && input.ollamaBaseUrl.trim()
        ? normalizeOllamaBaseUrl(input.ollamaBaseUrl, settings.ollamaBaseUrl)
        : settings.ollamaBaseUrl,
    ollamaModel:
      typeof input.ollamaModel === "string" && input.ollamaModel.trim()
        ? input.ollamaModel.trim()
        : settings.ollamaModel,
    saveEmbeddingsToDisk:
      typeof input.saveEmbeddingsToDisk === "boolean"
        ? input.saveEmbeddingsToDisk
        : settings.saveEmbeddingsToDisk,
  };
}

export async function POST(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const input = await readJsonBody<SemanticSettingsInput>(req);
    const settings = mergeSettings(await loadSemanticSettings(), input);
    const result = await testEmbeddingProvider(settings);

    respondJson(res, 200, { ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Semantic provider test failed.";
    respondJson(res, 400, { ok: false, error: message });
  }
}
