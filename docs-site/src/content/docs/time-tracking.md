---
title: Time tracking e attività ricorrenti
description: Come registrare ore, consultare la settimana e gestire le attività ripetitive.
sidebar:
  order: 2
---

## Tracker

Se due attività della stessa commessa hanno lo stesso nome, il tracker registra le ore sull'ID selezionato. Nelle integrazioni REST e MCP, invia anche `taskId` insieme a `projectId` e `task` in creazione. Senza ID resta la ricerca per nome.

Nell'interfaccia aggiornata, ogni registrazione timesheet richiede una nota non vuota. La
regola vale per inserimenti giornalieri e settimanali, duplicazioni e modifiche della nota.
Nella vista settimanale è possibile indicare una nota per il singolo giorno oppure usare la
nota settimanale come valore comune. Le registrazioni ricorrenti usano, in ordine, le note,
la descrizione o il nome dell'attività. Durante il periodo di aggiornamento, le integrazioni
REST e MCP esistenti continuano ad accettare registrazioni senza note.

Usa il tracker per registrare il tempo lavorato su progetto e attività. Ogni registrazione deve indicare periodo, progetto, attività, descrizione e luogo quando richiesto.

Il ruolo di sistema **Top Manager** dispone per impostazione predefinita dell'intero ambito **Tracker (Tutti)** (`timesheets.tracker_all.view/create/update/delete`): può consultare, inserire, modificare ed eliminare registrazioni per tutti gli utenti, anche quando non appartengono a un suo centro di competenza. Per i ruoli personalizzati, ogni azione globale deve essere concessa esplicitamente.

Nei selettori del tracker, passa il puntatore su un progetto o un'attività per leggerne la descrizione senza cambiare la selezione. Il suggerimento compare solo quando l'elemento ha una descrizione. Durante la navigazione da tastiera, i lettori di schermo annunciano anche la descrizione dell'opzione attiva.

Prima di salvare, verifica che le date siano corrette e che l'attività appartenga al progetto selezionato. Questo mantiene coerenti report, consuntivi e costi.

Il tracker consente sempre registrazioni su sabati, domeniche e festività italiane. Quando il totale giornaliero supera **8 ore**, oppure quando vengono registrate ore in un weekend o in una festività italiana, Praetor crea una notifica di straordinario per i responsabili del centro di competenza dell'utente e per i Top Manager. Ogni evento viene notificato una sola volta per utente, data e origine tracker.

Dalla lista attività della vista giornaliera puoi **Duplicare** una registrazione esistente: si apre un dialog in cui selezioni uno o più giorni di destinazione. Praetor crea **sempre** nuove entry con lo stesso cliente, progetto, attività, ore, note e luogo (`isPlaceholder` sempre `false`), accodandole a ciò che è già registrato quel giorno — anche quando lo stesso progetto/attività è già presente. Il giorno di origine non è selezionabile. Se alcuni giorni scelti hanno già quel progetto/attività, il dialog mostra un avviso informativo ma consente comunque di confermare. In caso di esito parziale, il dialog mantiene selezionate le sole date da riprovare.

Puoi registrare più volte ore con gli stessi dati. Se il salvataggio fallisce, riprova con gli stessi dati nel modulo aperto. La vista settimanale conserva le celle non salvate. Dopo la chiusura del modulo, il cambio di utente, il ricaricamento o 24 ore, controlla il calendario prima di reinviare.

Per `POST /api/entries`, `PUT /api/entries/:id` e `DELETE /api/entries/:id` usa un nuovo UUID v4 in `Idempotency-Key` per ogni nuova azione. Ripeti la stessa richiesta con la stessa chiave entro 24 ore dallo stesso account. Praetor verifica nuovamente l’accesso e restituisce la voce corrente o conferma la cancellazione. Il riuso con dati diversi restituisce 409. Senza chiave ogni POST aggiunge una riga. PUT richiede la `version` originale. Su DELETE indica `?version=7` per una voce letta alla versione 7 per ricevere 409 se è cambiata. Senza versione DELETE resta incondizionata entro i permessi del chiamante.

