// main.js — l'avvio del Jukebox: crea i pezzi (stato, lettore, sessione, viste), li collega e
// carica i dati. Non disegna nulla (la pagina la tocca solo js/ui/) e non decide cosa suonare
// (lo fa js/nucleo/sessione.js).

import { Lettore } from "./audio/lettore.js";
import {
  configPronta,
  DURATA_AVVISO_LUNGO_MS,
  leggiPreferenzaMotori,
  leggiPreferenzaNewPipe,
  leggiPreferenzaSoloJukebox,
  leggiPreferenzaVolume,
  salvaConfig,
  salvaPreferenzaVolume,
} from "./config.js";
import * as dati from "./dati/catalogo.js";
import * as file from "./dati/file-audio.js";
import * as playlist from "./dati/playlist.js";
import * as diagnostica from "./nucleo/diagnostica.js";
import { eErroreAccesso, testoErroreAvvio } from "./nucleo/errori.js";
import { rimappaPlaylist } from "./nucleo/regole.js";
import { Sessione } from "./nucleo/sessione.js";
import { Stato } from "./nucleo/stato.js";
import { dataBreve } from "./nucleo/testo.js";
import { registraServiceWorker } from "./ui/aggiornamento.js";
import { apriLink, collegaFinestre, collegaSchede, debounce, mostraAvviso, vaiA } from "./ui/base.js";
import { collegaNavigazione } from "./ui/navigazione.js";
import { collegaTastiera } from "./ui/tastiera.js";
import { collegaArtisti } from "./ui/vista-artisti.js";
import { collegaAvvio, mostra, mostraAvvio, mostraOnboarding } from "./ui/vista-avvio.js";
import { collegaCerca } from "./ui/vista-cerca.js";
import { collegaGeneri } from "./ui/vista-generi.js";
import { collegaImpostazioni } from "./ui/vista-impostazioni.js";
import { collegaPlaylist } from "./ui/vista-playlist.js";
import { collegaSuona } from "./ui/vista-suona.js";

// --- la rete di sicurezza ---------------------------------------------------------
// Prima di tutto: un errore imprevisto (anche durante l'avvio) finisce nel registro della
// Diagnostica e, se ha una frase per l'utente, in un avviso.
diagnostica.installaReteDiSicurezza(window);
diagnostica.ascolta((voce) => {
  if (voce.avviso) mostraAvviso(voce.avviso, "err");
});

// --- i pezzi ----------------------------------------------------------------------
const stato = new Stato();
const sessione = new Sessione({
  lettore: new Lettore(),
  apri: apriLink,
  ctx: () => stato.leggi().ctx,
  // Sul telefono Android i link aprono NewPipe e Spotify; sul PC (anteprima) il web.
  android: /Android/i.test(navigator.userAgent),
  icona: new URL("../icons/icon-512.png", import.meta.url).href, // per la schermata di blocco
  volume: leggiPreferenzaVolume(),
});
// Il volume della manopola si ricorda tra un avvio e l'altro: un salvataggio a manopola ferma,
// non uno per ogni grado mentre la si gira.
const salvaVolume = debounce(salvaPreferenzaVolume, 400);
sessione.ascolta((e) => {
  if (e.tipo === "avviso") mostraAvviso(e.testo, e.gravita);
  else if (e.tipo === "volume") salvaVolume(e.volume);
});

const app = { stato, sessione, android: sessione.android, avvia: avviaApp, aggiornaDati };

// L'ordine conta: prima le schede (mostrano la sezione giusta), poi le viste che ci disegnano.
collegaSchede(app);
collegaFinestre();
collegaAvvio(app);
collegaCerca(app);
collegaGeneri(app);
collegaPlaylist(app);
collegaSuona(app);
collegaImpostazioni(app);
collegaArtisti(app);
// Per ultimi: ascoltano tutto il resto (le schede e le finestre) e le scorciatoie da tastiera.
collegaNavigazione(app);
collegaTastiera(app);

