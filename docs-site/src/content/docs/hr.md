---
title: HR e dipendenti
description: Gestione dei profili HR di dipendenti interni, esterni e utenti applicativi.
sidebar:
  order: 4
---

## Anagrafica dipendenti

Il modulo **HR** gestisce i dati operativi dei dipendenti separandoli dai controlli di accesso. Le schermate **Dipendenti Interni** e **Dipendenti Esterni** mostrano i dettagli utili alla gestione quotidiana: codice dipendente, telefono aziendale, email, ruolo, dipartimento derivato dai Competence Center, responsabile, tipo di contratto, stato HR, sede di lavoro, date di assunzione o cessazione, anagrafica personale con nome completo, telefono personale, indirizzo completo e note.

Gli utenti applicativi con accesso a Praetor compaiono tra i dipendenti interni quando hai i permessi HR necessari. In questo modo HR può mantenere il profilo operativo anche per chi usa l'applicazione, mentre **Amministrazione > Utenti** resta dedicata a ruoli, permessi, metodo di autenticazione, stato account e altri controlli di sicurezza.

## Profili interni ed esterni

La scheda invia solo i campi modificati. Salvare le note lascia invariati telefono e tariffe. Se qualcuno ha già modificato un campo che hai cambiato o lo stesso calendario delle tariffe, la scheda mantiene la bozza. Copia le modifiche e riapri la scheda per confrontarle prima di salvare di nuovo.

Durante il salvataggio non puoi modificare o chiudere la scheda del dipendente. Se il salvataggio fallisce, la scheda resta aperta con la bozza.

Usa **Dipendenti Interni** per personale aziendale e utenti applicativi. Usa **Dipendenti Esterni** per collaboratori, consulenti, fornitori o altre risorse esterne che devono essere tracciate nei processi HR e di progetto ma non hanno un account applicativo.

Le tabelle HR espongono i dati principali per lavorare rapidamente: codice dipendente, email e telefono aziendale in colonne separate, ruolo, dipartimento, responsabile e stato HR. Apri una riga per aggiornare il profilo quando hai il permesso di modifica corrispondente.

In **HR → Dipendenti Esterni**, scegli **Gestisci Assegnazioni** nelle azioni della riga. Rimuovere un’attività mantiene i progetti e i clienti già assegnati. Se rimuovi l’ultimo progetto di un cliente, l’accesso al cliente resta solo se era stato assegnato direttamente. Per assegnarlo direttamente dopo la rimozione, salva e riapri la finestra. Se un’altra persona ha salvato modifiche nel frattempo, seleziona **Ricarica assegnazioni**. La ricarica scarta le modifiche locali. Verifica le assegnazioni aggiornate e riapplica le modifiche necessarie.

In **HR → Dipendenti Interni**, apri le azioni della riga dell’utente e scegli **Gestisci Assegnazioni**. La finestra **Attività assegnate** mostra un’attività per riga. Puoi usare i filtri nella tabella per cercare per attività, progetto o cliente. Se hai i permessi di modifica, seleziona **Associa attività**, cerca l’attività e conferma. Per rimuovere un’associazione consentita, apri il menu con i tre puntini nella colonna **Azioni** della riga e scegli **Rimuovi associazione**. L’accesso al progetto e al cliente resta disponibile. La colonna compare quando puoi rimuovere almeno un’associazione. Seleziona **Salva Assegnazioni** per applicare le modifiche oppure **Annulla** per scartarle. Chiudendo la finestra, torni alla riga dell’utente e le modifiche non salvate vengono scartate. Una nuova associazione include l’accesso al progetto e al cliente necessari per usare l’attività.

**Ore registrate** mostra le ore salvate dall’utente selezionato per ciascuna attività, su tutto lo storico disponibile. Il riepilogo usa le registrazioni effettive collegate all’attività tramite ID ed esclude i segnaposto. Da **Colonne** puoi aggiungere **Ultimo giorno lavorato** (data di lavoro della registrazione più recente), **Registrazioni** (numero di registrazioni incluse), **Origine assegnazione** (origine attuale dell’associazione) e **Stato attività** (abilitata o disabilitata per tutti). Per vedere i dati di registrazione serve l’accesso in lettura al Tracker per quell’utente. Il trattino indica un dato assente o non disponibile. Una registrazione effettiva di zero ore mostra **0**. Il CSV comprende le colonne visibili e le righe filtrate e ordinate. Sugli schermi stretti puoi scorrere la tabella in orizzontale.

Per modificare le assegnazioni servono `hr.employee_assignments.update` e `projects.assignments.tasks`. Per aggiungere un progetto mancante serve anche `projects.assignments.projects`. La sola gestione utenti non autorizza la gestione delle assegnazioni.

Il campo **Dipartimento** è in sola lettura nell'anagrafica HR: viene calcolato dai Competence Center attivi a cui la persona appartiene, ordinati alfabeticamente e separati da virgola. Le membership si modificano dalla gestione **Competence Center**, non dal form HR. Il campo **Responsabile** è opzionale e può essere impostato solo scegliendo un utente applicativo attivo diverso dalla persona stessa.

I valori di stato HR descrivono il ciclo di vita della risorsa (**Attivo**, **Onboarding**, **In permesso/assenza**, **Cessato**) e non disabilitano l'accesso all'applicazione. Per bloccare un account applicativo continua a usare lo stato account in **Amministrazione > Utenti**.

Negli ambienti demo, il seed dati include profili HR realistici per utenti applicativi, dipendenti interni senza account e collaboratori esterni, così le schermate HR mostrano subito esempi completi di contratto, sede, stato e contatti.

## Nome, email e provider aziendali

