import { RELEASE_5_20_0_HIGHLIGHTS } from './releaseNotes5200';
import { RELEASE_5_20_1_HIGHLIGHTS } from './releaseNotes5201';
import { RELEASE_5_21_0_HIGHLIGHTS } from './releaseNotes5210';
import { RELEASE_5_22_0_HIGHLIGHTS } from './releaseNotes5220';
import { RELEASE_5_19_1_HIGHLIGHTS } from './releaseNotes5191';
import { RELEASE_5_19_0_HIGHLIGHTS } from './releaseNotes5190';
import { RELEASE_5_18_1_HIGHLIGHTS } from './releaseNotes5181';
import { RELEASE_5_18_0_HIGHLIGHTS } from './releaseNotes5180';
import { RELEASE_5_17_1_HIGHLIGHTS } from './releaseNotes5171';
import { RELEASE_5_17_0_HIGHLIGHTS } from './releaseNotes5170';
import { RELEASE_5_16_1_HIGHLIGHTS } from './releaseNotes5161';
import { RELEASE_5_16_0_HIGHLIGHTS } from './releaseNotes5160';
import { RELEASE_5_15_4_HIGHLIGHTS } from './releaseNotes5154';
import { RELEASE_5_15_3_HIGHLIGHTS } from './releaseNotes5153';
import { RELEASE_5_15_2_HIGHLIGHTS } from './releaseNotes5152';
import { RELEASE_5_15_1_HIGHLIGHTS } from './releaseNotes5151';
import { RELEASE_5_15_0_HIGHLIGHTS } from './releaseNotes5150';
import { RELEASE_5_14_1_HIGHLIGHTS } from './releaseNotes5141';
import { RELEASE_5_14_0_HIGHLIGHTS } from './releaseNotes5140';
import { RELEASE_5_13_0_HIGHLIGHTS } from './releaseNotes5130';
import { RELEASE_5_12_0_HIGHLIGHTS } from './releaseNotes5120';
import { RELEASE_5_12_1_HIGHLIGHTS } from './releaseNotes5121';
import { RELEASE_5_11_1_HIGHLIGHTS } from './releaseNotes5111';
import { RELEASE_5_11_0_HIGHLIGHTS } from './releaseNotes5110';
import { RELEASE_5_10_0_HIGHLIGHTS } from './releaseNotes5100';
import { RELEASE_5_9_0_HIGHLIGHTS } from './releaseNotes590';
import { RELEASE_5_8_1_HIGHLIGHTS } from './releaseNotes581';
import { RELEASE_5_8_0_HIGHLIGHTS } from './releaseNotes580';
import { RELEASE_5_7_4_HIGHLIGHTS } from './releaseNotes574';
import { RELEASE_5_7_3_HIGHLIGHTS } from './releaseNotes573';
import { RELEASE_5_6_0_HIGHLIGHTS } from './releaseNotes560';
import { RELEASE_5_7_0_HIGHLIGHTS } from './releaseNotes570';
import { RELEASE_5_7_2_HIGHLIGHTS } from './releaseNotes572';
import { RELEASE_5_4_0_ADDITIONS } from './releaseNotes540';
import { RELEASE_5_4_2_HIGHLIGHTS } from './releaseNotes542';
import { RELEASE_5_4_3_HIGHLIGHTS } from './releaseNotes543';
import { RELEASE_5_4_4_HIGHLIGHTS } from './releaseNotes544';
import { RELEASE_5_5_0_HIGHLIGHTS } from './releaseNotes550';
import { RELEASE_5_4_5_HIGHLIGHTS } from './releaseNotes545';
// v2.6.0 and v2.6.1 intentionally share this exact Italian list — see the note
// next to RELEASE_2_6_HIGHLIGHTS in releaseNotes.ts.
const RELEASE_2_6_IT: string[] = [
  "Nodus per Zotero include ora una ricerca semantica multilingue completamente locale con un modello E5 small quantizzato. Il modello viene scaricato una sola volta, funziona sul dispositivo ed elimina la configurazione e il costo di un'API di embedding; gli indici compressi e i relativi vettori restano nel profilo Zotero.",
  "I PDF lunghi vengono ricostruiti per pagina, colonna e paragrafo, rimuovendo intestazioni e piè di pagina ripetuti e conservando le coordinate per citazioni ed evidenziazioni esatte. Un recuperatore limitato può riformulare le ricerche, ispezionare intervalli di pagine ed estendere le prove per due turni prima di rispondere, con OCR e analisi visiva quando necessari.",
  "Nel modale Novità, la N collegata di Nodus ruota formando una Z per identificare a colpo d'occhio i miglioramenti del componente aggiuntivo. Dentro Zotero, il componente aggiuntivo mantiene la normale N di Nodus.",
  "Strumenti inaugura Nodus Apps: crea con l'IA mini applicazioni complete e funzionanti — giochi, calcolatrici, pianificatori, sondaggi — con un catalogo iniziale già incluso. Ogni app può essere condivisa dal vivo con un codice QR o un PIN, così altre persone possono partecipare dal proprio telefono.",
  "Nuovo strumento Nodus Translate: traduci testo incollato, file e allegati di Zotero con il modello IA che preferisci. Conserva la struttura di DOCX ed EPUB e include una modalità facsimile per i PDF che mantiene il layout, le immagini e la geometria della pagina sostituendo il testo visibile.",
  "Generazione di immagini locale con FLUX.2 Klein: un modello scaricabile facoltativamente, con licenza Apache 2.0, che crea immagini direttamente sul tuo dispositivo, senza API, senza costi per utilizzo e senza inviare i tuoi prompt a terzi.",
  "Deep Research, Immersione e il Laboratorio di scrittura ora esportano report in PDF con un design professionale: copertina, indice navigabile, metriche in evidenza e sezioni numerate.",
  "Nodus Server, sperimentale: condividi una copia filtrata e di sola lettura di un deposito con una classe o un gruppo di lavoro, con accesso remoto da ChatGPT o Claude tramite un tunnel MCP protetto da OAuth. Viene eseguito sul tuo Docker, richiede una password di amministrazione sicura e riceve solo traffico HTTPS in uscita da Nodus Desktop.",
  "L'assistente di Nodus per Zotero diventa molto più completo: appare anche nel popup del lettore, risponde sul documento aperto o su più elementi selezionati, può evidenziare automaticamente i passaggi più rilevanti e salvare la conversazione come nota di Zotero.",
  "Nuova modalità agente in Nodus per Zotero: propone di creare note, evidenziazioni, etichette o modifiche ai campi a partire dalla conversazione, chiedendo conferma prima di applicare ogni azione.",
  "Il componente aggiuntivo Nodus per Zotero si installa e si aggiorna direttamente dalle Impostazioni, ed è anche pubblicato come file .xpi a ogni versione di Nodus per chi preferisce installarlo manualmente in Zotero.",
  "Nuova guida di benvenuto sui flussi connessi: spiega chiaramente quando usare il server MCP locale, quando usare il nuovo Nodus Server, come lavorare dentro Zotero e cosa offre il Toolkit completo."
];

export const RELEASE_2_6_2_IT: string[] = [
  "Il componente aggiuntivo Zotero ora divide l'indicizzazione in un indice rapido —estrae e suddivide il testo quasi subito— e uno completo che calcola gli embedding in background senza bloccare l'assistente. L'OCR è ora su richiesta invece di essere sempre attivo, e quando si legge un singolo documento l'intero testo viene usato direttamente nel contesto, eguagliando la velocità di altri strumenti di lettura.",
  "La ricerca semantica è più efficiente: le chiamate extra al modello vengono evitate quando ci sono pochi risultati, la riparazione delle citazioni è configurabile e i round di ricerca agentica sono regolabili (1 per impostazione predefinita). L'OCR viene elaborato in parallelo e gli embedding locali usano WebGPU quando disponibile, con fallback a Wasm.",
];

export const RELEASE_2_6_3_IT: string[] = [
  "Il componente aggiuntivo Nodus per Zotero si mantiene aggiornato da solo: si registra nel gestore di aggiornamenti di Zotero e installa ogni nuova versione automaticamente dall'ultima pubblicazione su GitHub, verificata da Zotero e applicata al riavvio. È attivo per impostazione predefinita e può essere disattivato nelle Impostazioni, che chiedono prima conferma.",
  "L'assistente di Nodus per Zotero risponde con precisione sui PDF lunghi: una mappa del documento gli fornisce dati reali sulle pagine —totale, pagina corrente, prima e ultima— così da non inventarli, e le domande su «pagina corrente», «ultima pagina» o «pagina N» recuperano quelle pagine esatte. Inoltre la prima risposta non attende più l'indicizzazione dell'intero documento: si calcolano solo gli embedding indispensabili e il resto prosegue in background.",
  "Nodus Server mantiene pubblicati in background tutti i depositi collegati, non solo quello aperto: cambiando deposito gli altri continuano a sincronizzarsi e a essere serviti, senza diventare obsoleti. Le Impostazioni mostrano ora tutte le tue connessioni con il relativo stato e puoi sincronizzare o disconnettere ciascuna separatamente.",
  "La generazione audio è più affidabile: la narrazione prosegue anche se esci dalla vista e recupera il suo avanzamento al ritorno, il riassunto di un report di Deep Research non viene più letto due volte e i segmenti lunghi non si interrompono più a metà parola. Anche la trascrizione con Whisper locale ora termina in background invece di essere annullata quando cambi schermata.",
  "I report PDF di Deep Research adottano un design più curato: copertina pulita con il marchio Nodus, riassunto esecutivo centrato, numerazione automatica delle sezioni e una matrice di tracciabilità compatta in forma di tabella.",
];

// Same order as RELEASE_3_0_0_HIGHLIGHTS — these arrays are matched by index, so a
// reordering here silently attaches an Italian sentence to a different highlight.
export const RELEASE_3_0_0_IT: string[] = [
  "Nuovo vault di Prosopografia, per studiare popolazioni storiche persona per persona. Acquisizione e critica delle fonti, risoluzione delle identità, factoidi con la loro prova, popolazioni, coorti e questionari, ricerca, analisi di rete a livelli e interscambio di dati: la prova sta attaccata al dato invece di restare dietro di esso.",
  "Nuovo vault di Fonti primarie, per lavorare con archivi storici. Repository e gerarchia archivistica, sessioni di acquisizione, collezioni di lavoro, modelli, file con la loro immagine, testo revisionato, estratti e collegamenti di prova, più mappa, cronologia, persone, relazioni, note e ricerca. Include un corpus documentale dimostrativo reversibile, con documenti sintetici, immagini generate e luoghi reali da gazetteer.",
  "Nuovo vault di Testimonianze, per storia orale e giornalismo. La sua unità non è la registrazione né la trascrizione: è l'intervista completa, con la sua preparazione, i suoi partecipanti, le sue sessioni, i suoi file originali, le sue trascrizioni e l'accordo con cui è stata fatta. Il menu resta a otto voci — Home, Cerca, Interviste, Partecipanti, Confronti, Note, Toolkit e Impostazioni — perché tutto il resto avviene dentro ciascuna intervista.",
  "Nuovo vault di Worldbuilding, per inventare mondi e scrivere al loro interno. Personaggi con la loro scheda completa, luoghi ad albero con 37 tipi, fazioni e culture, scene con doppio ordine —il giorno del mondo e l'ordine del racconto—, segreti che registrano chi li conosce e da quando, e un calendario proprio con le sue ere e i suoi mesi. Un personaggio è una persona con sopra uno strato di finzione, quindi eredita parentela, eventi di vita, luoghi e ritratto senza una seconda ontologia.",
  "La Biblioteca accademica si organizza attorno a una sola domanda: posso già usare quest'opera? I cinque stati della pipeline si riassumono in uno Stato leggibile, dodici colonne diventano otto, ogni riga ha un verbo principale, i filtri sono preimpostazioni che interrogano l'intero corpus, e un dettaglio per opera consente di ripetere ogni passaggio separatamente. I due indici prendono il nome da ciò che offrono —ricerca semantica e testo citabile— e un'opera analizzata dal suo riassunto non viene più conteggiata come «senza testo».",
  "Genealogia guadagna controllo su ciò che si vede: puoi nascondere e mostrare rami dell'albero, creare tipi di fatto propri che sono anche ricercabili, scegliere o creare un luogo già configurato mentre registri un fatto, e il calendario disegna finalmente gli eventi di più giorni come una barra continua.",
  "Docenza inaugura Analizzare —Chat, Idee e Grafo sul corpus del corso stesso— e trasforma «Unità didattiche» in un Deep Research con pubblico: lo stesso materiale produce un piano per chi tiene la lezione oppure appunti pronti da consegnare agli studenti, e il pubblico attraversa tutti e tre i prompt nelle sette lingue invece di essere aggiunto alla fine.",
  "Il server MCP e Nodus Server raggiungono la parità con i nuovi vault: Worldbuilding, Fonti primarie, Prosopografia e Testimonianze appaiono ora negli snapshot, espongono i loro strumenti e superano le stesse validazioni degli altri.",
  "La barra di Nodus in Zotero si connette da sola. Prima leggeva la sua configurazione una volta sola all'avvio, quindi aprire Zotero prima di Nodus ti lasciava «non connesso» fino a premere «Prova connessione» a mano; ora riprova con attesa crescente, al ritorno su Zotero, all'apertura delle sue impostazioni e prima di inviare un messaggio, e segue un Nodus che si riavvia su un'altra porta o ruota il suo token. Componente aggiuntivo 3.0.0.",
  "Il copilota di Word corregge la sua navigazione e si vede finalmente nella tua lingua. E l'assistente di configurazione smette di promettere «l'API locale di Zotero 7»: ciò che Nodus usa è l'implementazione locale della Web API v3 di Zotero, ed è quello che ora dice, in tutte e sette le lingue.",
  "Nodi sa finalmente cosa Nodus ha davvero: descrive il Toolkit già implementato, i vault disponibili, la roadmap del server, la collaborazione e le applicazioni per iOS e iPadOS in programma. In Worldbuilding, inoltre, risponde sulla stessa base e con le stesse citazioni della chat del mondo.",
  "Il turco è la settima lingua completa di Nodus, terminologia di parentela inclusa, e tutte le superfici del Toolkit sono finalmente tradotte.",
  "Il primo avvio cambia: la guida mostra la sola introduzione e ti dice dove sono le altre, e poi una schermata ti lascia dare un nome al tuo primo vault e scegliere la sua modalità invece di consegnarti un vault accademico chiamato «Principale». I dieci tutorial pubblicati vivono nelle Impostazioni, su quattro scaffali con schede e casella di ricerca, e quello di ogni vault appare quando lo crei.",
  "La configurazione dell'IA si può ora rinviare, e un download di modello che non vuoi più si annulla da dove è stato avviato.",
  "Suggerisci o segnala include ora un sondaggio facoltativo da 0 a 10 —copertura, usabilità, prestazioni, stabilità e design— con spazio per scrivere quello che vuoi. Tutte le risposte vanno in un unico thread pubblico condiviso invece di aprire una nuova segnalazione ogni volta, con la tua versione di Nodus e il tuo sistema operativo già compilati.",
  "Tre correzioni che si notano ogni giorno: i report in PDF uniformano il loro marchio per vault e perdono le bande grigie che alcuni lettori disegnavano attorno all'immagine di copertina, la personalizzazione della barra laterale è per vault invece che globale, e le immagini si caricano tramite la cache nativa e si possono scaricare nella loro risoluzione originale.",
];

export const RELEASE_2_7_0_IT: string[] = [
  "I tutorial di Nodus si possono ora guardare in video senza uscire dall'applicazione. Al primo avvio ti viene chiesto come preferisci imparare —guardare i tutorial o leggere la guida— e Impostazioni → Tutorial apre la stessa griglia, con lettore integrato, contrassegno «visto» condiviso tra i depositi e la guida scritta sempre a un clic come percorso offline. Anche i tour guidati di ogni deposito propongono il loro video, e il catalogo si aggiorna da solo ogni volta che ne pubblichiamo uno nuovo.",
  "I backup automatici non bloccano più l'applicazione. L'archivio viene ora compresso e cifrato senza bloccare il processo principale, così una libreria grande smette di scattare ogni mezz'ora; la sincronizzazione con Nodus Server fa lo stesso con la propria compressione. Il formato dei backup non cambia e quelli esistenti si ripristinano esattamente come prima.",
  "Nodi torna a rispondere all'istante e le sue liste si comportano bene. Le note rapide e la chat ora scorrono invece di schiacciare le righe e tagliare il testo a metà, e la mascotte non resta più congelata mentre il processo principale è occupato.",
  "Due ritocchi di interfaccia: il pulsante Aggiorna dell'intestazione non è più riempito con il colore d'accento e si uniforma al resto della barra, e nella scheda della persona i pulsanti di aggiunta (relazioni, luoghi, varianti del nome ed eventi di vita) si riducono a un'icona con descrizione al passaggio del mouse, così titolo e descrizione di ogni sezione tornano a stare su una riga.",
  "L'installazione del copilota di Word non tocca più la cache dei componenti aggiuntivi di Office. Prima venivano cancellati singoli file da quella cache —cosa che Microsoft sconsiglia— e ciò poteva impedire il caricamento di tutti i componenti aggiuntivi di Word; ora basta reinstallare dalle Impostazioni e riaprire Word. Il manuale del componente aggiuntivo descrive la vera procedura di installazione e come distinguerla da un guasto proprio di Office.",
];

