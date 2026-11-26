// vista-impostazioni.js — la scheda Altro (Impostazioni): dati e loro controllo, musica sul
// telefono (la cartella della musica), riproduzione (Solo Jukebox, NewPipe, ordine dei motori), account.

import {
  configPronta,
  leggiConfig,
  rimuoviToken,
  RIGHE_MAX_AVVISI,
  salvaConfig,
  salvaPreferenzaMotori,
  salvaPreferenzaNewPipe,
  salvaPreferenzaSoloJukebox,
  VERSIONE,
} from "../config.js";
import * as dati from "../dati/catalogo.js";
import * as file from "../dati/file-audio.js";
import * as playlist from "../dati/playlist.js";
import { registra } from "../nucleo/diagnostica.js";
import { $, attesa, esc, mostraAvviso, NOMI_MOTORE } from "./base.js";
import { chiediConferma } from "./dialoghi.js";
import { mostraOnboarding } from "./vista-avvio.js";
import { collegaDiagnostica, disegnaDiagnostica } from "./vista-diagnostica.js";

// Lo stato di Spotify (ctx.spotify, vedi motori.js) detto a parole.
const NOMI_SPOTIFY = {
  premium: "Spotify: Premium collegato.",
  senza: "Spotify: account gratuito, si apre l'app.",
  "da-ricollegare": "Spotify: da ricollegare.",
  "non-configurato": "Spotify: non configurato (arriva con una prossima versione).",
};

export function collegaImpostazioni(app) {
  // La scheda ha dati che arrivano da promesse (la cache, non solo il catalogo in memoria):
  // si aggiorna ogni volta che la si apre.
  $('[data-tab="impostazioni"]').addEventListener("click", () => aggiornaImpostazioni(app));
  collegaDiagnostica();

  $("#imp-aggiorna").addEventListener("click", async () => {
    attesa(true);
    try {
      await app.aggiornaDati();
      mostraAvviso("Dati aggiornati.", "ok");
      await aggiornaImpostazioni(app);
    } catch (err) {
      registra("dati", err);
      mostraAvviso(testoErroreAggiornamento(err), "err");
      await aggiornaImpostazioni(app); // la Diagnostica ha una voce in più
    } finally {
      attesa(false);
    }
  });
  $("#imp-svuota-cache").addEventListener("click", async () => {
    const conferma = await chiediConferma({
      titolo: "Svuotare la cache dei dati?",
      testo: "Verranno riscaricati al prossimo avvio online. Senza rete l'app non partirà.",
      conferma: "Svuota",
      pericolo: true,
    });
    if (!conferma) return;
    await dati.svuotaCache();
    await aggiornaImpostazioni(app);
    mostraAvviso("Cache svuotata.", "ok");
  });

  $("#imp-cartella-scegli").addEventListener("click", () => leggiCartella(app, { nuova: true }));
  $("#imp-cartella-rileggi").addEventListener("click", () => leggiCartella(app, { nuova: false }));

  $("#imp-newpipe").addEventListener("change", (e) => {
    app.stato.cambiaCtx({ usaNewPipe: e.target.checked });
    salvaPreferenzaNewPipe(e.target.checked);
  });
  $("#imp-solo-jukebox").addEventListener("change", (e) => cambiaSoloJukebox(app, e.target.checked));
  $("#imp-ordine-motori").addEventListener("click", (e) => {
    const btn = e.target.closest?.("button[data-dir]");
    if (!btn) return;
    const { priorita } = app.stato.leggi().ctx;
    const idx = priorita.indexOf(btn.closest("li").dataset.m);
    const dir = btn.dataset.dir === "su" ? -1 : 1;
    const nuovo = [...priorita];
    [nuovo[idx], nuovo[idx + dir]] = [nuovo[idx + dir], nuovo[idx]];
    app.stato.cambiaCtx({ priorita: nuovo });
    salvaPreferenzaMotori(nuovo);
    disegnaOrdineMotori(app);
  });

  $("#imp-cambia-token").addEventListener("click", async () => {
    if (leggiConfig().tipo === "url") {
      // Uscita dall'anteprima: si torna alla sorgente normale (repo privato col token).
      salvaConfig({ tipo: "github-privato" });
      await dati.svuotaCache();
      if (configPronta()) await app.avvia();
      else mostraOnboarding();
      return;
    }
    const conferma = await chiediConferma({
      titolo: "Cambiare il token?",
      testo: "Il token salvato su questo telefono verrà tolto: ne servirà uno nuovo per leggere i dati.",
      conferma: "Cambia",
    });
    if (!conferma) return;
    rimuoviToken();
    mostraOnboarding();
  });
}

