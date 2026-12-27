---
title: Inventario
description: Assegnazioni, cessioni, flag personali, garanzie e costi delle sottoscrizioni.
---

Usa i filtri nelle intestazioni della tabella per cercare e selezionare i valori su tutte le pagine. **Avvisi** raggruppa le scadenze di garanzie e sottoscrizioni. La colonna **Flag** apre tutte le selezioni della persona. Sui piccoli schermi scorri orizzontalmente nella tabella e apri **Configurazione** (icona delle impostazioni) per i cataloghi. Tocca un testo abbreviato o selezionalo con la tastiera per leggerlo per intero.

Se ripristini l’ubicazione, l’assegnatario o il destinatario originale prima di salvare, la data torna a quella iniziale e lo storico resta invariato. Se scegli tu una data diversa, il salvataggio registra un movimento con quella data.

## Asset utenti

Da **Inventario → Asset utenti** scegli **Nuovo asset** e assegna un ID univoco. PC, telefoni, SIM, monitor e licenze Office sono tipi dello stesso registro. Con **Configurazione → Tipi di asset utenti** puoi aggiungerne altri. Per ritrovare una dotazione cerca ID, modello o seriale oppure filtra per tipo, assegnatario e fine garanzia.

Seleziona un account Praetor abilitato tra quelli visibili o lascia **Disponibile**. Per consegnare, riassegnare o ritirare il bene, modifica l’assegnatario, verifica la data del movimento e salva. **Storico** riporta il passaggio precedente e quello nuovo, la data effettiva e chi lo ha registrato. Se un utente esce dal tuo ambito, il suo nome rimane nascosto. L’eliminazione di un account libera automaticamente le dotazioni.

Puoi annotare le licenze SO e Office fornite con un computer. Per seguire singolarmente una licenza Office assegnata, registrala come asset. Non inserire chiavi di prodotto nelle note o negli altri campi.

### Flag per utente

Usa **Configurazione → Catalogo flag** per creare o rinominare le voci. Da **Flag per utente** scegli una persona e attiva o disattiva ogni voce separatamente, anche senza asset assegnati. Puoi anche selezionare il nome nell’elenco. Disattivare una voce del catalogo blocca le modifiche e conserva le selezioni esistenti fino alla riattivazione. Un flag non genera una sottoscrizione o un costo.

## Storico importato

In **Asset utenti** o **Asset interni** apri **Storico importato**. Cerca per codice o persona. Le righe più recenti per importazione appaiono per prime. Servono i permessi di lettura e storico degli asset e la visibilità di tutte le persone, perché i nomi storici possono appartenere a ex dipendenti senza account. Per importare serve anche il permesso di creazione degli asset.

Con **Importa storico** incolla fino a 200 righe da un foglio di calcolo senza intestazioni. Usa quattro colonne separate da tabulazioni, nell’ordine seguente.

| Codice bene | Persona | Assegnazione | Restituzione |
| --- | --- | --- | --- |
| PC-037 | Ada Rossi | 2019-03-01 | |
| MON-021 | | | |

Nelle celle racchiuse tra virgolette doppie, scrivi due virgolette consecutive per inserirne una nel testo. Una tabulazione, un ritorno a capo o un altro carattere di controllo dentro una cella blocca l’intero invio. Correggi la cella indicata nella bozza e riprova.

Solo il codice è obbligatorio. Lascia vuote le date ignote. Una restituzione senza data non implica un’assegnazione in corso. Una data impossibile o una restituzione precedente all’assegnazione blocca l’intero invio. Seleziona **Importa righe** per confermare. A parità di codice, persona e date, gli spazi esterni e le maiuscole non contano e le ripetizioni vengono ignorate.

L’archivio è separato dai movimenti correnti. Un codice può esistere anche solo qui. L’importazione non crea o riattiva account né modifica beni, disponibilità, assegnazioni o conteggi. L’autore e l’ora di importazione restano registrati separatamente dalle date del bene.

API e MCP usano rispettivamente GET e POST su `/api/inventory/archive`, oppure `praetor_list_asset_archive` e `praetor_import_asset_archive`. Invia `{"rows":[{"code":"PC-037","employee":"Ada Rossi","effectiveOn":"2019-03-01","returnedOn":null}]}`. Puoi omettere le date ignote o usare `null`.

## Asset interni

Da **Configurazione → Tipi di asset interni** gestisci le categorie degli apparati condivisi e ceduti, come server, NAS e UPS. Scegli **Uso interno** e compila l’ubicazione per un apparato condiviso. Per la cessione, crea un destinatario da **Configurazione → Destinatari**, modifica il bene, scegli **Ceduto** e seleziona l’organizzazione. Il registro, il filtro e la scheda mostrano il nome corrente del destinatario. Lo storico conserva il nome al momento della cessione anche dopo una rinomina o disattivazione.

