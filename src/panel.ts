import "@fontsource/barlow/latin-400.css";
import "@fontsource/barlow/latin-600.css";
import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-condensed/latin-700.css";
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
let removing = false;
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
const folders = el("div", { className: "folders" });
folders.setAttribute("role", "group");
folders.setAttribute("aria-label", "Pastas");
const notice = el("p", { className: "note" });
const library = el("ul", { className: "library" });
const stopAll = button("Parar tudo", () => update(() => []), "quiet");

const volume = slider(master, "Seu volume", (v) => {
  master = v;
  localStorage.setItem("mesa-de-som/volume", String(v));
  void net.send({ type: "volume", value: v }, "LOCAL");
});
app.append(
  el("header", {}, el("h1", { textContent: "Mesa de Som" }), el("label", { className: "master" }, "Seu volume", volume)),
  status,
  problem,
  el("section", { className: "air" }, el("div", { className: "bar" }, el("h2", { textContent: "No ar" }), ...(gm ? [stopAll] : [])), playing),
);

if (gm) {
  const files = el("input", { type: "file", accept: "audio/*", multiple: true, hidden: true });
  files.onchange = () => void importFiles([...(files.files ?? [])]).then(() => (files.value = ""));
  const backup = el("input", { type: "file", accept: ".mesadesom,.json,application/json", hidden: true });
  backup.onchange = () => void restore(backup.files?.[0]).then(() => (backup.value = ""));
  const linkName = el("input", { placeholder: "Nome", maxLength: LIMITS.name, required: true });
  const linkUrl = el("input", { placeholder: "Link do YouTube ou de um áudio", type: "url", maxLength: LIMITS.url, required: true });
  const form = el("form", {}, linkName, linkUrl, el("button", { textContent: "Adicionar", className: "primary" }));
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!linkUrl.value.startsWith("https://")) return void showError("O link precisa começar com https://");
    void add({ id: uid(), name: linkName.value.trim(), url: linkUrl.value, size: 0 }).then(() => form.reset());
  };
  const find = el("input", { type: "search", placeholder: "Pesquisar sons…" });
  find.setAttribute("aria-label", "Pesquisar sons");
  find.oninput = () => ((query = find.value), renderLibrary());
  const remove = button("Remover sons", () => {
    removing = !removing;
    remove.textContent = removing ? "Concluir remoção" : "Remover sons";
    remove.setAttribute("aria-pressed", String(removing));
    renderLibrary();
  }, "quiet");
  remove.setAttribute("aria-pressed", "false");
  app.append(
    el(
      "section",
      {},
      el("div", { className: "bar" }, el("h2", { textContent: "Biblioteca" }), remove),
      el("div", { className: "imports" }, button("Importar arquivos", () => files.click()), button("Importar backup", () => backup.click()), files, backup),
      notice,
      find,
      folders,
      library,
      el("details", {}, el("summary", { textContent: "Adicionar por link" }), form),
      el(
        "footer",
        {},
        el("small", { textContent: "Os sons ficam neste navegador. Guarde uma cópia para não perdê-los." }),
        button("Salvar cópia", saveCopy),
      ),
    ),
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
    notice.textContent = `${found.length} sons importados.${skipped ? ` ${skipped} de um tipo não suportado ficaram de fora.` : ""}`;
  } catch (error) {
    showError(error);
  }
}

const info = ({ id, name, url, size }: Sound): SoundInfo => ({ id, name, url, size });

/** Cada pasta tem sua cor, usada nos pads, nos filtros e nos canais. */
const COLORS = ["#ff7a68", "#5cc8ff", "#b69cff", "#62d9a2", "#ff8fc7", "#e3d45c", "#4fd6d6", "#ffa552"];
const folderNames = () => [...new Set(sounds.flatMap((s) => s.folder ?? []))].sort((a, b) => a.localeCompare(b));
const colorOf = (name?: string) => (name ? COLORS[folderNames().indexOf(name) % COLORS.length] : "#a9b8c8");

function tinted<T extends HTMLElement>(node: T, color: string): T {
  node.style.setProperty("--tone", color);
  return node;
}

