// Fica viva enquanto a sala está aberta, mesmo com o painel fechado: é aqui que o áudio toca.
import { type Channel, type SoundInfo, positionAt, stop } from "./core";
import { connect } from "./net";
import { openStore } from "./store";
import { type Voice, createVoice } from "./voice";
import { fetchFiles, serveFiles } from "./transfer";

const net = await connect();
const store = await openStore(`mesa-de-som-${net.id}`);
const gm = net.role === "GM";

interface Slot {
  voice: Voice;
  sound: string;
  rev: number;
}
const voices = new Map<string, Slot>();
/** Canais cujo navegador recusou tocar. */
const refused = new Set<string>();
let channels: Channel[] = [];
let master = Number(localStorage.getItem("mesa-de-som/volume") ?? 1);
const missing = new Set<string>();
const urls = new Map<string, string>();
let warned = false;

const downloads = fetchFiles(net, store, () => void sync());
const serve = serveFiles(net, store);

function report() {
  void net.send({ type: "status", blocked: refused.size > 0, missing: missing.size }, "LOCAL");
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

function setBlocked(key: string, blocked: boolean) {
  if (blocked === refused.has(key)) return;
  blocked ? refused.add(key) : refused.delete(key);
  if (blocked && !warned) net.notify("Mesa de Som: o navegador bloqueou o áudio. Clique em qualquer lugar da sala para liberar.");
  warned ||= blocked;
  report();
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
      voice.voice.destroy();
      voices.delete(key);
      refused.delete(key);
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
      const key = channel.key;
      const name = channel.name;
      const created = createVoice(src, {
        ended: () => gm && void finished(key),
        blocked: (value) => setBlocked(key, value),
        failed: () => gm && net.notify(`Mesa de Som: não foi possível tocar “${name}”. O vídeo ou link pode não permitir.`),
      });
      voice = { voice: created, sound: channel.sound, rev: -1 };
      voices.set(key, voice);
    }
    voice.voice.configure(channel.loop, Math.min(1, Math.max(0, channel.volume * master)));
    if (voice.rev !== channel.rev) {
      voice.rev = channel.rev;
      voice.voice.seek((duration) => positionAt(channel, Date.now(), duration));
      if (!channel.playing) voice.voice.pause();
    }
    if (channel.playing) voice.voice.play();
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
setInterval(() => (refused.size > 0 || missing.size > 0) && void sync(), 4000);
