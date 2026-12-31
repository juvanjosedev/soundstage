// Lê o backup em JSON da extensão OwlSound (pastas e sons do YouTube).
import { LIMITS } from "./core";
import type { Sound } from "./store";
import { isVideoId, youtubeId, youtubeUrl } from "./youtube";

export interface Imported {
  sounds: Sound[];
  /** Itens de um tipo que não sabemos tocar. */
  skipped: number;
}

export function parseOwlSound(text: string): Imported {
  const invalid = new Error("Este JSON não é um backup de sons reconhecido.");
  let data: { folders?: unknown; sounds?: unknown };
  try {
    data = JSON.parse(text);
  } catch {
    throw invalid;
  }
  if (!Array.isArray(data?.sounds)) throw invalid;
  const folders = new Map<unknown, string>(
    (Array.isArray(data.folders) ? data.folders : []).map((f) => [f?.id, String(f?.name ?? "").slice(0, LIMITS.name)]),
  );
  const sounds: Sound[] = [];
  let skipped = 0;
  for (const item of data.sounds) {
    const video = isVideoId(item?.videoId) ? item.videoId : typeof item?.url === "string" ? youtubeId(item.url) : null;
    if (!video || typeof item.id !== "string") {
      skipped++;
      continue;
    }
    sounds.push({
      id: item.id,
      name: String(item.name || "Sem nome").slice(0, LIMITS.name),
      url: youtubeUrl(video),
      folder: folders.get(item.folderId) || undefined,
      size: 0,
    });
  }
  if (!sounds.length) throw invalid;
  return { sounds, skipped };
}
