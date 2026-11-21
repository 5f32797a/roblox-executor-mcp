import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  getActiveClientId,
  resolveTargetClient,
} from "../../../bridge/handlers/shared/registry.js";
import { INVALID_CLIENT_ERROR, NO_CLIENT_ERROR } from "../../errors.js";
import { isSecondaryRelay, relayToolToApi, tokensafe } from "../../factory.js";
import { resolveScriptContent } from "./script-content-service.js";

export default function register(server: McpServer): void {
  server.registerTool(
    "get-script-content",
    {
      title: "Get the content of a script in the Roblox Game Client",
      description:
        "Get decompiled source for a Roblox script by path, script proxy, or getter code. Use startLine/endLine for a focused range when the full script is large.",
      inputSchema: z.object({
        scriptGetterSource: z
          .string()
          .describe(
            "The code that fetches the script object from the game (should return a script object, and MUST be client-side only, will not work on Scripts with RunContext set to Server)"
          )
          .optional(),
        scriptPath: z
          .string()
          .describe(
            "The path to the script to get the content of. If passing a GC'd script proxy (e.g. <ScriptProxy: 1_316566>), use the literal angle brackets < > — do NOT HTML-encode them as &lt; or &gt;."
          )
          .optional(),
        startLine: z
          .number()
          .describe(
            "Optional start line number (1-based) to return only a range of lines from the decompiled script. If omitted, returns the full script."
          )
          .optional(),
        endLine: z
          .number()
          .describe(
            "Optional end line number (1-based, inclusive) to return only a range of lines. Defaults to end of script if startLine is set but endLine is omitted."
          )
          .optional(),
        forceRefresh: z
          .boolean()
          .describe(
            "Optional flag to force fresh decompilation via lua.expert v2, bypassing cached sources."
          )
          .optional(),
      }),
    },
    async ({ scriptGetterSource, scriptPath, startLine, endLine, forceRefresh }) => {
      if (isSecondaryRelay()) {
        return relayToolToApi(
          "get-script-content",
          {
            ...(scriptGetterSource !== undefined ? { scriptGetterSource } : {}),
            ...(scriptPath !== undefined ? { scriptPath } : {}),
            ...(startLine !== undefined ? { startLine } : {}),
            ...(endLine !== undefined ? { endLine } : {}),
            ...(forceRefresh === true ? { forceRefresh: true } : {}),
          },
          30_000
        );
      }

      if (scriptGetterSource === undefined && scriptPath === undefined) {
        return {
          content: [
            { type: "text" as const, text: "Must provide either scriptGetterSource or scriptPath." },
          ],
        };
      }
      if (scriptGetterSource !== undefined && scriptPath !== undefined) {
        return {
          content: [
            {
              type: "text" as const,
              text: "Must provide either scriptGetterSource or scriptPath, not both.",
            },
          ],
        };
      }

      const selectedClientId = getActiveClientId();
      const target = resolveTargetClient(selectedClientId);
      if (!target) {
        return selectedClientId ? INVALID_CLIENT_ERROR : NO_CLIENT_ERROR;
      }

      const outcome = await resolveScriptContent({
        target: {
          clientId: target.clientId,
          placeId: target.placeId,
          jobId: target.jobId,
        },
        scriptPath,
        scriptGetterSource,
        startLine,
        endLine,
        forceRefresh: forceRefresh === true,
      });

      if (outcome.kind === "error") {
        return {
          content: [{ type: "text" as const, text: outcome.message }],
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: outcome.fromClient ? tokensafe(outcome.text) : outcome.text,
          },
        ],
      };
    }
  );
}
