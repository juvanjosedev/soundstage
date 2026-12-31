import { describe, expect, it } from "vitest";
import { LIMITS, patch, play, positionAt, search, setPlaying, stop, swap } from "../src/core";

const chuva = { id: "1", name: "Chuva Forte", size: 1 };
const taverna = { id: "2", name: "Música da Taverna", size: 1 };

describe("mesa de som", () => {
  it("toca vários sons ao mesmo tempo, até o limite", () => {
    let channels = play(play([], chuva, 0), taverna, 0);
    expect(channels.map((c) => c.sound)).toEqual(["1", "2"]);
    for (let i = 0; i < 30; i++) channels = play(channels, chuva, 0);
    expect(channels).toHaveLength(LIMITS.channels);
  });

  it("pausar guarda a posição e continuar parte dela", () => {
    let channels = play([], chuva, 1000);
    const { key } = channels[0];
    channels = setPlaying(channels, key, false, 6000);
    expect(positionAt(channels[0], 99_000)).toBe(5);
    channels = setPlaying(channels, key, true, 10_000);
    expect(positionAt(channels[0], 12_000)).toBe(7);
  });

  it("repetição dá a volta no fim do áudio", () => {
    const [channel] = patch(play([], chuva, 0), "x", {});
    expect(positionAt({ ...channel, loop: true }, 25_000, 10)).toBe(5);
    expect(positionAt(channel, 25_000, 10)).toBe(10);
  });

  it("trocar mantém o canal e o volume; parar remove", () => {
    let channels = play([], chuva, 0);
    const { key, rev } = channels[0];
    channels = swap(patch(channels, key, { volume: 0.3, loop: true }), key, taverna, 500);
    expect(channels[0]).toMatchObject({ key, sound: "2", volume: 0.3, loop: true, position: 0 });
    expect(channels[0].rev).toBeGreaterThan(rev);
    expect(stop(channels, key)).toEqual([]);
  });

  it("pesquisa sem acentos e por várias palavras", () => {
    expect(search([chuva, taverna], "musica tav")).toEqual([taverna]);
    expect(search([chuva, taverna], "")).toHaveLength(2);
    expect(search([chuva, taverna], "dragão")).toEqual([]);
  });
});