La durata di una singola registrazione è limitata a 24 ore: sia `POST /api/entries` sia `PUT /api/entries/:id` rifiutano qualsiasi `duration` superiore a `24`. Suddividi il lavoro su più date invece di registrare durate impossibili.

I progetti con data fine precedente alla data odierna sono considerati scaduti nei selettori, salvo le commesse in stato **Perpetuo**, che restano sempre disponibili nel tracker anche con data fine passata. Il server confronta però la data della registrazione con la data fine della commessa: una presenza storica nel periodo di validità può essere inserita o spostata senza permessi aggiuntivi, anche se oggi la commessa è scaduta. `timesheets.expired_projects.create` serve soltanto per registrazioni successive alla data fine. Le commesse in stato **In pausa** o **Terminato** sono invece sempre escluse dai selettori del tracker, della vista settimanale e del RIL, e il server rifiuta sempre inserimenti o spostamenti ore verso quelle commesse. Le registrazioni già presenti restano modificabili per campi non catalogo come durata, note, luogo e segnaposto; lo stato **In pausa** o **Terminato** blocca invece anche le modifiche alle registrazioni già collegate e qualsiasi cambio catalogo verso quella commessa.

Quando una registrazione viene modificata, Praetor usa il campo `version` restituito dall'API per impedire sovrascritture concorrenti. Se la stessa registrazione è stata salvata altrove nel frattempo, `PUT /api/entries/:id` risponde con `409` e occorre ricaricare la registrazione prima di riprovare.

Il permesso `timesheets.tracker_all.view` permette di consultare i consuntivi di tutti gli utenti senza richiedere che chi consulta sia manager dei relativi Competence Center. Per consentire la selezione dell'utente corretto, anche la lista utenti REST e `praetor_get_users_hierarchy` includono tutti gli utenti; email, dati HR e costi restano comunque mascherati se mancano i rispettivi permessi dedicati.

## Vista settimanale

La vista settimanale aiuta a controllare rapidamente le ore distribuite sui giorni. È utile per individuare giornate mancanti, duplicazioni o attività attribuite al progetto sbagliato.

Ogni registrazione esistente occupa una propria riga. La riga "Nuova voce" in alto serve esclusivamente a creare nuove registrazioni; sullo stesso giorno sono ammesse più righe con lo stesso progetto e attività.

Il totale mensile si riferisce al mese della data selezionata. Se nascondi il weekend, il totale settimanale a video continua a includere tutti e sette i giorni. Il CSV somma solo i giorni esportati.

## RIL

La pagina **RIL** nel modulo Presenze genera un prospetto mensile partendo dalle registrazioni dell'utente selezionato. È disponibile agli utenti con il permesso **timesheets.ril.view**. È possibile scegliere mese e anno e, per gli utenti gestiti, anche il collaboratore da consultare.

Praetor recupera le registrazioni con `GET /api/entries?purpose=ril` usando i filtri inclusivi `fromDate` e `toDate` sul mese intero, quindi costruisce una bozza modificabile. Le modifiche al prospetto non aggiornano le registrazioni originali.

Le modifiche vengono salvate automaticamente come bozza mensile, riferita all'utente selezionato, e ripristinate quando riapri o ricarichi la pagina. Un piccolo indicatore vicino al titolo mostra quando la bozza è in **salvataggio** o **salvata**. Le bozze sono persistite lato server tramite `GET`/`PUT`/`DELETE /api/ril-drafts/:monthKey`, quindi ti seguono tra dispositivi diversi. Usa **Ripristina dai timesheet** per scartare la bozza salvata e rigenerare il mese dalle registrazioni correnti. Le righe festive marcate automaticamente restano evidenziate ma sono modificabili; le righe del weekend sono evidenziate per riconoscerle rapidamente.

