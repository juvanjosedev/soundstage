// Biblioteca inteira em um único arquivo, para não depender só do armazenamento do navegador.
// Formato: marca, tamanho do índice (4 bytes), índice em JSON e os áudios em sequência.
import { LIMITS } from "./core";
import type { Sound } from "./store";

const MAGIC = "MESASOM1";

interface Entry {
  id: string;
  name: string;
  url?: string;
  folder?: string;
  size: number;
  type: string;
}

export function pack(sounds: Sound[]): Blob {
  const entries: Entry[] = sounds.map((s) => ({ id: s.id, name: s.name, url: s.url, folder: s.folder, size: s.blob?.size ?? 0, type: s.blob?.type ?? "" }));
  const index = new TextEncoder().encode(JSON.stringify(entries));
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, index.length);
  return new Blob([MAGIC, length.buffer, index, ...sounds.flatMap((s) => (s.blob ? [s.blob] : []))]);
}

export async function unpack(file: Blob): Promise<Sound[]> {
  const invalid = new Error("Este arquivo não é uma cópia válida da Mesa de Som.");
  const start = MAGIC.length + 4;
  if (file.size < start || (await file.slice(0, MAGIC.length).text()) !== MAGIC) throw invalid;
  const length = new DataView(await file.slice(MAGIC.length, start).arrayBuffer()).getUint32(0);
  let entries: Entry[];
  try {
    entries = JSON.parse(await file.slice(start, start + length).text());
  } catch {
    throw invalid;
  }
  let at = start + length;
  return entries.map(({ id, name, url, folder, size, type }) => {
    if (typeof id !== "string" || typeof name !== "string" || (url && !url.startsWith("https://"))) throw invalid;
    const sound: Sound = { id, name: name.slice(0, LIMITS.name), url, size };
    if (typeof folder === "string") sound.folder = folder.slice(0, LIMITS.name);
    if (!url) {
      if (at + size > file.size) throw invalid; // cópia incompleta
      sound.blob = file.slice(at, at + size, type);
      at += size;
    }
    return sound;
  });
}
