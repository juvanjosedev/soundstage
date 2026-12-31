// Sons do YouTube: cada um usa o player oficial, escondido na página de fundo.

const ID = /^[\w-]{11}$/;

/** Devolve o id do vídeo se o endereço for do YouTube. */
export function youtubeId(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  const id =
    host === "youtu.be"
      ? parts[0]
      : host === "youtube.com"
        ? (url.searchParams.get("v") ?? (["shorts", "live", "embed"].includes(parts[0]) ? parts[1] : null))
        : null;
  return id && ID.test(id) ? id : null;
}

export const youtubeUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
export const isVideoId = (id: unknown): id is string => typeof id === "string" && ID.test(id);
