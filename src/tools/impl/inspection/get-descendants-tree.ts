import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  readCachedHierarchy,
  resolveCachedPlaceDir,
} from "../../../bridge/handlers/shared/place-export-store.js";
import { describeResponse, sendAndWait, toolTextResponse } from "../../factory.js";
import { maxOutputCharsSchema } from "../../schemas.js";
import { resolveOfflinePlaceId } from "./script-sources.js";

interface CachedTreeNode {
  name?: string;
  className?: string;
  childCount?: number;
  truncatedAt?: number;
  children?: CachedTreeNode[];
}

function findCachedSubtree(
  hierarchy: Record<string, unknown>,
  root: string
): CachedTreeNode | Record<string, unknown> | null {
  const cleaned = root.trim().replace(/^game\.?/, "");
  if (!cleaned) return hierarchy;
  const parts = cleaned.split(".").filter(Boolean);
  const service = parts[0];
  if (!service || !(service in hierarchy)) return null;
  let current = hierarchy[service] as CachedTreeNode | undefined;
  for (let i = 1; i < parts.length; i += 1) {
    if (!current || !Array.isArray(current.children)) return null;
    current = current.children.find((child) => child?.name === parts[i]);
  }
  return current ?? null;
}

function summarizeSubtree(node: CachedTreeNode): { nodeCount: number; classCounts: Record<string, number> } {
  const classCounts: Record<string, number> = {};
  let nodeCount = 0;
  const visit = (n: CachedTreeNode) => {
    nodeCount += 1;
    const cls = typeof n.className === "string" ? n.className : "Instance";
    classCounts[cls] = (classCounts[cls] || 0) + 1;
    if (Array.isArray(n.children)) {
      for (const child of n.children) {
        if (child && typeof child === "object") visit(child);
      }
    }
  };
  visit(node);
  return { nodeCount, classCounts };
}

function trimCachedNode(
  node: CachedTreeNode,
  depth: number,
  maxDepth: number,
  maxChildren: number,
  classFilter?: string
): CachedTreeNode | null {
  const filter = classFilter?.trim().toLowerCase();
  const children =
    depth < maxDepth && Array.isArray(node.children)
      ? node.children
          .slice(0, maxChildren)
          .map((child) => trimCachedNode(child, depth + 1, maxDepth, maxChildren, filter))
          .filter((child): child is CachedTreeNode => child !== null)
      : undefined;
  const selfMatches = !filter || (node.className || "").toLowerCase() === filter;
  if (!selfMatches && (!children || children.length === 0)) return null;
  return {
    ...(node.name ? { name: node.name } : {}),
    ...(node.className ? { className: node.className } : {}),
    ...(node.childCount !== undefined ? { childCount: node.childCount } : {}),
    ...(node.truncatedAt !== undefined ? { truncatedAt: node.truncatedAt } : {}),
    ...(children && children.length > 0 ? { children } : {}),
  };
}

export default function register(server: McpServer): void {
  server.registerTool(
    "get-descendants-tree",
    {
      title: "Get the descendants tree of a Roblox instance",
      description:
        "Explore the structure under a Roblox instance (or cached hierarchy.json offline when placeId is specified or pinned). Defaults to a compact summary.",
      inputSchema: z.object({
        root: z
          .string()
          .describe(
            "The instance path to get the tree from (e.g., 'game.Workspace', 'game.Workspace.CurrentRooms')"
          ),
        maxDepth: z
          .number()
          .describe(
            "Maximum depth to traverse (default: 2, max: 5). Higher values return more detail but larger output."
          )
          .optional()
          .default(2),
        classFilter: z
          .string()
          .describe(
            "Optional class name filter — only show instances that IsA this class (e.g., 'BasePart', 'Model'). Leave empty to show all."
          )
          .optional(),
        maxChildren: z
          .number()
          .describe(
            "Maximum number of children to show per node (default: 20, max: 30). Prevents overwhelming output for large containers."
          )
          .optional()
          .default(20),
        summaryOnly: z
          .boolean()
          .describe("When true (default), return compact child counts and class counts instead of the full tree. Set false only when you need the actual hierarchy.")
          .optional()
          .default(true),
        placeId: z
          .number()
          .int()
          .positive()
          .describe("Optional cached placeId to read offline from persistent places/ export.")
          .optional(),
        maxOutputChars: maxOutputCharsSchema,
      }),
    },
    async ({ root, maxDepth, classFilter, maxChildren, summaryOnly, placeId, maxOutputChars }) => {
      const offlinePlaceId = await resolveOfflinePlaceId(placeId);
      if (offlinePlaceId !== null) {
        const placeDir = await resolveCachedPlaceDir(offlinePlaceId);
        const hierarchy = await readCachedHierarchy(offlinePlaceId);
        if (!placeDir || !hierarchy) {
          return toolTextResponse(
            `Cached hierarchy not found for place:${offlinePlaceId}.`,
            {},
            true
          );
        }
        const subtree = findCachedSubtree(hierarchy, root);
        if (!subtree) {
          return toolTextResponse(
            `Root "${root}" not found in cached hierarchy for place:${offlinePlaceId}.`,
            {},
            true
          );
        }
        const depthCap = Math.min(5, Math.max(0, Math.floor(maxDepth)));
        const childCap = Math.min(30, Math.max(1, Math.floor(maxChildren)));
        if (summaryOnly) {
          if (root.trim().replace(/^game\.?/, "") === "") {
            const summary = Object.fromEntries(
              Object.entries(hierarchy).map(([service, node]) => [
                service,
                summarizeSubtree(node as CachedTreeNode),
              ])
            );
            return toolTextResponse(
              `[CACHED place:${offlinePlaceId}]\n` + JSON.stringify(summary, null, 2),
              { maxOutputChars }
            );
          }
          return toolTextResponse(
            `[CACHED place:${offlinePlaceId}]\n` +
              JSON.stringify(summarizeSubtree(subtree as CachedTreeNode), null, 2),
            { maxOutputChars }
          );
        }
        if (root.trim().replace(/^game\.?/, "") === "") {
          const trimmed = Object.fromEntries(
            Object.entries(hierarchy).map(([service, node]) => [
              service,
              trimCachedNode(node as CachedTreeNode, 0, depthCap, childCap, classFilter),
            ])
          );
          return toolTextResponse(
            `[CACHED place:${offlinePlaceId}]\n` + JSON.stringify(trimmed, null, 2),
            { maxOutputChars }
          );
        }
        const trimmed = trimCachedNode(
          subtree as CachedTreeNode,
          0,
          depthCap,
          childCap,
          classFilter
        );
        return toolTextResponse(
          `[CACHED place:${offlinePlaceId}]\n` + JSON.stringify(trimmed, null, 2),
          { maxOutputChars }
        );
      }

      return sendAndWait({
        type: "get-descendants-tree",
        data: { root, maxDepth, classFilter: classFilter || "", maxChildren, summaryOnly },
        maxOutputChars,
        stampClient: true,
        truncationHint: "Rerun get-descendants-tree with summaryOnly=true, lower maxDepth, lower maxChildren, or a classFilter.",
        failureMessage: (response) =>
          "Failed to get descendants tree: " + describeResponse(response),
      });
    }
  );
}
