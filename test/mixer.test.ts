import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Channel, play, setPlaying, swap } from "../src/core";
import { FADE_MS, createMixer } from "../src/mixer";

function fake() {
  const log = { volume: -1, playing: false, destroyed: false, start: () => {}, current: () => false };
  const create = ({ started }: { started(): void }, current: () => boolean) => {
    log.start = started;
    log.current = current;
    return {
      configure: (_loop: boolean, volume: number) => void (log.volume = volume),
      seek: () => {},
      play: () => void (log.playing = true),
      pause: () => void (log.playing = false),
      destroy: () => void ((log.destroyed = true), (log.playing = false)),
    };
  };
  return { log, create };
}

const rain = { id: "1", name: "Chuva", size: 0 };
const tavern = { id: "2", name: "Taverna", size: 0 };

describe("transições", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function start() {
    const mixer = createMixer();
    const first = fake();
    let channels: Channel[] = play([], rain, Date.now());
    const show = () => (mixer.keep(channels), mixer.update(channels[0], 0.8));
    mixer.add(channels[0], first.create);
    show();
    return { mixer, first, get: () => channels, set: (next: Channel[]) => (channels = next), show };
  }

  it("um som disparado no pad entra no volume cheio", () => {
    const { first } = start();
    expect(first.log).toMatchObject({ volume: 0.8, playing: true });
  });

  it("parar faz o volume cair aos poucos antes de remover", () => {
    const { mixer, first } = start();
    mixer.keep([]);
    vi.advanceTimersByTime(FADE_MS / 2);
    expect(first.log.volume).toBeCloseTo(0.4, 1);
    expect(first.log.destroyed).toBe(false);
    vi.advanceTimersByTime(FADE_MS);
    expect(first.log.destroyed).toBe(true);
  });

  it("na troca, o antigo só começa a sumir quando o novo começa a tocar", () => {
    const { mixer, first, get, set, show } = start();
    const second = fake();
    set(swap(get(), get()[0].key, tavern, Date.now()));
    mixer.add(get()[0], second.create);
    show();
    vi.advanceTimersByTime(1000);
    expect(first.log.volume).toBe(0.8);
    expect(second.log).toMatchObject({ volume: 0, playing: true });
    second.log.start();
    vi.advanceTimersByTime(FADE_MS / 2);
    expect(first.log.volume).toBeCloseTo(0.4, 1);
    expect(second.log.volume).toBeCloseTo(0.4, 1);
    vi.advanceTimersByTime(FADE_MS);
    expect(first.log.destroyed).toBe(true);
    expect(second.log.volume).toBe(0.8);
  });

  it("a voz que está saindo deixa de responder pelo canal", () => {
    const { mixer, first, get, set, show } = start();
    expect(first.log.current()).toBe(true);
    const second = fake();
    set(swap(get(), get()[0].key, tavern, Date.now()));
    mixer.add(get()[0], second.create);
    show();
    expect(first.log.current()).toBe(false);
    expect(second.log.current()).toBe(true);
  });

  it("parar no meio de uma pausa continua o fade, sem cortar", () => {
    const { mixer, first, get, set, show } = start();
    set(setPlaying(get(), get()[0].key, false, Date.now()));
    show();
    vi.advanceTimersByTime(FADE_MS / 2);
    mixer.keep([]);
    expect(first.log.destroyed).toBe(false);
    vi.advanceTimersByTime(FADE_MS + 100);
    expect(first.log.destroyed).toBe(true);
  });

  it("pausar e continuar também são suaves", () => {
    const { first, get, set, show } = start();
    set(setPlaying(get(), get()[0].key, false, Date.now()));
    show();
    vi.advanceTimersByTime(FADE_MS / 2);
    expect(first.log.playing).toBe(true);
    vi.advanceTimersByTime(FADE_MS);
    expect(first.log).toMatchObject({ volume: 0, playing: false });
    set(setPlaying(get(), get()[0].key, true, Date.now()));
    show();
    vi.advanceTimersByTime(FADE_MS / 2);
    expect(first.log.volume).toBeCloseTo(0.4, 1);
    vi.advanceTimersByTime(FADE_MS);
    expect(first.log.volume).toBe(0.8);
  });
});
