import type { IncomingMessage, ServerResponse } from "http";

const VALID_USER_ID = /^[1-9]\d{0,19}$/;

function isSafeRobloxThumbnailUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" && /\.rbxcdn\.com$/i.test(parsed.hostname);
  } catch {
    return false;
  }
}

export async function GET(_req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const userId = url.searchParams.get("userId")?.trim() ?? "";
  if (!VALID_USER_ID.test(userId)) {
    res.writeHead(400);
    res.end("Invalid userId");
    return;
  }

  try {
    const robloxRes = await fetch(
      `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${encodeURIComponent(userId)}&size=150x150&format=Png&isCircular=false`,
      { signal: AbortSignal.timeout(10_000) }
    );
    if (!robloxRes.ok) {
      res.writeHead(502);
      res.end("Failed to fetch thumbnail");
      return;
    }
    const json = (await robloxRes.json()) as { data?: { imageUrl?: string }[] };
    const imageUrl = json.data?.[0]?.imageUrl;
    if (typeof imageUrl === "string" && isSafeRobloxThumbnailUrl(imageUrl)) {
      res.writeHead(302, { Location: imageUrl, "Cache-Control": "public, max-age=300" });
      res.end();
    } else if (imageUrl) {
      res.writeHead(502);
      res.end("Untrusted thumbnail URL");
    } else {
      res.writeHead(404);
      res.end("No thumbnail found");
    }
  } catch {
    res.writeHead(502);
    res.end("Failed to fetch thumbnail");
  }
}
