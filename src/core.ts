// Regras puras do soundboard: sem Owlbear, DOM ou armazenamento.

export interface SoundInfo {
  id: string;
  name: string;
  /** Sons por link não precisam ser transferidos. */
  url?: string;
  size: number;
}

/** Um som que está na mesa (tocando ou pausado). Vários podem coexistir. */
export interface Channel {
  key: string;
  sound: string;
  name: string;
  url?: string;
  playing: boolean;
  loop: boolean;
  volume: number;
  /** Segundos já tocados no instante `at`. */
  position: number;
  at: number;
  /** Muda quando é preciso reposicionar o áudio (tocar, pausar, trocar). */
  rev: number;
}

export const LIMITS = { channels: 12, name: 100, url: 500, fileBytes: 30 * 1024 * 1024 };

export const uid = () => Math.random().toString(36).slice(2, 10);

export function positionAt(channel: Channel, now: number, duration = NaN): number {
  const elapsed = channel.playing ? Math.max(0, now - channel.at) / 1000 : 0;
  const position = channel.position + elapsed;
  if (!Number.isFinite(duration) || duration <= 0) return position;
  return channel.loop ? position % duration : Math.min(position, duration);
}

const channelFor = (sound: SoundInfo, now: number, base: Partial<Channel> = {}): Channel => ({
  key: uid(),
  loop: false,
  volume: 0.8,
  ...base,
  sound: sound.id,
  name: sound.name.slice(0, LIMITS.name),
  url: sound.url,
  playing: true,
  position: 0,
  at: now,
  rev: (base.rev ?? 0) + 1,
});

export function play(channels: Channel[], sound: SoundInfo, now: number): Channel[] {
  return channels.length >= LIMITS.channels ? channels : [...channels, channelFor(sound, now)];
}

/** Substitui o som de um canal, mantendo volume e repetição. */
export function swap(channels: Channel[], key: string, sound: SoundInfo, now: number): Channel[] {
  return channels.map((c) => (c.key === key ? channelFor(sound, now, c) : c));
}

export function setPlaying(channels: Channel[], key: string, playing: boolean, now: number): Channel[] {
  return channels.map((c) =>
    c.key === key && c.playing !== playing ? { ...c, playing, position: positionAt(c, now), at: now, rev: c.rev + 1 } : c,
  );
}

export function patch(channels: Channel[], key: string, change: Partial<Pick<Channel, "loop" | "volume">>): Channel[] {
  return channels.map((c) => (c.key === key ? { ...c, ...change } : c));
}

export const stop = (channels: Channel[], key: string) => channels.filter((c) => c.key !== key);

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Busca sem diferenciar acentos ou maiúsculas; todas as palavras precisam aparecer. */
export function search<T extends { name: string }>(sounds: T[], query: string): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return sounds.filter((s) => words.every((w) => plain(s.name).includes(w)));
}