Per spostare un asset tra **Asset utenti** e **Asset interni**, cambia destinazione e seleziona un tipo del registro di arrivo. L’ID e lo storico restano invariati.

## Gestire i tipi di asset

Apri **Configurazione** nella pagina interessata. I due cataloghi sono indipendenti e possono contenere nomi uguali. Scegli 5, 10, 20 o 50 righe per pagina e usa le frecce per scorrere il catalogo. Con **Cerca tipi** filtri per nome tutte le pagine del registro mentre scrivi.

Scegli **Aggiungi** per scrivere il nome in una nuova riga in cima alla prima pagina. La ricerca resta visibile anche se il nome non corrisponde al filtro. Per modificare una voce scegli **Rinomina**. Premi **Salva** o Invio per confermare, **Annulla** o Esc per tornare all’elenco. Se la ricerca è invariata ritrovi la pagina precedente.

**Elimina** richiede conferma. Se il tipo è in uso, assegna prima un altro tipo a tutti gli asset collegati, compresi quelli ceduti. Se alcuni asset non sono visibili, chiedi a chi può modificarli. Le voci già disattivate mantengono i collegamenti esistenti. Puoi rinominarle, riattivarle o eliminarle quando sono libere.

## Sottoscrizioni

I filtri selezionati restano attivi quando cambi lingua. A mezzanotte, secondo l’ora locale del dispositivo, la tabella aggiorna le scadenze e le righe che corrispondono ai filtri. Quando ricarichi la pagina si applica la vista predefinita, oppure il filtro sulle sottoscrizioni attive se non hai impostato una vista.

Inserisci prodotto, fornitore e cadenza. Una licenza **Perpetua** ha un costo una tantum e nessuna scadenza. Per **A scadenza** indica una data. Per **Rinnovo automatico** puoi indicare la prossima data nota. Gli estremi di acquisto e l’importo sono facoltativi. Aggiorna manualmente la data dopo un rinnovo o disattiva il servizio cessato.

La vista mostra inizialmente le sottoscrizioni attive. I totali includono gli importi registrati per tutte le voci attive, separati per cadenza e indipendenti dai filtri. Un trattino indica un valore non registrato. Una data passata non disattiva un servizio. Le scadenze precedenti a oggi sono scadute, quelle da oggi a 30 giorni inclusi sono in arrivo. Questi filtri valgono anche per le garanzie. Non vengono generati movimenti contabili o notifiche.

## Accesso

I ruoli Manager e Top Manager ricevono i permessi iniziali. In **Amministrazione → Ruoli** puoi distinguere lettura, creazione e modifica di asset e sottoscrizioni. Per cambiare i flag personali serve anche `inventory.assets.flags`. Con la lettura degli asset puoi abilitare separatamente aggiunta, modifica ed eliminazione dei tipi nei registri. L’aggiornamento del catalogo controlla destinatari e definizioni dei flag. La visibilità delle persone segue quella della rubrica utenti.

### Accesso personale in sola lettura

In **Amministrazione → Ruoli → Modifica permessi → Inventario** abilita la sola lettura di **Solo asset assegnati a sé e flag personali** (`inventory.own_assets.view`). Assegna il ruolo agli interessati. Il permesso è facoltativo e non viene aggiunto automaticamente ai ruoli. Verifica il ruolo attivo nella sessione o associato al token. Se include anche la lettura di **Asset e flag utenti** (`inventory.assets.view`), mantiene la visualizzazione gestionale. Le sottoscrizioni hanno permessi separati.

Con il solo accesso personale apri **Inventario → I miei asset** per leggere i tuoi flag e le dotazioni attualmente assegnate. I flag disattivati rimangono contrassegnati. La pagina non mostra altre persone, disponibilità, storico, note, acquisti o costi. Dopo una riassegnazione il bene passa al nuovo assegnatario. La pagina si aggiorna anche quando torni alla finestra.

Le API dedicate sono `GET /api/inventory/me/assets` e `GET /api/inventory/me/assets/{id}`. La lista include i flag assegnati, anche senza asset, e restituisce fino a 50 beni per pagina. Usa `nextOffset` come `offset` per continuare. L’identità proviene dalla sessione o dal token. Un filtro per persona può solo restringere il risultato.

## Inventario via MCP

Con il solo accesso personale usa `praetor_list_assets` e `praetor_get_asset` per le tue dotazioni e `praetor_inventory_directory` con `kind: "flag"` per i tuoi flag. Anche un token con accesso completo rispetta questi limiti. Storico, altri cataloghi e modifiche richiedono i permessi gestionali.