/**
 * Accende o spegne «Solo Jukebox» (da Altro o dal tasto a vista) e lo ricorda. Le schermate che lo
 * mostrano ascoltano ctx e si aggiornano da sole; l'interruttore di Altro si allinea qui.
 */
export function cambiaSoloJukebox(app, acceso) {
  app.stato.cambiaCtx({ soloJukebox: acceso });
  salvaPreferenzaSoloJukebox(acceso);
  $("#imp-solo-jukebox").checked = acceso;
  mostraAvviso(
    acceso
      ? "Solo Jukebox acceso: suonano solo i brani sul telefono."
      : "Solo Jukebox spento: i brani senza file si aprono nelle app.",
    "ok",
  );
}

/** Rilegge la cache e ridisegna la scheda. */
export async function aggiornaImpostazioni(app) {
  const info = await dati.infoCache();
  disegnaImpostazioni(app, leggiConfig(), info);
}

function disegnaImpostazioni(app, cfg, infoCache) {
  const { ctx } = app.stato.leggi();
  $("#imp-repo").textContent = cfg.tipo === "url" ? `file locale (${cfg.url}) — anteprima` : `${cfg.owner}/${cfg.repo}`;
  $("#imp-cambia-token").textContent = cfg.tipo === "url" ? "Esci dall'anteprima (usa GitHub)" : "Cambia token";
  $("#imp-dati-info").textContent = infoCache
    ? `${infoCache.brani.toLocaleString("it-IT")} brani in cache, costruito il ${infoCache.costruitoIl || "?"}`
    : "Nessun dato in cache.";
  disegnaControlloDati(app);
  $("#imp-versione").textContent = `Jukebox — versione ${VERSIONE}`;
  $("#imp-spotify-stato").textContent = NOMI_SPOTIFY[ctx.spotify] || NOMI_SPOTIFY["non-configurato"];
  disegnaFileInfo(app);
  $("#imp-newpipe").checked = ctx.usaNewPipe !== false;
  $("#imp-solo-jukebox").checked = ctx.soloJukebox;
  disegnaOrdineMotori(app);
  disegnaDiagnostica();
}

// Perché "Aggiorna dati ora" non ha funzionato, e cosa fare.
function testoErroreAggiornamento(err) {
  if (err?.kind === "network")
    return "Rete assente: i dati restano quelli di prima. Riprova quando torna la connessione.";
  if (err?.kind === "auth") return `${err.message} Cambia il token da qui sotto.`;
  return err?.message || "Aggiornamento fallito.";
}

// Cosa non andava nei dati appena letti (vedi valida.js): brani lasciati fuori perché
// incompleti, playlist ignorate, correzioni fatte in memoria. I file non si toccano mai.
function disegnaControlloDati(app) {
  const el = $("#imp-dati-controllo");
  const { catalogo } = app.stato.leggi();
  const scartati = catalogo?.scartati || [];
  const { scartate, avvisi: avvisiPlaylist } = playlist.controlloPlaylist();
  const avvisi = [...(catalogo?.avvisi || []), ...avvisiPlaylist];

  const elenco = (righe) => {
    const voci = righe.slice(0, RIGHE_MAX_AVVISI).map((r) => `<li>${esc(r)}</li>`);
    if (righe.length > RIGHE_MAX_AVVISI) voci.push(`<li>…e altri ${righe.length - RIGHE_MAX_AVVISI}</li>`);
    return `<ul class="hf-elenco">${voci.join("")}</ul>`;
  };
  const blocco = (titolo, righe) =>
    righe.length ? `<details class="hf-dettagli"><summary>${esc(titolo)}</summary>${elenco(righe)}</details>` : "";
  const voce = (s) => `${s.id ?? "(senza id)"} — ${s.motivo}`;

  el.innerHTML =
    blocco(
      scartati.length === 1
        ? "1 brano ignorato perché incompleto"
        : `${scartati.length} brani ignorati perché incompleti`,
      scartati.map(voce),
    ) +
    blocco(
      scartate.length === 1
        ? "1 playlist ignorata perché incompleta"
        : `${scartate.length} playlist ignorate perché incomplete`,
      scartate.map(voce),
    ) +
    blocco(`Segnalazioni sui dati (${avvisi.length})`, avvisi);
  el.hidden = !el.innerHTML;
}