/** Italian history, indexed by release and highlight order. */
const RELEASE_3_0_4_IT: string[] = [
  "Un client MCP può mettere in coda i report di Deep Research. Finora il client che ne chiedeva uno doveva tenere aperta la chiamata per tutta la generazione — diversi minuti in cui qualsiasi cosa poteva scadere — e rischiava di scontrarsi con un report avviato da te nell’applicazione. Ora lo mette in coda e torna a consultarlo quando vuole: Nodus ha un’unica corsia di generazione condivisa con la finestra, così non girano mai due report insieme; la striscia della coda contrassegna con un distintivo MCP quelli che arrivano da un client e Nodi ti avvisa quando uno finisce o fallisce, perché chi l’ha chiesto potrebbe essersi già disconnesso. Ogni lavoro resta legato alla cassaforte in cui è stato messo in coda, e cambiare cassaforte annulla ciò che era ancora in attesa per un’altra.",
  "Un’immagine fallita si può ritentare con un altro motore. Il nuovo tentativo riutilizzava il fornitore e il modello salvati sull’immagine che si era appena rifiutata, così un report bloccato su «non è stato possibile generare l’immagine» tornava sempre allo stesso motore, e cambiare fornitore nelle Impostazioni non serviva a nulla. Ora il motore viene da ciò che chiedi o dalle Impostazioni: un’immagine fallita si apre con il predefinito attuale, una già generata mantiene il suo, e la finestra di progettazione guadagna un selettore di modello con l’intero catalogo e il prezzo per immagine, mentre il piè di pagina dice che cosa userà il pulsante. Anche il motivo reale del fallimento apre il messaggio, tradotto in tutte e sette le lingue, invece di stare sotto un titolo generico che lo contraddiceva.",
  "La mappa degli argomenti disegna un’idea ben collegata per quello che è. Aprire un’idea centrale la appiattiva in una stella: il percorso limitava le sue idee nell’ordine del database prima di ordinarle per rilevanza, così alcuni dei suoi dibattiti più forti sparivano in silenzio, e conservava solo i collegamenti che aveva attraversato lui stesso, cosicché nessun ramo poteva ramificarsi per quanta profondità avessi impostato. Ora si espande partendo dal collegamento più forte, conserva tutti i collegamenti fra le idee che mostra, ripartisce ogni livello fra dibattiti, sostegni e il resto invece di lasciare che i dibattiti prendano tutti i posti, e l’intestazione conta le connessioni reali dell’idea e quanti collegamenti sono rimasti non disegnati.",
];

const RELEASE_3_0_3_IT: string[] = [
  "I report escono da Deep Research in blocco, e anche dalla loro scheda. Tutto ciò che la galleria produceva usciva uno alla volta, passando dal lettore: una libreria di trenta report significava trenta finestre di salvataggio, e una scheda non si poteva scaricare senza prima aprirla. Ora il pulsante Scarica dell’intestazione riutilizza la modalità di selezione — «seleziona tutto» compreso —, ti lascia scegliere Markdown, PDF o entrambi e consegna un unico ZIP; ogni scheda e ogni riga guadagnano inoltre la propria icona di download. I PDF vengono stampati uno alla volta con una barra di avanzamento, perché quella passata può durare un minuto e un minuto in silenzio sembra un blocco.",
  "Il design dell’immagine di un report può ora suggerirti la scena. «Suggerisci con l’IA» scrive nel campo del prompt una descrizione visiva ricavata dal riassunto del report stesso — la stessa che il generatore si sarebbe scritto da sé e che finora non vedevi mai. Puoi modificarla, e non viene salvato nulla finché non generi con essa.",
  "Annullare una narrazione ora la annulla davvero. Il pulsante non produceva nulla di visibile: il lavoro proseguiva fino alla fine della sezione — minuti di attesa, o all’infinito se la voce non rispondeva mai — e restava poi bloccato per tutto il resto della sessione, senza modo di ricominciare. Ora il clic viene riconosciuto subito, il segmento in corso viene scartato e una voce locale smette di consumare un core per finire una narrazione che nessuno ascolterà.",
];

const RELEASE_3_0_2_IT: string[] = [
  "Deep Research non afferma più di quanto possa sostenere. Ogni citazione viene verificata rispetto a ciò che la fonte dice davvero, e quella che non la sostiene sparisce dal testo e dalla bibliografia. Chi redige riceve ora il contenuto reale di ciò che cita — l’enunciato di ogni idea, ciò che afferma ogni lacuna, chi sostiene ciascuna posizione di un dibattito e il testo letterale di ogni passaggio con la sua pagina —, così i disaccordi fra autori vengono argomentati con nomi anziché citati di sfuggita. La copertura dichiarata è quella realmente citata, non quella assegnata.",
  "Un nuovo pannello indica quali affermazioni conviene verificare prima di citarle. Un terzo delle citazioni che superano la verifica ha un riscontro parziale: la fonte sostiene una versione più debole di quanto la frase affermi. Il report le elenca accanto al testo della loro fonte e all’autore e anno da aprire, così controllare un report passa dal leggere opere intere al confrontare una manciata di coppie.",
  "La mappa degli argomenti e i dibattiti non congelano più la finestra. Disegnavano in un colpo solo decine di migliaia di elementi e l’intera applicazione restava bloccata per uno o due secondi all’apertura; ora vengono disegnati a tratti mentre scorri. La mappa si dispiega inoltre un ramo alla volta invece di aprirsi tutta, così puoi seguire una linea argomentativa senza perderti.",
  "I personaggi intervistati parlano invece di recitare. In modalità dimostrativa rispondevano leggendo la propria scheda ad alta voce; ora rispondono con la loro voce, il loro carattere e i loro silenzi, come in un’intervista vera.",
  "Il runtime di Codex incluso in Nodus genera anche immagini, così puoi creare illustrazioni senza configurare alcuna chiave aggiuntiva se hai già collegato il tuo abbonamento ChatGPT. E la generazione con Google torna a funzionare: le veniva richiesto un formato di immagine che non accetta più.",
  "Gli aggiornamenti su macOS tornano a installarsi da soli. Nodus scaricava la nuova versione e poi non riusciva a chiudersi, così il programma di installazione restava in attesa all’infinito; forzare la chiusura se lo portava dietro e riaprivi sulla versione precedente, senza il minimo avviso. Ora la chiusura va sempre a buon fine, il programma di installazione porta a termine il lavoro anche se forzi l’uscita, e se un aggiornamento non si installa Nodus te lo dice all’avvio invece di riprovarci in silenzio.",
];

const RELEASE_3_0_1_IT: string[] = [
  "Le sezioni che restavano a pensare ora si aprono subito. Il grafo, la mappa degli argomenti, i dibattiti, il percorso di lettura e le schede d'autore si caricavano percorrendo l'intera biblioteca e bloccavano tutta l'applicazione mentre lo facevano; ora chiedono solo ciò che mostrano. In una cassaforte di quasi 10.000 idee il grafo passa da 2,7 secondi di finestra congelata a meno di 0,2.",
  "Nodi resta fermo quando non ha nulla da dire e torna a muoversi appena ce l'ha. La sua animazione non si fermava mai, nemmeno con l'applicazione a riposo: costava in permanenza mezzo core e scaldava la macchina. Ora mantiene la posa qualche secondo dopo l'ultima attività e si sveglia al passaggio del mouse, a un cambio di stato o all'arrivo di una notifica. Nessuna animazione è stata rimossa.",
  "La cache del testo estratto dai PDF ora ha un limite. Veniva scritta e mai ripulita, arrivando a occupare un quarto del file della cassaforte, che per giunta finisce intero in ogni backup. Ora è limitata a 64 MB conservando il più recente; nulla va perso, perché qualsiasi testo scartato viene riestratto dal suo PDF quando serve.",
];

const RELEASE_3_1_0_IT: string[] = [
  "Un vault può vivere su un server ed essere copiato per intero sul tuo computer. Quando lo crei scegli tra locale, come sempre, e connesso. Scrivi l’indirizzo del server e le tue credenziali e scarichi lo spazio a cui hai accesso. È un vero database sul tuo disco, quindi tutto funziona uguale, anche senza connessione. Si aggiorna da solo in background.",
  "Ogni account ha un livello di accesso in ogni spazio, e quel livello decide dove finisce il tuo lavoro. In lettura, tutto ciò che scrivi o generi resta sul tuo computer e non esce mai. In scrittura, le tue note e i tuoi rapporti raggiungono il vault principale alla prossima connessione del proprietario, e nel frattempo la schermata indica quante modifiche sono in attesa. Se ti revocano l’accesso, il vault resta intero sul tuo computer e smette soltanto di sincronizzarsi. Ora si condividono anche i vault di genealogia, insegnamento, studio e database.",
  "Questo computer può essere il server, senza Docker né dominio. Nelle Impostazioni scegli la modalità di base e Nodus lo avvia da solo. La scheda dice in ogni momento chi può collegarsi, solo questo computer, la tua rete locale o la tua Tailscale, e non serve mai nulla senza cifratura. Per collegare il telefono c’è un codice breve e leggibile, senza lettere che si confondono.",
  "Abbiamo corretto ciò che l’informativa sulla privacy diceva degli embedding. Sosteneva che non vengono mai caricati, e da quando esiste la ricerca semantica condivisa non era più vero. I vettori delle idee viaggiano davvero, per poter cercare per significato da una replica o dal telefono. Il documento ora lo dice, e c’è un nuovo interruttore, «Includi i vettori semantici», che lo ferma sul serio. Inoltre, un vault di studio o insegnamento condiviso non invia più registrazioni delle lezioni, tentativi né voti.",
];

const RELEASE_3_2_0_IT: string[] = [
  "Cercare per significato su un server Nodus non lo lascia più incapace di rispondere agli altri. Finora, mentre risolveva una ricerca, tutte le altre richieste aspettavano il loro turno. Quel calcolo ora gira su thread separati e il server continua a rispondere. Si nota soprattutto quando più persone consultano nello stesso momento.",
  "Il server non mette più da parte memoria alla cieca. Teneva in memoria tre vault pubblicati, di qualunque dimensione, e con un corpus grande superava il gigabyte. Il limite ora si misura in memoria e non in un numero di vault. Chi amministra un server può alzarlo se la sua macchina ha spazio.",
  "La coda di Deep Research ora dice a che punto è. Il rapporto in corso di generazione ha una barra con la sua percentuale reale, e quelli in attesa indicano quanti li precedono. Prima girava soltanto un'icona, senza modo di distinguere uno appena avviato da uno che stava per finire.",
  "Un rapporto finito appare da solo nella galleria. Se ne mettevi in coda diversi, tutti tranne l'ultimo restavano fuori finché non uscivi dalla sezione e rientravi. E un rapporto che viene generato ma non può essere salvato ora lo dice, invece di sparire senza lasciare traccia.",
  "Generare un rapporto non blocca più la finestra. Nodus percorre l'intero corpus più volte per ogni rapporto, e ognuna di quelle ricerche lasciava l'applicazione ferma per tutta la sua durata. Ora procedono a tratti e restituiscono il controllo tra l'una e l'altra, così puoi continuare a lavorare mentre il rapporto viene scritto.",
];

const RELEASE_3_2_1_IT: string[] = [
  "Un rapporto di Deep Research scritto sul telefono o su un altro computer ora arriva al vault. Il server accettava soltanto modifiche da 64 KB e un rapporto di quindici pagine occupa quasi il triplo, quindi veniva sempre rifiutato. Il limite sale a 256 KB per modifica e chi amministra un server può regolarlo.",
  "Una modifica che il server non può accettare ora spiega perché. Prima diceva soltanto che era troppo grande, senza dire quanto occupava né quale fosse il massimo. E una coda di modifiche che non entrava in un invio restava bloccata per sempre. Ora viene divisa in invii più piccoli finché non si svuota.",
];

const RELEASE_3_2_2_IT: string[] = [
  "Un errore di sincronizzazione già risolto smette di essere mostrato. Il pannello del vault poteva mostrare un guasto del server per tutto il resto della sessione, proprio accanto a una pubblicazione andata a buon fine. L'avviso sparisce appena la sincronizzazione torna a funzionare.",
];

const RELEASE_3_2_3_IT: string[] = [
  "La ricerca sul telefono smette di fallire quando ciò che cerchi compare in un tema, in un personaggio o in una scena. Bastava una sola di quelle schede perché l'app non riuscisse a leggere la risposta e non mostrasse alcun risultato. Ora ogni risultato arriva identificato e l'elenco si apre per intero.",
  "Un rapporto di Deep Research si può contrassegnare come letto, sul computer e sul telefono. La galleria lo dice a colpo d'occhio, con un contrassegno sulla copertina e il titolo più leggero, così non serve più aprire venti rapporti per capire quale resta da leggere.",
  "Sul telefono, seleziona un passaggio di un rapporto e conservalo come segnalibro di lettura. Ce n'è uno solo per rapporto, resta segnato nel testo stesso e riaprendo il rapporto si arriva proprio lì. Toccando il passaggio segnato lo puoi togliere.",
  "Ogni opera sul telefono ha ora un pulsante che la apre in Zotero per iPhone e iPad. La chiave di Zotero smette di essere una riga morta della scheda e diventa la via di ritorno al PDF, alle note e alle annotazioni che stanno nell'altra applicazione.",
];

const RELEASE_3_2_7_IT: string[] = [
  "Deep Research introduce evidenziazioni in sei colori, commenti a margine e un evidenziatore che può restare attivo. Anche i segnalibri passano al margine. Tutto viene salvato nel deposito e sincronizzato tramite Nodus Server tra computer e dispositivo mobile, anche se il telefono perde la connessione mentre annoti.",
  "Tornare a un rapporto è più facile. La biblioteca può separare i rapporti letti da quelli ancora da leggere, e i loro indicatori restano chiari sia in modalità chiara sia scura. Il segnalibro porta al passaggio esatto dalla barra e si rimuove dalla sua icona a margine. Le evidenziazioni spariscono con un clic, mentre i commenti si possono modificare o eliminare con conferma.",
  "Il Grafo ora si apre come un atlante leggibile del corpus. Prima mostra una costellazione di temi, entrando in uno rivela le idee più collegate, e le viste di contraddizioni, lettura, elementi in attesa e autori presentano scene delimitate. I corpora grandi si caricano per livelli invece di trasformarsi in un groviglio.",
  "Le risposte in corso non sembrano più un messaggio vuoto. Nodi e l'Assistente di ricerca mostrano lo stesso indicatore animato a tre punti mentre pensano, adattato sia alla finestra principale sia a quella mobile.",
];

const RELEASE_3_2_6_IT: string[] = [
  "Il livello di ragionamento appartiene ora a ogni attività. Prima, alzarlo su Immersione lo alzava anche su Deep Research e su tutte le altre che usavano quel modello. Ora ogni attività conserva il proprio, e in Fornitori si continua a fissare il valore predefinito del modello.",
  "Quel livello comanda anche sulle scansioni. L'estrazione, i riassunti e la fusione lo ignoravano del tutto e giravano sempre al livello più economico, qualunque cosa dicesse il selettore. Se non ne scegli nessuno, continuano a girare senza ragionamento ed esattamente alla stessa velocità.",
  "Idee consulta ora il deposito ogni volta che vi entri. Se una scansione terminava mentre eri in un'altra sezione, al ritorno poteva continuare a mostrare a lungo il conteggio precedente. Il primo caricamento riporta sempre le idee e il totale attuali.",
  "Svuotare le notifiche funziona allo stesso modo da Nodi e dall'intestazione. Dopo la conferma rimuove l'attività recente e scarta gli avvisi già visibili, mentre quelli futuri possono ancora arrivare. Le anteprime delle citazioni nella finestra mobile non restano più bloccate sul caricamento.",
  "Nodi può leggere per intero i rapporti di Deep Research e le Immersioni della vista corrente. Selezionando un passaggio compare una barra per copiarlo, lasciare un segnalibro persistente o chiedere a Nodi con quelle parole già citate. Funziona dentro Nodus e nella finestra mobile.",
  "Autori guadagna una vista Salvati accanto alle schede e alla matrice di sintesi. Puoi salvare qualcuno dalla scheda o dal dossier e ritrovarlo anche dopo una nuova scansione del deposito. Ricerca, filtri, esportazione e navigazione nel grafo restano disponibili dentro quella selezione.",
  "Novità e l'aggiornamento smettono di consumare risorse dopo essersi presentati. Le animazioni decorative si fermano, l'avanzamento del download si aggiorna a un ritmo ragionevole e la finestra di aggiornamento viene smontata alla chiusura. Anche la vecchia galleria mobile non ricompare nelle versioni successive.",
  "Gli assistenti collegati tramite MCP possono consultare ogni livello leggibile del deposito attivo, anche dopo aver cambiato tipo di deposito quando il client conserva un catalogo precedente. Possono anche elencare i Deep Research salvati e aprire il contenuto completo di ciascun rapporto. Le grandi raccolte si percorrono pagina per pagina senza raggiungere il limite di risposta.",
];