function channelRow(channel: Channel) {
  const meter = el("span", { className: "meter" }, el("i"), el("i"), el("i"));
  meter.setAttribute("aria-hidden", "true");
  const head = el(
    "div",
    { className: "title" },
    meter,
    el("strong", { textContent: channel.name }),
    el("small", { textContent: channel.playing ? "tocando" : "pausado" }),
  );
  const row = el("li", { className: channel.playing ? "strip live" : "strip" }, head);
  tinted(row, colorOf(sounds.find((s) => s.id === channel.sound)?.folder));
  if (!gm) return row;
  const loop = el("input", { type: "checkbox", checked: channel.loop });
  loop.onchange = () => update((c) => patch(c, channel.key, { loop: loop.checked }));
  const change = el("select", {}, el("option", { value: "", textContent: "Trocar por…" }), ...sounds.map((s) => el("option", { value: s.id, textContent: s.folder ? `${s.folder} / ${s.name}` : s.name })));
  change.setAttribute("aria-label", `Trocar ${channel.name}`);
  change.onchange = () => {
    const sound = sounds.find((s) => s.id === change.value);
    if (sound) update((c) => swap(c, channel.key, info(sound), Date.now()));
  };
  row.append(
    el(
      "div",
      { className: "controls" },
      button(channel.playing ? "Pausar" : "Continuar", () => update((c) => setPlaying(c, channel.key, !channel.playing, Date.now()))),
      button("Parar", () => update((c) => stop(c, channel.key))),
      el("label", { className: "loop" }, loop, "Repetir"),
    ),
    el("div", { className: "controls" }, slider(channel.volume, `Volume de ${channel.name}`, (v) => update((c) => patch(c, channel.key, { volume: v }))), change),
  );
  return row;
}

function renderPlaying() {
  stopAll.hidden = !channels.length;
  playing.parentElement!.classList.toggle("busy", channels.length > 0);
  playing.replaceChildren(
    ...(channels.length
      ? channels.map(channelRow)
      : [el("li", { className: "empty", textContent: gm ? "Silêncio na mesa. Toque um pad abaixo." : "Silêncio na mesa." })]),
  );
}

function renderFolders(names: string[]) {
  const chip = (value: string, text: string) => {
    const node = button(text, () => ((folder = value), renderLibrary()), "chip");
    node.setAttribute("aria-pressed", String(folder === value));
    return tinted(node, value ? colorOf(value) : "#eef2f6");
  };
  folders.hidden = !names.length;
  folders.replaceChildren(chip("", "Todas"), ...names.map((n) => chip(n, n)));
}

function pad(sound: Sound) {
  const on = channels.filter((c) => c.sound === sound.id && c.playing).length;
  const node = button("", () => (removing ? void discard(sound) : update((c) => play(c, info(sound), Date.now()))), "sound");
  node.append(
    el("span", { className: "name", textContent: sound.name }),
    el("span", { className: "tag", textContent: removing ? "remover" : [sound.folder, on > 1 ? `×${on}` : ""].filter(Boolean).join(" ") }),
  );
  node.dataset.id = sound.id;
  node.title = sound.url && youtubeId(sound.url) ? `${sound.name} (YouTube)` : sound.name;
  node.setAttribute("aria-label", removing ? `Remover ${sound.name}` : sound.name);
  node.classList.toggle("on", on > 0);
  node.classList.toggle("removing", removing);
  return el("li", {}, tinted(node, colorOf(sound.folder)));
}

async function discard(sound: Sound) {
  if (!confirm(`Remover “${sound.name}” da biblioteca?`)) return;
  await store.remove(sound.id);
  update((c) => c.filter((x) => x.sound !== sound.id));
  await reload();
}

function renderLibrary() {
  if (!gm) return;
  const names = folderNames();
  if (!names.includes(folder)) folder = "";
  renderFolders(names);
  const found = search(folder ? sounds.filter((s) => s.folder === folder) : sounds, query);
  // Recriar os pads não pode tirar o foco de quem usa o teclado.
  const focused = (document.activeElement as HTMLElement | null)?.dataset.id;
  library.replaceChildren(...found.map(pad));
  if (focused) library.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  if (!found.length)
    library.append(el("li", { className: "empty", textContent: sounds.length ? "Nenhum som com esse nome." : "Importe o primeiro som." }));
}

net.onChannels((next) => ((channels = next), renderPlaying(), renderLibrary()));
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