// --- i dati ------------------------------------------------------------------------
// Un catalogo nuovo: se degli id sono cambiati, i file sul telefono li seguono. L'app parte subito
// con l'elenco dei file salvato; la cartella della musica si rilegge in sottofondo.
async function applicaCatalogo(catalogo) {
  stato.cambia({ catalogo });
  const idValidi = new Set(catalogo.brani.map((b) => b.id));
  file.riallinea(catalogo.rinominati, idValidi);
  stato.cambiaCtx({ fileIds: file.ids() });
  rileggiCartella();
}

// Rilegge la cartella della musica in sottofondo (se il permesso c'è) e aggiorna i brani suonabili.
function rileggiCartella() {
  const { catalogo } = stato.leggi();
  file
    .leggi({ idValidi: new Set(catalogo.brani.map((b) => b.id)), rinominati: catalogo.rinominati })
    .then((esito) => {
      if (esito.letta) stato.cambiaCtx({ fileIds: file.ids() });
    })
    .catch((err) => diagnostica.registra("file", err));
}
// All'apertura il permesso della cartella è da chiedere: appena l'utente dice «Consenti» al primo ▶,
// la si rilegge (i brani copiati dal PC nel frattempo diventano suonabili).
file.quandoConsentito(rileggiCartella);

// L'avvio ha tre stati (vedi mostraAvvio): caricamento, errore (con Riprova) e pronto. Se la rete
// manca ma c'è una copia dei dati, si parte con quella e lo si dice.
async function avviaApp() {
  mostra("app");
  mostraAvvio("caricamento", { testo: "Leggo il catalogo…" });
  try {
    stato.cambiaCtx({
      priorita: leggiPreferenzaMotori(),
      usaNewPipe: leggiPreferenzaNewPipe(),
      soloJukebox: leggiPreferenzaSoloJukebox(),
    });
    const inizioCatalogo = performance.now();
    const catalogo = await dati.carica();
    diagnostica.segna("catalogo", performance.now() - inizioCatalogo, catalogo.offline ? "dalla copia salvata" : "");
    mostraAvvio("caricamento", { testo: "Leggo le playlist…" });
    await applicaCatalogo(catalogo);
    const elenco = await playlist.carica();
    stato.cambia({ playlist: elenco.map((p) => rimappaPlaylist(p, catalogo.rinominati)) });
    mostraAvvio("pronto");
    vaiA(app, "cerca");
    diagnostica.segna("primaLista", performance.now(), "dall'apertura della pagina");
    if (catalogo.offline) {
      const quando = dataBreve(catalogo.costruitoIl);
      mostraAvviso(`Dati ${quando ? `del ${quando}` : "salvati"}, non aggiornati: rete assente.`, "", {
        duration: DURATA_AVVISO_LUNGO_MS,
      });
    }
  } catch (err) {
    diagnostica.registra("avvio", err);
    mostraAvvio("errore", { testo: testoErroreAvvio(err), accesso: eErroreAccesso(err) });
  }
}

// "Aggiorna dati ora" (Impostazioni): rilegge il catalogo anche se la copia in cache è uguale.
async function aggiornaDati() {
  const catalogo = await dati.carica({ forza: true });
  await applicaCatalogo(catalogo);
  stato.cambia({ playlist: stato.leggi().playlist.map((p) => rimappaPlaylist(p, catalogo.rinominati)) });
}

// --- avvio -------------------------------------------------------------------------
registraServiceWorker();

// Anteprima senza token: app/?dati=<indirizzo di un catalogo.json>. Per esempio,
// servendo 05-hobby/musica/ in locale: /app/?dati=../app-dati/catalogo.json
const parametri = new URLSearchParams(window.location.search);
if (parametri.get("dati")) {
  const url = new URL(parametri.get("dati"), window.location.href).href;
  salvaConfig({ tipo: "url", url });
  history.replaceState(null, "", window.location.pathname);
}

if (configPronta()) avviaApp();
else mostraOnboarding();
