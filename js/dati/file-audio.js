// file-audio.js — l'audio dei brani sul telefono, per suonarli dentro il Jukebox (anche a
// schermo spento). I file stanno in una cartella normale del telefono (Music/Jukebox: li copia
// strumenti/prepara.py dal PC) e il Jukebox li legge da lì, senza copiarli. Ogni file è un brano
// del catalogo: il nome comincia con l'id del brano.
//
// La cartella la sceglie l'utente una volta (showDirectoryPicker) e il suo riferimento si conserva
// in IndexedDB. A ogni apertura della pagina (anche una ricarica) il permesso torna "da chiedere":
// lo si chiede al primo ▶, perché serve un tocco, e appena concesso la cartella si rilegge in
// sottofondo (quandoConsentito). Provato sul Motorola g57, Chrome 158, il 26/11/2026. Un indice in
// localStorage (id → percorso del file) dice subito cosa c'è, senza aspettare la cartella.
//
// Sottocartelle: con 6.300 file in una cartella sola Android impiegava 12 secondi a trovarne uno per
// nome (scorre tutta la cartella a ogni ricerca), e il Jukebox era lentissimo a cambiare brano. Il PC
// li mette in 256 sottocartelle dalle prime due cifre dell'id ("0a/0a1b2c3d4e5f.webm", ~25 file
// l'una) e lascia nella cartella indice.json, l'elenco dei file: così non si scorre niente. Le
// sottocartelle già aperte si ricordano. Funzionano anche i file sciolti nella cartella principale.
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
const ELENCO_PC = "indice.json"; // lo scrive strumenti/prepara.py: { versione: 1, file: ["0a/0a1b….webm", …] }

/** @type {Record<string, string>} id del brano → percorso del file nella cartella ("0a/0a1b….webm" o "nome") */
let indice = leggiIndice();
/** @type {any} undefined = non ancora cercata in IndexedDB, null = nessuna cartella scelta */
let cartella;
/** @type {Map<string, any>} sottocartelle già aperte (nome → handle): aprirne una costa una ricerca */
let sottocartelle = new Map();
// File già aperti, pronti da suonare: il prossimo della coda (preparato in anticipo) e gli ultimi
// suonati (per ⏮). Trovare un file sul telefono costa qualche decimo di secondo: così il cambio è subito.
const MAX_PRONTI = 6;
/** @type {Map<string, Blob>} id → file */
const pronti = new Map();

function ricorda(id, f) {
  pronti.delete(id);
  pronti.set(id, f);
  while (pronti.size > MAX_PRONTI) pronti.delete(pronti.keys().next().value);
}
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
  sottocartelle = new Map();
  pronti.clear();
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
  // Una passata sulla cartella principale: le sottocartelle (si ricordano), l'elenco del PC e i file sciolti.
  const aperte = new Map();
  const percorsi = [];
  let elencoPc = null;
  for await (const [nome, voce] of h.entries()) {
    if (voce.kind === "directory") aperte.set(nome, voce);
    else if (nome === ELENCO_PC) elencoPc = voce;
    else percorsi.push(nome);
  }
  sottocartelle = aperte;
  const daPc = elencoPc ? await leggiElencoPc(elencoPc) : null;
  if (daPc) percorsi.push(...daPc);
  else {
    // Senza l'elenco del PC si scorrono le sottocartelle (più lento, ma funziona lo stesso).
    for (const [nome, sotto] of aperte)
      for await (const [file, voce] of sotto.entries()) if (voce.kind === "file") percorsi.push(`${nome}/${file}`);
  }
  /** @type {Record<string, string>} */
  const nuovo = {};
  let sconosciuti = 0;
  for (const percorso of percorsi) {
    const nome = percorso.split("/").pop() || "";
    if (!AUDIO.test(nome)) continue;
    const id = idDelFile(nome, idValidi, rinominati);
    if (!id) sconosciuti++;
    else if (!nuovo[id] || percorso.length < nuovo[id].length) nuovo[id] = percorso; // copie doppie: il più corto
  }
  indice = nuovo;
  salvaIndice();
  return { letta: true, brani: Object.keys(nuovo).length, sconosciuti };
}

// I percorsi scritti dal PC in indice.json, o null se l'elenco non si legge (allora si scorre la cartella).
async function leggiElencoPc(voce) {
  try {
    const dati = JSON.parse(await (await voce.getFile()).text());
    return Array.isArray(dati?.file) ? dati.file.filter((f) => typeof f === "string") : null;
  } catch (err) {
    registra("file", `L'elenco ${ELENCO_PC} della cartella non si legge (${err?.message}): scorro la cartella.`);
    return null;
  }
}

/**
 * Riallinea l'indice a un catalogo nuovo senza rileggere la cartella (che può non essere leggibile
 * finché non si dà il permesso): un brano che ha cambiato id porta con sé il suo file, i brani che
 * non sono più nel catalogo escono dall'indice. Restituisce quanti file ha spostato.
 */
export function riallinea(rinominati = {}, idValidi) {
  let spostati = 0;
  let cambiato = false;
  for (const [id, percorso] of Object.entries(indice)) {
    if (idValidi.has(id)) continue;
    const nuovo = rinominati[id];
    if (idValidi.has(nuovo) && !indice[nuovo]) {
      indice[nuovo] = percorso;
      spostati++;
    }
    delete indice[id];
    cambiato = true;
  }
  if (cambiato) salvaIndice();
  return spostati;
}

// Il file di un percorso della cartella ("0a/0a1b….webm" o "nome"): la sottocartella si ricorda.
async function apriFile(h, percorso) {
  const parti = percorso.split("/");
  const nome = parti.pop() || "";
  let dove = h;
  if (parti.length) {
    dove = sottocartelle.get(parti[0]);
    if (!dove) {
      dove = await h.getDirectoryHandle(parti[0]);
      sottocartelle.set(parti[0], dove);
    }
  }
  return (await dove.getFileHandle(nome)).getFile();
}

/**
 * Apre in anticipo il file di un brano (il prossimo della coda), così parte senza attese. Solo se il
 * permesso c'è già: non chiede mai niente. Se non riesce non dice nulla: ci riproverà url().
 */
export async function prepara(id) {
  const percorso = indice[id];
  if (!percorso || pronti.has(id)) return;
  const h = await leggiCartella();
  if (!h || (await h.queryPermission({ mode: "read" })) !== "granted") return;
  try {
    ricorda(id, await apriFile(h, percorso));
  } catch {
    /* il file non c'è o non si apre: se ne accorgerà url() quando toccherà a lui */
  }
}

/**
 * Un indirizzo blob: da dare all'<audio>, letto direttamente dalla cartella (il file non si copia).
 * Chi lo usa lo revoca quando cambia brano. null se il file non c'è più (e lo toglie dall'indice).
 */
export async function url(id) {
  const percorso = indice[id];
  const h = percorso ? await leggiCartella() : null;
  if (!h) return null;
  const daChiedere = (await h.queryPermission({ mode: "read" })) === "prompt";
  if (!(await permesso(h, true)))
    throw new Error("Il Jukebox non ha il permesso di leggere la cartella della musica: sceglila di nuovo in Altro.");
  if (daChiedere) alConsenso?.();
  try {
    const f = pronti.get(id) || (await apriFile(h, percorso));
    ricorda(id, f);
    return URL.createObjectURL(f);
  } catch (err) {
    if (err?.name !== "NotFoundError") throw err;
    delete indice[id];
    salvaIndice();
    return null;
  }
}
