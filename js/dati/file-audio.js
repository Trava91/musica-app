// file-audio.js — l'audio dei brani sul telefono, per suonarli dentro il Jukebox (anche a
// schermo spento). I file stanno in una cartella normale del telefono (Music/Jukebox: li copia
// strumenti/prepara.py dal PC) e il Jukebox li legge da lì, senza copiarli. Ogni file è un brano
// del catalogo: il nome comincia con l'id del brano.
//
// La cartella la sceglie l'utente una volta (showDirectoryPicker) e il suo riferimento si conserva
// in IndexedDB. A ogni apertura della pagina (anche una ricarica) il permesso torna "da chiedere":
// lo si chiede al primo ▶, perché serve un tocco, e appena concesso la cartella si rilegge in
// sottofondo (quandoConsentito). Provato sul Motorola g57, Chrome 158, il 26/11/2026. Un indice in
// localStorage (id → nome del file) dice subito cosa c'è, senza aspettare la cartella.
//
// Fino alla versione 19 i file si importavano dentro Chrome (Cache Storage): con più di 30 GB di
// musica non ci stavano (Chrome dava al sito circa 11 GB) e l'import di migliaia di file non riusciva.

import { scrivi } from "../memoria.js";
import { registra } from "../nucleo/diagnostica.js";

const LS = "jukebox.cartella.indice";
const DB = "jukebox-cartella";
const NEGOZIO = "cartella";
const CHIAVE_DB = "musica";
const AUDIO = /\.(m4a|mp4|aac|mp3|webm|opus|ogg|flac|wav)$/i;

/** @type {Record<string, string>} id del brano → nome del file nella cartella */
let indice = leggiIndice();
/** @type {any} undefined = non ancora cercata in IndexedDB, null = nessuna cartella scelta */
let cartella;
/** @type {(() => void) | null} */
let alConsenso = null;

/** fn() viene chiamata quando, al ▶, l'utente ha appena concesso il permesso: serve a rileggere la cartella. */
export function quandoConsentito(fn) {
  alConsenso = fn;
}

function leggiIndice() {
  try {
    const letto = JSON.parse(localStorage.getItem(LS) || "{}");
    return letto && typeof letto === "object" && !Array.isArray(letto) ? letto : {};
  } catch (err) {
    registra("file", `L'elenco della musica sul telefono non si legge (${err?.message}): lo rifaccio dalla cartella.`);
    return {};
  }
}
function salvaIndice() {
  scrivi(LS, JSON.stringify(indice)); // se non si riesce, l'errore è già nella diagnostica
}

/** Questo browser sa leggere una cartella del telefono? */
export function supportata() {
  return typeof globalThis.showDirectoryPicker === "function";
}

// Gli id dei brani che hanno il file sul telefono (per motori.js: ctx.fileIds).
export function ids() {
  return new Set(Object.keys(indice));
}

// ------------------------------------------------------------------ la cartella ----

function apriDb() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(NEGOZIO);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}

async function leggiCartella() {
  if (cartella !== undefined) return cartella;
  if (!globalThis.indexedDB) {
    cartella = null;
    return null;
  }
  const db = await apriDb();
  cartella = await new Promise((ok, ko) => {
    const r = db.transaction(NEGOZIO).objectStore(NEGOZIO).get(CHIAVE_DB);
    r.onsuccess = () => ok(r.result || null);
    r.onerror = () => ko(r.error);
  });
  db.close();
  return cartella;
}

async function salvaCartella(h) {
  const db = await apriDb();
  await new Promise((ok, ko) => {
    const t = db.transaction(NEGOZIO, "readwrite");
    t.objectStore(NEGOZIO).put(h, CHIAVE_DB);
    t.oncomplete = () => ok(undefined);
    t.onerror = () => ko(t.error);
  });
  db.close();
  cartella = h;
}

/**
 * Si può leggere la cartella? Con chiedi=true, se il permesso è "da chiedere" lo chiede (Chrome
 * mostra «Consenti»): funziona solo subito dopo un tocco, altrimenti risponde NotAllowedError, che
 * la sessione traduce in «Premi ▶».
 */
async function permesso(h, chiedi) {
  let p = await h.queryPermission({ mode: "read" });
  if (p === "prompt" && chiedi) {
    try {
      p = await h.requestPermission({ mode: "read" });
    } catch (err) {
      throw Object.assign(new Error(`Serve un tocco per leggere la cartella della musica (${err?.message || err}).`), {
        name: "NotAllowedError",
      });
    }
  }
  return p === "granted";
}

