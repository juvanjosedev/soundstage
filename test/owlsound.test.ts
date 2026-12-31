import { describe, expect, it } from "vitest";
import { pack, unpack } from "../src/backup";
import { parseOwlSound } from "../src/owlsound";
import { youtubeId } from "../src/youtube";

const backup = JSON.stringify({
  folders: [{ id: "f1", name: "Luta" }],
  sounds: [
    { id: "a", name: "Chefe final", type: "youtube", videoId: "abcdefghijk", start: 0, folderId: "f1" },
    { id: "b", name: "Outro tipo", type: "arquivo", folderId: "f1" },
    { id: "c", name: "Sem pasta", type: "youtube", videoId: "ABCDEFGHIJ_", start: 0 },
  ],
});

describe("backup do OwlSound", () => {
  it("traz sons do YouTube com suas pastas e conta o que não entende", () => {
    const { sounds, skipped } = parseOwlSound(backup);
    expect(skipped).toBe(1);
    expect(sounds).toEqual([
      { id: "a", name: "Chefe final", url: "https://www.youtube.com/watch?v=abcdefghijk", folder: "Luta", size: 0 },
      { id: "c", name: "Sem pasta", url: "https://www.youtube.com/watch?v=ABCDEFGHIJ_", folder: undefined, size: 0 },
    ]);
  });

  it("recusa outros arquivos", () => {
    expect(() => parseOwlSound("{")).toThrow("não é um backup");
    expect(() => parseOwlSound('{"sounds":[]}')).toThrow("não é um backup");
  });

  it("a pasta continua depois de salvar e restaurar a cópia", async () => {
    const [sound] = await unpack(pack(parseOwlSound(backup).sounds));
    expect(sound.folder).toBe("Luta");
  });

  it("reconhece os formatos de link do YouTube", () => {
    for (const url of [
      "https://youtu.be/abcdefghijk?t=5",
      "https://www.youtube.com/watch?v=abcdefghijk&list=x",
      "https://music.youtube.com/watch?v=abcdefghijk",
      "https://youtube.com/shorts/abcdefghijk",
    ])
      expect(youtubeId(url)).toBe("abcdefghijk");
    expect(youtubeId("https://exemplo.com/watch?v=abcdefghijk")).toBeNull();
    expect(youtubeId("https://exemplo.com/som.mp3")).toBeNull();
  });
});
