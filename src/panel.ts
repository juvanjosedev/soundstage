import "./style.css";
import { el } from "./dom";
import { pack, unpack } from "./backup";
import { parseOwlSound } from "./owlsound";
import { youtubeId } from "./youtube";
import { type Channel, type SoundInfo, LIMITS, patch, play, search, setPlaying, stop, swap, uid } from "./core";
import { connect } from "./net";
import { type Sound, openStore } from "./store";

const net = await connect();
const store = await openStore(`mesa-de-som-${net.id}`);
const gm = net.role === "GM";
const app = document.querySelector<HTMLElement>("#app")!;

let channels = await net.getChannels();
let sounds: Sound[] = gm ? await store.all() : [];
let query = "";
let folder = "";
let master = Number(localStorage.getItem("mesa-de-som/volume") ?? 1);

const button = (textContent: string, onclick: () => void, className = "") =>
  el("button", { type: "button", textContent, onclick, className });

const slider = (value: number, label: string, onchange: (v: number) => void) => {
  const input = el("input", { type: "range", min: "0", max: "1", step: "0.05", value: String(value) });
  input.setAttribute("aria-label", label);
  input.onchange = () => onchange(Number(input.value));
  return input;
};

let writing = Promise.resolve();
/** Todos os cliques partem do estado mais recente da sala. */
function update(change: (current: Channel[]) => Channel[]) {
  writing = writing.then(async () => net.setChannels(change(await net.getChannels()))).catch((e) => void showError(e));
}

const problem = el("p", { className: "warn", role: "alert" } as Partial<HTMLParagraphElement>);
const showError = (error: unknown) => (problem.textContent = error instanceof Error ? error.message : String(error));

// --- montagem única: os campos não perdem o foco quando a lista muda ---
const status = el("p", { className: "warn" });
const playing = el("ul", { className: "playing" });
const folders = el("select", {});
folders.setAttribute("aria-label", "Pasta");
folders.onchange = () => ((folder = folders.value), renderLibrary());
const notice = el("p", { className: "note" });
const library = el("ul", { className: "library" });
const masterRow = el(
  "label",
  { className: "row" },
  "Seu volume",
  slider(master, "Seu volume", (v) => {
    master = v;
    localStorage.setItem("mesa-de-som/volume", String(v));
    void net.send({ type: "volume", value: v }, "LOCAL");
  }),
);
app.append(el("h1", { textContent: "Mesa de Som" }), masterRow, status, problem, el("h2", { textContent: "Tocando agora" }), playing);

if (gm) {
  const files = el("input", { type: "file", accept: "audio/*", multiple: true, hidden: true });
  files.onchange = () => void importFiles([...(files.files ?? [])]).then(() => (files.value = ""));
  const linkName = el("input", { placeholder: "Nome", maxLength: LIMITS.name, required: true });
  const linkUrl = el("input", { placeholder: "Link do YouTube ou de um áudio", type: "url", maxLength: LIMITS.url, required: true });
  const form = el("form", {}, linkName, linkUrl, el("button", { textContent: "Adicionar" }));
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!linkUrl.value.startsWith("https://")) return void showError("O link precisa começar com https://");
    void add({ id: uid(), name: linkName.value.trim(), url: linkUrl.value, size: 0 }).then(() => form.reset());
  };
  const find = el("input", { type: "search", placeholder: "Pesquisar sons…" });
  find.setAttribute("aria-label", "Pesquisar sons");
  find.oninput = () => ((query = find.value), renderLibrary());
  const backup = el("input", { type: "file", accept: ".mesadesom,.json,application/json", hidden: true });
  backup.onchange = () => void restore(backup.files?.[0]).then(() => (backup.value = ""));
  app.append(
    el("h2", { textContent: "Biblioteca" }),
    el("div", { className: "row" }, button("Importar arquivos", () => files.click(), "primary"), button("Parar tudo", () => update(() => [])), files),
    el("details", {}, el("summary", { textContent: "Adicionar por link" }), form),
    folders,
    find,
    library,
    el("h2", { textContent: "Segurança" }),
    el("small", { textContent: "Os sons ficam neste navegador. Guarde uma cópia no computador para nunca perdê-los." }),
    el("div", { className: "row" }, button("Salvar cópia", saveCopy), button("Restaurar cópia", () => backup.click()), backup),
    el("small", { textContent: "Restaurar também aceita o backup .json do OwlSound." }),
    notice,
  );
  app.ondragover = (e) => e.preventDefault();
  app.ondrop = (e) => (e.preventDefault(), void importFiles([...(e.dataTransfer?.files ?? [])]));
}

async function add(sound: Sound) {
  try {
    await store.put(sound);
  } catch {
    return void showError("Não foi possível salvar o som. O armazenamento do navegador pode estar cheio.");
  }
  await reload();
}

async function reload() {
  sounds = await store.all();
  renderLibrary();
  renderPlaying();
  await net.send({ type: "library" }, "LOCAL");
}