function disegnaOrdineMotori(app) {
  const { priorita } = app.stato.leggi().ctx;
  $("#imp-ordine-motori").innerHTML = priorita
    .map(
      (m, i) => `
      <li data-m="${esc(m)}">
        <span>${esc(NOMI_MOTORE[m] || m)}</span>
        <span class="hf-frecce">
          <button class="hf-tasto hf-piccolo" type="button" data-dir="su" ${i === 0 ? "disabled" : ""} aria-label="${esc(NOMI_MOTORE[m] || m)}: sposta su">↑</button>
          <button class="hf-tasto hf-piccolo" type="button" data-dir="giu" ${i === priorita.length - 1 ? "disabled" : ""} aria-label="${esc(NOMI_MOTORE[m] || m)}: sposta giù">↓</button>
        </span>
      </li>`,
    )
    .join("");
}

// ------------------------------------------------------------ musica sul telefono ----
// La cartella della musica (vedi dati/file-audio.js): scelta una volta, poi riletta quando serve.
// Va chiamata da un tocco: il selettore e il «Consenti» di Chrome lo richiedono.
async function leggiCartella(app, { nuova }) {
  const { catalogo } = app.stato.leggi();
  const dati = { idValidi: new Set(catalogo.brani.map((b) => b.id)), rinominati: catalogo.rinominati };
  $("#imp-file-info").textContent = "Leggo la cartella…";
  try {
    const esito = nuova ? await file.scegli(dati) : await file.leggi(dati, { chiedi: true });
    app.stato.cambiaCtx({ fileIds: file.ids() });
    if (!esito.letta) mostraAvviso("Il Jukebox non ha il permesso di leggere la cartella: sceglila di nuovo.", "err");
    else
      mostraAvviso(
        `${esito.brani.toLocaleString("it-IT")} brani nella cartella.${esito.sconosciuti ? ` ${esito.sconosciuti} file non sono brani del catalogo: li salto.` : ""}`,
        "ok",
      );
  } catch (err) {
    // AbortError: il selettore è stato chiuso senza scegliere. Non è un errore.
    if (err?.name !== "AbortError") {
      registra("file", err);
      mostraAvviso(err?.message || "Non riesco a leggere la cartella.", "err");
    }
  }
  await disegnaFileInfo(app);
}

async function disegnaFileInfo(app) {
  const n = app.stato.leggi().ctx.fileIds.size;
  const brani = `${n.toLocaleString("it-IT")} brani`;
  const scegli = $("#imp-cartella-scegli");
  const rileggi = $("#imp-cartella-rileggi");
  if (!file.supportata()) {
    $("#imp-file-info").textContent = "Questo browser non sa leggere una cartella del telefono: aggiorna Chrome.";
    scegli.disabled = true;
    rileggi.hidden = true;
    return;
  }
  let info = null;
  try {
    info = await file.infoCartella();
  } catch (err) {
    registra("file", err);
  }
  scegli.textContent = info ? "Cambia cartella" : "Scegli la cartella";
  rileggi.hidden = !info;
  const nome = info ? `«${info.nome}»` : "";
  $("#imp-file-info").textContent = !info
    ? "Nessuna cartella scelta: tocca «Scegli la cartella» e apri Music/Jukebox."
    : info.permesso === "granted"
      ? `${brani} nella cartella ${nome}.`
      : info.permesso === "prompt"
        ? `${brani} nella cartella ${nome}. A ogni apertura dell'app, al primo ▶ Chrome chiede «Consenti» per leggerla (o tocca «Rileggi la cartella»).`
        : `Il permesso per la cartella ${nome} è stato negato: tocca «Cambia cartella» e sceglila di nuovo.`;
}