const RELEASE_3_2_5_IT: string[] = [
  "Le analisi tornano a creare idee nuove nei corpora grandi. Superate le 9999 idee, Nodus non sapeva più numerare la successiva e l'analisi approfondita di ogni opera falliva proprio alla fine, quando tutto il lavoro dell'IA era già stato speso. Un corpus fermo da settimane torna a crescere.",
  "La coda di analisi dice perché qualcosa è fallito. Prima mostrava solo «Fallito» e il motivo restava nella console di sviluppo, dove nessuno sarebbe andato a guardare. Lo stato di un'opera fallita porta ora il messaggio al passaggio del mouse, senza uscire dalla barra.",
  "Il livello di ragionamento si sceglie dove si sceglie il modello. In Impostazioni › Modelli, ogni attività che usa un modello Codex porta il suo livello accanto, da Basso a Massimo. Meno ragionamento risponde prima, e in un'analisi lunga quella differenza si misura in ore.",
  "Quel livello appartiene al modello, non all'attività. Sceglierlo in Modelli o in Fornitori è la stessa scelta, e tutte le attività che usano quel modello rileggono lo stesso valore. Lasciato su Predefinito, continua a seguire la raccomandazione del modello stesso anche se Codex la cambia.",
];

const RELEASE_3_2_4_IT: string[] = [
  "Le notifiche hanno ora un pulsante tutto loro nell'intestazione, subito prima di Impostazioni. Apre le stesse due liste che mostra Nodi: gli avvisi pubblicati da Nodus e quello che l'applicazione ha fatto. Funziona anche con la mascotte disattivata, che era proprio il caso in cui non c'era modo di raggiungerle.",
  "Nodus può ora dirti qualcosa tra una versione e l'altra: un sondaggio, un problema noto, una modifica importante. Ogni avviso arriva nella tua lingua, può contenere un link e resta da leggere finché non lo leggi, uno alla volta. Si disattiva nelle Impostazioni, e da quel momento Nodus smette di richiederlo.",
  "L'intestazione resta con meno icone. Depositi, Collezioni e Roadmap escono dalla barra di destra. Il deposito attivo si apre dal distintivo al centro, che ora si vede a qualsiasi larghezza di finestra. Collezioni vive nella palette dei comandi e la roadmap si trova nelle Impostazioni, dentro Informazioni su Nodus.",
  "La casella in arrivo compare solo quando è arrivato qualcosa da un altro dispositivo. Su un computer senza depositi collegati era un'icona perennemente vuota accanto a un'altra che non lo è mai. Anche il pulsante di aggiornamento sparisce dai depositi di fonti primarie, che non si sincronizzano con Zotero.",
  "Nodus dice finalmente dove trovarlo fuori dall'applicazione. La finestra delle novità e le Impostazioni, in Informazioni su Nodus, portano a Reddit, YouTube e X con l'icona di ogni rete. I collegamenti si aprono nel tuo browser e l'applicazione non invia nulla a quelle reti.",
  "Nodus mostra come si presenta su un telefono. Una galleria che compare una sola volta percorre nove schermate dell'app per il telefono, dice che cosa fa già e che cosa non fa ancora, e rimanda a un breve sondaggio su quanto ti interessa. Le immagini e il modulo sono in inglese, e la galleria stessa lo avverte.",
  "Leggere un rapporto sul telefono cambia in tre punti. Seleziona un passaggio e fai una domanda su di esso: le parole entrano nella conversazione di quel rapporto come citazione. Segnalibro e Chiedi ora vengono per primi nel menu di selezione, prima di Copia. Una fonte si apre nell'istante in cui viene premuta, e le citazioni che avevano smesso di rispondere si riaprono.",
  "Il motore di IA locale di Nodus smette di rispondere all'indirizzo sbagliato quando era già in funzione. La richiesta che avviava il server raggiungeva l'interfaccia giusta, quelle che lo trovavano acceso no, ed è da lì che arrivavano vettori vuoti, senza alcun avviso. Ora entrambi i percorsi leggono lo stesso indirizzo, e un test li tiene insieme.",
  "I pulsanti che arrivavano senza la loro icona ora ce l'hanno. Un nome che il set di icone non possiede non disegna nulla, così il pulsante restava al suo posto e si poteva premere mostrando uno spazio vuoto, come accadeva ad Avanti in Lacune accanto a un Indietro che la freccia ce l'aveva. Dodici nomi distribuiti su ventisei punti tornano a essere disegnati, e un test rifiuta qualsiasi icona inesistente.",
  "Un deposito accademico si apre con meno sezioni. Lacune diventa una scheda dentro Copertura, perché una lacuna significa qualcosa solo guardando che cosa manca alla tua domanda. Ipotesi e Percorso di lettura restano nascosti all'inizio, dato che su un corpus appena sincronizzato rispondevano con rumore. Entrambi tornano dalle Impostazioni.",
];

const RELEASE_5_1_0_IT = [
    "La modalità Automatica distribuisce ora il lavoro dell’IA in parallelo e adatta il ritmo a ogni fornitore, modello e credenziale. Nei test certificati, l’indicizzazione è terminata più di due volte più velocemente senza perdere citazioni, ordine o controlli di integrità. Le barre di elaborazione mostrano ora il tempo totale e quello di ogni elemento. Se devi limitare il carico, puoi scegliere da 1 a 8 attività simultanee.",
    "I modelli di LM Studio, Ollama e Nodus hanno ora abbastanza tempo per completare analisi impegnative. Se un passaggio è troppo pesante, Nodus lo divide e prosegue invece di abbandonare l’intero documento. Gli errori spiegano la causa nella lingua dell’interfaccia e il selettore generale consente di caricare e salvare modelli senza tornare alla configurazione iniziale.",
    "L’importazione percorre ora per intero le librerie personali e di gruppo, inclusi allegati, note, collezioni, documenti autonomi e metadati bibliografici. Nodus verifica ogni copia, ripara i file incompleti e consente di riprendere un’importazione annullata senza segnare come concluso un lavoro difettoso. I nomi di file lunghi non interrompono più il processo e gli errori di connessione spiegano come risolverli. La procedura guidata distingue visivamente Nodus Library e Zotero e si collega direttamente all’API locale corretta.",
    "L’interfaccia web è ora molto più vicina all’applicazione desktop per navigazione, modifica, ricerca, Deep Research e supporto dei diversi tipi di deposito. Sono stati corretti anche le impostazioni, gli indicatori di caricamento, l’accesso alle librerie non pubblicate e vari testi non tradotti. Le immagini del server tornano ad avviarsi correttamente e continuano a supportare AMD64 e ARM64.",
    "Una breve guida spiega la differenza tra «Questo deposito» e «Globale», come importare, monitorare ed elaborare le collezioni e dove trovare l’Indice documentale. L’indice diventa facoltativo per ogni opera e la sua assenza non riduce più lo stato di completamento. È stata rimossa anche la domanda sulla comprensione dei documenti che interrompeva l’avvio dell’applicazione.",
    "Deep Research nei depositi Database adotta lo stesso flusso chiaro di libreria, composizione, coda e lettura della modalità accademica. Include configurazione locale automatica, lavoro su più database, stato di lettura persistente, annotazioni ed esportazioni. Le opzioni dei ruoli e la modifica dell’anteprima del rapporto restano disponibili nelle impostazioni avanzate.",
    "Idee, Passaggi e Sinonimi possono scegliere ciascuno il proprio modello. La generazione di sinonimi comprende meglio l’intera frase e restituisce alternative valide anche quando il fornitore cambia il formato della risposta. La barra multifunzione di Word aggiunge collegamenti a Modifica con IA, Sinonimi e Chat, mentre il selettore degli stili non si apre più espanso all’avvio del componente aggiuntivo.",
    "L’estensione Chrome si chiama ora Nodus Research Connector e collega direttamente al sito del progetto. L’associazione con l’applicazione utilizza un dialogo chiaro e tradotto che mette per prima l’opzione di annullamento e non dipende più da un avviso nativo del sistema.",
];

