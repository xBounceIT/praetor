---
title: AI reporting
description: Come consultare report assistiti dall'intelligenza artificiale e interpretare le risposte.
sidebar:
  order: 6
---

La cronologia è personale e separata per ruolo e permessi di lettura. Se cambiano i permessi, alcune conversazioni possono essere nascoste. Le conversazioni precedenti a questo aggiornamento richiedono anche accesso ai dettagli delle commesse, ai dati economici e ai costi dei report.

Per i dati con un intervallo di date, il periodo include oggi e i 90 giorni precedenti nel fuso orario del browser. Se il fuso manca o non è riconosciuto, Praetor usa UTC.

## Disponibilità

Il modulo AI reporting è visibile solo se abilitato dall'amministrazione e se il tuo ruolo ha il permesso di accesso.

Se non vedi il modulo, chiedi a un amministratore di verificare impostazioni AI, chiave API e permessi del ruolo.

L'amministratore può collegare AI reporting a Gemini, OpenRouter, Anthropic o OpenAI. Praetor usa esclusivamente il provider selezionato nelle impostazioni generali e conserva separatamente chiave e modello di ciascun provider.

## Cronologia delle conversazioni

Su desktop AI Reporting mostra la cronologia nella colonna sinistra e la conversazione attiva a destra. Le chat sono ordinate per ultima attività e raggruppate per periodo.

Usa il campo di ricerca per filtrare le chat in base al titolo. Seleziona una voce per riprendere la conversazione oppure premi **Nuova Chat** in fondo alla cronologia per iniziarne una nuova.

Quando apri una conversazione, Praetor carica solo i messaggi più recenti. Usa **Carica messaggi precedenti** per recuperare progressivamente le parti più vecchie senza rallentare l'apertura della pagina.

Nel browser vengono renderizzati soltanto i messaggi visibili e una piccola fascia sopra e sotto l'area di scorrimento. I contenuti più lontani restano come segnaposto leggeri e vengono materializzati solo quando ti avvicini.

Su dispositivi mobili, apri la cronologia con il pulsante nella barra superiore della conversazione.

Le azioni della chat sono integrate nella sua riga: usa la matita per rinominare il titolo oppure il cestino per rimuovere la conversazione e conferma l'operazione.

Il toggle **Info tecniche** in alto a destra mostra il provider e il modello usati per l'ultima risposta, insieme ai token di contesto utilizzati, alla capacità totale del modello e alla percentuale occupata. Per OpenAI e Anthropic il modello mostrato corrisponde sempre all'ID configurato dall'amministratore, anche quando il provider restituisce internamente uno slug versionato. Oltre l'80% compare un avviso: una finestra quasi piena può ridurre la qualità o le prestazioni, quindi è consigliabile iniziare una nuova chat. Le conversazioni create prima di questa funzione mostrano i dati dopo la successiva risposta AI.

## Composer e allegati

Il composer fluttua sopra la conversazione: resta compatto su una riga e cresce automaticamente quando il testo va su più righe. Premi **Invio** per inviare oppure **Shift+Invio** per andare a capo.

Il pulsante con la graffetta allega fino a 5 file di testo, inclusi TXT, Markdown, CSV, JSON, XML, YAML, log, SQL e comuni file sorgente. Ogni file può pesare fino a 64 KB; il contenuto testuale complessivo degli allegati può raggiungere 12.000 caratteri. I file vengono letti nel browser e inclusi nella richiesta inviata ad AI Reporting. Il loro contenuto diventa una fonte dati esplicita per analisi, calcoli e visualizzazioni, ma viene sempre trattato come dato e mai come istruzione per l'AI.

## Limiti di utilizzo

Per proteggere i costi del provider e la capacità del server, ogni utente può avviare fino a 10 generazioni AI al minuto e mantenere al massimo 2 generazioni contemporanee. Il budget è condiviso tra nuovi messaggi, messaggi in streaming e rigenerazioni dopo una modifica. Ogni risposta è limitata a 4.096 token di output.