Al ricaricamento vengono ripristinati solo i salvataggi confermati. Se il salvataggio o il ripristino fallisce, lascia aperto il foglio e scegli **Riprova**. Se il mese è cambiato in un’altra sessione, copia le modifiche locali prima di scartarle e ricaricare. Controlla il foglio aggiornato prima di riapplicarle.

Per ogni giorno feriale valido, Praetor prepara la bozza con gli orari di entrata e uscita configurati, di default **09:00** e **18:00**, anche quando non ci sono registrazioni tracciate. **Ore** e **PICAP** vengono ricalcolati dai valori modificabili di entrata e uscita, sottraendo la parte dell'intervallo che si sovrappone alla pausa pranzo configurata, a partire dalle **13:00**. Le festività italiane che cadono tra lunedì e venerdì vengono marcate con il codice nota festivo configurato, di default `F`; le festività nel weekend non vengono marcate. Se i timesheet contengono ore straordinarie generate dal tracker, la riga RIL usa il totale tracciato solo per quel giorno straordinario. Per la colonna **Trasferta**, un valore predefinito per giorno della settimana, impostato nelle tue impostazioni utente, ha la precedenza quando configurato per quel giorno; altrimenti, se almeno una registrazione del giorno non è `remote`, la riga usa la prima opzione Trasferta configurata nelle impostazioni RIL, e se tutte le registrazioni sono remote usa la seconda.

Nel riepilogo RIL e nel file Excel, la voce **Ore Extra** include tutte le ore lavorate il sabato, la domenica e nei festivi italiani. Negli altri giorni conta solo il tempo oltre le **8 ore** giornaliere. Le giornate più brevi e le assenze non riducono gli straordinari degli altri giorni.

Quando modifichi manualmente una riga RIL e il risultato supera **8 ore** o contiene ore in un weekend o in una festività italiana, Praetor crea una notifica di straordinario con origine RIL manuale. Questa notifica è distinta da quella del tracker, ma viene comunque deduplicata per utente, data e origine.

Puoi impostare questi valori predefiniti per giorno in **Impostazioni → RIL**: scegli una Trasferta predefinita per ciascun giorno feriale (dal lunedì al venerdì) e Praetor precompila le righe corrispondenti quando genera il tuo prospetto RIL. L'elenco dei valori selezionabili proviene dalle opzioni Trasferta configurate dagli amministratori nelle impostazioni globali RIL.

Al primo accesso, gli utenti che possono consultare il RIL ricevono una notifica **Suggerimento** che ricorda di configurare queste preferenze. Il pulsante **Configura preferenze** nella notifica apre direttamente la scheda **Impostazioni → RIL**; il suggerimento viene creato una sola volta per account.

Nel prospetto, **Note** e **Trasferta** usano le opzioni configurate dagli amministratori nelle impostazioni globali RIL. **Cod** è selezionabile tra `TR` trasferta e `SD` sede disagiata.

Per un permesso parziale, seleziona `P2` in **Note** e indica gli orari effettivi e la **Trasferta**. Ad esempio, dalle **09:00** alle **13:00** il riepilogo e il file Excel contano un giorno lavorato e quattro ore. La bozza conserva questi dati anche quando riapri il mese.

Prima di esportare, compila **Entrata**, **Uscita** e **Trasferta** per ogni feriale lavorativo, inclusi i giorni con `P2`, e per le ore lavorate nel weekend o nei festivi. Su un feriale, le note di assenza per l'intera giornata, come `P` (ferie) o `M` (malattia), svuotano e disabilitano questi campi finché non cambi la nota. L’uscita deve seguire l’entrata nello stesso giorno e deve restare tempo lavorato dopo la pausa. Se gli orari sono incoerenti, correggi i giorni indicati per abilitare l’esportazione.

