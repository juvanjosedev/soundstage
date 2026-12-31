import { describe, expect, it } from "vitest";
import { pack, unpack } from "../src/backup";

const sounds = [
  { id: "1", name: "Chuva", size: 3, blob: new Blob(["abc"], { type: "audio/wav" }) },
  { id: "2", name: "Link", size: 0, url: "https://exemplo.com/a.mp3" },
  { id: "3", name: "Trovão", size: 2, blob: new Blob(["de"], { type: "audio/mpeg" }) },
];

describe("cópia da biblioteca", () => {
  it("restaura nomes, links e o conteúdo de cada áudio", async () => {
    const restored = await unpack(pack(sounds));
    expect(restored.map((s) => [s.id, s.name, s.url])).toEqual(sounds.map((s) => [s.id, s.name, s.url]));
    expect(await restored[0].blob!.text()).toBe("abc");
    expect(await restored[2].blob!.text()).toBe("de");
    expect(restored[2].blob!.type).toBe("audio/mpeg");
  });

  it("recusa arquivo estranho ou cortado", async () => {
    await expect(unpack(new Blob(["qualquer coisa aqui"]))).rejects.toThrow("não é uma cópia");
    const whole = pack(sounds);
    await expect(unpack(whole.slice(0, whole.size - 1))).rejects.toThrow("não é uma cópia");
  });
});