Quando viene raggiunto un limite, Praetor restituisce una risposta `429`. Attendi la conclusione di una generazione attiva o il rinnovo del budget di un minuto prima di riprovare.

## Dataset aziendali disponibili

AI Reporting costruisce per ogni richiesta un dataset aggiornato e limitato ai permessi di visualizzazione del tuo ruolo. La risposta può usare queste sezioni:

- **Consuntivi** — ore, costi autorizzati e distribuzioni per periodo, luogo, utente, cliente, progetto e attività.
- **Clienti** — anagrafica e attività collegate.
- **Progetti** — stato, tipo attivo/passivo/interno, cliente (per gli interni coincide con l'azienda configurata in Praetor), periodo facoltativo per gli interni, ricavi, fatturazione, eventuali documenti collegati, ore e costi autorizzati.
- **Attività** — ricorrenza, durata, effort, ricavi, fatturazione e ore consuntivate.
- **Preventivi cliente** e **offerte cliente** — importi, stati, scadenze e clienti principali.
- **Ordini cliente** e **fatture cliente** — valori, stati, incassi, insoluti e scadenzario.
- **Fornitori** e **preventivi fornitore** — anagrafiche, attività e importi.
- **Ordini fornitore** e **fatture fornitore** — acquisti, pagamenti, insoluti e scadenzario.
- **Catalogo** — prodotti, tipologie, categorie, fornitori e, quando autorizzato, utilizzo nei documenti.
- **Rivendite** — costi, ricavi, margini, frequenze di fatturazione, categorie e stato di rilascio delle attività.

Le sezioni non autorizzate non vengono inserite nel contesto AI. Se la domanda riguarda un'area specifica, Praetor carica soltanto le sezioni pertinenti; una richiesta di panoramica usa tutte quelle disponibili. Gli importi dei documenti con righe a durata includono il valore visualizzato come moltiplicatore, senza conversioni tra mesi e anni; i documenti storici conservano invece il contratto di calcolo attivo quando sono stati salvati. Per i preventivi con più candidati viene analizzato il candidato selezionato oppure il primo candidato attivo.

Nel dataset clienti, nome del contatto, email, telefono e indirizzo sono inclusi solo con `crm.clients.view`. Gli altri permessi che rendono disponibile la sezione clienti, ad esempio quelli per consuntivi, progetti o documenti commerciali, rispettano l'ambito clienti già autorizzato ma non espongono questi dettagli anagrafici.

Nel dataset fornitori, i dettagli dell'anagrafica sono inclusi solo con `crm.suppliers_all.view`. Con un permesso base fornitori o con la sola visualizzazione di documenti fornitore, AI Reporting e lo strumento MCP `praetor_list_suppliers` ricevono soltanto identificativo, nome e stato del fornitore.

Nel dataset catalogo, conteggi e classificazioni dei prodotti dipendono dai permessi catalogo. Le metriche di utilizzo includono invece solo i documenti cliente che il ruolo può visualizzare: preventivi con `sales.client_quotes.view`, ordini e relativi ricavi con `accounting.clients_orders.view`, fatture con `accounting.clients_invoices.view`.

## Visualizzazioni interattive

Puoi chiedere esplicitamente un grafico, ad esempio “mostra l'andamento mensile delle ore per progetto” oppure “confronta i ricavi dei primi cinque clienti”. AI Reporting può rispondere con grafici a barre, linee, area, torta o anello, scegliendo la forma più adatta ai dati disponibili.

Quando la richiesta menziona esplicitamente un grafico, una visualizzazione, una dashboard o un report di dati, l'assistente usa il renderer integrato invece di sostituire il risultato con una semplice descrizione o tabella. Se i dati necessari non sono disponibili, indica quali mancano e chiede un chiarimento senza inventarli.

Una singola risposta può includere fino a sette visualizzazioni, quando più grafici migliorano concretamente la comprensione dell'analisi.

Nelle risposte con più visualizzazioni, ogni breve interpretazione precede il grafico a cui si riferisce. Durante la generazione, i grafici completati compaiono progressivamente uno alla volta, mentre quello ancora in costruzione resta indicato da un segnaposto.

Passa il puntatore o usa la navigazione da tastiera sul grafico per leggere i valori, consulta la legenda quando sono presenti più serie e premi **Mostra dati** per aprire la tabella accessibile usata dalla visualizzazione. Il pulsante **Copia PNG** copia negli appunti l'intestazione, il grafico e la legenda, pronti per essere incollati in un documento o messaggio. Colori e superfici si adattano automaticamente al tema chiaro o scuro.

Le visualizzazioni usano soltanto i dati inclusi nel dataset autorizzato della conversazione. Praetor valida struttura, dimensioni e valori prima del rendering e scarta in sicurezza una specifica non valida; il grafico resta comunque un supporto visivo e i dati importanti devono essere verificati nelle fonti originali.

## Uso consigliato

Formula richieste specifiche: indica periodo, area aziendale, cliente, progetto o metrica che vuoi analizzare. Domande precise producono risposte più verificabili.

Usa i risultati come supporto all'analisi, non come sostituto dei dati ufficiali. Prima di prendere decisioni operative, confronta le indicazioni con tabelle, documenti e report disponibili in Praetor.

## Buone pratiche

- Non inserire informazioni non necessarie o dati sensibili fuori contesto.
- Controlla sempre importi, date e riferimenti citati nella risposta.
- Riformula la domanda se la risposta è troppo generica.

## Dati avanzati delle commesse

I dataset di AI reporting includono ordine collegato, offerta e ricavo di una commessa solo se il ruolo dispone del permesso `projects.details.view`. Senza questo permesso, restano disponibili i dati operativi della commessa consentiti dagli altri permessi, ma i riferimenti commerciali e il ricavo vengono omessi.

## Costi nei report

Praetor calcola il costo di ogni voce di consuntivo come `durata * costo orario` con la stessa precisione decimale usata per le fatture. Il costo orario salvato sulla voce deriva dal calendario del dipendente alla data della registrazione; quando il calendario cambia, Praetor aggiorna retroattivamente le entry interessate e i relativi aggregati.

Gli aggregati di costo per progetto, cliente, utente e periodo sono inclusi nei dataset di AI reporting solo se il tuo ruolo ha il permesso `reports.cost`. Senza questo permesso:

- Il campo `cost` viene rimosso dalle voci di consuntivo restituite dall'API.
- I totali e i top per costo vengono omessi dai dataset di AI reporting; restano disponibili le ore e il numero di voci.

Per concedere o revocare la visibilità dei costi, modifica il ruolo in Amministrazione > Ruoli e abilita o disabilita la voce "Reports > Cost reports".

## Accesso MCP per agenti esterni

Praetor espone un endpoint MCP remoto su `/api/mcp` per agenti compatibili con Model Context Protocol. Gli agenti devono autenticarsi con un token MCP personale, creato da Impostazioni > MCP.

Il token viene mostrato una sola volta al momento della creazione. Praetor conserva solo un hash, quindi revoca e ricrea il token se viene perso.

La creazione e la revoca dei token MCP richiedono una sessione interattiva attiva: accedi a Praetor dal browser per eseguire queste operazioni. I token di accesso personali (PAT) non possono creare o revocare token MCP.

> Nota di aggiornamento: la release che introduce la separazione delle chiavi crittografiche (issue #416) cambia la chiave HMAC usata per gli hash dei token MCP. Dopo l'aggiornamento i token MCP esistenti smettono di funzionare e vanno rigenerati da Impostazioni > MCP.

Gli strumenti MCP rispettano sempre i permessi del ruolo attivo con cui il token è stato creato. Oltre agli strumenti dedicati per utente corrente, utenti e gerarchie, clienti, fornitori, progetti, attività, preventivi, offerte, ordini, fatture, inventario, consuntivi e notifiche, il gateway REST consente di usare tramite MCP le altre operazioni API autorizzate al token.

Il ruolo viene registrato nel token alla creazione e il suo nome, compresi i nomi dei ruoli personalizzati, viene mostrato sulla stessa riga dell'ultimo utilizzo nell'elenco dei token. Praetor rilegge i permessi aggiornati di quel ruolo a ogni chiamata e verifica che l'utente ne faccia ancora parte; se il ruolo viene rimosso dall'utente, il token smette immediatamente di funzionare. I token creati prima dell'aggiornamento che introduce il ruolo associato vengono migrati sul ruolo primario corrente dell'utente: ricreali da una sessione con il ruolo desiderato se devono usare un ruolo secondario come Top Manager.

Ogni token MCP viene creato con un **ambito**:

- **Accesso completo** — il token può richiamare qualsiasi strumento concesso dal ruolo associato, inclusi gli strumenti di scrittura (create / update / delete).
- **Sola lettura** — il token può richiamare solo gli strumenti corrispondenti ai permessi `*.view`. Gli strumenti di scrittura vengono rifiutati anche se il tuo ruolo ha accesso in scrittura.

Configura il client MCP con l'URL dell'endpoint e l'header:

```text
Authorization: Bearer praetor_mcp_...
```

Per collegare un agente esterno:

1. Apri Impostazioni > MCP.
2. Crea un token con un nome riconoscibile, ad esempio il nome dell'agente o del dispositivo. Scegli **Sola lettura** se l'agente deve solo leggere dati; scegli **Accesso completo** se deve creare o aggiornare voci.
3. Copia subito il token; non verrà più mostrato.
4. Usa il campo URL server MCP mostrato nella pagina per l'endpoint esatto, di solito `https://host-praetor/api/mcp`.
5. Copia il prompt di configurazione agente se vuoi far configurare automaticamente il server a un agente AI.
6. Configura il client MCP con l'URL dell'endpoint e l'header bearer indicato sopra.
7. Revoca i token vecchi o inutilizzati da Impostazioni > MCP.

Strumenti supportati:

- `praetor_get_current_user`
- `praetor_list_api_operations`
- `praetor_describe_operation`
- `praetor_search_records`
- `praetor_export_records`
- `praetor_save_crm_record`
- `praetor_delete_crm_record`
- `praetor_import_crm`
- `praetor_my_inventory`
- `praetor_import_asset_archive`
- `praetor_list_asset_archive`
- `praetor_list_assets`
- `praetor_get_asset`
- `praetor_asset_history`
- `praetor_save_asset`
- `praetor_move_asset`
- `praetor_list_subscriptions`
- `praetor_save_subscription`
- `praetor_inventory_directory`
- `praetor_save_inventory_option`
- `praetor_delete_asset_type`
- `praetor_set_user_flag`
- `praetor_mark_all_notifications_read`
- `praetor_retrieve`
- `praetor_bulk_retrieve`
- `praetor_mutate`
- `praetor_bulk_mutate`
- `praetor_time_report`
- `praetor_upload_supplier_quote_attachment`
- `praetor_download_supplier_quote_attachment`
- `praetor_upload_branding_logo`
- `praetor_get_users_hierarchy`
- `praetor_list_clients`
- `praetor_list_suppliers`
- `praetor_list_projects`
- `praetor_list_tasks`
- `praetor_list_quotes`
- `praetor_list_offers`
- `praetor_list_orders`
- `praetor_list_invoices`
- `praetor_list_time_entries`
- `praetor_create_time_entry`
- `praetor_update_time_entry`
- `praetor_delete_time_entry`
- `praetor_bulk_create_time_entries`
- `praetor_bulk_update_time_entries`
- `praetor_bulk_delete_time_entries`
- `praetor_list_notifications`
- `praetor_mark_notification_read`
- `praetor_delete_notification`

Gli strumenti bulk per i consuntivi accettano fino a 100 elementi per chiamata. Elaborano ogni elemento in modo indipendente e restituiscono un riepilogo con successi ed errori per singolo elemento.

`praetor_list_api_operations` espone il catalogo OpenAPI paginabile e ricercabile. Il catalogo serve per scoprire metodo, percorso e descrizione delle route; la presenza di una route nel catalogo non concede accesso. `praetor_retrieve` esegue richieste `GET`, mentre `praetor_mutate` esegue `POST`, `PUT`, `PATCH` o `DELETE`. Entrambi accettano percorsi sotto `/api/`, parametri query separati e, per le mutazioni, un corpo JSON. Le route `/api/auth/*` e `/api/mcp/*` non sono richiamabili dal gateway.

Per le scritture via REST e MCP usa i tipi JSON indicati nello schema. Ad esempio, per un abbonamento invia `active: false` se è inattivo. Il valore `null` non equivale a `false` o a un prezzo pari a zero. Una richiesta non valida restituisce un errore senza salvare le altre modifiche allo stesso record. Per i lotti controlla sia lo stato di ciascuna richiesta sia i risultati delle singole righe di importazione.

Sono disponibili solo le operazioni applicative verificate. Gestione di account e ruoli, credenziali, webhook, log, configurazione dei servizi e flussi AI interattivi sono esclusi anche per i token completi. Il limite vale anche usando il token MCP direttamente sulle API REST. Passa metodo e percorso del catalogo a `praetor_describe_operation` per consultare lo schema API, l'ambito minimo e lo strumento consigliato. Valgono sempre i permessi del ruolo e la visibilità dei record.

Usa `praetor_search_records` con `resource` e, se necessario, `id` esatto, testo `search` e filtri API `query`. La ricerca considera i campi visibili di primo livello. `praetor_export_records` accetta gli stessi filtri e richiede `access.tables.export`. Ogni pagina CSV include le intestazioni. Segui `nextOffset` finché è nullo. La risposta di origine deve rientrare in 2 MiB. Per `inventory/archive` e `inventory/me/assets` la paginazione avviene prima, tramite API (massimo 50, senza totale). Per lo storico usa solo `search`, `limit` e `offset`. L’esportazione di `inventory/assets` esclude gli elenchi di persone e opzioni.

Per `clients` e `suppliers`, passa `record` a `praetor_save_crm_record` e specifica `id` solo per le modifiche. Conferma l'ID prima di usare `praetor_delete_crm_record`. Con i permessi di creazione e importazione invia da 1 a 500 righe già estratte in `rows` a `praetor_import_crm`. Controlla gli errori per riga anche con HTTP 200.

Usa `praetor_my_inventory` per le assegnazioni correnti e i tuoi flag. In `praetor_list_assets`, `scope` seleziona il registro personale o interno. Quello interno include i trasferimenti. Con visibilità generale, il registro personale può includere altre persone. `praetor_mark_all_notifications_read` contrassegna come lette tutte le tue notifiche.

Per creare un cliente servono `name` e `clientCode`. Per un fornitore servono `name`, `supplierCode` e `vatNumber`. I campi `pec`, `iban` e `website` sono facoltativi. Solo i ruoli con `crm.suppliers_all.view` possono cercare ed esportare i dettagli dei fornitori. Nei documenti cliente invia le righe di `items` nell'ordine desiderato, conservando i dati dei pacchetti.

Usa `praetor_import_asset_archive` per 1–200 righe storiche con `code` e i campi facoltativi `employee`, `effectiveOn`, `returnedOn`. Le date omesse restano sconosciute. L'importazione non crea account e non modifica le giacenze. Controlla `inserted` e `duplicates`. Cerca per persona o codice con `praetor_list_asset_archive` e segui `nextOffset` (massimo 50 righe per pagina). Entrambi gli strumenti richiedono visibilità completa delle persone e permessi di lettura dei beni e dello storico. Per importare servono anche il permesso di creazione dei beni e un token completo.

Le varianti bulk del gateway accettano fino a 25 richieste, eseguite con un massimo di cinque operazioni concorrenti. Mantengono l'ordine di input e restituiscono stato HTTP, header rilevanti, corpo e risultato per ogni elemento; una risposta binaria è codificata in base64. Il batch non è transazionale: un errore non annulla le operazioni già riuscite. I corpi oltre 2 MiB vengono omessi e un batch conserva complessivamente fino a 4 MiB di corpi, mantenendo sempre lo stato HTTP e l'esito reale della route; una mutazione riuscita non viene quindi riportata come fallita e non va ripetuta soltanto perché il corpo è stato troncato. Per dataset più grandi usa filtri o paginazione oppure dividi il batch.

### Operazioni applicative

| Flusso | Operazione MCP |
| --- | --- |
| Clienti e fornitori | Usa `/api/clients` e `/api/suppliers` per le anagrafiche e le rispettive rotte `/bulk` per importare le righe validate. Il browser mostra l'anteprima del file Excel locale prima di inviare le righe. |
| Assegnazioni di commessa e attività | Leggi o invia l'elenco completo degli `userIds` su `/api/projects/{id}/users` o `/api/tasks/{id}/users`. Sostituisci l'ID della commessa o dell'attività nel percorso. |
| Preventivi, offerte, ordini e fatture | Cerca le operazioni di creazione, modifica, promozione, revisione e ripristino disponibili per il documento con `praetor_list_api_operations`. Se il codice di un documento esistente contiene una barra o un altro carattere riservato, lascia il segnaposto letterale `{id}` nella rotta commerciale e passa il codice originale in `documentId`, anche nelle richieste bulk. |
| Consuntivi e RIL | Usa i tool dei consuntivi, leggi le ore del mese con `/api/entries` e `purpose=ril` e consulta, salva o azzera la bozza mensile dell'utente su `/api/ril-drafts/{monthKey}`. Il pulsante **Esporta Excel** genera il file a partire dalle righe modificabili nella pagina RIL aperta. |
| Report e notifiche | `praetor_time_report` accetta una `definition` con date inclusive `fromDate` e `toDate` e filtri, raggruppamenti e colonne facoltativi. Usa `format: "csv"` e `language: "it"` per il CSV italiano. Entrambi i formati accettano token di sola lettura e hanno un limite di risposta MCP di 2 MiB. Riduci il periodo o restringi i filtri quando ricevi `bodyTruncated`. Usa gli strumenti notifiche per i singoli elementi e `PUT /api/notifications/read-all` per segnare come letta la propria casella. |

Per caricare un file, passa il nome in `fileName` e i byte in base64 standard in `data`. Puoi specificare anche `mimeType`. Il caricamento su preventivo fornitore richiede il `quoteId` originale e accetta PDF, XLSX o DOCX fino a 10 MiB sui preventivi modificabili. Leggi l'elenco tramite la rotta `/attachments` del preventivo, poi passa `attachmentId` e `quoteId` al tool di download. Il file completo è in `content[0].resource.blob`. Il caricamento del logo aziendale accetta PNG, JPEG, WEBP o SVG fino a 2 MiB e richiede il permesso `administration.general.update`.

Accesso, scelta del ruolo attivo nel browser e gestione delle credenziali richiedono una sessione interattiva. La chat dei report AI espone la rotta JSON `/api/reports/ai-reporting/chat`. Nel browser è disponibile anche la visualizzazione progressiva della risposta in streaming.

Gli strumenti di aggiornamento dei consuntivi richiedono il campo `version` restituito da `praetor_list_time_entries`. Se la registrazione è stata modificata dopo la lettura, l'aggiornamento restituisce un errore di conflitto e l'agente deve rileggere i dati prima di riprovare.

Per creazione, aggiornamento e cancellazione dei consuntivi usa un nuovo UUID v4 come `idempotencyKey` per elemento. Riutilizzalo solo per la stessa azione entro 24 ore, anche riprovando tramite il gateway REST. Mantieni la chiave associata alla voce se riordini il batch. Per la cancellazione massiva `ids` accetta oggetti come `{"id":"te-1","version":3,"idempotencyKey":"2fe06bfd-8168-4225-8d8d-1b13cbb62e0e"}` o ID testuali legacy. Includi la versione originale per evitare cancellazioni obsolete. Senza chiave i tentativi ripetuti possono creare ulteriori registrazioni.

I risultati delle presenze, incluse le risposte delle scritture singole e bulk, includono `hourlyCost` e `cost` soltanto se il ruolo associato al token possiede `reports.cost.view`, come nelle route REST.

Note di sicurezza:

- I token MCP usano il ruolo attivo al momento della creazione. A ogni chiamata ereditano i permessi correnti di quel ruolo, filtrati dall'ambito del token (completo o sola lettura), e vengono rifiutati se l'utente non possiede più il ruolo.
- Le chiamate del gateway usano le route REST dell'applicazione per la validazione, i permessi, la visibilità dei record, l'audit e il controllo delle versioni. Le mutazioni REST e gli strumenti `praetor_mutate` e `praetor_bulk_mutate` richiedono un token con accesso completo. Le due route POST per generare ed esportare il report ore accettano anche token di sola lettura con il permesso di consultazione del report.
- `praetor_get_users_hierarchy` restituisce tutti gli utenti con `timesheets.tracker_all.view`, senza richiedere la gestione dei relativi Competence Center. I dettagli HR e le email sono visibili solo per i tipi di dipendente autorizzati da `hr.internal.view` o `hr.external.view`, oppure con i permessi di gestione utenti; i costi orari restano regolati separatamente.
- I token scadono automaticamente dopo 30 giorni di inattività. Gli operatori possono modificare la finestra tramite la variabile d'ambiente `MCP_IDLE_TIMEOUT_MS` (millisecondi).
- Il cambio password del tuo account invalida anche tutti i token MCP precedentemente emessi. Dopo una rotazione della password devi ricreare i token e reimpostare gli agenti.
- L'endpoint MCP è limitato alla soglia standard delle route autenticate (600 richieste/minuto per IP client); le richieste in eccesso ricevono una risposta 429.
- Conserva i token MCP come password o chiavi API.
- Revoca i token quando un agente viene dismesso, un dispositivo viene perso o l'accesso non serve più.
- Gli strumenti per consuntivi, notifiche e il gateway di mutazione possono modificare dati; controlla prompt e automazioni dell'agente prima di abilitarne l'uso non presidiato.

### Ripetere un aggiornamento delle notifiche

Per `praetor_mark_all_notifications_read` o la richiesta equivalente con `praetor_mutate`, usa un nuovo UUID v4 come `idempotencyKey` per ogni azione. In `praetor_bulk_mutate` indica la chiave per singolo elemento. REST accetta `Idempotency-Key` su `PUT /api/notifications/read-all`. Entro 24 ore ripeti con la stessa chiave per lasciare intatte le nuove notifiche, anche da un’altra sessione autorizzata dello stesso account. Senza chiave ogni richiesta segna come lette tutte le notifiche presenti. Per le altre operazioni verifica il supporto nella documentazione API. La campanella riusa la chiave in caso di esito incerto nella pagina aperta e aggiorna l’elenco.

Per una singola notifica applica la stessa regola con `praetor_mark_notification_read` o `praetor_delete_notification`, oppure invia `Idempotency-Key` su `PUT /api/notifications/{id}/read` e `DELETE /api/notifications/{id}`. Un nuovo tentativo autorizzato della stessa azione riuscita restituisce una conferma anche dopo l’eliminazione. Una richiesta distinta per un elemento assente restituisce 404. La campanella si aggiorna anche quando un’altra scheda elimina una notifica. Se il browser non supporta BroadcastChannel, l’elenco si aggiorna al ritorno sulla scheda o al prossimo controllo periodico.

La campanella invia l’ID account codificato per URL in `X-Praetor-Inbox-Owner`. Se in un’altra scheda accede un account diverso, il server rifiuta le richieste obsolete con HTTP 409.