/** Com'è la cartella: { nome, permesso: "granted" | "prompt" | "denied" }, o null se non è stata scelta. */
export async function infoCartella() {
  const h = await leggiCartella();
  return h ? { nome: h.name, permesso: await h.queryPermission({ mode: "read" }) } : null;
}

/** L'utente sceglie la cartella (va chiamata da un tocco), poi la si legge. Vedi leggi(). */
export async function scegli(catalogo) {
  const h = await globalThis.showDirectoryPicker({ id: "jukebox", mode: "read", startIn: "music" });
  await salvaCartella(h);
  return leggi(catalogo);
}

// L'id del brano dal nome del file: "c9412dc07ba6.m4a", anche "c9412dc07ba6 (1).m4a".
export function idDaNome(nome) {
  const m = /^([0-9a-f]{12})(?![0-9a-z])/i.exec(nome.trim());
  return m ? m[1].toLowerCase() : null;
}

// L'id del catalogo a cui appartiene un file: il suo, o quello nuovo se il brano ha cambiato id
// (catalogo.rinominati, vedi strumenti/esporta.py). null se il file non è di nessun brano.
function idDelFile(nome, idValidi, rinominati) {
  const id = idDaNome(nome);
  if (!id) return null;
  if (idValidi.has(id)) return id;
  return idValidi.has(rinominati[id]) ? rinominati[id] : null;
}

/**
 * Rilegge la cartella e rifà l'indice. catalogo: { idValidi: Set degli id, rinominati }. Con
 * chiedi=true chiede il permesso se serve (solo dopo un tocco). Senza cartella o senza permesso
 * l'indice resta com'è. Restituisce { letta, brani, sconosciuti }: sconosciuti = file audio il cui
 * nome non è di nessun brano del catalogo.
 */
export async function leggi({ idValidi, rinominati = {} }, { chiedi = false } = {}) {
  const h = await leggiCartella();
  if (!h || !(await permesso(h, chiedi))) return { letta: false, brani: Object.keys(indice).length, sconosciuti: 0 };
  /** @type {Record<string, string>} */
  const nuovo = {};
  let sconosciuti = 0;
  for await (const [nome, voce] of h.entries()) {
    if (voce.kind !== "file" || !AUDIO.test(nome)) continue;
    const id = idDelFile(nome, idValidi, rinominati);
    if (!id) sconosciuti++;
    else if (!nuovo[id] || nome.length < nuovo[id].length) nuovo[id] = nome; // copie doppie: il nome più corto
  }
  indice = nuovo;
  salvaIndice();
  return { letta: true, brani: Object.keys(nuovo).length, sconosciuti };
}

/**
 * Riallinea l'indice a un catalogo nuovo senza rileggere la cartella (che può non essere leggibile
 * finché non si dà il permesso): un brano che ha cambiato id porta con sé il suo file, i brani che
 * non sono più nel catalogo escono dall'indice. Restituisce quanti file ha spostato.
 */
export function riallinea(rinominati = {}, idValidi) {
  let spostati = 0;
  let cambiato = false;
  for (const [id, nome] of Object.entries(indice)) {
    if (idValidi.has(id)) continue;
    const nuovo = rinominati[id];
    if (idValidi.has(nuovo) && !indice[nuovo]) {
      indice[nuovo] = nome;
      spostati++;
    }
    delete indice[id];
    cambiato = true;
  }
  if (cambiato) salvaIndice();
  return spostati;
}

/**
 * Un indirizzo blob: da dare all'<audio>, letto direttamente dalla cartella (il file non si copia).
 * Chi lo usa lo revoca quando cambia brano. null se il file non c'è più (e lo toglie dall'indice).
 */
export async function url(id) {
  const nome = indice[id];
  const h = nome ? await leggiCartella() : null;
  if (!h) return null;
  const daChiedere = (await h.queryPermission({ mode: "read" })) === "prompt";
  if (!(await permesso(h, true)))
    throw new Error("Il Jukebox non ha il permesso di leggere la cartella della musica: sceglila di nuovo in Altro.");
  if (daChiedere) alConsenso?.();
  try {
    const f = await (await h.getFileHandle(nome)).getFile();
    return URL.createObjectURL(f);
  } catch (err) {
    if (err?.name !== "NotFoundError") throw err;
    delete indice[id];
    salvaIndice();
    return null;
  }
}