export const RELEASE_NOTES_IT: Record<string, string[]> = {
  "5.18.0": RELEASE_5_18_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.17.1": RELEASE_5_17_1_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.17.0": RELEASE_5_17_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.16.1": RELEASE_5_16_1_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.16.0": RELEASE_5_16_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.15.4": RELEASE_5_15_4_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.15.3": RELEASE_5_15_3_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.15.2": RELEASE_5_15_2_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.15.1": RELEASE_5_15_1_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.15.0": RELEASE_5_15_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.14.1": RELEASE_5_14_1_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.14.0": RELEASE_5_14_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.13.0": RELEASE_5_13_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.12.1": RELEASE_5_12_1_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.12.0": RELEASE_5_12_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.11.1": RELEASE_5_11_1_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.11.0": RELEASE_5_11_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.10.0": RELEASE_5_10_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.9.1": RELEASE_5_9_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.9.0": RELEASE_5_9_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.8.1": RELEASE_5_8_1_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.8.0": RELEASE_5_8_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.7.4": RELEASE_5_7_4_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.7.3": RELEASE_5_7_3_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.7.2": RELEASE_5_7_2_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.7.1": RELEASE_5_7_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.7.0": RELEASE_5_7_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.6.0": RELEASE_5_6_0_HIGHLIGHTS.map(highlight => highlight['it']),
  "5.5.0": RELEASE_5_5_0_HIGHLIGHTS.map(highlight => highlight.it),
  "5.4.5": RELEASE_5_4_5_HIGHLIGHTS.map(highlight => highlight.it),
  "5.4.4": RELEASE_5_4_4_HIGHLIGHTS.map(highlight => highlight.it),
  "5.4.3": RELEASE_5_4_3_HIGHLIGHTS.map(highlight => highlight.it),
  "5.4.2": RELEASE_5_4_2_HIGHLIGHTS.map(highlight => highlight.it),
  "5.4.0": [
    ...RELEASE_5_4_0_ADDITIONS.map(highlight => highlight.it),
    "Chemistry Studio, Legalize e AlphaGenome sono ora pacchetti ufficiali che installi tu. Compaiono in Skills con il loro editore verificato, i permessi, la dimensione e le piattaforme su cui funzionano, e puoi installarli, aggiornarli, tornare alla versione precedente o rimuoverli quando vuoi. Quello che fanno non è cambiato.",
    "La tua configurazione si sposta da sola quando aggiorni. Se avevi Chemistry Studio attivo, una chiave AlphaGenome salvata o una tua skill che richiede una di queste capability, Nodus installa il pacchetto corrispondente e adotta la skill mantenendo il suo posto nell'elenco, le superfici su cui era attiva e le istruzioni che avevi modificato. Funziona senza connessione perché i pacchetti viaggiano dentro l'aggiornamento stesso.",
    "Nodus occupa meno spazio se non disegni molecole. I motori di chimica, il compilatore TeX e le altre dipendenze di queste tre aree non viaggiano più con l'applicazione, ma dentro il pacchetto che ne ha bisogno. Un'installazione pulita non scarica né carica nessuna delle tre finché non ne chiedi una.",
    "Ogni pacchetto si configura nella propria scheda. La chiave AlphaGenome, l'accettazione dei suoi termini e l'installazione del suo runtime Python vivono ora nel pacchetto invece che sparse nelle impostazioni di Nodus. La tua chiave resta nell'archivio credenziali del sistema e raggiunge l'interprete tramite il suo standard input, mai su una riga di comando o in un registro.",
    "Un pacchetto arriva solo firmato da NodusResearch. Nodus verifica la firma e l'impronta esatta di ciò che scarica prima di aprirlo, rifiuta una versione più vecchia di quella installata e rifiuta un contenuto diverso pubblicato con lo stesso numero. Un aggiornamento che chiede più di quanto avevi approvato attende la tua revisione invece di applicarsi da solo.",
    "I risultati restano accanto alla conversazione e ogni pacchetto decide cosa vede il modello. Una previsione AlphaGenome continua a non lasciare il tuo dispositivo, e questa regola ora la dichiara il pacchetto stesso invece di essere scritta dentro Nodus. Se disinstalli un pacchetto, i risultati già presenti nelle tue chat restano e puoi reinstallarlo dal messaggio stesso.",
    "Le cartelle del PDF Presenter ora sono etichette, che è quello che sono sempre state. Toccarne una mostra solo le presentazioni che la portano, toccarla di nuovo le mostra tutte. Eliminare un'etichetta chiede prima conferma e non porta mai via le sue presentazioni. Restano lì, semplicemente senza etichetta. Gli scaffali che avevi organizzato prima di questo aggiornamento si aprono come li avevi lasciati.",
    "Una presentazione può finalmente uscire dalla libreria. Scarica PDF salva dove vuoi la copia che Nodus conserva, così una presentazione importata da PowerPoint o Keynote è tua in PDF anche se non hai più l'originale. La copia sul tuo scaffale resta dov'è.",
    "L'importazione delle note legge un secondo tipo di file TXT. Oltre al formato esportato da Nodus, ora accetta file di note recuperate che elencano solo le diapositive che hanno una nota. Nodus legge il numero di diapositive dall'intestazione del file stesso, così un file con note per 130 diapositive su 140 non sembra più un errore.",
  ],
  "5.3.1": [
    "Il Marketplace ora sa quali skill possiedi già. Le skill incluse in Nodus appaiono come installate invece di essere proposte di nuovo, un filtro Tutte / Installate / Disponibili controlla la tua libreria dal catalogo e ogni skill installata si può rimuovere dalla sua scheda. Installare una voce che Nodus include già ripristina la versione fornita con la tua build invece di aggiungere un duplicato, e rimuove il duplicato lasciato da una versione precedente.",
    "Scopri prima di installare se un plugin richiede un Nodus più recente. La schermata di verifica confronta la tua build con la versione richiesta dal plugin e lo segnala sopra il pulsante di installazione, e la conferma lo ripete. Un plugin già in attesa indica ora sulla sua scheda la versione che gli serve, invece di mostrare la propria descrizione senza spiegare nulla.",
    "Le skill possono ora arrivare come plugin. Un plugin è un pacchetto con versione che raccoglie più skill insieme ai loro strumenti isolati. Questi strumenti girano in una sessione temporanea di Chromium senza accesso ai tuoi file, a Nodus o alla rete, ed escono verso l'esterno solo attraverso gli indirizzi HTTPS dichiarati dal pacchetto. Le chiavi che configuri le inserisce Nodus nella richiesta e non sono mai visibili al codice del plugin.",
    "I plugin si aggiornano come un'unica unità e si possono sempre annullare. Un aggiornamento che chiede più di quanto avevi approvato attende la tua approvazione, le istruzioni che hai modificato sopravvivono come un livello ripristinabile e la versione precedente resta disponibile. Un plugin lasciato nella cartella del profilo viene elencato per la revisione con i permessi esatti che richiede, e nulla al suo interno viene eseguito prima della tua approvazione. Gli strumenti locali hanno ora una loro dotazione di sedici chiamate per risposta, distinta dalle quattro riservate a tutto ciò che raggiunge la rete o le tue chiavi.",
    "Deep Research rispetta il numero di sezioni che scegli. Il massimo che imposti è ora un tetto e non un minimo, e nessuna prova va persa quando il piano viene compattato per rientrarvi. La nuova Lunghezza orientativa di ogni sezione offre Automatico, 2.500, 5.000, 10.000, 15.000 e 20.000 parole oppure la cifra che preferisci. Conta parole e non token, è un'indicazione editoriale e non una quota, e viene salvata con il rapporto così da tornare quando riutilizzi un prompt.",
    "Il selettore del contesto del corpus dell'assistente si apre dove hai fatto clic. Sintesi e gli altri modi compaiono ora in un fumetto ancorato al proprio pulsante, invece che in una finestra che copre la conversazione. Si chiude con Esc o con un clic fuori, e si sposta sopra il pulsante quando sotto non c'è spazio.",
    "L'italiano viene proposto ovunque si scelga la lingua di un rapporto. Il selettore del Laboratorio di scrittura elencava le opzioni a mano e ne mostrava solo sette delle otto lingue supportate. Tutti i compositori ora usano lo stesso elenco condiviso, così una lingua non può più mancare in uno di essi.",
    "Abbiamo corretto anche tre dettagli visibili. Uscire dal grafo Stellar mentre si sta disegnando non genera più un errore. Il pannello delle skill di Nodi mantiene visibile la guida di ogni interruttore e le sue barre di scorrimento seguono i temi chiaro e scuro. E un disegno chimico che non si può verificare del tutto viene ora mostrato con le sue etichette invece di essere scartato."
  ],
  "5.3.0": [
    "Arriva il Marketplace delle Skill. Da Skill puoi esplorare il catalogo ufficiale, esaminare contenuti e capacità di ogni pacchetto prima di installarlo e aggiungere altri repository GitHub pubblici. Aggiornare un catalogo non modifica ciò che hai già installato, e rimuovere una fonte non elimina neppure le sue skill.",
    "Le skill possono ora includere strumenti JavaScript per calcoli, trasformazioni e generatori. Vengono eseguiti in un ambiente isolato senza accesso ai tuoi file, credenziali, rete o dati di Nodus. Puoi anche importare ed esportare pacchetti completi, mentre l'Assistente e Nodi mantengono attivazioni indipendenti.",
    "AlphaGenome arriva come skill facoltativa per la ricerca non commerciale. Dopo aver aggiunto la tua chiave e installato il client ufficiale, puoi richiedere previsioni regolatorie per varianti GRCh38 dalle chat di Nodus. Risultati e grafici restano memorizzati solo su questo computer, e le esportazioni conservano attribuzione e condizioni d'uso.",
    "Legalize consente di consultare da qualsiasi chat la legislazione di 32 repository nazionali e dell'Unione europea sottoposti a revisione. Indica il paese, la legge o il suo identificatore e, se serve, l'articolo. Nodus recupera il testo reale con fonte ufficiale, revisione e attribuzioni. Non servono Git, un account o una chiave API.",
    "Abbiamo anche rifinito tre dettagli visibili. Le importazioni temporanee non falliscono più su Windows quando i file vengono salvati in sicurezza. Il controllo Contesto del grafo resta al suo posto quando viene attivato. E il tutorial di PDF Presenter usa ora un'icona e una sfumatura che lo identificano chiaramente come presentazione."
  ],
  "5.2.2": [
    "Chemistry Studio arriva nella chat. Crea strutture molecolari da SMILES, diagrammi di Lewis e disegni ChemFig, con comandi per ingrandire e scaricare il risultato. L’interfaccia è tradotta e le istruzioni personalizzate delle tue abilità vengono conservate.",
    "I disegni chimici ricevono controlli espliciti. Nodus convalida l’identità molecolare e supporta proiezioni Fischer, Haworth e Newman e regole circoscritte per SN2, E2, aldol, Diels–Alder e risonanza delle ammidi. Scarica le evidenze e il ChemFig verificato. Se una proposta non è verificabile, Nodus lo segnala invece di inventare un disegno.",
    "Gli schemi di reazione completi e bilanciati conservano specie dichiarate, controioni e coefficienti, con gli agenti mostrati separatamente. Nodus controlla elementi, isotopi, idrogeni e carica e compila l’esportazione ChemFig completa. Uno schema bilanciato non implica un meccanismo verificato né predice la fattibilità della reazione. Anche il rendering di più disegni è più stabile.",
    "Meno errori nelle richieste all’IA. Le richieste si adattano ai parametri accettati da ciascun modello, inclusi Claude 4.7 e successivi, GPT-5, GPT-6 e la serie o. La correzione vale per le risposte complete e progressive, mantenendo la compatibilità con i modelli precedenti.",
    "Il grafo si apre su una mappa dei temi permanente. Entra in un tema e regola profondità e relazioni visibili per idea, oppure apri esplorazioni indipendenti in altre schede. Aggiungi e rimuovi idee dalla mappa e conserva ogni esplorazione durante la navigazione. Zoom, etichette, selezione e comandi sono più chiari, con i colori del tuo archivio in modalità chiara e scura.",
    "Guarda il grafo nel contesto del corpus. Attiva uno sfondo con intensità regolabile nella mappa dei temi e nelle esplorazioni. Le connessioni esterne risaltano e puoi fare clic su un’idea sullo sfondo per aggiungerla al lavoro. Il contesto non modifica il percorso né i conteggi di lavoro. Il totale conta idee uniche anche tra temi sovrapposti. Gli stessi miglioramenti arrivano ai grafi pubblicati su Nodus Server.",
    "Ricerche più rapide nelle biblioteche grandi. Le query sui profili dei documenti trovano ogni opera tramite il suo identificatore, evitando scansioni ripetute di tutti i profili. I risultati restano uguali e le prestazioni migliorano al crescere della biblioteca.",
    "Un nuovo tutorial di PDF Presenter ti aiuta a scoprire lo strumento. È disponibile in Funzionalità, sul sito e nella wiki, con titolo e descrizione in dodici lingue. Dopo le novità compare un avviso con il video, senza riproduzione automatica. Chiudendolo viene segnato come visto e non ricompare agli avvii successivi."
],
  "5.2.0": [
    "Arriva Stellar, il nuovo grafo delle idee. Cerca un’idea ed esplora le sue connessioni passo dopo passo o con la riproduzione automatica. Puoi avanzare, tornare indietro e consultare le fonti e le evidenze di ogni relazione mentre percorri il grafo. Disponibile nel corpus, nelle opere, in Studio, Immersione e negli spazi pubblicati di Nodus Server.",
    "Più grafi aperti contemporaneamente. Ogni scheda conserva le proprie idee, posizioni, il percorso e il pannello delle evidenze durante la sessione. Aggiungi idee dalla ricerca, rimuovile dall’area di lavoro o apri un’altra esplorazione senza sostituire la precedente. Puoi anche lavorare a schermo intero.",
    "Una mappa degli argomenti visiva. Esplora l’idea centrale e le sue diramazioni con riquadri espandibili, filtra i tipi di relazione e apri le loro evidenze. Lo zoom automatico avvicina l’argomento selezionato e puoi tornare all’inquadratura precedente senza chiudere i rami. La vista a schema resta disponibile.",
    "Schede in Deep Research e Immersione. Tieni aperti più rapporti o sessioni e passa dall’uno all’altro tramite una barra di schede, con accesso diretto alla galleria. Deep Research ricorda anche il punto di lettura di ogni rapporto quando passi da uno all’altro.",
    "Idee ed evidenze più facili da leggere. Le connessioni e i riepiloghi hanno una presentazione più semplice, con meno riquadri annidati. La finestra delle idee di un’opera utilizza ora uno sfondo opaco, così il contenuto retrostante non disturba la lettura.",
    "Il Dizionario mostra lo stato corretto al termine. Quando una definizione è completa, l’indicatore di generazione lascia il posto allo stato effettivo della voce. Le voci attive non continuano più a mostrare «Generato» per il resto della sessione.",
    "Una schermata iniziale rinnovata. Le schede delle schermate iniziali sono più chiare e si adattano allo spazio disponibile. Migliorano il contrasto nei temi chiaro e scuro e mantengono i colori di ogni deposito per identificarne sezioni e stati.",
    "Tutte le attività nella barra superiore. La coda di elaborazione e gli indicatori di avanzamento si riuniscono in un pannello a discesa. Consulta le attività in corso e in attesa e seguine l’avanzamento da un unico punto, lasciando più spazio per lavorare.",
    "Decidi tu quando installare gli aggiornamenti. Nodus scarica la nuova versione in background e ti permette di scegliere «Installa e riavvia» oppure «Più tardi». Il download non provoca più un riavvio automatico e l’installazione mantiene il controllo del backup preventivo.",
    "Le Impostazioni ricordano dove eri. Quando riapri le Impostazioni, ritrovi l’ultima scheda che stavi consultando. I collegamenti a una sezione specifica continuano a portarti alla destinazione prevista.",
    "Citazioni presentate meglio. Le citazioni collegate e le loro parentesi restano unite quando il testo va a capo, evitando segni isolati nei rapporti e nelle risposte delle chat.",
    "Skills per personalizzare le tue conversazioni. Attiva istruzioni riutilizzabili per studiare, scrivere, sviluppare idee, confrontare opzioni o esaminare un argomento. Puoi creare le tue skills, importare file Markdown o JSON e modificare quelle incluse. Le chat condividono la configurazione. Nodi mantiene la propria selezione.",
    "Diagrammi e immagini direttamente in chat. SVG Studio crea diagrammi vettoriali e Image Atelier genera immagini con il fornitore e il modello configurati nelle Impostazioni. Puoi ingrandire, copiare e scaricare i risultati, consultare il codice SVG o vedere le istruzioni usate per generare un’immagine. Entrambe le skills sono attive per impostazione predefinita.",
    "Scegliere un modello è più comodo. I selettori dei modelli utilizzano menu con ricerca e un aspetto coerente con il tema dell’applicazione. La ricerca accetta diversi modi di scrivere il nome e i menu si adattano allo spazio disponibile.",
    "Le tue utilità preferite a portata di mano. Fissa gli strumenti del Toolkit nella barra laterale con la puntina di ogni scheda. Apri direttamente quelli che usi di più e rimuovi i loro collegamenti quando vuoi.",
  ],
  "5.1.7": [
    "Generare una definizione del dizionario non sembra più un errore. La riga di stato annunciava che l’operazione non poteva essere completata mentre la definizione veniva scritta senza problemi. Ora mostra l’avanzamento reale nella tua lingua: in coda, analisi del corpus e generazione della definizione.",
  ],
  "5.1.6": [
    "Le barre di avanzamento parlano ora la tua lingua. Le righe di indicizzazione, embedding, passaggi, coda e importazione di Zotero appaiono tradotte nelle otto lingue. I falsi avvisi di errore non compaiono più quando va tutto bene e i nomi delle tue biblioteche e opere restano esattamente come sono.",
    "Gli errori del processo principale arrivano ora tradotti nella tua lingua. Più di mille messaggi che apparivano in spagnolo o come avviso generico spiegano ora la loro causa reale. Il test di connessione lo mostra bene. Se Ollama non risponde, vedrai il suo indirizzo, il codice HTTP e la domanda se è in esecuzione.",
    "Le Impostazioni accolgono un provider personalizzato compatibile con le API di OpenAI. Digita l’indirizzo esatto del tuo server, senza che Nodus aggiunga nulla al percorso, e collega altri provider o un tuo proxy. Puoi digitare i modelli a mano, scoprire quelli pubblicati dal server e provare la connessione prima di usarli. La chiave è facoltativa e viene conservata come le altre credenziali.",
  ],
  "5.1.4": [
    "Le istruzioni che Nodus invia all’IA sono ora scritte in modo nativo in tutte e otto le lingue dell’interfaccia. Quasi tutte erano redatte in spagnolo e si limitavano a chiedere al modello di rispondere in un’altra lingua, cosa che si notava nella qualità della risposta e nei termini scelti. Ogni attività ha ora il proprio contratto di istruzioni nella tua lingua, dall’analisi del corpus a Deep Research, al Tutor, al Laboratorio di scrittura, al Dizionario e a Nodi. Le chiavi del protocollo, gli identificatori e le regole di citazione restano invariati.",
    "I testi che l’applicazione genera al di fuori dell’interfaccia non compaiono più in spagnolo. Gli avvisi del componente aggiuntivo di Word, i messaggi del server web, le finestre di dialogo native del sistema e la documentazione di Nodi seguono ora la lingua impostata. Se usavi Nodus in italiano e continuavi a vedere avvisi in spagnolo, ora non succede più.",
    "I modelli locali portano a termine le analisi impegnative. Nodus separa ora la finestra di contesto dal budget di output e calcola quel budget per ogni attività, invece di applicare un tetto fisso che tagliava a metà la risposta. I lotti si adattano da soli, si verifica che la risposta sia completa e, se non lo è, il lavoro viene ritentato con un piano più ridotto. Le Impostazioni introducono un controllo della finestra di contesto con modalità automatica e una scheda dell’ultima richiesta locale, per vedere che cosa è stato davvero inviato.",
    "Rigenerare l’analisi di un’opera non può più lasciarti senza nulla. Se la rigenerazione fallisce o la annulli, l’analisi precedente resta intatta e visibile. Se va a buon fine, idee, vettori, relazioni, grafo e profilo vengono sostituiti senza lasciare residui della vecchia analisi. Anche la coda smette di mostrare «In attesa» o «In analisi» su opere che non lo sono più.",
    "Il profilo del documento riconosce ora ipotesi e risultati come campi a sé stanti, con le proprie regole di provenienza e di copertura. E la fusione delle idee non si decide più con una soglia di somiglianza tra vettori: il modello deve motivare ogni volta se due idee sono la stessa, una variante o qualcosa di nuovo, e Nodus rifiuta la fusione quando l’idea scelta non era tra le candidate proposte.",
    "Il tour del deposito accademico è stato rifatto da capo. I vecchi quattordici passaggi, che indicavano pulsanti ormai inesistenti, lasciano il posto a nove passaggi tranquilli lungo un unico percorso: Libreria, Idee e Grafo. Spiega la differenza tra Globale e Questo deposito, perché conviene analizzare una sola fonte all’inizio, come verificare la prova dietro un’idea e perché il grafo impiega del tempo a popolarsi. È completo in tutte e otto le lingue.",
    "La Libreria aggiunge le date di Zotero come colonne ordinabili. Puoi ordinare per data di aggiunta, di modifica e di consultazione, e le schede più vecchie che non le memorizzavano continuano a funzionare come prima.",
    "Il componente aggiuntivo di Zotero smette di accumulare memoria. Il motore di embedding locali si spegne dopo cinque minuti di inattività e anche alla chiusura del componente o all’annullamento dell’ultima richiesta. I vecchi indici di prove vengono compattati alla prima lettura, senza perdere testi, vettori, OCR o citazioni. Nel profilo diagnosticato l’indice è passato da circa 168 MB a circa 13 MB.",
  ],
  "5.1.3": [
    "Nodus per macOS viene ora distribuito con firma Developer ID e notarizzazione Apple. Hardened Runtime protegge l’applicazione e Gatekeeper verifica la firma e il ticket prima di aprirla. Tutti gli helper, i framework, i moduli nativi e gli eseguibili inclusi vengono firmati solo con i permessi necessari.",
    "Il Dizionario distribuisce ora le prove tra opere e autori diversi invece di lasciare che una sola fonte domini la selezione. Combina ricerca semantica e lessicale, identifica l’origine di idee, citazioni e relazioni e avvisa quando una definizione non copre abbastanza fonti o autori.",
  ],
  "5.1.2": [
    ...RELEASE_5_1_0_IT,
    "Il pulsante Aggiorna nell’intestazione ora aggiorna soltanto il catalogo delle collezioni Zotero monitorate. I nuovi elementi compaiono nella Libreria senza avviare né accodare analisi. Questa versione gestisce anche il valore zero restituito da Zotero 10, che poteva far apparire modificata tutta la libreria in una sola volta.",
    "Nodus Copilot per Word sostituisce Sinonimi con Alternative per lavorare anche con espressioni e frasi complete. La scheda attende che tu prema Genera e rispetta il modello scelto. Idee, Passaggi, Modifica con IA, Alternative e Chat condividono ora un selettore di modelli ricercabile e controllabile da tastiera.",
    "I modelli locali possono ora creare embedding di passaggi lunghi entro il proprio limite di contesto senza fallire oltre 512 token. I riassunti completati restano disponibili se un’attività facoltativa successiva fallisce. Quando fallisce il riassunto stesso, Nodus salva e mostra il motivo per permetterti di correggerlo e riprovare.",
    "I titoli Zotero con corsivo, apici, pedici o altra formattazione avanzata appaiono ora come testo pulito nella Libreria, nella ricerca e nei messaggi di avanzamento. Nodus conserva il markup originale quando verifica le modifiche reali, così un titolo formattato non destabilizza più la sincronizzazione.",
    "Il primo deposito e le Impostazioni spiegano ora la stessa regola per la password principale. Deve contenere almeno otto caratteri e può essere una passphrase lunga senza numeri o simboli obbligatori. La convalida segnala subito una conferma troppo corta o diversa, e la stessa regola viene applicata quando si crea la copia protetta.",
  ],
  "5.1.1": [
    ...RELEASE_5_1_0_IT,
    "Il pulsante Aggiorna nell’intestazione ora aggiorna soltanto il catalogo delle collezioni Zotero monitorate. I nuovi elementi compaiono nella Libreria senza avviare né accodare analisi. Questa versione gestisce anche il valore zero restituito da Zotero 10, che poteva far apparire modificata tutta la libreria in una sola volta.",
  ],
  "5.1.0": RELEASE_5_1_0_IT,
  "5.0.6": [
    "Nodus Copilot introduce Sinonimi e Chat. Sinonimi legge l’intera frase attorno alla selezione, propone cinque alternative adatte al contesto e sostituisce soltanto il termine scelto. La Chat risponde usando la pagina corrente o l’intero documento, dà priorità al testo selezionato e consente di interrompere, rigenerare, modificare e copiare le risposte. Ogni documento conserva la propria cronologia.",
    "Nodus per Zotero lavora con il contenuto completo di tutti gli allegati selezionati e trova prove sia per parole sia per significato tramite un indice locale. Le risposte collegano passaggi, pagine e sezioni esatti, indicano quali affermazioni richiedono maggiore sostegno e conservano un audit consultabile quando si riapre la conversazione. Può anche interpretare pagine, tabelle, figure e documenti scansionati mediante catture e OCR, mentre la chat mostra la risposta durante la generazione. L’installazione e gli aggiornamenti del plugin sono ora integrati nel pacchetto ufficiale di ogni versione.",
    "Il connettore Chrome consente di verificare e correggere titolo, autori, data, pubblicazione, identificatori e tipo di documento prima di salvare. Puoi scegliere collezione, etichette, file e una copia leggibile della pagina, oltre a importare più risultati in un’unica operazione. I trasferimenti di grandi dimensioni continuano anche dopo la chiusura del pannello e le catture ripetute vengono riunite in una sola scheda invece di riempire la Biblioteca di duplicati.",
    "Nodus Bookmarks adotta schede più compatte che si aprono facendo clic in qualsiasi zona utile. Ogni segnalibro e cartella include un’azione di eliminazione con conferma, e l’eliminazione di una cartella avverte chiaramente che anche il suo contenuto verrà rimosso.",
    "I depositi Basi di dati introducono Deep Research sui dati. Formula una domanda sulle tue tabelle, scegli basi, viste, ruoli e profondità e controlla la struttura e il costo prima di avviare l’analisi. Nodus fissa un’istantanea riproducibile, confronta ipotesi, calcola risultati e collega ogni conclusione alle relative prove. Il report mostra limiti, obiezioni e fonti verificabili, avverte se i dati sono cambiati e si esporta in Markdown, PDF o ZIP. I valori sensibili sono nascosti per impostazione predefinita e l’istantanea grezza viene inclusa solo dopo una conferma esplicita.",
    "Compass riconosce con maggiore precisione le ricerche per autore. Tollera segni diacritici, iniziali e diversi ordini del nome, interroga profili di autori reali ed evita di scambiare una menzione nel titolo per un’autoria. I risultati spiegano quando corrispondono alla persona richiesta e ora possono essere cancellati tutti insieme per iniziare una nuova ricerca.",
    "I prompt personalizzati di miglioramento possono ora essere modificati ed eliminati. La modifica conserva il modello, la creatività, il livello e la lunghezza configurati. Durante l’eliminazione, Nodus mostra il nome del prompt, chiede conferma e lo rimuove anche dalla barra di scrittura. I prompt inclusi restano protetti.",
  ],
  "5.0.5": [
    "Miglioramenti generali in Nodus Copilot per Word e LibreOffice. Il riquadro conserva la proposta generata, segue la tua selezione da solo e adotta l’aspetto di Nodus.",
  ],
  "5.0.4": [
    "Nodus Server introduce un’interfaccia web reattiva per lavorare dal telefono o da qualsiasi browser. Riproduce l’esperienza dell’applicazione e apre gli spazi di lavoro condivisi insieme a conversazioni, note, annotazioni e file personali visibili soltanto al proprietario.",
    "Ogni account del server può configurare i propri fornitori, modelli e credenziali IA. Le chiavi vengono archiviate in forma cifrata e non tornano mai al browser, le attività e i risultati restano privati e le preferenze ti seguono tra i dispositivi senza compromettere la compatibilità con Desktop o con i depositi connessi.",
    "Il server applica ora proprietà e autorizzazioni a ogni modifica, file e attività prima di accettare un’operazione. Rafforza inoltre l’accesso, impedisce ai segreti di apparire nei registri, nelle pubblicazioni o nei backup e aggiunge strumenti di backup verificato e ripristino per le installazioni Docker.",
    "Word Copilot aggiunge una quarta scheda per gli stili di scrittura salvati nel tuo spazio. Scegli uno stile e un modello, trasforma il testo selezionato e controlla la proposta nel riquadro prima di copiarla o sostituire il passaggio originale.",
    "Le quattro schede di Word occupano meno spazio e soltanto quella attiva espande il proprio nome. Riferimenti mantiene la larghezza compatta, ogni richiesta di scrittura conserva isolato il proprio risultato e il testo di Word non cambia finché non scegli l’azione di sostituzione.",
    "Nodus conserva soltanto le due istantanee verificate più recenti create prima di migrare ogni deposito. La pulizia avviene in background e lascia intatti rapporti, file sconosciuti, coppie incomplete, backup e dati speciali di recupero, impedendo alle vecchie migrazioni di consumare spazio su disco senza limiti.",
    "Il contatore pubblico dei download del sito è di nuovo aggiornato e ora può essere ricaricato manualmente quando serve. I totali visibili non dipendono più soltanto dall’esecuzione programmata.",
  ],
  "5.0.3": [
    "Compass non richiede più credenziali per cercare. Interroga direttamente un catalogo molto più ampio di letteratura accademica e fonti primarie aperte, adatta ogni ricerca alla disciplina e combina i risultati con una classificazione più solida. L’interpretazione con IA resta facoltativa e disattivata per impostazione predefinita.",
    "Compass conserva ricerche e candidati, indica quale fornitore ha restituito ogni risultato e distingue i file aperti verificati dalle semplici pagine di riferimento. L’importazione controlla i duplicati, completa i metadati e può allegare i file disponibili, mentre la coda segnala limiti temporanei, lavoro parziale ed elementi ignorati.",
    "Deep Research torna a usare la versione 1 per impostazione predefinita, così da ridurre costi e rischi alla prima esecuzione. La versione 2 resta disponibile quando desideri la sua analisi più impegnativa, e le richieste dell’app e dei client MCP rispettano sempre la versione scelta esplicitamente.",
    "Il Dizionario non sostituisce più una definizione sintetizzata con testo estrattivo degradato. Riprova le risposte troncate, malformate o prive di citazioni verificabili, mantiene intatta la versione precedente e mostra il motivo e il numero di tentativi. Un risultato degradato resta nella cronologia per la diagnosi, ma non viene mai applicato come definizione.",
    "La barra di scrittura spiega subito le sue tredici trasformazioni del testo. Ogni pulsante mostra un suggerimento localizzato con l’effetto preciso di Accademico, Chiaro, Conciso, Correzione, Coesione, Riassunto e delle altre opzioni. Non devi più provare un’azione per scoprire che cosa farà.",
    "Le conferme di eliminazione mostrano ora il nome del deposito che stai per rimuovere, sia nella prima domanda sia nella conferma finale. Puoi così verificare l’obiettivo esatto prima di un’azione irreversibile, anche quando gestisci più depositi simili.",
    "L’interfaccia distingue ora Compass e Stato dell’arte con icone proprie. Le azioni delle schede Deep Research e Immersione restano allineate in basso anche quando il contenuto ha lunghezze diverse, così le gallerie mantengono un ritmo visivo stabile.",
    "Il sito pubblico acquisisce metadati coerenti per i motori di ricerca, collegamenti canonici, un’immagine sociale ad alta risoluzione e una pagina di citazione generata da un’unica fonte. Pubblica inoltre un confronto più chiaro tra Nodus e NotebookLM e aggiorna il totale pubblico dei download da GitHub.",
  ],
  "5.0.2": [
    "Deep Research torna a completare i report dall’interfaccia anche quando cambi scheda. Il lavoro pesante esce dal percorso che disegna la finestra, gli errori transitori o di formato vengono riparati e ritentati, e la coda mostra una sola animazione accanto al titolo più numeri aggiornati secondo la posizione reale.",
    "I moduli del Dizionario accettano di nuovo il testo e i pulsanti mostrano subito di aver risposto. Rigenera e Aggiorna restano allineati, riparano le risposte incomplete del modello e riprovano in modo controllato quando un risultato non può essere interpretato, senza riempire l’interfaccia di errori ripetuti.",
    "Il lettore apre di nuovo il PDF dentro Nodus quando passi dal Markdown pulito. L’app risolve l’allegato locale prima di consegnarlo al visualizzatore e non lascia più sullo schermo una risposta vuota del server, mentre Apri fuori da Nodus conserva l’accesso diretto al file originale.",
    "L’indice documentario ora mostra il lavoro che avanza davvero. La campagna e la barra inferiore condividono gli stessi conteggi, ogni opera mantiene il proprio posto mentre avanzano le sezioni, e Riprova spiega se è cambiato il testo o il modello corretto. La finestra recupera anche i colori giusti in modalità chiara.",
    "Idee e Mappa argomentativa condividono ora lo stesso linguaggio visivo. I punti del tipo usano gli stessi colori in entrambe le liste, le righe di Idee guadagnano lo spazio verticale che mancava e titoli, descrizioni e colonne restano allineati anche in una finestra stretta.",
    "Nodus Compass arriva negli Strumenti per scoprire letteratura accademica in fonti aperte. Cerca in più cataloghi insieme, unisce i duplicati, spiega perché raccomanda ogni risultato e consente di salvare candidati o importarli nella Libreria con controllo dei duplicati e provenienza visibile.",
  ],
  "5.0.1": [
    "Il Dizionario ora guida ogni definizione in modo più chiaro. Quando crei una voce puoi scegliere fra sei approcci, aggiungere istruzioni personali e rivedere le prove che Nodus userà. La voce aperta, la ricerca e i filtri restano al loro posto quando esci e torni, e rigenerare una definizione conserva una versione recuperabile.",
    "Puoi anche generare più voci del Dizionario insieme. La coda elabora i concetti in parallelo fino al limite di richieste configurato, mostra l'avanzamento e il risultato di ogni voce e permette di riprovare soltanto quelle non riuscite. Puoi continuare a usare il Dizionario mentre il lavoro prosegue.",
    "La Biblioteca accademica e la Biblioteca globale conservano con maggiore affidabilità ricerca, filtri, posizione e documento aperto durante la navigazione. Gli allegati collegati e quelli delle biblioteche di gruppo tornano ad aprirsi dal percorso reale, le azioni non si applicano più a una selezione vecchia e le citazioni mantengono la destinazione esatta.",
    "La comprensione documentale recupera le campagne interrotte senza restare bloccata in uno stato precedente e mantiene visibili i profili pubblicati mentre ripara o ripete il lavoro in sospeso. Stati ed errori dei processi in background seguono la lingua dell'interfaccia e le fonti modificate durante l'analisi vengono rimesse in coda in sicurezza.",
    "Deep Research usa ora un'unica coda persistente per i rapporti avviati nell'applicazione e dai client MCP. Un rapporto in attesa o in corso può essere rimosso dopo la conferma, la coda sopravvive al riavvio e recupera i vecchi lavori rimasti bloccati. Al termine, la bozza appare nella galleria senza duplicati o rapporti fantasma.",
    "Aprire le Impostazioni non può più bloccare Nodus mentre controlla le copie precedenti a una migrazione o pulisce i backup automatici. I controlli dei file e di SQLite vengono eseguiti fuori dal processo della finestra, hanno limiti chiari e ignorano risultati obsoleti se cambi vault o cartella durante l'operazione.",
    "Le Impostazioni spiegano ora ogni modello e controllo IA con una descrizione breve e uniforme. Se avvii un'attività IA senza un modello configurato, Nodus mostra un piccolo avviso adatto al tema chiaro o scuro e apre direttamente Impostazioni e Modelli. Il messaggio è disponibile in tutte le otto lingue dell'interfaccia.",
  ],
  "5.0.0": [
    "Il vault accademico introduce un Dizionario. Puoi creare concetti dalle prove del corpus, cercare e filtrare le voci, modificare le definizioni, esaminare citazioni e relazioni e ripristinare versioni precedenti. Nodus rileva nuove prove e conserva la versione precedente quando aggiorni o rigeneri una voce.",
    "Nodus ora comprende ogni documento a livelli. Crea profili con sezioni e riepiloghi, collega l'analisi al testo esatto e approfondisce solo le fonti rilevanti. L'indicizzazione si svolge in background dopo una chiara richiesta di consenso e può essere sospesa, ripresa, interrotta o ritentata dalla Biblioteca senza perdere i progressi.",
    "Deep Research v2 parte da idee, relazioni e prove prima di aprire i documenti completi. Non insegue più una lunghezza prestabilita e termina quando fonti e proposizioni sostengono la risposta. Aggiunge controlli equilibrati, un'uscita continua in un solo blocco e metadati riproducibili, mentre i rapporti precedenti si aprono ancora con la loro versione originale.",
    "Il file locale torna a essere la fonte di verità per ogni opera, compresi gli allegati collegati e le biblioteche di gruppo. Le citazioni aprono l'allegato e la pagina che contengono davvero la prova. Un testo troncato viene diviso e ritentato, una nuova scansione in coda sopravvive al riavvio e un errore conserva l'analisi precedente.",
    "Nodus Browser ora controlla lettori personalizzati e audio web quando una pagina non espone un normale elemento multimediale. Pausa e Riprendi seguono il lettore attivo senza azionare comandi ambigui. Abbiamo anche corretto il tema del consenso all'analisi, le azioni che uscivano dal popup di Zotero e l'allineamento dei marcatori del tipo di idea.",
    "Una cartella di recupero su iCloud, OneDrive o qualsiasi provider lento non può più bloccare l'avvio. Nodus controlla un piccolo indice entro una scadenza rigorosa e prosegue se il provider non risponde. Anche le ispezioni manuali hanno un limite, mentre la schermata di protezione mostra il simbolo Nodus nel colore del vault.",
    "Le azioni inviate da un vault collegato ora arrivano anche quando usi il Nodus Server classico. Il desktop può acquisirle ed elaborarle con lo stesso contratto sicuro di Cloudflare, compresa la rigenerazione della sintesi di un autore, e il server le conserva finché il computer non conferma il risultato.",
    "La documentazione pubblica ora corrisponde all'interfaccia attuale. Il README e la guida introduttiva usano nuove schermate dei vault dimostrativi in inglese, spiegano la navigazione corrente e offrono percorsi più chiari verso download, documentazione e licenza.",
  ],
  "4.2.5": [
    "Nodus smette di installarsi due volte su macOS. Ogni aggiornamento metteva da parte la versione precedente e la lasciava lì per sempre, e macOS continuava a vederla come un'altra applicazione. Da qui venivano le due icone di Nodus nel Dock. Aprendo questa versione quella copia si cancella da sola e recuperi quasi 2 GB di disco.",
  ],
  "4.2.4": [
    "Il pulsante multimediale del browser torna a dire la verità e a obbedire. Dava una scheda per messa in pausa non appena un qualsiasi lettore di riserva della pagina si fermava, quindi offriva Riproduci su un audio che stava già suonando e premerlo non faceva nulla. Ora Nodus guarda l'intera pagina, compresi i frame dello stesso sito e i componenti propri, e agisce sulla traccia che stai davvero ascoltando.",
    "Aprire il pannello multimediale non fa più sparire il sito. La pagina si congela al suo posto mentre il pannello è aperto e ricompare intatta alla chiusura.",
    "Il menu del tasto destro offre Taglia, Copia e Incolla nei campi di testo, in quest'ordine. Anche la barra degli indirizzi e tutti gli altri campi di Nodus hanno ora un proprio menu, dove prima non ne compariva nessuno.",
    "Cmd o Ctrl più T apre una nuova scheda, anche mentre stai leggendo una pagina. E facendo clic su Indietro o Avanti con Cmd o Ctrl, oppure con il tasto centrale, quella pagina si apre in una nuova scheda senza spostare quella corrente.",
  ],
  "4.2.3": [
    "Deep Research introduce una lettura a schermo intero con una colonna del rapporto più ampia. Una barra sottile mostra a che punto sei e l'intestazione ricompare quando risali. Le fonti si adattano meglio all'altezza disponibile e ogni autore citato apre direttamente la propria scheda.",
    "Le citazioni dei rapporti vengono verificate nel corpus ogni volta che li apri. Se l'autore o l'anno di un'opera sono stati corretti dopo la generazione, Nodus aggiorna citazioni, matrice e bibliografia mentre le mostra senza modificare il rapporto salvato.",
    "Autori e curatori non vengono più confusi. I capitoli attribuiscono le idee a chi li ha scritti, i volumi senza autore possono apparire sotto il curatore con un indicatore provvisorio e le schede separano le opere scritte da quelle curate. Con l'aggiornamento Nodus ripara anche le firme già salvate.",
    "Nodus Browser gestisce più chiaramente l'accesso con Google. Si ferma prima della pagina di blocco, spiega che l'accesso deve terminare nel browser di sistema e conserva il sito di origine per continuare lì. Chiudendo l'avviso torna la pagina precedente o la home di Nodus, mentre Indietro riporta correttamente a Segnalibri o Research Atlas.",
    "La wiki integrata torna a sembrare parte di Nodus. Le barre laterali non formano più blocchi di un altro colore e condividono lo sfondo del contenuto centrale sia nell'app sia sul web, anche passando tra il tema chiaro e quello scuro.",
  ],
  "4.2.2": [
    "Nodus Browser ora cerca all'interno della pagina. Premi Cmd o Ctrl più F per aprire la barra, scrivi e passa tra i risultati con Invio o con i pulsanti Precedente e Successivo. La lente tra Segnalibri e Cronologia apre lo stesso pannello e la ricerca può distinguere maiuscole e minuscole.",
    "Chiudere l'ultima scheda non lascia più il browser vuoto né apre due pagine iniziali. La scheda iniziale viene ripristinata automaticamente e il selettore dei vault appare davanti fin dal primo istante. Passando dal browser alle Impostazioni, la pagina precedente non resta più sopra la nuova sezione.",
    "Il modale delle fonti di Deep Research e Immersione torna a scorrere. La finestra mantiene una dimensione fissa, non salta cambiando scheda e in modalità chiara non eredita più lo sfondo scuro. Le schede conservano il loro stato passando tra idee, opere e autori.",
    "Google non consente l'accesso da un browser integrato come Nodus Browser. Nodus ora interrompe questi tentativi prima della pagina di blocco, spiega la limitazione e permette di aprire il sito nel browser di sistema. Questa sessione esterna non viene condivisa con Nodus.",
  ],
  "4.2.0": [
    "Nodus Browser arriva come browser di ricerca integrato e sicuro, con più schede, download, controlli multimediali e autorizzazioni per sito. Include Research Atlas, segnalibri e cronologia locali, azioni di Nodi su pagine e selezioni e l’acquisizione diretta di riferimenti e PDF nella Biblioteca tramite Nodus Connector.",
    "Puoi seguire argomenti, ricerche, autori, riviste, articoli, feed RSS e siti web con controlli giornalieri o settimanali. Le novità si raccolgono in una casella globale, arrivano al centro notifiche e a Nodi e possono essere aperte o salvate direttamente nella Biblioteca.",
    "I Database introducono pagine e blocchi, proprietà avanzate, formule, relazioni, rollup, modelli, attività, automazioni, moduli, commenti, cronologia e autorizzazioni. La ricerca e le viste virtualizzate restano fluide anche con centinaia di migliaia di righe, e l’importazione da Notion è molto più fedele.",
    "Deep Research permette di scegliere tra ricerca generale, revisione della letteratura, stato dell’arte, dibattito accademico, analisi comparativa, analisi cronologica e sintesi concettuale o teorica. Ogni opzione adatta ricerca, pianificazione e scrittura all’obiettivo, e il rapporto conserva l’approccio e il modello utilizzati.",
    "Deep Research e Immersione condividono ora un sistema completo di evidenziazioni, commenti e segnalibri persistenti. Il nuovo spazio delle fonti consente di esplorare idee, autori e opere in schede senza lasciare il rapporto e di aprire i riferimenti disponibili in Zotero o nella Biblioteca di Nodus.",
    "Puoi mantenere aperti più autori, idee e mappe argomentative per confrontarli senza che ogni selezione sostituisca la precedente. Le ricerche non si interrompono più quando incontrano record importati con metadati incompleti.",
    "Le azioni principali di ogni record sono ora disponibili nell’intestazione della Biblioteca Globale senza dover scorrere. L’editor dei metadati è più chiaro e mostrare un allegato nel Finder funziona in modo affidabile da entrambi i punti che offrono questa azione.",
    "La dimensione originale di Nodi è ora il massimo e puoi ridurla fino al 40% per adattarla alla scrivania. Quando una risposta arriva progressivamente, la chat non ti trascina più in fondo e ti permette di leggere dall’inizio.",
    "I backup di grandi dimensioni vengono ora ripristinati usando molta meno memoria. La schermata mostra l’avanzamento reale durante decrittazione, verifica ed estrazione, mantenendo la copia di sicurezza precedente e il meccanismo di recupero esistente.",
  ],
  "4.1.6": [
    "L’importazione da Zotero torna a copiare gli allegati. Catalogava tutti i documenti e si fermava appena prima di copiare il primo, così finiva con zero allegati e un errore per biblioteca a ogni tentativo, riprese comprese. Ora percorre l’intera biblioteca e porta con sé le note e i file. Quando qualcosa non riesce, il messaggio dà il motivo reale invece di dire sempre che Zotero non è disponibile.",
    "La seconda sincronizzazione con Zotero non si interrompe più. Appena un’importazione finiva bene, la successiva si fermava prima di leggere un solo elemento dicendo che la biblioteca non esiste più, perché Nodus chiedeva gli elementi eliminati a un servizio che l’applicazione Zotero non offre. In cambio, ciò che elimini in Zotero resta nel catalogo locale finché non rifai l’importazione completa. Anche l’avviso di sincronizzazione interrotta smette di restare fisso: bastava un vecchio errore perché un’importazione successiva si presentasse come interrotta pur essendo finita bene.",
    "Le gallerie ricordano come le hai lasciate. L’ordinamento, il filtro dei letti e la scelta tra griglia ed elenco vengono salvati per vault e restano al successivo avvio, sia in Deep Research sia nelle unità didattiche e in Immersione. La ricerca digitata e il rapporto aperto continuano a non essere conservati tra una sessione e l’altra, perché sono un momento e non una preferenza.",
    "Tornare a un rapporto o a un’immersione aperti non passa più dalla galleria. Uscire dalla sezione e rientrare obbligava a rileggere l’elemento prima di poterlo disegnare, e nel frattempo veniva disegnato l’elenco, come se l’applicazione lo aprisse e cliccasse da sola sul tuo rapporto. Il pannello ora attende in silenzio e mostra un indicatore solo se l’attesa si allunga. Una sessione che non esiste più finisce nella galleria invece di lasciare il pannello vuoto.",
    "Il titolo della vista di organizzazione di studio e insegnamento ora è tradotto. Con l’interfaccia in un’altra lingua, l’intestazione continuava a leggersi «Cursos y asignaturas» in spagnolo, tra un occhiello e un percorso che invece erano tradotti. I tre titoli possibili compaiono ora nelle otto lingue dell’interfaccia.",
  ],
  "4.1.5": [
    "Il nastro delle opzioni compare ora dove hai rilasciato il puntatore. Prima si posizionava sopra la prima riga della selezione, così trascinare un paragrafo dall'alto verso il basso lo lasciava lontano da dove stavi guardando. Aspetta inoltre che tu rilasci, invece di seguire la selezione mentre cresce. Una selezione fatta con la tastiera segue il cursore di testo. Vale sia per il lettore sia per gli editor di note dello spazio di lavoro, dello studio e dell'insegnamento.",
    "Premendo un'evidenziazione salvata si riapre l'intero nastro. Prima offriva soltanto di cancellarla. Ora hai i colori, il commento, copia, il segnalibro e cita in Nodi, con il colore che ha già selezionato e il cestino alla fine. Cambiare colore a un'evidenziazione si fa ora da lì.",
    "Chiedere a Nodi o alla chat di ricerca non blocca più la finestra. La ricerca per somiglianza percorreva tutto il corpus in una sola volta e lasciava l'applicazione ferma finché la risposta non iniziava ad arrivare. Ora lo percorre a tratti e restituisce esattamente gli stessi risultati. Inoltre una chat nuova parte con il vault attivo già selezionato, perché quasi sempre è quello di cui stai chiedendo. Tutti i vault resta a un clic di distanza.",
    "Le ricerche fatte da un client MCP non bloccano più la finestra di Nodus. Cercare idee o passaggi da un'altra applicazione congelava Nodus sullo sfondo, senza nulla sullo schermo che lo spiegasse, e di nuovo a ogni ricerca del turno. Quelle due ricerche ora percorrono il corpus a tratti e restituiscono lo stesso ordine dei risultati.",
  ],
  "4.1.4": [
    "Nodus ha una nuova casa su nodusresearch.com. Il nuovo sito riunisce wiki, manuali, demo interattive, domande frequenti, blog e una pagina per contribuire. È stato riprogettato per orientarti al primo sguardo e funziona meglio sugli schermi piccoli. L’applicazione ti avviserà una sola volta e il centro notifiche aprirà il nuovo indirizzo.",
    "I backup automatici e la pubblicazione dei vault connessi non bloccano più l’applicazione. Il lavoro pesante ora avviene fuori dalla finestra principale, usa una quantità di memoria limitata e si interrompe se un processo esterno si blocca. Puoi continuare a usare Nodus mentre un vault grande viene cifrato, compresso o inviato al server. Le pubblicazioni non riuscite attendono prima di riprovare e i dati invariati non vengono ricostruiti.",
    "Una distribuzione di Nodus Cloud su Cloudflare può ora creare il primo account amministratore. Il servizio di produzione rifiutava un’operazione sulla password accettata dall’ambiente di test. La procedura guidata terminava quindi sempre con un errore 500 e non riusciva a inizializzare il server. La configurazione ora rispetta il limite di Cloudflare, resta compatibile con le password esistenti e mostra il motivo restituito dal server quando qualcosa non funziona.",
    "L’aggiornamento del centro notifiche ora dà una risposta chiara. Dopo aver premuto il pulsante, Nodus indica se l’elenco è stato aggiornato, se non ci sono novità, se gli avvisi sono disattivati o se non è stato possibile consultare la fonte. L’elenco conserva l’ultima copia valida quando la rete non funziona.",
  ],
  "4.1.3": [
    "Le sezioni in cui si legge si riaprono dall'interno. Deep Research, Immersione e le schede della Biblioteca recuperano il rapporto, l'immersione o il documento che avevi aperto, oltre alla ricerca e all'ordine dell'elenco. Un'immersione torna al passo in cui l'hai lasciata. Quello che stavi scrivendo non viene ripristinato, perché è lavoro e non un luogo.",
    "Un rapporto si riapre dal punto in cui eri arrivato. Nodus salva quale blocco stava sotto il bordo superiore invece di una posizione in pixel, così cambiare la larghezza della finestra o il carattere non lo sposta più. Il punto viene mantenuto mentre il rapporto finisce di crescere e viene lasciato appena tocchi la rotellina o la tastiera. Se avevi applicato una traduzione, il punto viene scartato invece che approssimato, perché quella è un'altra impaginazione.",
  ],
  "4.1.2": [
    "Il dossier di un autore migliora su più fronti. Le sue opere compaiono ora prima delle sue idee, come conviene quando si conosce qualcuno per la prima volta. L'elenco degli autori collegati mostra le cinque relazioni più forti e apre l'elenco completo in una propria finestra, e ora si vede correttamente in modalità chiara. Anche le finestre aperte dal dossier non lasciano più una fascia colorata sopra la barra del titolo.",
    "Ogni sezione ricorda dove l'hai lasciata. Tornando a Idee, Autori, Biblioteca globale, Mappa degli argomenti o Spazio di lavoro, vengono ripristinati i filtri, l'ordine, la scheda attiva e la riga in cui ti trovavi. Cambiare vault non porta mai con sé il ricordo di un altro vault.",
    "Il nastro di selezione del lettore ora si adatta alla modalità chiara. I suoi pulsanti non mantengono più l'evidenziazione scura precedente e i dischi colorati recuperano un bordo visibile su sfondo bianco.",
    "La procedura guidata di distribuzione su Cloudflare parla ora tutte e otto le lingue dell'interfaccia. Prima di accettare il progetto, Nodus mostra esattamente cosa crea nel tuo account e quali permessi concede, tutto tradotto.",
  ],
  "4.1.1": [
    "La Biblioteca globale ha ora una propria finestra di opzioni. Decidi come vengono nominati i file che aggiungi, con tre formati costruiti da autore, anno e titolo, e a quali tipi si applica. Puoi anche disattivare la preparazione automatica della copia leggibile. Eliminare una nota ora chiede conferma.",
    "Copertura recupera le tue domande salvate all'apertura del vault attivo. Puoi lanciarne diverse di seguito e vengono elaborate in ordine, una dopo l'altra, senza sovrapporsi. Eliminare una domanda chiede prima conferma.",
    "Le Contraddizioni ora vengono disegnate nell'atlante semantico, come il resto del grafo. La vista mantiene una dimensione limitata e conserva entrambi i lati di ogni dibattito mostrato. Prima poteva restare con un solo lato della discussione.",
    "Sono corretti tre dettagli dell'editor e delle finestre. Il pulsante dei sinonimi non resta più con un contorno marcato dopo l'uso. I segni interni che proteggono citazioni e collegamenti smettono di comparire nei miglioramenti del testo e nel documento. Nodi viene disegnato subito nelle finestre di aggiornamento e novità, e i marcatori del tipo di idea tornano rotondi.",
    "Puoi ospitare il tuo Nodus Cloud sul tuo account Cloudflare. Le Impostazioni aprono l'assistente ufficiale di Cloudflare, che crea il database e l'archiviazione e pubblica un indirizzo gratuito. Nodus non riceve mai le tue credenziali né permessi su quell'account. Il codice pubblicato è tuo e si aggiorna quando lo decidi tu.",
    "Il sito di Nodus inaugura una wiki completa con manuali per ogni tipo di vault. Ogni sezione spiega le schermate con immagini reali e si legge bene anche dal telefono. I manuali si possono anche scaricare in PDF.",
  ],
  "4.1.0": [
    "Autori, Idee e Mappa degli argomenti adottano la vista Biblioteca. Gli elenchi riuniscono metadati, etichette e filtri, e ogni elemento apre una scheda ordinata con sintesi, relazioni e contenuto. Stato della ricerca riunisce Copertura, Dibattiti e Lacune nello stesso linguaggio visivo.",
    "Lo Spazio di lavoro ora si comporta come una biblioteca di note e idee in ogni vault. Puoi aggiungere etichette, filtrarle, selezionare più elementi, aprire le azioni con il tasto destro e recuperare il lavoro eliminato dal Cestino.",
    "La Biblioteca pubblicata arriva sul telefono con raccolte gerarchiche, metadati e riferimenti. Puoi leggere ed evidenziare il Markdown pulito, vedere le immagini, conservare documenti offline ed eliminare una selezione o tutti i download. L’originale è identificato e resta riservato a una versione futura.",
    "L’editor condivide strumenti di scrittura professionali tra computer e telefono. Selezionando il testo compaiono formattazione, collegamenti, colore, titoli e miglioramenti IA con icone vere. Il selettore di modelli include la ricerca, elimina lo scorrimento orizzontale e mantiene leggibile ogni opzione a qualsiasi larghezza.",
    "Nodus Server migliora l’amministrazione di account e spazi. Un account può accedere a più vault con permessi diversi, e tali accessi restano modificabili. Puoi anche rinominare gli spazi, copiare identificatori e indirizzi, cambiare email dopo aver confermato la password e riconoscere ogni tipo di vault dal suo vero colore.",
    "La navigazione risponde meglio alle finestre strette. La barra laterale può ridursi alle sole icone senza perdere la N centrata, usa il colore del vault nella barra di scorrimento e mantiene visibili i controlli importanti. Sono corretti anche sovrapposizioni, campi di ricerca e superfici rimaste nel tema sbagliato.",
    "Le notifiche possono essere aggiornate manualmente dall’intestazione e da Nodi. Le modifiche dello stesso documento o rapporto vengono raggruppate in una scheda espandibile invece di riempire la casella con ogni evidenziazione. Le finestre di aggiornamento e novità mantengono il loro design usando meno lavoro grafico e memoria.",
    "Il connettore Chrome consiglia l’installazione dal Chrome Web Store e conserva il ZIP manuale. Mantiene l’associazione automatica e risolve i collegamenti accademici verso il vero PDF. In Word sono corretti il tema scuro e i passaggi danneggiati, mentre il selettore CSL cerca gli stili installati in Nodus e li aggiorna in tempo reale.",
    "Nodus Toolkit resta una sola voce nella barra laterale. Le applicazioni condividono la stessa intestazione e presentazione visiva senza etichette di sviluppo, e il sito usa la stessa intestazione nella pagina iniziale e nelle demo sia su computer sia su telefono.",
  ],
  "4.0.1": [
    "Il connettore Chrome ora si associa automaticamente dopo che lo attivi in Nodus. La finestra nativa ridondante è stata rimossa e, se revochi il token, il browser ne ottiene uno nuovo quando riapri il connettore.",
    "I collegamenti accademici al testo completo vengono ora seguiti anche quando l’indirizzo non termina in PDF. Nodus attraversa pagine come Dialnet e OJS, convalida la firma del vero PDF e prepara il Markdown pulito dall’articolo invece che dallo snapshot HTML.",
  ],
  "4.0.0": [
    "Biblioteca riunisce Globale e Questo vault in un'unica schermata. Chi aggiorna da Nodus 3 conserva inizialmente corpus, filtri, analisi e raccolte monitorate, e può attivare la biblioteca trasversale quando preferisce.",
    "La migrazione globale è facoltativa, mostra inventario, spazio e avanzamento e può essere annullata, ripresa o invertita senza modificare i vault di origine. Prima di convertire i dati, il primo avvio di Nodus 4 crea e verifica una copia di ripristino pre-v4.",
    "Nodus può ora gestire una biblioteca senza Zotero. Crea e modifica riferimenti, autori, tag, relazioni, allegati e raccolte, usa ricerche intelligenti e cestino, risolve identificatori e produce importazioni, esportazioni e citazioni offline.",
    "La Biblioteca si adatta al lavoro quotidiano. Trascina file in una raccolta, apri le azioni con il tasto destro, configura e sposta le colonne e lascia che Nodus deduca la scheda. I documenti brevi mostrano l’avanzamento, quelli lunghi entrano in una coda in background mentre si apre l’originale.",
    "Il lettore pulito mantiene separato l'originale e collega testo, pagine, immagini, tabelle e figure. Permette evidenziazioni, note, segnalibri di sezione e domande in chat, mentre impronte esatte impediscono alle analisi obsolete di apparire attuali.",
    "Il lettore apre Markdown pulito, PDF, EPUB, documenti, fogli di calcolo e immagini in schede compatte. La ricerca funziona in ogni formato, le viste continua e a pagina singola conservano le evidenziazioni durante lo zoom e la chat condivide le capacità di Nodi per citare documento e vault.",
    "Le citazioni arrivano in Biblioteca, Word e LibreOffice con riferimenti attivi, note e bibliografie. I selettori cercano senza dipendere da trattini o accenti e il gestore installa stili dal repository CSL ufficiale o da Zotero preservandone la licenza. Il connettore del browser aggiunge pagine e file con raccolta e tag.",
    "Nodus 4 è pubblicato esclusivamente con licenza AGPL-3.0. Informazioni su Nodus mostra la licenza e il codice sorgente esatto di questa versione, e Nodus Server offre lo stesso collegamento a chiunque lo utilizzi tramite la rete.",
  ],
  "3.2.7": RELEASE_3_2_7_IT,
  "3.2.6": RELEASE_3_2_6_IT,
  "3.2.5": RELEASE_3_2_5_IT,
  "3.2.4": RELEASE_3_2_4_IT,
  "3.2.3": RELEASE_3_2_3_IT,
  "3.2.2": RELEASE_3_2_2_IT,
  "3.2.1": RELEASE_3_2_1_IT,
  "3.2.0": RELEASE_3_2_0_IT,
  "3.1.0": RELEASE_3_1_0_IT,
  "3.0.4": RELEASE_3_0_4_IT,
  "3.0.3": RELEASE_3_0_3_IT,
  "3.0.2": RELEASE_3_0_2_IT,
  "3.0.1": RELEASE_3_0_1_IT,
  "3.0.0": RELEASE_3_0_0_IT,
  "2.7.0": RELEASE_2_7_0_IT,
  "2.6.3": RELEASE_2_6_3_IT,
  "2.6.2": RELEASE_2_6_2_IT,
  "2.6.1": RELEASE_2_6_IT,
  "2.6.0": RELEASE_2_6_IT,
  "2.5.4": [
    "PDF Presenter ora importa direttamente presentazioni PowerPoint, OpenDocument e Keynote oltre ai PDF. Nodus le converte localmente tramite PowerPoint, Keynote o LibreOffice installati, conserva le note del relatore quando il formato lo consente e non modifica il file originale.",
    "Quando chiudi la finestra principale su macOS senza uscire da Nodus e poi riapri l'app, vengono ripristinati correttamente sia la finestra sia il compagno Nodi sempre in primo piano, se era attivato."
  ],
  "2.5.3": [
    "PDF Presenter è molto più solido: gli strumenti di annotazione rispondono in modo affidabile, supportano scorciatoie e ridimensionamento in tempo reale, mentre la modalità presentatore funziona meglio con uno o più schermi e dal telecomando mobile. Puoi inoltre importare ed esportare le note del relatore in TXT e ridimensionare liberamente i video di YouTube.",
    "OCR Workspace ora separa «Nuovo OCR» e «Libreria», consente di cercare per titolo o contenuto trascritto e può elaborare più pagine in parallelo in base al provider. Rielaborando una pagina o un documento puoi scegliere un altro modello e vedere meglio l'avanzamento; i modelli locali continuano a lavorare una pagina alla volta per maggiore stabilità.",
    "Nodus Protect uniforma le dimensioni dei controlli e migliora la modifica visiva: la barra nera si regola con un cursore, mentre il suo spessore e la dimensione e intensità della sfocatura si aggiornano immediatamente nell'anteprima.",
    "Le Impostazioni hanno ora una sezione dedicata ad «Aggiornamenti e novità». Privacy, GDPR e Licenze si aprono direttamente in Nodus con contenuti localizzati e un collegamento al documento canonico, invece di mostrare Markdown esterno in un'altra lingua.",
    "Le impostazioni IA distinguono più chiaramente la selezione dei modelli dai servizi locali e vocali, allineano i selettori avanzati e migliorano il contrasto dell'avviso sulla privacy della Docenza. I tuoi modelli preferiti diventano una preferenza globale e restano disponibili quando cambi deposito.",
    "Studio offre ora un flusso di eliminazione sicuro e coerente: seleziona più appunti o materiali, spostali nel cestino e decidi se rimuovere anche idee, embedding, prove e connessioni. Le idee condivise con altre fonti vengono conservate, i processi IA non possono più ricreare contenuti eliminati e le singole idee si possono cancellare dalla loro scheda.",
    "Le intestazioni delle tabelle dei materiali e degli appunti condivisi sono ora centrate e allineate, rendendo più leggibili gli elenchi larghi.",
    "ChatGPT può ora collegarsi a Nodus tramite il tunnel MCP sicuro di OpenAI. Una procedura guidata installa e verifica il client ufficiale, protegge le credenziali, spiega autorizzazioni ed errori con passaggi concreti e si connette senza aprire porte né pubblicare la tua libreria; l'interfaccia è inoltre completamente leggibile nel tema chiaro.",
    "Database aggiunge colonne di confronto che calcolano il valore maggioritario esatto tra più proprietà, per riga o per l'intera colonna. Le colonne di testo e immagine IA possono usare un proprio modello e i processi lunghi conservano l'avanzamento quando cambi vista, con errori e tentativi più chiari.",
    "I messaggi della chat di Nodi ora possono essere selezionati come testo. Ogni risposta ha un pulsante per copiarla e dall'intestazione puoi copiare l'intera conversazione.",
    "La narrazione locale con Kokoro include ora voci in spagnolo di Spagna e dell'America Latina, con normalizzazione e pronuncia adattate affinché date, numeri e testo suonino naturali senza lasciare il dispositivo.",
    "Il deposito Docenza mostra chiaramente il suo stato BETA e lo stato vuoto del registro dei voti torna a offrire l'azione corretta per creare il primo registro."
  ],
  "2.5.2": [
    "Importare file è più diretto: il selettore di sistema si apre subito, senza finestre intermedie. L'avviso prima di registrare con il microfono — dove avvertire le persone che potrebbero essere registrate conta davvero — ora ti permette di accettarlo una volta, accettarlo e non mostrarlo più su questo dispositivo, oppure rifiutarlo.",
    "Corretto un errore per cui cambiare deposito poteva fallire con «table … already exists». I database creati da una versione precedente con una numerazione delle migrazioni diversa si riparano da soli — conservando i tuoi dati — invece di impedire l'apertura."
  ],
  "2.5.0": [
    "Novità in Strumenti: OCR Workspace trascrive PDF scansionati e immagini con qualsiasi modello dotato di visione — locale o nel cloud — e mantiene una libreria di OCR per documento. Ricostruisce un Markdown pulito, lascia intatto l'originale ed esporta il risultato.",
    "PDF Presenter arriva in Strumenti: presenta qualsiasi PDF come diapositive con vista relatore, note del relatore, strumenti di annotazione in tempo reale, video di YouTube per diapositiva e un telecomando dal telefono. La sua libreria conserva copie con cartelle e ricerca; l'originale non viene mai toccato.",
    "Nuovo deposito Docenza per gli insegnanti: organizza corsi, orario, calendario, materiali e registrazioni delle lezioni — riutilizzando il meglio della modalità Studio con un accento proprio — e aggiungi esami e rubriche con l'aiuto dell'IA. Include una demo e un tutorial guidato per iniziare.",
    "Il registro dei voti di Docenza calcola le valutazioni da un piano di valutazione fatto di regole e rubriche: gestisci gruppi di studenti, crea colonne da esami e rubriche, analizza la distribuzione dei risultati ed esporta tabellone, pagelle individuali, CSV e XLSX. I nomi degli studenti non vengono mai inviati all'IA: sono sostituiti da un codice.",
    "Il server MCP cresce: nuovi strumenti di sola lettura per la modalità Docenza, scrittura di righe e celle nei database e una limitazione per tipo di deposito, così ogni client vede solo gli strumenti pertinenti. Gli studenti sono sempre identificati da un codice, mai dal nome.",
    "Nuova categoria di plugin: i copiloti di Nodus per Microsoft Word e LibreOffice Writer funzionano direttamente nel tuo elaboratore di testi — il pannello segue il cursore, analizza il paragrafo, collega ciò che scrivi alla tua libreria e inserisce testo citato redatto dall'IA. Il copilota di Word aggiunge ora note a piè di pagina, redazione sulla selezione (riscrivere, ampliare o ribattere) e ricerca di passaggi citabili. Installali dalle Impostazioni e la connessione si configura da sola.",
    "Maggiore trasparenza sui tuoi dati: Nodus mostra avvisi sulla privacy dove le informazioni vengono elaborate, include un'informativa sulla privacy e avvisi di terze parti e aggiunge misure di conformità delle licenze. Tutta l'elaborazione sensibile rimane locale.",
    "Ora puoi usare il tuo abbonamento a ChatGPT (Codex) o a GitHub Copilot come provider di IA, invece di una chiave API a consumo. Si configurano da Impostazioni → Provider; Nodus avvisa quando un modello attinge alla quota del tuo abbonamento.",
    "L'estrazione delle idee è più affidabile con i modelli locali e del piano gratuito: i modelli di sola visione che restituivano risultati vuoti vengono ora esclusi dall'analisi con un avviso chiaro, e le scansioni approfondita e leggera falliscono con un errore utilizzabile invece di archiviare dati parziali.",
    "La roadmap di Nodus inaugura una vista con lo stato di ogni iniziativa — pianificata, in sviluppo o pubblicata — presentata in un modale cinematografico per vedere a colpo d'occhio dove è diretta l'app.",
    "Nodus è più veloce e più robusto: un audit delle prestazioni accelera nettamente diverse operazioni (miglioramento del testo, percorso di lettura e gallerie), evita i blocchi della finestra principale e rifiuta di aprire due istanze sullo stesso profilo; i backup e la sincronizzazione tra dispositivi ora si ripristinano in modo atomico e tollerano molto meglio i guasti.",
    "Study affina la sua chat: migliora il recupero dei contenuti per rispondere con ciò che si trova nel tuo deposito, corregge diverse traduzioni e ripara i controlli dell'intestazione.",
    "La gestione dei materiali in Studio e Docenza è più comoda: caricali con il trascinamento, rinominali o eliminali e goditi un visualizzatore PDF migliorato. Inoltre, Nodus chiede il consenso esplicito prima di inviare qualsiasi materiale a un modello di IA e i controlli dell'orario rimangono all'interno della loro fascia.",
    "Il deposito accademico dimostrativo inaugura un grafo della conoscenza più ricco — con più idee, temi e connessioni — per esplorare come Nodus mette in relazione la letteratura prima di caricare il tuo corpus.",
    "La chat di Nodi ora cita le fonti del corpus alla base delle sue risposte, proprio come l'assistente di ricerca, così puoi risalire da ogni affermazione alla tua libreria.",
    "Nodi rifinisce il suo aspetto nel tema chiaro: le barre di scorrimento dei suoi pannelli vengono di nuovo visualizzate correttamente."
  ],
  "2.4.0": [
    "Nodi ha un nuovo look tra cui puoi scegliere: mantieni la classica mascotte o passa a un'elegante sfera (una sfera di vetro che contiene una costellazione) e la tua scelta ti seguirà in tutta l'app. Nodi ottiene anche note Markdown rapide che puoi annotare direttamente dal suo menu radiale.",
    "Nodi si comporta in modo più stabile ovunque: la sovrapposizione mobile non sfarfalla più tra le app o quando la trascini e fai clic su di essa, rimbalza uniformemente sui bordi dello schermo, i suoi controlli si adattano al colore della cassaforte attiva e la sfera è perfettamente centrata nel tutorial.",
    "Nodus Toolkit arriva come nuova sezione Strumenti, con il suo primo convertitore, Nodus Convert: converti ed elabora file sul tuo computer, uno alla volta o in batch. Documenti (PDF, DOCX, EPUB, Markdown, HTML e testo), utilità PDF (unisci, dividi, ruota, riordina, estrai immagini e modifica metadati), OCR leggero con PDF ricercabile, immagini (inclusi HEIC, ridimensionamento e compressione) e utilità di testo. Tutto è locale e deterministico; il file originale non viene mai modificato.",
    "Nodus Convert continua a crescere: PDF in immagini, comprimi e converti in scala di grigi, aggiungi numeri di pagina, filigrane e ritaglia margini; nuove opzioni di ritaglio, rotazione, capovolgimento e filigrana per le immagini; e i lavori batch vengono ora consegnati impacchettati in un unico ZIP.",
    "Arriva Nodus Protect: combina PDF e immagini, oscura o sfoca i dati, ritaglia, ruota e raddrizza, aggiunge sette motivi di filigrana e un piè di pagina legale ed esporta copie rasterizzate senza testo o livelli nascosti. Può usare file dal disco o dal deposito, salvarli nella libreria Copie protette e creare o verificare marcature tracciabili IDPS v1 compatibili con IDprotector. Tutta l’elaborazione dei documenti avviene localmente.",
    "L’intera interfaccia di Nodus è ora disponibile anche in italiano, la settima lingua globale. Include navigazione, impostazioni, tutorial, ripristino, messaggi di runtime, vocabolario di ogni deposito, note di versione e Nodus Protect; l’impostazione separata della lingua dei prompt di IA rimane invariata.",
    "Diversi dettagli dell'interfaccia sono stati migliorati: il badge del vault rimane centrato nell'intestazione invece di spostarsi sotto la guida dell'azione, lo spinner di caricamento della ricerca ora gira correttamente e le superfici e le sostituzioni del tema della luce sono state corrette.",
    "La modalità Novità ora presenta ogni modifica con un'icona per la sua area (deposito, server MCP, Nodi, lingue o strumenti) e raggruppa le modifiche per categoria, ordinate in modo che le aree con il maggior numero di aggiornamenti vengano visualizzate per prime.",
    "Study ora organizza corsi, materie e orari per anno accademico (ad esempio 2024/2025). L’anno è ereditabile – impostalo su un corso e le sue materie lo adottano, o impostalo per materia per una laurea pluriennale – quindi un corso insegnato di nuovo ogni settembre mantiene i materiali e l’orario dell’anno scorso invece di sovrascriverli, con una scorciatoia per copiare un orario in un altro anno accademico.",
    "L’intelligenza artificiale dello studio è più affidabile: le estrazioni non vengono più scartate silenziosamente quando un modello utilizza una formulazione leggermente diversa per le relazioni e le risposte troncate vengono rilevate invece di essere archiviate come dati parziali.",
    "Il server MCP ha ricevuto un controllo completo: una superficie di strumenti unificata e impaginata per ogni tipo di deposito (genealogia ed eventi e archivio di origine primaria, query e filtri di database digitati e banca delle domande di studio) oltre a tre modalità di errore silenzioso corrette, in modo che un corpus non indicizzato, un deposito cambiato o un fornitore di intelligenza artificiale in errore ora riportino chiaramente invece di fuorviare il cliente.",
    "Il selettore della lingua del prompt ora offre le varianti tedesca e portoghese (europea e brasiliana, scritte separatamente, senza alias), quindi le tue idee, rapporti e domande vengono generati nella lingua in cui leggi Nodus; Il turco funziona di nuovo su MCP e diverse traduzioni dell'interfaccia e il fallback inglese sono stati corretti.",
    "La genealogia è più fedele ai tuoi dati: l'importazione e l'esportazione di GEDCOM non trasforma più un bambino adottato in un bambino naturale in viaggio di andata e ritorno tra i programmi, e la rete di relazioni sociali ora mostra il nome di ogni contatto invece di punti anonimi.",
    "La modalità database si muove verso la versione beta con colonne formula costruite da ricette visive (operazioni, statistiche, se/allora con colori, testo combinato) che si comportano come qualsiasi altra colonna per filtri, ordinamenti ed esportazione; L'importazione CSV è notevolmente più veloce, la corrispondenza collettiva degli allegati è più intelligente e gli allegati delle immagini utilizzano le miniature."
  ],
  "2.3.8": [
    "Nodus è ora completamente disponibile in francese, tedesco, portoghese europeo e portoghese brasiliano. Ogni interfaccia mantiene il proprio vocabolario, copre anche tassonomie, parentela e recupero e ritorna in sicurezza all'inglese se manca una traduzione.",
    "La procedura guidata di configurazione dell'archivio ora rileva automaticamente l'intelligenza artificiale disponibile e i modelli di incorporamento tra provider locali e cloud. Combina i risultati in due chiari selettori ricercabili, tollera i provider offline e scarica un modello integrato solo al termine della configurazione.",
    "I controlli radiali di Nodi ora rimangono bilanciati in modo uniforme, rimangono cliccabili negli angoli superiori e rimangono visibili durante il suo addio. Il menu contestuale mantiene in modo affidabile l'azione chiusa e le interazioni evitano l'apertura o la chiusura accidentale.",
    "L'icona Nodus ora mantiene la stessa \"N\" compatta e stilizzata sia che l'applicazione sia aperta o chiusa. L'icona in bundle e le varianti dinamiche condividono una geometria, impedendo a macOS di mostrare un segno di grandi dimensioni dopo l'uscita."
  ],
  "2.3.7": [
    "L'albero genealogico è ora più diretto ed espressivo: trascina per spostarti, apri la cartella laterale con un clic e centra una persona con un doppio clic. I rami fondono i colori selezionati per entrambi i genitori ed evidenziano in oro i discendenti della persona focus; vengono ora distinti anche i rapporti familiari e sociali iniziali.",
    "La sequenza temporale e la mappa della genealogia ora presentano filtri a selezione multipla, schede più chiare, miniature e accesso completo ai dossier quando si fa clic su una persona. I problemi di sfarfallio e stratificazione sono scomparsi, la mappa si adatta ai punti visibili e i collegamenti di credito si aprono in modo sicuro nel browser.",
    "L'archivio genealogico ora porta la creazione delle voci in un'unica modalità ben organizzata, accetta qualsiasi tipo di allegato e supporta le importazioni da Zotero. I dossier personali includono anche un identificatore nazionale opzionale ricercabile in tutto il deposito.",
    "Ora è possibile scaricare i materiali di studio, rivelare il nome di ciascuna azione al passaggio del mouse e apparire correttamente all'interno dei corsi e delle materie assegnati. Nodi, chat e strumenti AI possono utilizzare il contenuto indicizzato di immagini, PDF e altri file.",
    "Study ora include una ricerca approfondita incentrata sull'apprendimento e riutilizza lo stesso grafico e motore di idee, design e funzionalità dei vault accademici, mantenendo isolato il contenuto di ogni deposito. I nomi degli orari rimangono leggibili e il selettore non duplica più le emoji.",
    "Le procedure guidate per la creazione di archivi accademici, genealogici, di studio e di database ora ti consentono di scegliere modelli separati di intelligenza artificiale e di incorporamento, locali o basati su cloud, e di scaricare un modello locale quando necessario.",
    "Nodi contrae e gira gli arti mentre pensa, chiude gli occhi e ritorna dolcemente alla sua posa normale. Può anche essere trascinato sullo schermo intero e chiuso dal menu contestuale con un addio animato che ne spiega l'estetica.",
    "L'interfaccia ora mantiene il colore attivo del vault mentre ridimensiona la barra laterale, dà alle carte di creazione una dimensione coerente e corregge le superfici chiare, i pulsanti, i campi di ricerca e i menu a discesa. Le icone Novità identificano anche il relativo gruppo al passaggio del mouse.",
    "Nodus ora esegue un controllo di aggiornamento cinematografico all'avvio, segnalando se sei aggiornato, è disponibile una nuova versione o si è verificato un errore. Mostra l'avanzamento del download e supporta l'installazione e il riavvio senza sovrapporsi alla modalità Novità."
  ],
  "2.3.6": [
    "La parentela viene ora completamente ricalcolata ogni volta che cambia la persona focus: coniugi, genitori, figli, fratelli, suoceri, famiglie miste, cugini di qualsiasi grado e le relazioni intergenerazionali ricevono la loro etichetta precisa, anche negli alberi estesi. Anche Nodi e l'assistente capiscono queste relazioni calcolate.",
    "Il dossier della persona presenta ora Varianti del nome, Parentela, Eventi della vita, Luoghi, Documenti, Prove e Note in sezioni coerenti con Biografia e Relazioni. Varianti, eventi e luoghi vengono aggiunti tramite modalità pulite con pulsanti di dimensioni uniformi.",
    "L'icona Nodus aggiornata viene ora conservata anche durante il lancio di un'applicazione a freddo, prima che il vault attivo venga caricato.",
    "La modalità Novità ora mostra la cronologia completa della versione principale installata, ad esempio ogni versione 2.x, in inglese o spagnolo. Ogni modifica storica include anche l'icona e il colore della cassetta, oppure l'indicatore generale quando influisce sull'intera applicazione."
  ],
  "2.3.5": [
    "I rami estesi non si mescolano più: zii, zie e i loro partner rimangono all’interno del corrispondente blocco paterno o materno, con la coppia genitoriale come punto centrale e ogni generazione allineata in modo coerente.",
    "I filari di alberi orizzontali vengono ora percorsi esclusivamente attraverso lo spazio libero tra le generazioni. Anche i nomi, le etichette di parentela e le date hanno uno sfondo protettivo in modo che rimangano leggibili sia in modalità chiara che scura.",
    "L'albero ora include la ricerca tra nomi, date ed etichette di parentela, con corrispondenza senza accento. Le corrispondenze vengono evidenziate mentre il resto dell'albero rimane visibile in uno stato oscurato per preservare il contesto familiare."
  ],
  "2.3.4": [
    "L'albero ora mantiene separati i nuclei familiari, evitando che le linee dei nonni paterni e materni vengano unite in modo errato. I rami paterni e materni utilizzano il blu e il rosso per impostazione predefinita, ti consentono di scegliere i loro due colori principali e di distinguere i rami secondari attraverso variazioni tonali.",
    "Ogni persona ora mostra un'etichetta di parentela relativa alla persona focus dell'albero, inclusi genitori, fratelli, zii e zie, cugini, nipoti e nipoti, nonni, bisnonni, trisnonni e i loro discendenti equivalenti. Le etichette vengono ricalcolate quando cambia il focus e vengono incluse anche nel contesto Nodi e assistente.",
    "Le relazioni familiari e sociali ora condividono un'interfaccia più pulita: ogni sezione mantiene il suo elenco persistente e fornisce un pulsante che apre una modalità di aggiunta o modifica. I selettori includono la ricerca, supportano più persone e le relazioni sociali ti consentono di scegliere uno o più tipi predefiniti in un'unica operazione.",
    "Diversi dettagli dell'interfaccia sono stati migliorati: il marchio Nodus mantiene il suo margine quando la barra laterale è nascosta, la prima persona nell'elenco non viene più ritagliata, i menu a discesa appaiono sopra le modalità senza sovrapporre l'icona di ricerca e il testo e il banner di supporto non duplica più il pulsante PayPal."
  ],
  "2.3.3": [
    "I rapporti familiari ora possono essere creati da un dossier personale o direttamente dall'albero con un chiaro selettore: genitore, figlio, fratello o partner. Quando aggiungi un bambino, puoi specificare entrambi i genitori conosciuti o solo uno.",
    "La barra laterale dell'albero ora mantiene visibile ogni relazione della persona selezionata, quindi puoi modificarla, invertirla o eliminarla. Avverte inoltre sulle date cronologicamente improbabili senza bloccare i casi storici che è necessario documentare.",
    "L'albero ora posiziona gli antenati in alto per impostazione predefinita e può facoltativamente invertire il suo orientamento. Il layout e i connettori di genitore, figlio, fratello e partner sono stati corretti mantenendo compatibili le relazioni esistenti.",
    "La modalità Novità ora identifica visivamente ogni modifica: le modifiche generali utilizzano un'icona neutra, mentre le modifiche specifiche del vault mostrano il colore e l'icona corrispondenti sia in modalità chiara che scura."
  ],
  "2.3.2": [
    "Risolto un problema che impediva a Nodus di leggere alcune chiavi API AI salvate in precedenza, facendole scomparire dalle Impostazioni. Le chiavi non erano state cancellate: Nodus le recupera in modo sicuro e le include nuovamente nel backup del workspace protetto.",
    "Nodus ora rileva nuovamente il modello utilizzato per creare ciascun indice dello spazio di lavoro. Se i tuoi incorporamenti sono stati generati, ad esempio, con BGE-M3 tramite OpenRouter, quel modello viene selezionato nuovamente senza eliminare o reindicizzare alcun vettore.",
    "Vengono ripristinati anche i modelli preferiti e le selezioni per attività conservati prima della migrazione. La modalità di base o avanzata e il modello di incorporamento appartengono nuovamente a ciascuna area di lavoro, impedendo a un'area di lavoro di sovrascriverne un'altra."
  ],
  "2.3.1": [
    "Risolto un problema che impediva a Nodus di leggere alcune chiavi API AI salvate in precedenza, facendole scomparire dalle Impostazioni. Le chiavi non sono state cancellate: questa versione le recupera in modo sicuro, conserva le loro precedenti copie crittografate e le include nuovamente nel backup dell'area di lavoro protetta.",
    "Su macOS, Portachiavi potrebbe richiedere l'autorizzazione durante il ripristino. Verifica che la richiesta appartenga a Nodus e scegli “Consenti sempre”; se l'hai ignorato, riprova da Impostazioni → Provider."
  ],
  "2.3.0": [
    "Study Vault fa un grande passo avanti: corsi e materie, cartelle e appunti, materiali annotabili, registrazioni con trascrizioni, orari, calendario, banca delle domande, test, flashcard, revisioni, progressi, un grafico della conoscenza e chat basata sulla fonte.",
    "L'integrazione di Zotero va più in profondità: i vault possono utilizzare le librerie di gruppo e, da corsi o materiali, cercare un elemento e scegliere se importare il suo allegato in Nodus o mantenere un collegamento che lo apra in Zotero.",
    "Groq e Cerebras si uniscono ai fornitori di intelligenza artificiale, con la scoperta del modello ogni volta che il fornitore lo supporta. La configurazione di base e avanzata ora richiede conferma prima di cambiare modalità, impedendo configurazioni accidentali del modello incomplete.",
    "I modelli locali sono più facili da usare: scarica, seleziona e rimuovi modelli integrati per diverse attività e quando un modello richiede prima un motore, Nodus lo installa automaticamente prima di avviare il download.",
    "Una nuova guida essenziale al cinema con protagonista Nodi spiega casseforti, fornitori, modelli, incorporamenti e discorsi. Nodi viene presentato alla fine, rimane più calmo per tutto il tour e non si sovrappone più al compagno dal vivo.",
    "Un nuovo sistema di ripristino completo protegge automaticamente ogni deposito, documento, impostazione, cronologia, file e chiave in istantanee crittografate all'interno di una cartella sicura. Include una chiave di ripristino e un assistente di migrazione per installazioni precedenti, compatibile con le cartelle sincronizzate da Google Drive, Dropbox, iCloud e servizi simili.",
    "Le demo Academic, Genealogy, Databases e Study sono state ampliate in modo che nessuna sezione inizi vuota: includono cartelle, note, materiali, conversazioni, report ed esempi collegati che puoi esplorare e rimuovere in seguito.",
    "Nodi ora chiude correttamente il menu, la chat e i pannelli quando si fa clic altrove. Anche l'esperienza mobile e le animazioni dei tutorial sono state migliorate e l'icona dell'app ora mantiene l'archivio attivo e l'aspetto del tema dopo l'uscita.",
    "La navigazione nella barra laterale ora sembra più coerente: il marchio Nodus rimane centrato mentre il menu viene ridimensionato e l'intera intestazione può mostrarlo o nasconderlo.",
    "Il pannello Novità ora ha una presentazione cinematografica con Nodi che celebra, versioni e modifiche chiaramente visibili in modalità chiaro e scuro, oltre a una sezione opzionale per supportare il progetto open source tramite PayPal."
  ],
  "2.2.0": [
    "Ti presento Nodi, la nuova mascotte di Nodus: un piccolo nodo di luce che ti tiene compagnia, fluttuante in basso a destra. Trascinalo nella finestra e attivalo o disattivalo in Impostazioni → Interfaccia.",
    "Fai clic su Nodi per aprire il suo menu: una chat con un'IA che conosce Nodus e la tua configurazione, un centro notifiche (contrassegna gli elementi non letti con un punto rosso e una mano alzata) e una guida rapida. Nodi cambia persino abito per adattarsi alla modalità del vault (accademico, genealogico, database), che puoi disattivare se preferisci il semplice Nodi.",
    "Se lo desideri, Nodi può vivere in una piccola finestra mobile del desktop, sempre in primo piano rispetto alle altre app, anche a schermo intero, quindi è sempre a portata di mano senza cambiare app."
  ],
  "2.1.1": [
    "I modelli che scegli per ciascun fornitore e per ciascuna attività di intelligenza artificiale sono ora condivisi in tutti i tuoi vault, proprio come lo erano già le tue chiavi API. Configurali una volta e saranno pronti in ogni vault.",
    "Poiché i vault condividono chiavi e modelli, abbiamo rimosso il messaggio \"carica chiavi API da un altro deposito\": non era più necessario."
  ],
  "2.1.0": [
    "Nodus introduce la modalità Database: un gestore di database in stile Notion all'interno del tuo vault. Costruisci tabelle con molti tipi di colonne (testo, numero, selezione, data, relazione, rollup, immagine...), organizza i dati in diverse visualizzazioni con filtri e ordinamento e modifica tutto direttamente nella griglia. Importa ed esporta CSV ogni volta che ne hai bisogno.",
    "Colonne AI: lascia che l'IA riempia un'intera colonna dal resto della riga, con testo (riepiloghi, classificazioni, traduzioni) o con immagini generate. E una chat integrata risponde alle domande sui dati della tua tabella.",
    "Analisi statistica onesta: l'intelligenza artificiale propone le giuste analisi sulle colonne reali (correlazioni, chi-quadrato, ANOVA, regressione) e l'app le calcola in modo deterministico, con grafici nativi: mappe di calore, grafici a dispersione e grafici a scatola. I piani dell'IA; il motore calcola, senza numeri inventati.",
    "L'archivio genealogico è ricostruito come una griglia modificabile in stile database: modifica ogni cella in linea, archivia i documenti in più cartelle contemporaneamente e classificali con una tassonomia di oltre 190 tipi di documenti del patrimonio, completi di ricerca intelligente e filtri sfaccettati."
  ],
  "2.0.2": [
    "L'Archivio ottiene un campo \"Sorgente\" su ogni documento: registra da dove proviene (l'archivio o il repository, una citazione o un URL). È la spina dorsale di una buona citazione genealogica e viaggia con i tuoi backup come il resto del documento."
  ],
  "2.0.1": [
    "Il commutatore del deposito ora mostra un badge con il tipo di ciascun deposito (Accademico, Genealogico...) e l'etichetta \"Attivo\" e il pulsante \"Carica\" condividono finalmente la stessa tipografia.",
    "Nel dossier persona, i pulsanti di modifica ed eliminazione delle relazioni sociali sono ora icone, e il pannello verticale “Regola inquadratura” si chiude con un clic esterno e non è più disallineato.",
    "Risolto il problema con la finestra delle novità: ora appare correttamente dopo l'aggiornamento e recupera le modifiche 2.0.0 se le hai perse."
  ],
  "2.0.0": [
    "Nodus introduce i tipi di deposito: ogni deposito ora ha una modalità che personalizza le sezioni mostrate e il personaggio dell'assistente AI. Questa versione include due modalità, \"Accademica\" e \"Genealogia\", e prevede un'anteprima di quelle successive: Studio, Fonti primarie e Database.",
    "Nuova modalità Genealogia: ricostruisci la storia familiare da fonti primarie con dossier personali, un albero genealogico, una cronologia, un archivio di prove e una mappa reale. L'assistente funge da genealogista e propone la parentela in base alle prove, seguendo lo standard della prova genealogica.",
    "Relazioni sociali: una seconda rete, indipendente dalla parentela, per amicizie, mecenatismo, impiego, rivalità e corrispondenza - il materiale dello storico sociale e prosopografico.",
    "Deep Research apprende la genealogia: compone un rapporto genealogico sull'archivio e sulla biblioteca indicizzati per incorporamento. L'intestazione ora mostra la modalità del deposito attivo nel suo colore principale.",
    "Backup multi-vault: il sistema di backup automatico crittografato ora copre tutti i tuoi vault con rotazione generazionale."
  ],
  "1.8.0": [
    "Nuovo copilota di scrittura per LibreOffice Writer (Linux, macOS e Windows): installa la macro da Impostazioni → Copilota di scrittura (LibreOffice), eseguila in Writer e il riquadro copilot segue il cursore per analizzare il paragrafo e inserire il testo citato redatto da AI. La connessione si configura da sola.",
    "Nodus sbarca su Linux: ogni versione ora include programmi di installazione .deb e AppImage e l'app eredita il tema del cursore di sistema su Wayland.",
    "Le lingue di richiesta ora includono il francese e il turco: idee, rapporti di ricerca approfondita e bozze di workshop possono essere generati anche in quelle lingue. Le citazioni letterali mantengono sempre la lingua di partenza.",
    "Risolto: i PDF locali allegati dopo una prima scansione vengono ripresi durante la sincronizzazione invece di rimanere contrassegnati come \"senza testo\" per sempre.",
    "Questa versione include il primo contributo esterno del progetto: il copilota di LibreOffice, i pacchetti Linux e i nuovi linguaggi nati dal lavoro di Oğuz Karayemiş (@oguzkarayemis). Grazie!"
  ],
  "1.7.5": [
    "I modelli locali (LM Studio / Ollama) con una piccola finestra di contesto non falliscono più nell'assistente di ricerca: l'app ora adatta il contesto alla finestra del modello in modo che possa sempre rispondere.",
    "Le citazioni dai modelli locali ora vengono visualizzate correttamente come \"Autore, Anno\" invece dell'ID dell'idea interna.",
    "La procedura guidata di configurazione ora mostra le raccolte come una struttura espandibile, in modo da poter monitorare sottoraccolte specifiche quando una raccolta è molto grande."
  ],
  "1.7.4": [
    "Immersion ha una nuova galleria con visualizzazioni a griglia ed elenco, oltre a un pulsante \"Nuova immersione\" con la propria finestra di dialogo, proprio come Deep Research.",
    "Selezione multipla in Ricerca approfondita e Immersione per eliminare più elementi contemporaneamente, con conferma.",
    "Nuovo pulsante \"Traduci\": genera una traduzione AI di un report o di un'immersione in qualsiasi lingua. Ogni traduzione viene salvata per essere riletta, rigenerata o eliminata.",
    "Dopo ogni aggiornamento vedrai questa finestra delle novità con le ultime modifiche e correzioni."
  ],
  "1.7.3": [
    "L'interfaccia non si blocca più mentre l'audio della narrazione viene generato in Ricerca profonda e Immersione.",
    "Risolto il problema con la voce \"Sharvard\": ora appare come una voce maschile, che è ciò che effettivamente rende il motore."
  ]
};

