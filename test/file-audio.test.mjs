// Test di js/dati/file-audio.js: il nome dei file preparati dal PC (<id>.<estensione>), la lettura
// della cartella della musica (con una cartella finta) e il permesso di Chrome.

import assert from "node:assert/strict";
import { test } from "node:test";
import { ids, idDaNome, infoCartella, leggi, quandoConsentito, riallinea, scegli, url } from "../js/dati/file-audio.js";

test("idDaNome: nome preparato dal PC", () => {
  assert.equal(idDaNome("c9412dc07ba6.m4a"), "c9412dc07ba6");
});

test("idDaNome: copia doppia di Android", () => {
  assert.equal(idDaNome("C9412DC07BA6 (1).m4a"), "c9412dc07ba6");
});

test("idDaNome: file qualunque", () => {
  assert.equal(idDaNome("Dan Black - Laka Laka.mp3"), null);
});

test("idDaNome: id troppo lungo", () => {
  assert.equal(idDaNome("c9412dc07ba6ff.m4a"), null);
});

// ------------------------------------------------------------- la cartella finta ----

const ID = (n) => String(n).padStart(12, "a");
globalThis.localStorage = /** @type {any} */ ({ getItem: () => null, setItem: () => {} });

// Un IndexedDB minimo, solo per conservare il riferimento alla cartella.
const conservati = new Map();
const evento = (fn) => queueMicrotask(fn);
globalThis.indexedDB = /** @type {any} */ ({
  open: () => {
    const r = /** @type {any} */ ({});
    evento(() => {
      r.result = {
        createObjectStore() {},
        close() {},
        transaction: () => {
          const t = /** @type {any} */ ({});
          t.objectStore = () => ({
            get: (k) => {
              const q = /** @type {any} */ ({});
              evento(() => {
                q.result = conservati.get(k);
                q.onsuccess?.();
              });
              return q;
            },
            put: (v, k) => {
              conservati.set(k, v);
              evento(() => t.oncomplete?.());
            },
          });
          return t;
        },
      };
      r.onupgradeneeded?.();
      r.onsuccess?.();
    });
    return r;
  },
});

/**
 * Una cartella finta come quella che dà showDirectoryPicker. voci: nomi dei file (una voce che
 * finisce con "/" è una sottocartella). permesso: quello di partenza; richiesta: cosa fa
 * requestPermission ("granted", "denied" o "senza-tocco", che la fa fallire come senza un tocco).
 */
function cartella(voci, { permesso = "granted", richiesta = "granted" } = {}) {
  const stato = { permesso };
  return {
    name: "Jukebox",
    queryPermission: async () => stato.permesso,
    requestPermission: async () => {
      if (richiesta === "senza-tocco")
        throw Object.assign(new Error("User activation is required"), { name: "SecurityError" });
      stato.permesso = richiesta;
      return richiesta;
    },
    async *entries() {
      for (const v of voci) yield [v.replace(/\/$/, ""), { kind: v.endsWith("/") ? "directory" : "file" }];
    },
    getFileHandle: async (nome) => {
      if (!voci.includes(nome)) throw Object.assign(new Error("non c'è"), { name: "NotFoundError" });
      return { getFile: async () => new Blob(["audio finto"], { type: "audio/mpeg" }) };
    },
    togli(nome) {
      voci.splice(voci.indexOf(nome), 1);
    },
  };
}

/** Fa "scegliere" all'utente la cartella h e la legge col catalogo indicato. */
async function scegliCartella(h, idValidi, rinominati = {}) {
  globalThis.showDirectoryPicker = async () => h;
  return scegli({ idValidi: new Set(idValidi), rinominati });
}

test("scegli: indicizza i brani del catalogo, salta il resto e conta i file audio sconosciuti", async () => {
  const h = cartella([`${ID(1)}.webm`, `${ID(2)}.m4a`, "canzone qualunque.mp3", "copertina.jpg", "sottocartella/"]);
  const esito = await scegliCartella(h, [ID(1), ID(2)]);
  assert.deepEqual(esito, { letta: true, brani: 2, sconosciuti: 1 });
  assert.deepEqual([...ids()].sort(), [ID(1), ID(2)]);
  assert.deepEqual(await infoCartella(), { nome: "Jukebox", permesso: "granted" });
});

