# Contesto — Jukebox (app musica per il telefono)

## Cos'è

`05-hobby/musica/app/` è una **PWA** che cerca e filtra il catalogo musicale
unificato di Nicolò (fase 1 della rotta musica, `liste/dati/catalogo.sqlite`),
crea playlist a più filtri e le riproduce **senza mandarlo alle altre app** dove
si può evitare. Nasce dal piano
[`plans/2026-09-28-app-musica-telefono.md`](../../../plans/2026-09-28-app-musica-telefono.md),
che copre 7 tappe (M1-M7): **M1 e M2 sono fatte** (le note in fondo al piano
raccontano deviazioni e scelte, data per data).

È un repo Git **separato e pubblico** (`Trava91/musica-app`, online su
https://trava91.github.io/musica-app/): il sorgente non contiene segreti né dati
(il PAT lo inserisce l'utente a runtime). I dati veri (`catalogo.json`,
`playlist.json`) stanno in `app-dati/`, cartella **sorella**, repo **privato**
(`Trava91/musica-dati`) — scelta esplicita di Nicolò il 28/09/2026 ("per adesso
privata con token").

## Il problema che risolve: riprodurre senza uscire dal Jukebox

Nicolò non vuole essere rimandato a YouTube/Spotify/SoundCloud, e vuole la
musica anche a schermo spento. Ma YouTube **vieta** la riproduzione in
background dal player incorporato (Developer Policies III.I.9) e Spotify
richiede **Premium** per essere comandato da un'altra app. In più, con un'app
esterna la coda non può andare avanti da sola: Android non avvisa il Jukebox
quando un brano finisce.

Motori di riproduzione (`js/nucleo/motori.js`), in ordine di priorità per ogni brano:
1. **file** sul telefono → suona nel Jukebox stesso (`lettore.js`, Media
   Session): avanza da solo, pausa vera, schermo spento. **È la strada scelta da
   Nicolò il 02/10/2026** (strada A): i file li prepara il PC (vedi sotto).
2. **Spotify Premium** → comandato dal Jukebox (M5, al prossimo periodo Premium
   di Nicolò: l'app sviluppatore Spotify funziona solo mentre è abbonato).
3. **NewPipe** → apre YouTube/SoundCloud senza pubblicità e a schermo spento
   (`intent://…;package=org.schabi.newpipe`), un brano alla volta.
4. **app Spotify gratuita** → apre il brano scelto, con pubblicità.
5. **web** → ultimo ripiego.

**Una playlist suona con UN SOLO motore alla volta** (`motori.pianoRiproduzione`).

## Archivio audio sul PC e file sul telefono

- `strumenti/prepara.py` procura l'audio in `05-hobby/musica/audio/`
  (fuori dai repo): da YouTube l'Opus, da SoundCloud AAC/mp3, i brani
  solo-Spotify cercati su YouTube Music e abbinati per artista, titolo e durata.
  Poi li copia sul telefono (adb, `Music/Jukebox`): dalla versione 20 il Jukebox li suona
  da quella cartella, senza importarli (`js/dati/file-audio.js`).
- **Archivio** (scelta di Nicolò, 05/10/2026): tutti i brani "scelti"
  (8.392, circa 40 GB) a giri da 30 minuti lanciati a mano. **Si gestisce con la
  skill `/archivio-musica`** ("scarica un'altra tranche"), che rispetta il
  limite anti-bot di YouTube (massimo 2-3 giri di fila). Al 06/10/2026:
  1.333 brani, 6,8 GB.
- `strumenti/archivio.py`: metadati dentro i file, `audio/indice.html`,
  `audio-per-nome/` (hard link), registro delle fonti, riallineamento e orfani.

## Regola d'oro: il contratto dati

`strumenti/esporta.py` (Python, autonomo, non importa da `liste/motore/`) legge
**una copia** di `liste/dati/catalogo.sqlite` e scrive `app-dati/catalogo.json`
nel contratto v1 documentato in testa allo script. `js/dati/catalogo.js` lo legge con
quella stessa forma (campi abbreviati: `a`/`t`/`v`/`k`/`g`/`b`/`c`/`e`/`s`/`r`/`x`/`q`,
più la tabella `rinominati`).

> **Se cambia un campo del contratto, va cambiato su ENTRAMBI i lati**:
> `esporta.py` *e* `js/dati/catalogo.js` (più `js/nucleo/cerca.js`, che si aspetta quei nomi).

Per `playlist.json` il contratto è simmetrico ma **scritto dall'app stessa**
(non da `esporta.py`): la forma è documentata in testa a `js/nucleo/regole.js`.

**Gli id dei brani possono cambiare** (sono impronte delle fonti: cambiano se
si uniscono doppioni o un brano guadagna/perde una fonte; non cambiano
correggendo un titolo). Per questo `esporta.py` scrive la tabella cumulativa
`rinominati`, il Jukebox la usa per spostare i file e correggere le playlist, e
`prepara.py --riallinea` riaggancia l'archivio. A revisione del catalogo finita
resta da rendere gli id stabili alla radice (`liste/motore/catalogo.py`).

## Perché non tocca `liste/`

La revisione del catalogo (fase 1) prosegue in un'altra sessione: `esporta.py`
fa sempre `shutil.copy2` prima di aprire il database, mai l'originale. Nessun
file sotto `liste/` viene toccato da questo progetto prima dello Step 9.1 del
piano (aggancio a `aggiorna.py`), e solo a revisione chiusa.

## Stato

- **Restauro (16–19/11/2026; finito e pubblicato)** (piano
  [`plans/2026-11-14-restauro-jukebox.md`](../../../plans/2026-11-14-restauro-jukebox.md)):
  due pubblicazioni, entrambe in `main` e online: R1 (versione 16: codice nuovo, aspetto invariato)
  il 16/11/2026 e **R2 (versione 18: stile hi-fi, artisti, coda, «indietro», accessibilità) il
  19/11/2026**, dopo la prova via cavo sul telefono. La cartella è su `main` (i branch `restauro` e
  `restauro-stile` restano solo in locale); `prepara.py` e `valuta.mjs` girano da lì, e il controllo
  che tutto torni è `python strumenti/prepara.py --prova` (stesse playlist di prima).
  **Fase 8 (17/11/2026):** i pezzi dello stile hi-fi in `css/base.css` (gettoni),
  `css/componenti.css` e `js/ui/hifi/` (tutto col prefisso `hf-`), visibili in
  `anteprima/componenti.html`. Il volume della manopola passa da `sessione.impostaVolume()` e si
  ricorda in `jukebox.volume`.
  **Fase 9 (17–18/11/2026):** tutte le schermate sono nello stile hi-fi (versione 17, solo sul
  branch): disposizione in `css/schermate.css`; sotto i 700 px moduli impilati e barra delle
  sezioni in basso (con il mini lettore), da 700 px due colonne con Suona sempre a sinistra, da
  1.100 px il rack a tre zone. `styles.css` e i caratteri anni '50 sono stati tolti; nuova icona.
  Provata via cavo sul telefono il 18/11 (NewPipe però non si apre: punto aperto nel piano).
  **Fase 10 (18/11/2026):** ricerca e navigazione. Scrivendo compaiono sopra i risultati gli
  artisti e i generi che corrispondono (`nucleo/artisti.js`: `suggerimenti`); la **pagina
  dell'artista** (`ui/vista-artisti.js`) ha i brani per tipo e «Suona tutto», e c'è l'**elenco A–Z**
  (tasto «Artisti A–Z» della ricerca). **Metti in coda**: il «+» su ogni riga e la scheda del brano
  danno «Suona dopo» e «In fondo alla coda» (`sessione.accoda`: senza coda il brano diventa la
  coda e parte), la ✕ in «A seguire» toglie. I filtri attivi sono etichette con la ✕
  (`nucleo/etichette-filtri.js`). **Indietro** del telefono chiude la finestra o torna alla scheda
  di prima (`nucleo/percorso.js` + `ui/navigazione.js`, che ricorda anche dove era scesa ogni
  lista); scorciatoie da tastiera sul PC (`nucleo/scorciatoie.js` + `ui/tastiera.js`): `/`
  ricerca, Spazio pausa, ← → brano.
  **Fase 11 (18/11/2026):** accessibilità, documentazione. Ogni finestra si apre e si chiude da
  `ui/finestre.js`: il fuoco entra, dietro tutto è inerte, Tab gira dentro, Esc chiude, il fuoco
  torna al tasto di partenza. Gli avvisi arrivano anche a due aree per gli screen reader
  (`#annuncio`, `#annuncio-errore`). Un solo `main` (l'app) e un solo `h1`; i nomi accessibili
  contengono la scritta visibile; la barra delle sezioni sta prima delle sezioni nella pagina, così
  Tab segue il layout sul PC. **Lighthouse accessibilità 100 e best practice 100** (telefono e PC);
  axe-core 0 violazioni su 28 schermate e finestre. README riscritto.
- **Versione 19 (19/11/2026):** barra delle sezioni sempre visibile. Su Chrome 157 Android
  `100dvh` vale 760 px con 704 visibili (conta i tasti di Android): niente `100dvh` per l'app,
  che è `position: fixed; inset: 0`. La WebAPK sul telefono è ferma al 02/10 (icona vecchia blu
  notte): l'icona nuova arriva quando Chrome la aggiorna.
- **Versione 20 (26/11/2026): musica da una cartella del telefono.** Sull'Oppo il Jukebox aveva
  0 file importati (l'import in Cache Storage non era mai riuscito, e Chrome dava al sito solo
  ~11 GB): per questo apriva sempre Spotify o YouTube. Ora i file stanno in `Music/Jukebox`
  (6.303 brani, 26,8 GB sul Motorola g57) e l'app li legge con `showDirectoryPicker`: cartella
  scelta una volta in Altro, riferimento in IndexedDB `jukebox-cartella`, elenco in
  `jukebox.cartella.indice`. A ogni apertura il permesso torna «da chiedere»: al primo ▶ Chrome
  chiede «Consenti», poi la cartella si rilegge da sola. Tolti import, «Togli tutta la musica» e
  «Libera spazio» (lo spazio lo gestisce il PC). **Solo Jukebox a vista**: tasto in Cerca e spia
  premibile in Suona (scelta di Nicolò, tutti e due).
- **Versione 21 (26/11/2026): cambio brano veloce.** Con 6.300 file in una cartella sola Android
  impiegava **12 s** a trovarne uno per nome (misurato sul Motorola): il Jukebox era lentissimo a
  cambiare brano. Ora `prepara.py` mette i file in 256 sottocartelle dalle prime due cifre dell'id
  (`Music/Jukebox/0a/…`, ~25 l'una) e scrive `indice.json` (l'elenco dei file, così l'app non
  scorre niente): file trovato in 0,2–0,45 s, sottocartella ~1 s la prima volta poi ricordata.
  In più, appena parte un brano l'app apre già il file del prossimo e tiene aperti gli ultimi 6
  (⏭ e ⏮ immediati).
- **M1 (28/09/2026):** ricerca e filtri, playlist coi filtri e a mano, motori,
  link verso NewPipe/Spotify, coda, 5 schede.
- **Estetica (01–02/10/2026):** jukebox anni '50 in blu notte con neon, dal
  disegno su tela Claude Design. "Va bene per iniziare, la miglioriamo più avanti":
  sostituita dallo stile hi-fi anni '90/2000 col restauro (Fase 9, online dal 19/11/2026 con R2). Generi
  raggruppati solo nella vista (`js/nucleo/generi.js`): house/techno → "Tech house", disco house +
  disco/funk/soul → "Disco".
- **Online e installata (02/10/2026)** sul telefono di Nicolò (Oppo, Android
  11) col token; NewPipe 0.29.1 installato via adb.
- **M2 (02–06/10/2026):** file sul telefono suonati dal Jukebox; tasto grande
  sul brano che si vede; dal 22/10/2026 ⏮ ⏭ cambiano subito brano (coi file
  lo suona il Jukebox, con le app esterne lo apre lì; dal 16/11/2026 lo decide
  `js/nucleo/sessione.js`, le viste in `js/ui/` disegnano soltanto); ▶ su
  una riga suona la lista da lì; brano in corso evidenziato ovunque; scheda
  Suona sempre fedele a ciò che si sente, "Mostra altri" in "A seguire". In uso
  sul telefono: playlist "Hip Rap USA ITA (youtube)", 234 brani su 238.
- **Solo Jukebox (03/11/2026):** interruttore nelle Impostazioni (spento di
  default): acceso, il Jukebox non apre mai app esterne, i brani senza file
  appaiono spenti e un ▶ su uno di loro parte dal prossimo della lista che c'è.
- **Test:** 492 Node (`test/*.test.mjs`, dati inventati) + 50 Python
  (`strumenti/test_*.py`); `npm run verifica` lancia lint, tipi e tutti i test;
  `npm run prova` fa 13 giri nel browser sull'app vera, errori compresi, giradischi, disposizione a
  320/360/768/1.280 px, artisti, coda, «indietro» e tastiera (dal 16/11/2026, restauro);
  `npm run prova:componenti` prova nel browser la pagina dei componenti hi-fi (dal 17/11/2026).
- **Errori e velocità (restauro, fasi 6-7, 16/11/2026):** la Diagnostica (Impostazioni) elenca gli
  ultimi 20 errori e le misure di velocità (avvio, indice, ricerca…), con il tasto Copia; l'avvio ha
  tre stati (caricamento, errore con Riprova, pronto); un file audio rotto avvisa e passa al
  successivo (3 di fila e si ferma); la pagina ha lo scudo CSP; le playlist e i conteggi si
  calcolano una volta sola (`stato.calcola`, `stato.derivato`).
- **Da fare:** finire l'archivio; a revisione del catalogo chiusa →
  `esporta.py`, `--riallinea`, `--metadati`, `--riprova`, id stabili; poi M4
  (assistente DJ + Shazam), M5 (Spotify Premium), M6 (Deezer + lista da
  comprare). Idee non ancora fatte: Jukebox anche sul PC (legge da `audio/`),
  disegni di Impostazioni e scheda brano. M3 probabilmente non serve più.

## Limiti noti (per onestà)

- Vedi la sezione "Limiti noti" in `README.md`.
- `dj.js` copre solo Camelot/BPM/percorso armonico: `suggerisci()` e
  `scaletta()` per l'assistente DJ arrivano con M4 (servono prima esempi veri di
  Shazam da Nicolò).
- YouTube ferma chi scarica troppo (controllo anti-bot) e cambia spesso
  (errore 403 → aggiornare yt-dlp): dettagli nella skill `/archivio-musica`.
