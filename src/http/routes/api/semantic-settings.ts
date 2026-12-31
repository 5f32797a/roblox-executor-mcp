import type { IncomingMessage, ServerResponse } from "http";
import { clearAllSemanticIndexes } from "../../../semantic/vector-index.js";
import {
  loadSemanticSettings,
  saveSemanticSettings,
  toPublicSemanticSettings,
  type SemanticSettings,
  type SemanticSettingsInput,
} from "../../../semantic/settings.js";
import { readJsonBody } from "../../body.js";

function respondJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function embeddingConfigChanged(prev: SemanticSettings, next: SemanticSettings): boolean {
  if (prev.provider !== next.provider) return true;
  if (next.provider === "openai") {
    return (
      prev.openaiBaseUrl !== next.openaiBaseUrl ||
      prev.openaiModel !== next.openaiModel ||
      prev.openaiApiKey !== next.openaiApiKey
    );
  }
  return prev.ollamaBaseUrl !== next.ollamaBaseUrl || prev.ollamaModel !== next.ollamaModel;
}

export async function GET(_req: IncomingMessage, res: ServerResponse): Promise<void> {
  const settings = await loadSemanticSettings();
  respondJson(res, 200, toPublicSemanticSettings(settings));
}

export async function PUT(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const body = await readJsonBody<SemanticSettingsInput>(req);
    const previous = await loadSemanticSettings();
    const settings = await saveSemanticSettings(body);
    if (embeddingConfigChanged(previous, settings)) {
      clearAllSemanticIndexes();
    }

    respondJson(res, 200, toPublicSemanticSettings(settings));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid semantic settings.";
    respondJson(res, 400, { error: message });
  }
}

export async function DELETE(_req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const { clearPersistedEmbeddings } = await import("../../../semantic/embedding-cache.js");
    await clearPersistedEmbeddings();
    clearAllSemanticIndexes();

    respondJson(res, 200, { success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to clear embedding cache.";
    respondJson(res, 500, { error: message });
  }
}