Per utenti locali, HR può aggiornare nome ed email direttamente dall'**Anagrafica Aziendale** del profilo dipendente. L'email viene salvata tramite lo stesso percorso usato dalle impostazioni personali, quindi resta coerente con le altre funzioni dell'applicazione.

## Costi orari per periodo

Con il permesso costi, l’anagrafica mostra una tabella con **Dal**, **Al** e **Costo orario**. Il primo periodo parte sempre **Dall’inizio**; l’ultimo termina **Ad oggi**. Quando aggiungi una decorrenza, Praetor chiude il periodo precedente al giorno prima. Puoi modificare data e importo oppure eliminare un periodo successivo al primo; in questo caso il periodo precedente si estende automaticamente.

Il salvataggio del profilo e del calendario è atomico. Se il calendario cambia, Praetor ricalcola le registrazioni timesheet della persona usando la tariffa valida alla data di ciascuna entry, comprese quelle storiche. Anche nuove entry, cambi di data e generazioni ricorrenti risolvono il costo dalla data.

Le tabelle HR continuano a mostrare come riepilogo il costo valido oggi. **Amministrazione > Utenti** non mostra né modifica i costi: la gestione avviene esclusivamente nell’anagrafica HR. I permessi `hr.costs.view` e `hr.costs_all.view` governano la lettura; i corrispondenti permessi `update` governano la modifica.

I profili SSO mostrano i dati di identità in sola lettura. L'accesso usa l'identificativo stabile del provider assegnato dall'amministratore quando crea l'account Praetor.

## Permessi

La visibilità dei dettagli HR dipende dal tipo di dipendente:

- **HR Interni - View/Update** consente di leggere o modificare i dettagli HR di dipendenti interni e utenti applicativi trattati come interni. La creazione e l'eliminazione dei profili interni passano invece dai permessi **Amministrazione Utenti - Create/Delete**, anche quando l'azione parte dalla schermata HR.
- **HR Esterni - View/Update** consente di leggere o modificare i dettagli HR dei dipendenti esterni.

Il ruolo **Admin** non include più accesso HR predefinito: la creazione, la modifica dello stato account e la gestione dei ruoli restano in **Amministrazione > Utenti**, mentre l'accesso alle anagrafiche HR va assegnato tramite i permessi HR necessari.

Senza i permessi HR corretti, i campi HR non vengono restituiti dalle API utenti e non sono disponibili nelle schermate. I controlli amministrativi dell'account restano governati dai permessi di amministrazione utenti.

## Competence Center

Se la risposta non arriva, riprova dalla stessa finestra senza modificare i dati. Praetor riconosce il tentativo per 24 ore. Se nel frattempo qualcuno ha modificato nome, descrizione o stato, il salvataggio si interrompe. Copia le modifiche che vuoi conservare, chiudi la finestra e riaprila sui dati aggiornati. Anche un cambio di responsabili o membri interrompe una cancellazione già aperta.

Se un altro operatore modifica le assegnazioni nel frattempo, il dialogo ricarica l’elenco e riapplica le tue aggiunte e rimozioni. Verifica la bozza e salva di nuovo per confermare.

I Competence Center collegano persone, costi e assegnazioni. Mantieni aggiornate le membership dei Competence Center perché alimentano il campo **Dipartimento** mostrato nelle anagrafiche HR, oltre alle analisi su costi, disponibilità e composizione dei team sui progetti.

I permessi Competence Center senza ambito **All** restano limitati ai centri gestiti dall'utente: modifica, eliminazione e gestione dei membri richiedono che l'utente sia responsabile del centro. Durante la creazione o la modifica dei responsabili, l'utente deve mantenere sé stesso tra i responsabili e può aggiungere come ulteriori responsabili solo persone già comprese nel proprio ambito HR gestito. Il permesso **All** della singola azione abilita invece l'operazione trasversale.

Seleziona un Competence Center dal menu in alto a sinistra. A destra trovi le azioni disponibili per il tuo ruolo. Con **Nuovo Competence Center** crei un centro e lo selezioni automaticamente. Il nome può contenere al massimo 255 caratteri e resta visibile nel menu. Se hai il permesso di modifica, apri **Modifica** per consultare o aggiornare il nome e la descrizione. Prima di confermare **Elimina**, verifica il nome del centro.

A sinistra trovi i **Manager**, a destra i **Membri**. Ogni colonna mostra una persona per riga e indica il totale accanto al titolo. Digita un nome per cercare in tutte le pagine della colonna. Il contatore mostra quanti nomi corrispondono sul totale. Se ci sono più di sette risultati, scorri le pagine con le frecce in basso. La ricerca e la pagina dell’altra colonna restano invariate. Cambiando centro, entrambe le colonne tornano alla prima pagina senza filtri.

In **Gestisci Manager**, cerca gli utenti e spostali tra le due colonne con un doppio clic o con i pulsanti di selezione. Conferma con **Salva Manager**. I responsabili compaiono nello stesso ordine nella pagina e nella finestra di gestione. Per aggiungere o rimuovere membri, usa **Gestisci Membri** e conferma con **Salva Assegnazioni**. Questa azione richiede anche il permesso di assegnare i membri. Se la directory utenti non si carica, puoi comunque vedere e rimuovere i membri già presenti nel centro.

Se **Salva Assegnazioni** fallisce, la finestra resta aperta. Se invece un avviso conferma il salvataggio ma segnala che i dati HR non sono stati aggiornati, la finestra si chiude e potresti vedere ancora i dati precedenti. Ricarica la pagina per verificare le modifiche senza inviarle di nuovo.

Quando nomini un nuovo manager, viene aggiunto anche ai membri. Se lo rimuovi dai membri, resta manager e i successivi salvataggi dei manager non lo reinseriscono. Rimuovere il ruolo di manager lascia invariata l’appartenenza al centro.
