// Fica viva enquanto a sala está aberta, mesmo com o painel fechado: é aqui que o áudio toca.
import { type Channel, type SoundInfo, positionAt, stop } from "./core";
import { connect } from "./net";
import { openStore } from "./store";
import { fetchFiles, serveFiles } from "./transfer";

const net = await connect();
const store = await openStore(`mesa-de-som-${net.id}`);
const gm = net.role === "GM";

interface Voice {
  audio: HTMLAudioElement;
  sound: string;
  rev: number;
}
const voices = new Map<string, Voice>();
let channels: Channel[] = [];
let master = Number(localStorage.getItem("mesa-de-som/volume") ?? 1);
let blocked = false;
const missing = new Set<string>();
const urls = new Map<string, string>();
let warned = false;

const downloads = fetchFiles(net, store, () => void sync());
const serve = serveFiles(net, store);

function report() {
  void net.send({ type: "status", blocked, missing: missing.size }, "LOCAL");
}

async function source(channel: Channel): Promise<string | null> {
  if (channel.url) return channel.url;
  const known = urls.get(channel.sound);
  if (known) return known;
  const blob = (await store.get(channel.sound))?.blob;
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urls.set(channel.sound, url);
  return url;
}

function start(voice: Voice) {
  voice.audio.play().then(
    () => {
      if (blocked) ((blocked = false), report());
    },
    (error: DOMException) => {
      if (error.name !== "NotAllowedError") return;
      blocked = true;
      if (!warned) net.notify("Mesa de Som: o navegador bloqueou o áudio. Clique em qualquer lugar da sala para liberar.");
      warned = true;
      report();
    },
  );
}

function seek(voice: Voice, channel: Channel) {
  const apply = () => {
    const at = positionAt(channel, Date.now(), voice.audio.duration);
    if (Math.abs(voice.audio.currentTime - at) > 0.3) voice.audio.currentTime = at;
  };
  if (voice.audio.readyState >= 1) apply();
  else voice.audio.addEventListener("loadedmetadata", apply, { once: true });
}

let queue = Promise.resolve();
/** Uma sincronização por vez, para não criar o mesmo áudio duas vezes. */
function sync() {
  return (queue = queue.then(apply).catch(console.error));
}

async function apply() {
  for (const [key, voice] of voices) {
    const channel = channels.find((c) => c.key === key);
    if (!channel || channel.sound !== voice.sound) {
      voice.audio.pause();
      voice.audio.removeAttribute("src");
      voices.delete(key);
    }
  }
  missing.clear();
  for (const channel of channels) {
    let voice = voices.get(channel.key);
    if (!voice) {
      const src = await source(channel);
      if (!src) {
        missing.add(channel.sound);
        if (!gm) downloads.want(channel.sound, true);
        continue;
      }
      voice = { audio: new Audio(src), sound: channel.sound, rev: -1 };
      voices.set(channel.key, voice);
      const key = channel.key;
      voice.audio.addEventListener("ended", () => gm && void finished(key));
    }
    voice.audio.loop = channel.loop;
    voice.audio.volume = Math.min(1, Math.max(0, channel.volume * master));
    if (voice.rev !== channel.rev) {
      voice.rev = channel.rev;
      seek(voice, channel);
      if (!channel.playing) voice.audio.pause();
    }
    const over = !channel.loop && voice.audio.ended;
    if (channel.playing && voice.audio.paused && !over) start(voice);
  }
  report();
}

async function finished(key: string) {
  await net.setChannels(stop(await net.getChannels(), key));
}

async function sendIndex() {
  const sounds: SoundInfo[] = (await store.all()).map(({ id, name, size, url }) => ({ id, name, size, url }));
  const parts = Math.max(1, Math.ceil(sounds.length / 30));
  for (let part = 0; part < parts; part++)
    await net.send({ type: "index", part, parts, sounds: sounds.slice(part * 30, part * 30 + 30) }, "REMOTE");
}

/** Baixa a biblioteca inteira antes de precisar, para não faltar som na hora. */
async function prefetch(sounds: SoundInfo[]) {
  for (const sound of sounds) if (!sound.url && !(await store.get(sound.id))) downloads.want(sound.id);
}

net.onMessage((message, from) => {
  const local = from.connection === net.connection;
  if (local) {
    if (message.type === "volume") ((master = message.value), void sync());
    else if (message.type === "ask-status") report();
    else if (message.type === "library" && gm) void sendIndex();
  } else if (gm) {
    if (message.type === "hello") void sendIndex();
    else void serve(message, from).catch(console.error);
  } else if (from.role === "GM") {
    if (message.type === "index") void prefetch(message.sounds);
    else void downloads.handle(message, from).catch(console.error);
  }
});

net.onChannels((next) => ((channels = next), void sync()));
channels = await net.getChannels();
void sync();
if (gm) void sendIndex();
else void net.send({ type: "hello" }, "REMOTE");

// Retoma sozinho se o navegador liberar o áudio ou se um download tiver falhado.
setInterval(() => (blocked || missing.size > 0) && void sync(), 4000);
