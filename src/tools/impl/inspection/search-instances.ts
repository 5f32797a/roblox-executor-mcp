import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  readCachedHierarchy,
  readCachedRemotes,
  resolveCachedPlaceDir,
} from "../../../bridge/handlers/shared/place-export-store.js";
import { describeResponse, sendAndWait, toolTextResponse } from "../../factory.js";
import { maxOutputCharsSchema } from "../../schemas.js";
import { resolveOfflinePlaceId } from "./script-sources.js";

interface CachedNode {
  name?: string;
  className?: string;
  children?: CachedNode[];
}

function flattenCachedHierarchy(
  hierarchy: Record<string, unknown> | null,
  root: string
): Array<{ path: string; name: string; className: string }> {
  if (!hierarchy) return [];
  const normalizedRoot = root.trim().replace(/^game\.?/, "");
  const out: Array<{ path: string; name: string; className: string }> = [];
  const visit = (node: CachedNode, currentPath: string) => {
    const className = typeof node.className === "string" ? node.className : "Instance";
    const name = typeof node.name === "string" ? node.name : currentPath.split(".").pop() || "Instance";
    if (!normalizedRoot || currentPath === `game.${normalizedRoot}` || currentPath.startsWith(`game.${normalizedRoot}.`)) {
      out.push({ path: currentPath, name, className });
    }
    if (!Array.isArray(node.children)) return;
    for (const child of node.children) {
      if (!child || typeof child !== "object") continue;
      const childName = typeof child.name === "string" ? child.name : "Instance";
      visit(child, `${currentPath}.${childName}`);
    }
  };
  for (const [serviceName, value] of Object.entries(hierarchy)) {
    if (!value || typeof value !== "object") continue;
    visit(value as CachedNode, `game.${serviceName}`);
  }
  return out;
}

function matchesOfflineSelector(
  item: { path: string; name: string; className: string },
  selector: string
): boolean {
  const parts = selector.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return true;
  return parts.some((part) => {
    const nameMatch = /#([A-Za-z0-9_]+)/.exec(part)?.[1];
    const classToken = part.replace(/#[A-Za-z0-9_]+/g, "").replace(/\[[^\]]+\]/g, "").replace(/\.[A-Za-z0-9_]+/g, "").trim();
    if (nameMatch && item.name.toLowerCase() !== nameMatch.toLowerCase()) return false;
    if (classToken && item.className.toLowerCase() !== classToken.toLowerCase()) {
      return item.className.toLowerCase().includes(classToken.toLowerCase()) ||
        item.name.toLowerCase().includes(classToken.toLowerCase());
    }
    return Boolean(nameMatch || classToken);
  });
}

export default function register(server: McpServer): void {
  server.registerTool(
    "search-instances",
    {
      title: "Search for instances in the game",
      description:
        "Search Roblox instances with QueryDescendants selector syntax, or search cached hierarchy.json and remotes.json offline when placeId is specified or pinned.",
      inputSchema: z.object({
        selector: z
          .string()
          .describe(
            "QueryDescendants selector. Supports class (Part), tag (.Tagged), name (#HumanoidRootPart), property ([CanCollide = false]), attribute ([$QuestId]), combinators (> >>), OR (,), :not(), :has(). Chain for AND, e.g. Part.Tagged[Anchored = false]."
          ),
        root: z
          .string()
          .describe(
            "The root instance to search from (e.g., 'game.Workspace', 'game.ReplicatedStorage'). Defaults to 'game' if not specified."
          )
          .optional()
          .default("game"),
        limit: z
          .number()
          .describe("Maximum number of results to return (default: 20, to avoid overwhelming output)")
          .optional()
          .default(20),
        placeId: z
          .number()
          .int()
          .positive()
          .describe("Optional cached placeId to search offline from persistent places/ export.")
          .optional(),
        maxOutputChars: maxOutputCharsSchema,
      }),
    },
    async ({ selector, root, limit, placeId, maxOutputChars }) => {
      const offlinePlaceId = await resolveOfflinePlaceId(placeId);
      if (offlinePlaceId !== null) {
        const placeDir = await resolveCachedPlaceDir(offlinePlaceId);
        if (!placeDir) {
          return toolTextResponse(
            `Cached place not found: place:${offlinePlaceId}. Use list-clients to see available cached places.`,
            {},
            true
          );
        }
        const [hierarchy, remotes] = await Promise.all([
          readCachedHierarchy(offlinePlaceId),
          readCachedRemotes(offlinePlaceId),
        ]);
        const normalizedRoot = root.trim().replace(/^game\.?/, "");
        const seen = new Set<string>();
        const candidates: Array<{ path: string; name: string; className: string }> = [];
        for (const remote of remotes) {
          const fullPath = remote.path.startsWith("game.") ? remote.path : `game.${remote.path}`;
          if (normalizedRoot && fullPath !== `game.${normalizedRoot}` && !fullPath.startsWith(`game.${normalizedRoot}.`)) {
            continue;
          }
          const name = fullPath.split(".").pop() || fullPath;
          const key = `${fullPath}|${remote.className}`;
          if (seen.has(key)) continue;
          seen.add(key);
          candidates.push({ path: fullPath, name, className: remote.className });
        }
        for (const node of flattenCachedHierarchy(hierarchy, root)) {
          const key = `${node.path}|${node.className}`;
          if (seen.has(key)) continue;
          seen.add(key);
          candidates.push(node);
        }
        const cap = Number.isFinite(limit) ? Math.min(200, Math.max(1, Math.floor(limit))) : 20;
        const hits = candidates.filter((item) => matchesOfflineSelector(item, selector)).slice(0, cap);
        const body =
          hits.length === 0
            ? `[CACHED place:${offlinePlaceId}] 0 matches for "${selector}" under ${root}`
            : `[CACHED place:${offlinePlaceId}] ${hits.length} match(es) for "${selector}" under ${root}\n` +
              hits.map((h) => `${h.className} | ${h.path}`).join("\n");
        return toolTextResponse(body, { maxOutputChars });
      }

      return sendAndWait({
        type: "search-instances",
        data: { selector, root, limit },
        maxOutputChars,
        stampClient: true,
        truncationHint: "Rerun search-instances with a narrower selector, tighter root, or lower limit.",
        failureMessage: (response) =>
          "Failed to search instances: " + describeResponse(response),
      });
    }
  );
}