// 5.1.5 intentionally ships the exact same What's New copy as 5.1.4.
RELEASE_NOTES_IT["5.1.5"] = RELEASE_NOTES_IT["5.1.4"];

// 5.2.1 intentionally ships the exact same What's New copy as 5.2.0.
RELEASE_NOTES_IT["5.2.1"] = RELEASE_NOTES_IT["5.2.0"];

// 5.4.1 intentionally ships the exact same What's New copy as 5.4.0.
RELEASE_NOTES_IT["5.4.1"] = RELEASE_NOTES_IT["5.4.0"];

RELEASE_NOTES_IT["5.18.1"] = RELEASE_5_18_1_HIGHLIGHTS.map(row => row["it"]);
RELEASE_NOTES_IT["5.19.0"] = RELEASE_5_19_0_HIGHLIGHTS.map(row => row["it"]);
RELEASE_NOTES_IT["5.19.1"] = RELEASE_5_19_1_HIGHLIGHTS.map(row => row["it"]);
RELEASE_NOTES_IT["5.20.0"] = RELEASE_5_20_0_HIGHLIGHTS.map(row => row["it"]);
RELEASE_NOTES_IT["5.20.1"] = RELEASE_5_20_1_HIGHLIGHTS.map(row => row["it"]);
RELEASE_NOTES_IT["5.21.0"] = RELEASE_5_21_0_HIGHLIGHTS.map(row => row["it"]);
RELEASE_NOTES_IT["5.22.0"] = RELEASE_5_22_0_HIGHLIGHTS.map(row => row["it"]);
