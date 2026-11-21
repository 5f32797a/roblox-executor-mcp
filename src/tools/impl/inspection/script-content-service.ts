import {
  GetResponseOfIdFromClient,
  SendArbitraryDataToClient,
} from "../../../bridge/handlers/shared/communication.js";
import {
  getScriptSourceIndex,
  type ScriptSourceStoreIdentity,
  type StoredScriptSource,
} from "../../../bridge/handlers/shared/script-source-store.js";
import { isLuaExpertInCooldown } from "../../../decompile/providers.js";

const SCRIPT_CONTENT_TIMEOUT_MS = 25_000;

export interface ResolveScriptContentInput {
  target: ScriptSourceStoreIdentity;
  scriptPath?: string;
  scriptGetterSource?: string;
  startLine?: number;
  endLine?: number;
  forceRefresh?: boolean;
}

export type ResolveScriptContentResult =
  | { readonly kind: "ok"; readonly text: string; readonly fromClient: boolean }
  | { readonly kind: "error"; readonly message: string };

export function formatSourceRange(source: string, startLine?: number, endLine?: number): string {
  if (startLine === undefined) return source;

  const lines = source.split(/\r?\n/);
  const totalLines = lines.length;
  const start = Math.max(1, Math.min(Math.floor(startLine), totalLines));
  const end =
    endLine === undefined
      ? totalLines
      : Math.max(start, Math.min(Math.floor(endLine), totalLines));

  return `-- Lines ${start}-${end} of ${totalLines}\n` + lines.slice(start - 1, end).join("\n");
}

function findStoredScript(
  scripts: StoredScriptSource[],
  scriptPath?: string,
  debugId?: string
): StoredScriptSource | undefined {
  if (debugId !== undefined) {
    return scripts.find((script) => script.debugId === debugId);
  }
  return scripts.find((script) => script.path === scriptPath);
}

export function buildScriptGetterSource(scriptPath: string): string {
  if (/^(?:game|workspace)(?:[.:[\]]|$)/.test(scriptPath)) {
    return `return ${scriptPath}`;
  }
  const segments = scriptPath.split(".").filter(Boolean);
  if (segments.length === 0) return `return ${scriptPath}`;
  const tableLiteral = segments.map((seg) => JSON.stringify(seg)).join(", ");
  return `local c = game; for i, s in ipairs({${tableLiteral}}) do if i == 1 then local ok, svc = pcall(c.GetService, c, s); c = (ok and svc) or c:FindFirstChild(s) else c = c and c:FindFirstChild(s) end end; return c`;
}

export async function resolveScriptContent(
  input: ResolveScriptContentInput
): Promise<ResolveScriptContentResult> {
  const { target, scriptPath, scriptGetterSource, startLine, endLine, forceRefresh = false } = input;
  const scriptProxyMatch = (scriptPath ?? scriptGetterSource ?? "").match(/^<ScriptProxy: (.+)>$/);

  let cachedFallback: StoredScriptSource | undefined;
  let shouldUpgradeFallback = false;

  if (scriptPath !== undefined) {
    const index = getScriptSourceIndex(target);
    const storedScript = findStoredScript(index.scripts, scriptPath, scriptProxyMatch?.[1]);

    if (storedScript && !forceRefresh) {
      if (storedScript.isFallback !== true) {
        return {
          kind: "ok",
          text: formatSourceRange(storedScript.source, startLine, endLine),
          fromClient: false,
        };
      }

      if (isLuaExpertInCooldown()) {
        return {
          kind: "ok",
          text: formatSourceRange(storedScript.source, startLine, endLine),
          fromClient: false,
        };
      }

      cachedFallback = storedScript;
      shouldUpgradeFallback = true;
    }
  }

  const data: Record<string, unknown> = scriptProxyMatch
    ? {
        debugId: scriptProxyMatch[1],
        startLine,
        endLine,
        ...(shouldUpgradeFallback ? { upgradeFallback: true } : {}),
        ...(forceRefresh ? { forceRefresh: true } : {}),
      }
    : {
        source:
          scriptGetterSource === undefined
            ? buildScriptGetterSource(scriptPath ?? "")
            : scriptGetterSource,
        startLine,
        endLine,
        ...(shouldUpgradeFallback ? { upgradeFallback: true } : {}),
        ...(forceRefresh ? { forceRefresh: true } : {}),
      };

  const fallbackOrError = (message: string): ResolveScriptContentResult => {
    if (cachedFallback) {
      return {
        kind: "ok",
        text: formatSourceRange(cachedFallback.source, startLine, endLine),
        fromClient: false,
      };
    }
    return { kind: "error", message };
  };

  const callId = SendArbitraryDataToClient("get-script-content", data, undefined, target.clientId);
  if (callId === null) return fallbackOrError("Failed to dispatch to client.");
  if (callId === "INVALID_CLIENT") return fallbackOrError("Invalid client.");

  const response = await GetResponseOfIdFromClient(callId, SCRIPT_CONTENT_TIMEOUT_MS);
  if (!response || response.output === undefined || response.error !== undefined) {
    return fallbackOrError(response?.error ?? "Failed to get script content.");
  }

  return {
    kind: "ok",
    text: String(response.output),
    fromClient: true,
  };
}
