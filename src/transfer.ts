// Envia arquivos do mestre direto para cada jogador (WebRTC).
// O Owlbear só carrega o "aperto de mão"; o áudio não passa por nenhum servidor nosso.
import { LIMITS, uid } from "./core";
import type { Message, Net, Peer } from "./net";
import type { Sound, Store } from "./store";

const CHUNK = 16 * 1024;
const TIMEOUT = 30_000; // sem receber nada por este tempo, desiste
const TRIES = 3;
const config: RTCConfiguration = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

async function describe(pc: RTCPeerConnection): Promise<string> {
  await pc.setLocalDescription();
  // Espera os endereços e manda tudo de uma vez.
  await new Promise<void>((done) => {
    const check = () => pc.iceGatheringState === "complete" && done();
    pc.addEventListener("icegatheringstatechange", check);
    setTimeout(done, 2500);
    check();
  });
  return pc.localDescription!.sdp;
}

async function sendFile(channel: RTCDataChannel, sound: Sound) {
  const bytes = await sound.blob!.arrayBuffer();
  channel.send(JSON.stringify({ id: sound.id, name: sound.name, size: bytes.byteLength, type: sound.blob!.type }));
  channel.bufferedAmountLowThreshold = CHUNK * 8;
  for (let at = 0; at < bytes.byteLength; at += CHUNK) {
    if (channel.bufferedAmount > CHUNK * 32)
      await new Promise((go) => channel.addEventListener("bufferedamountlow", go, { once: true }));
    channel.send(bytes.slice(at, at + CHUNK));
  }
}

/** Lado do mestre: responde a pedidos de arquivo. */
export function serveFiles(net: Net, store: Store) {
  const pending = new Map<string, RTCPeerConnection>();
  return async (message: Message, from: Peer) => {
    if (message.type === "want") {
      const sound = await store.get(message.id);
      if (!sound?.blob) return;
      const transfer = uid();
      const pc = new RTCPeerConnection(config);
      pending.set(transfer, pc);
      const close = () => (pending.delete(transfer), pc.close());
      setTimeout(close, 15 * 60_000); // rede de segurança: o normal é fechar ao terminar
      const channel = pc.createDataChannel("file");
      channel.onopen = () => void sendFile(channel, sound).catch(close);
      channel.onclose = close;
      // O jogador fecha a conexão quando termina de receber.
      pc.onconnectionstatechange = () => (pc.connectionState === "failed" || pc.connectionState === "disconnected") && close();
      await net.send({ type: "offer", to: from.connection, transfer, sound: sound.id, sdp: await describe(pc) }, "REMOTE");
    } else if (message.type === "answer" && message.to === net.connection) {
      await pending.get(message.transfer)?.setRemoteDescription({ type: "answer", sdp: message.sdp });
    }
  };
}

/** Lado do jogador: pede um arquivo por vez. */
export function fetchFiles(net: Net, store: Store, onDone: () => void) {
  const queue: string[] = [];
  type Job = { id: string; finish: (ok: boolean) => void; alive: () => void; pc?: RTCPeerConnection };
  const failures = new Map<string, number>();
  let current = null as Job | null;

  function next() {
    if (current || !queue.length) return;
    const id = queue.shift()!;
    let timer = setTimeout(() => job.finish(false), TIMEOUT);
    const job: Job = {
      id,
      alive: () => {
        clearTimeout(timer);
        timer = setTimeout(() => job.finish(false), TIMEOUT);
      },
      finish: (ok) => {
        if (current !== job) return;
        clearTimeout(timer);
        job.pc?.close();
        current = null;
        if (ok) (failures.delete(id), onDone());
        else {
          const count = (failures.get(id) ?? 0) + 1;
          failures.set(id, count);
          if (count < TRIES) queue.push(id);
        }
        next();
      },
    };
    current = job;
    void net.send({ type: "want", id }, "REMOTE");
  }

  return {
    async want(id: string, urgent = false) {
      if (current?.id === id || (await store.get(id))) return;
      if (current?.id === id) return;
      const at = queue.indexOf(id);
      if (at >= 0) {
        if (!urgent) return;
        queue.splice(at, 1);
      }
      urgent ? queue.unshift(id) : queue.push(id);
      next();
    },
    async handle(message: Message, from: Peer) {
      if (message.type !== "offer" || message.to !== net.connection || from.role !== "GM" || !current || message.sound !== current.id) return;
      const job = current;
      const pc = (job.pc = new RTCPeerConnection(config));
      pc.ondatachannel = ({ channel }) => {
        let header: { id: string; name: string; size: number; type: string } | null = null;
        const parts: ArrayBuffer[] = [];
        let received = 0;
        channel.binaryType = "arraybuffer";
        channel.onmessage = async ({ data }) => {
          if (typeof data === "string") {
            header = JSON.parse(data);
            if (header!.id !== job.id || header!.size > LIMITS.fileBytes) job.finish(false);
            return;
          }
          job.alive();
          parts.push(data);
          received += data.byteLength;
          if (header && received >= header.size) {
            const { id, name, size, type } = header;
            await store.put({ id, name, size, blob: new Blob(parts, { type }) });
            job.finish(true);
          }
        };
      };
      await pc.setRemoteDescription({ type: "offer", sdp: message.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await new Promise<void>((done) => {
        pc.addEventListener("icegatheringstatechange", () => pc.iceGatheringState === "complete" && done());
        setTimeout(done, 2500);
      });
      await net.send({ type: "answer", to: from.connection, transfer: message.transfer, sdp: pc.localDescription!.sdp }, "REMOTE");
    },
  };
}