test("scegli: di due copie dello stesso brano tiene il nome più corto", async () => {
  const h = cartella([`${ID(3)} (1).webm`, `${ID(3)}.webm`]);
  await scegliCartella(h, [ID(3)]);
  assert.ok(await url(ID(3)));
  h.togli(`${ID(3)} (1).webm`); // se usasse la copia doppia, adesso non la troverebbe più
  assert.ok(await url(ID(3)));
});

test("scegli: un file col vecchio id di un brano rinominato vale per l'id nuovo", async () => {
  await scegliCartella(cartella([`${ID(4)}.webm`]), [ID(5)], { [ID(4)]: ID(5) });
  assert.deepEqual([...ids()], [ID(5)]);
});

test("leggi: con il permesso da chiedere e senza tocco l'elenco resta quello salvato", async () => {
  await scegliCartella(cartella([`${ID(6)}.webm`]), [ID(6)]);
  globalThis.showDirectoryPicker = async () => cartella([], { permesso: "prompt" });
  await scegli({ idValidi: new Set([ID(6)]) }).catch(() => {});
  // La cartella nuova ha il permesso da chiedere: scegli() non la legge e l'elenco non si svuota.
  const esito = await leggi({ idValidi: new Set([ID(6)]) });
  assert.equal(esito.letta, false);
  assert.deepEqual([...ids()], [ID(6)]);
});

test("url: permesso da chiedere senza un tocco → NotAllowedError (la sessione dice «Premi ▶»)", async () => {
  const h = cartella([`${ID(7)}.webm`]);
  await scegliCartella(h, [ID(7)]);
  globalThis.showDirectoryPicker = async () =>
    cartella([`${ID(7)}.webm`], { permesso: "prompt", richiesta: "senza-tocco" });
  await scegli({ idValidi: new Set([ID(7)]) });
  await assert.rejects(() => url(ID(7)), { name: "NotAllowedError" });
});

test("url: dopo «Consenti» il file si legge e si chiede di rileggere la cartella (una volta sola)", async () => {
  globalThis.showDirectoryPicker = async () => cartella([`${ID(8)}.webm`], { permesso: "granted" });
  await scegli({ idValidi: new Set([ID(8)]) });
  globalThis.showDirectoryPicker = async () =>
    cartella([`${ID(8)}.webm`], { permesso: "prompt", richiesta: "granted" });
  await scegli({ idValidi: new Set([ID(8)]) }); // permesso da chiedere: l'elenco resta quello di prima
  let riletture = 0;
  quandoConsentito(() => riletture++);
  const u = await url(ID(8));
  assert.match(u, /^blob:/);
  URL.revokeObjectURL(u);
  assert.equal(riletture, 1, "appena dato il permesso");
  URL.revokeObjectURL(await url(ID(8)));
  assert.equal(riletture, 1, "col permesso già dato non si rilegge a ogni brano");
  quandoConsentito(null);
});

test("url: un file sparito dalla cartella dà null e il brano esce dall'elenco", async () => {
  const h = cartella([`${ID(9)}.webm`, `${ID(10)}.webm`]);
  await scegliCartella(h, [ID(9), ID(10)]);
  h.togli(`${ID(9)}.webm`);
  assert.equal(await url(ID(9)), null);
  assert.deepEqual([...ids()], [ID(10)]);
});

test("riallinea: il brano rinominato si porta il file, quello uscito dal catalogo sparisce", async () => {
  await scegliCartella(cartella([`${ID(11)}.webm`, `${ID(12)}.webm`, `${ID(13)}.webm`]), [ID(11), ID(12), ID(13)]);
  const spostati = riallinea({ [ID(11)]: ID(14) }, new Set([ID(13), ID(14)]));
  assert.equal(spostati, 1);
  assert.deepEqual([...ids()].sort(), [ID(13), ID(14)]);
});
