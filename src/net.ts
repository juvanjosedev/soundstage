// Única parte que fala com o Owlbear. Fora dele, simula a sala entre abas/iframes da mesma origem.
import OBR from "@owlbear-rodeo/sdk";
import type { Channel, SoundInfo } from "./core";

const KEY = "com.juvanjosedev.mesa-de-som/channels";
const TOPIC = "com.juvanjosedev.mesa-de-som/message";

export type Message =
  // entre navegadores
  | { type: "hello" }
  | { type: "index"; sounds: SoundInfo[]; part: number; parts: number }
  | { type: "want"; id: string }
  | { type: "offer"; to: string; transfer: string; sound: string; sdp: string }
  | { type: "answer"; to: string; transfer: string; sdp: string }
  // entre o painel e a página de fundo do mesmo navegador
  | { type: "library" }
  | { type: "volume"; value: number }
  | { type: "ask-status" }
  | { type: "status"; blocked: boolean; missing: number };

export interface Peer {
  connection: string;
  role: "GM" | "PLAYER";
}

export interface Net {
  id: string;
  role: "GM" | "PLAYER";
  connection: string;
  getChannels(): Promise<Channel[]>;
  setChannels(channels: Channel[]): Promise<void>;
  onChannels(callback: (channels: Channel[]) => void): void;
  send(message: Message, where: "REMOTE" | "LOCAL"): Promise<void>;
  /** `from` vem da conexão, não do conteúdo da mensagem. */
  onMessage(callback: (message: Message, from: Peer) => void): void;
  notify(text: string): void;
}

const read = (metadata: Record<string, unknown>) => (metadata[KEY] as Channel[] | undefined) ?? [];

async function owlbear(): Promise<Net> {
  await new Promise<void>((done) => OBR.onReady(() => done()));
  const role = await OBR.player.getRole();
  const connection = await OBR.player.getConnectionId();
  return {
    id: OBR.player.id,
    role,
    connection,
    getChannels: async () => read(await OBR.room.getMetadata()),
    setChannels: (channels) => OBR.room.setMetadata({ [KEY]: channels }),
    onChannels: (callback) => void OBR.room.onMetadataChange((m) => callback(read(m))),
    send: (message, destination) => OBR.broadcast.sendMessage(TOPIC, message, { destination }),
    onMessage: (callback) =>
      void OBR.broadcast.onMessage(TOPIC, async (event) => {
        const from =
          event.connectionId === connection
            ? { connection, role }
            : (await OBR.party.getPlayers()).map((p) => ({ connection: p.connectionId, role: p.role })).find((p) => p.connection === event.connectionId);
        if (from) callback(event.data as Message, from);
      }),
    notify: (text) => void OBR.notification.show(text, "WARNING"),
  };
}

function demo(): Net {
  const role = new URLSearchParams(location.search).get("role") === "player" ? "PLAYER" : "GM";
  const id = role === "GM" ? "gm" : "player";
  const bus = new BroadcastChannel(TOPIC);
  const get = () => JSON.parse(localStorage.getItem(KEY) ?? "[]") as Channel[];
  const onState: ((c: Channel[]) => void)[] = [];
  window.addEventListener("storage", (e) => e.key === KEY && onState.forEach((l) => l(get())));
  return {
    id,
    role,
    connection: id,
    getChannels: async () => get(),
    setChannels: async (channels) => {
      localStorage.setItem(KEY, JSON.stringify(channels));
      onState.forEach((l) => l(channels));
    },
    onChannels: (callback) => void onState.push(callback),
    send: async (message, where) => bus.postMessage({ message, where, from: { connection: id, role } }),
    onMessage: (callback) =>
      bus.addEventListener("message", ({ data }) => {
        if ((data.from.connection === id) === (data.where === "LOCAL")) callback(data.message, data.from);
      }),
    notify: (text) => console.warn(text),
  };
}

export const connect = async (): Promise<Net> => (OBR.isAvailable ? owlbear() : demo());
