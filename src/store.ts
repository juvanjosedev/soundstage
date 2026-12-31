// Biblioteca salva no navegador (IndexedDB): sobrevive a fechar o painel e recarregar a página.
import type { SoundInfo } from "./core";

export interface Sound extends SoundInfo {
  blob?: Blob;
  /** Pasta só organiza a biblioteca do mestre. */
  folder?: string;
}

export interface Store {
  all(): Promise<Sound[]>;
  get(id: string): Promise<Sound | undefined>;
  put(sound: Sound): Promise<void>;
  remove(id: string): Promise<void>;
}

export async function openStore(name: string): Promise<Store> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("sounds", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  // Pede ao navegador para não apagar os sons quando faltar espaço.
  void navigator.storage?.persist?.().catch(() => false);

  const run = <T>(mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest) =>
    new Promise<T>((resolve, reject) => {
      const transaction = db.transaction("sounds", mode);
      const request = action(transaction.objectStore("sounds"));
      transaction.oncomplete = () => resolve(request.result as T);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });

  return {
    all: async () => (await run<Sound[]>("readonly", (s) => s.getAll())).sort((a, b) => a.name.localeCompare(b.name)),
    get: (id) => run("readonly", (s) => s.get(id)),
    put: (sound) => run("readwrite", (s) => s.put(sound)),
    remove: (id) => run("readwrite", (s) => s.delete(id)),
  };
}