Gli strumenti su `/api/mcp` usano il ruolo corrente associato al token e gli stessi permessi e limiti di visibilità della UI. Un token in sola lettura consente solo consultazioni. Gli importi d’acquisto seguono il permesso di lettura del relativo registro. La rubrica non espone retribuzioni o costi orari.

| Operazione | Strumenti |
| --- | --- |
| Cercare asset, leggerne la scheda e lo storico | `praetor_list_assets`, `praetor_get_asset`, `praetor_asset_history` |
| Inserire o sostituire una scheda, registrare un movimento | `praetor_save_asset`, `praetor_move_asset` |
| Cercare per prodotto o fornitore, leggere o salvare una sottoscrizione | `praetor_list_subscriptions`, `praetor_save_subscription` |
| Consultare utenti e cataloghi, salvare una voce, modificare un flag personale | `praetor_inventory_directory`, `praetor_save_inventory_option`, `praetor_delete_asset_type`, `praetor_set_user_flag` |

Negli elenchi usa `search` o `id`. Le pagine contengono 25 elementi per impostazione predefinita, fino a 50 con `limit`. Passa `nextOffset` come `offset` finché vale un numero. Per garanzie e sottoscrizioni usa `expiry` con `expired`, `soon`, `later` o `none`. Per le sole sottoscrizioni attive imposta `active` a `true`. Gli asset accettano anche `placement`, `type`, `userId`, `recipientId` e `available` per distinguere le dotazioni personali disponibili da quelle assegnate. Per le cessioni, `search` cerca il nome corrente `recipientName`. Il campo `destination` conserva il nome originale.

Recupera gli ID dalla rubrica scegliendo `kind` tra `people`, `type`, `flag` e `recipient`. Per creare ometti `target`. Per sostituire invia `target` con `id` e `version` correnti e la scheda completa. I campi facoltativi omessi vengono svuotati. In caso di conflitto rileggi la versione prima di procedere.

Per i tipi, specifica sempre `scope` con `personal` o `internal` quando usi la rubrica o salvi una voce. Per eliminare un tipo libero usa `praetor_delete_asset_type` con `scope` e `target` dopo la conferma. Quando cambi registro con `praetor_move_asset`, indica anche il nuovo `type`.

Con REST usa `GET /api/inventory/types?scope=personal&limit=10&offset=0` per il catalogo paginato. Il parametro facoltativo `search` filtra per parte del nome prima del conteggio e della paginazione. Usa lo stesso `scope` in `GET /api/inventory/assets` per ottenere il registro con i suoi tipi. Per creare, modificare o eliminare tipi includi `scope` nel corpo delle richieste a `/api/inventory/options`. Invia `version` per modifica ed eliminazione sulla risorsa `/{id}`. L’errore `409 typeInUse` lascia invariati tipo e asset.

Per spostare un asset senza modificare altri dati usa `praetor_move_asset` con `target`, `effectiveOn` in formato `AAAA-MM-GG` e `placement`. Usa `personal` con `userId` per assegnare, ometti la persona per disassegnare, scegli `internal` con eventuale `destination` per l’uso interno oppure `transferred` con `recipientId` per la cessione. Per un flag invia `userId`, `flagId` ed `enabled`. Le modifiche passano dalle operazioni REST con convalida, audit e storico dei movimenti.

## Riprovare un salvataggio

Se la connessione si interrompe durante il salvataggio, riprova nello stesso modulo aperto senza cambiare i dati. L’app riutilizza l’identificativo dell’operazione. Un nuovo modulo avvia una nuova operazione anche per una sottoscrizione identica.

Per ogni scrittura di inventario invia un UUID v4 nell’intestazione REST `Idempotency-Key` o nel campo MCP `idempotencyKey`. Usa una chiave per operazione, anche per ogni elemento di una richiesta multipla. Mantieni dati, versione e ordine delle righe al nuovo tentativo. Per 24 ore lo stesso account può ripetere un’operazione riuscita, previa verifica degli accessi, senza applicarla di nuovo. La conferma riguarda l’operazione precedente. Aggiorna la pagina per vedere i dati attuali. Riutilizzare la chiave con dati diversi restituisce 409. Senza chiave o dopo la scadenza verifica lo stato corrente prima di reinviare.

Per i flag invia come `version` il valore `flagVersions[flagId]` della persona in rubrica, oppure 0 se assente. Ometterlo permette modifiche senza verifica della versione. Se la versione è superata, ricarica e controlla prima di avviare una nuova operazione. Per spostare un bene usa `praetor_move_asset` o PUT con `placementOnly: true`, versione corrente, dati di collocazione ed eventuale nuovo tipo. Gli altri campi restano invariati.