Il pulsante **Esporta Excel** crea un file `.xlsx` con un solo foglio, **Prospetto Presenze**, e colonne compatibili con il modello RIL: Giorno, Entrata, Uscita, Ore, PICAP, Reperib. Telef., Note, Trasferta, Cod e Commessa. Il foglio riporta in alto **Dipendente**, **Società** e **MESE**, seguiti dalla griglia dei giorni e, in fondo, dalla legenda dei codici (P, P2, M, F, TR, SD) e dai totali del mese: **Giorni Lavorati**, **Ore Extra**, **Totale Ore**, **Totale PICAP** e **Pausa Pranzo**.

## Attività ricorrenti

Nel tracker giornaliero, seleziona l’icona **Ripeti attività** in alto a destra nel modulo. Scegli la frequenza e, se vuoi, una data di fine. **Applica** conserva la scelta nel modulo e mette in evidenza l’icona. Per mantenere la scelta precedente, premi **Annulla**, usa **Esc** o fai clic fuori dal popup. Per togliere la ripetizione dalla bozza, riapri la finestra e scegli **Non ripetere**. La pianificazione viene salvata quando premi **Registra Tempo**.

**Ripeti attività** richiede il permesso di modificare l'attività. Se la configurazione fallisce dopo il salvataggio delle ore, il tracker ti avvisa. Verifica la pianificazione senza registrare di nuovo le ore. Una modifica negata lascia intatti i segnaposto.

Nell’archivio delle ricorrenze, il filtro Cliente restringe le commesse disponibili. Cliente e Commessa restringono le attività.

Le attività ricorrenti permettono di generare registrazioni ripetitive, per esempio riunioni settimanali o attività amministrative periodiche.

Quando configuri una ricorrenza, controlla frequenza, data di inizio, eventuale data di fine e descrizione. Se una ricorrenza non serve più, disattivala invece di creare registrazioni manuali duplicate. Per rimuovere la scadenza, apri **Modifica**, cancella la **Data Fine** e premi **Aggiorna**. Se elimini solo la scadenza, i segnaposto esistenti restano invariati.

### Modello del template

Ogni template ricorrente è definito sull'attività di progetto e include:

- `recurrencePattern`: `daily`, `weekly`, `monthly`, oppure i pattern personalizzati `monthly:first:<dow>`, `monthly:second:<dow>`, `monthly:third:<dow>`, `monthly:fourth:<dow>`, `monthly:last:<dow>` (con `<dow>` = 0 domenica … 6 sabato).
- `recurrenceStart`: data da cui partono le occorrenze.
- `recurrenceEnd` (opzionale): se valorizzata, blocca la generazione oltre tale data. Può coincidere con la data di inizio o seguirla. Se modifichi una sola data, il sistema la confronta con quella già salvata.
- `recurrenceDuration`: ore di default per ciascuna registrazione generata. Inserisci da 0 a 24 ore. Praetor arrotonda al centesimo di ora (ad esempio, 1,125 diventa 1,13).

Per le ricorrenze `monthly`, se il giorno della data di inizio non esiste in un mese più corto, l'occorrenza viene generata nell'ultimo giorno di quel mese.

I giorni che cadono di domenica, di sabato (se l'impostazione _Tratta il sabato come festivo_ è attiva) e quelli che coincidono con festività italiane vengono sempre saltati.

Per le attività ricorrenti, Praetor genera le date comprese entro la data fine della commessa anche quando la generazione riguarda uno storico. Le date successive vengono saltate salvo che il ruolo abbia `timesheets.expired_projects.create`. Le ricorrenze collegate a commesse **In pausa** o **Terminato** vengono sempre saltate.

### Generazione lato server

La materializzazione delle registrazioni ricorrenti avviene sul server tramite l'endpoint `POST /api/entries/recurring/generate`. Il body richiede `fromDate` e `toDate` in formato `YYYY-MM-DD`; opzionalmente è possibile passare `userId` (richiede il permesso di gestione dell'utente o `timesheets.tracker_all.create`).

