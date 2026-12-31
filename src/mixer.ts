// Cuida das transições: nada começa a sumir ou é cortado de repente.
import { type Channel, positionAt } from "./core";
import type { Events, Voice } from "./voice";

/** Duração do fade, em milissegundos. */
export const FADE_MS = 2500;
/** Se o som novo não começar neste tempo, o antigo sai mesmo assim. */
const WAIT_MS = 8000;
const STEP_MS = 50;

interface Track {
  voice: Voice;
  sound: string;
  rev: number;
  loop: boolean;
  volume: number;
  /** 0 a 1: multiplica o volume escolhido. */
  gain: number;
  playing: boolean;
  timer?: ReturnType<typeof setInterval>;
  /** Na troca: o que ainda toca enquanto o novo não começa. */
  previous?: Track;
}

export interface Mixer {
  has(key: string, sound: string): boolean;
  /** `current` diz se esta voz ainda é a do canal; a que está saindo não deve mais avisar nada. */
  add(channel: Channel, create: (events: Pick<Events, "started">, current: () => boolean) => Voice): void;
  update(channel: Channel, volume: number): void;
  /** Tira de cena, com fade, os canais que não estão mais na lista. */
  keep(channels: Channel[]): void;
}

export function createMixer(): Mixer {
  const tracks = new Map<string, Track>();

  const apply = (t: Track) => t.voice.configure(t.loop, t.volume * t.gain);

  function ramp(t: Track, to: number, done?: () => void) {
    clearInterval(t.timer);
    const from = t.gain;
    const begin = Date.now();
    // Pelo relógio, para terminar na hora mesmo se o navegador atrasar os passos.
    t.timer = setInterval(() => {
      const progress = Math.min(1, (Date.now() - begin) / FADE_MS);
      t.gain = from + (to - from) * progress;
      apply(t);
      if (progress === 1) {
        clearInterval(t.timer);
        done?.();
      }
    }, STEP_MS);
  }

  function leave(t: Track) {
    if (t.previous) leave(t.previous);
    t.previous = undefined;
    const end = () => (clearInterval(t.timer), t.voice.destroy());
    if (t.gain > 0) ramp(t, 0, end);
    else end();
  }

  /** O som novo começou: sobe o volume dele e baixa o do anterior. */
  function crossfade(t: Track) {
    if (!t.previous) return;
    leave(t.previous);
    t.previous = undefined;
    ramp(t, 1);
  }

  return {
    has: (key, sound) => tracks.get(key)?.sound === sound,

    add(channel, create) {
      const old = tracks.get(channel.key);
      // Um som disparado no pad entra cheio; só a troca começa baixinho.
      const swapping = !!old && old.playing && channel.playing;
      if (old && !swapping) leave(old);
      let track: Track | undefined;
      const current = () => !!track && tracks.get(channel.key) === track;
      const voice = create({ started: () => current() && crossfade(track!) }, current);
      track = {
        voice,
        sound: channel.sound,
        rev: -1,
        loop: channel.loop,
        volume: 0,
        gain: swapping ? 0 : 1,
        playing: false,
        previous: swapping ? old : undefined,
      };
      tracks.set(channel.key, track);
      if (swapping) {
        const created = track;
        setTimeout(() => tracks.get(channel.key) === created && crossfade(created), WAIT_MS);
      }
    },

    update(channel, volume) {
      const t = tracks.get(channel.key);
      if (!t) return;
      t.loop = channel.loop;
      t.volume = volume;
      apply(t);
      const changed = t.rev !== channel.rev;
      const first = t.rev === -1;
      t.rev = channel.rev;
      if (!channel.playing) {
        if (!changed) return;
        if (t.previous) (leave(t.previous), (t.previous = undefined));
        if (t.playing) ramp(t, 0, () => t.voice.pause());
        else {
          t.voice.seek((duration) => positionAt(channel, Date.now(), duration));
          t.voice.pause();
          t.gain = 0;
        }
        t.playing = false;
        return;
      }
      const resuming = changed && !first && !t.playing;
      if (changed) t.voice.seek((duration) => positionAt(channel, Date.now(), duration));
      // Continuar depois de uma pausa (ou de um recarregamento pausado) também é suave.
      if (resuming || (first && t.gain === 0 && !t.previous)) ramp(t, 1);
      t.playing = true;
      t.voice.play();
    },

    keep(channels) {
      for (const [key, track] of tracks) {
        if (channels.some((c) => c.key === key)) continue;
        tracks.delete(key);
        leave(track);
      }
    },
  };
}