async function importFiles(files: File[]) {
  problem.textContent = "";
  for (const file of files) {
    if (!file.type.startsWith("audio/")) showError(`“${file.name}” não é um arquivo de áudio.`);
    else if (file.size > LIMITS.fileBytes) showError(`“${file.name}” passa de 30 MB.`);
    else await add({ id: uid(), name: file.name.replace(/\.[^.]+$/, "").slice(0, LIMITS.name), size: file.size, blob: file });
  }
}

function saveCopy() {
  if (!sounds.length) return void showError("Não há sons para salvar.");
  problem.textContent = "";
  const url = URL.createObjectURL(pack(sounds));
  const date = new Date().toISOString().slice(0, 10);
  el("a", { href: url, download: `mesa-de-som-${date}.mesadesom` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Acrescenta o que está na cópia; não apaga nada da biblioteca atual. */
async function restore(file?: File) {
  if (!file) return;
  problem.textContent = "";
  notice.textContent = "";
  try {
    const json = file.name.toLowerCase().endsWith(".json");
    const { sounds: found, skipped } = json ? parseOwlSound(await file.text()) : { sounds: await unpack(file), skipped: 0 };
    for (const sound of found) await store.put(sound);
    await reload();
    notice.textContent = `${found.length} sons restaurados.${skipped ? ` ${skipped} de um tipo não suportado ficaram de fora.` : ""}`;
  } catch (error) {
    showError(error);
  }
}

const info = ({ id, name, url, size }: Sound): SoundInfo => ({ id, name, url, size });

function channelRow(channel: Channel) {
  const head = el("div", { className: "row" }, el("strong", { textContent: channel.name }), el("small", { textContent: channel.playing ? "tocando" : "pausado" }));
  if (!gm) return el("li", {}, head);
  const loop = el("input", { type: "checkbox", checked: channel.loop });
  loop.onchange = () => update((c) => patch(c, channel.key, { loop: loop.checked }));
  const change = el("select", {}, el("option", { value: "", textContent: "Trocar por…" }), ...sounds.map((s) => el("option", { value: s.id, textContent: s.folder ? `${s.folder} / ${s.name}` : s.name })));
  change.setAttribute("aria-label", `Trocar ${channel.name}`);
  change.onchange = () => {
    const sound = sounds.find((s) => s.id === change.value);
    if (sound) update((c) => swap(c, channel.key, info(sound), Date.now()));
  };
  return el(
    "li",
    {},
    head,
    el(
      "div",
      { className: "row" },
      button(channel.playing ? "Pausar" : "Continuar", () => update((c) => setPlaying(c, channel.key, !channel.playing, Date.now()))),
      button("Parar", () => update((c) => stop(c, channel.key))),
      el("label", {}, loop, " Repetir"),
    ),
    el("div", { className: "row" }, slider(channel.volume, `Volume de ${channel.name}`, (v) => update((c) => patch(c, channel.key, { volume: v }))), change),
  );
}

function renderPlaying() {
  playing.replaceChildren(...(channels.length ? channels.map(channelRow) : [el("li", { className: "empty", textContent: "Nada tocando." })]));
}

function renderLibrary() {
  if (!gm) return;
  const names = [...new Set(sounds.flatMap((s) => s.folder ?? []))].sort((a, b) => a.localeCompare(b));
  if (!names.includes(folder)) folder = "";
  folders.hidden = !names.length;
  folders.replaceChildren(el("option", { value: "", textContent: "Todas as pastas" }), ...names.map((n) => el("option", { value: n, textContent: n })));
  folders.value = folder;
  const found = search(folder ? sounds.filter((s) => s.folder === folder) : sounds, query);
  library.replaceChildren(
    ...found.map((sound) =>
      el(
        "li",
        { className: "row" },
        button("▶ " + sound.name, () => update((c) => play(c, info(sound), Date.now())), "sound"),
        el("small", { textContent: [sound.folder, sound.url && youtubeId(sound.url) ? "YouTube" : ""].filter(Boolean).join(" · ") }),
        button("✕", async () => {
          if (!confirm(`Remover “${sound.name}” da biblioteca?`)) return;
          await store.remove(sound.id);
          update((c) => c.filter((x) => x.sound !== sound.id));
          await reload();
        }, "ghost"),
      ),
    ),
  );
  if (!found.length)
    library.append(el("li", { className: "empty", textContent: sounds.length ? "Nenhum som com esse nome." : "Importe o primeiro som." }));
}

net.onChannels((next) => ((channels = next), renderPlaying()));
net.onMessage((message, from) => {
  if (message.type !== "status" || from.connection !== net.connection) return;
  status.textContent = message.blocked
    ? "Seu navegador bloqueou o áudio. Clique em qualquer lugar da sala; o som volta em alguns segundos."
    : message.missing
      ? gm
        ? "Há um som tocando cujo arquivo não está neste navegador."
        : "Recebendo sons do mestre…"
      : "";
});
renderPlaying();
renderLibrary();
void net.send({ type: "ask-status" }, "LOCAL");