```json
{
  "fromDate": "2026-01-01",
  "toDate": "2026-01-14"
}
```

L'endpoint è idempotente e sicuro anche con richieste di generazione sovrapposte: rieseguirlo con la stessa finestra non crea duplicati, perché le coppie già presenti `(data, progetto, attività)` vengono saltate. La risposta include `generatedCount`, `skippedExistingCount` e l'elenco delle registrazioni create.

Per evitare generazioni accidentalmente troppo ampie, il server limita la finestra a 366 giorni per chiamata.

Il permesso richiesto è `timesheets.recurring.create`.

### Pulizia delle registrazioni generate

La pulizia massiva delle registrazioni ricorrenti usa `DELETE /api/entries` con `projectId`, `task` e, quando necessario, `futureOnly` o `placeholderOnly`. Un ruolo con solo `timesheets.recurring.delete` può eliminare esclusivamente registrazioni segnaposto generate da ricorrenze: il server applica sempre `placeholderOnly=true` per quel caso. Per eliminare registrazioni effettive non segnaposto serve `timesheets.tracker.delete` nell'ambito assegnato, oppure `timesheets.tracker_all.delete` per l'ambito completo.

Per limitare la pulizia a una singola attività omonima, aggiungi `taskId` alla richiesta.

Se rimuovi solo la data di fine, il tracker usa `POST /api/entries/recurring/generate` per aggiungere le date mancanti. Per le altre modifiche alla pianificazione usa `POST /api/entries/recurring/refresh` con `taskId`, `fromDate` e `toDate`. Pulizia e rigenerazione avvengono nella stessa transazione. Se l’aggiornamento dei segnaposto viene negato o fallisce, la pianificazione salvata resta valida e i segnaposto esistenti vengono conservati. Chi ha `projects.tasks_all.update` può aggiornare anche attività non assegnate entro il proprio ambito di cancellazione. Solo gli assegnatari ricevono segnaposto. Per le voci senza ID, pulizia e generazione usano l’ID più basso tra le attività con la stessa commessa e lo stesso nome, come nei report.

Salvare una pianificazione invariata conserva le correzioni. L’aggiornamento e la pulizia dei soli segnaposto conservano le voci revisionate, comprese quelle rimaste segnaposto dopo una modifica manuale. La cancellazione esplicita di tutte le voci o delle sole voci future include anche queste righe nell’ambito autorizzato. Per ripetere una generazione, un aggiornamento o una pulizia entro 24 ore, riusa lo stesso `Idempotency-Key`. La pulizia con chiave richiede il `taskId` esatto. Una generazione ripetuta conferma l’operazione originale con `replayed: true` e nessuna nuova voce. Ricarica per vedere le righe correnti.

Per interrompere una ricorrenza, riapri la conferma se nel frattempo cambia l'attività o una delle registrazioni. L'app legge la revisione con `GET /api/entries/recurring/stop/{id}` e la invia con una nuova `Idempotency-Key` a `POST /api/entries/recurring/stop`. In caso di retry riusa chiave e revisione. Interruzione e pulizia avvengono in un'unica transazione. L’app invia il fuso IANA del browser nel parametro `timeZone` della query e nel corpo della conferma. Usa lo stesso fuso per entrambe le richieste. Se cambia il giorno locale o il fuso, riapri la conferma. Anche la pulizia con `futureOnly=true` accetta `timeZone`. Se lo ometti, vale la data locale del server. **Solo Interrompi Ricorrenza** elimina solo i segnaposto non modificati da oggi in avanti. **Elimina Oggi e Futuro** include oggi e conserva tutte le voci precedenti. Le altre due opzioni eliminano anche le ore registrate nel proprio ambito e richiedono il permesso di cancellazione del tracker.
