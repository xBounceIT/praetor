---
title: Report ore
description: Come filtrare, raggruppare, salvare ed esportare le registrazioni ore.
sidebar:
  order: 6
---

L’esportazione CSV richiede un permesso dedicato. Per includere i costi servono sia il permesso sui costi dei report sia la lettura dei dati economici delle commesse.

La pagina **Reporting > Report** genera tabelle a partire dalle registrazioni del Time Tracker. Il periodo iniziale è il mese corrente.

## Filtri e campi

Puoi scegliere un periodo relativo (oggi, ieri, settimana, mese o anno corrente/precedente) oppure un intervallo personalizzato. Sono disponibili filtri per cliente, un progetto, attività e testo contenuto nelle note. Cliente, progetto e attività sono ricercabili e includono un'opzione per non applicare quel filtro. Le date iniziale e finale sono incluse.

I filtri cliente, progetto e attività includono sia gli elementi assegnati agli utenti visibili nel report sia i valori presenti nelle loro registrazioni storiche. Puoi quindi selezionare un elemento assegnato anche prima che sia stata registrata la prima ora, senza perdere la possibilità di consultare dati relativi a elementi non più assegnati. Se un progetto viene spostato a un altro cliente, la coppia storica cliente-progetto rimane disponibile sotto il cliente originario.

La data è sempre visibile. Puoi aggiungere o rimuovere utente, cliente, progetto, attività, durata, nota e costo. Il costo appare solo con il permesso `reports.cost.view` ed è calcolato usando il costo orario risolto dal calendario del dipendente per la data della registrazione. Il costo di ogni registrazione viene arrotondato al centesimo prima di calcolare subtotali e totale, anche nel CSV.

## Utenti e visibilità

Il permesso `reports.time_report.view` consente di creare report sulle proprie ore. Il selettore utenti compare con `reports.time_report_all.view`:

- manager e top manager possono selezionare se stessi e gli utenti gestiti;
- chi possiede anche `timesheets.tracker_all.view` può selezionare tutti gli utenti non amministratori;
- lo scope è sempre verificato dal server.

Il ruolo amministratore non può usare questa pagina. I ruoli personalizzati possono ricevere esplicitamente entrambi i permessi.

## Raggruppamenti e totali

Nei risultati senza raggruppamenti, il filtro Cliente della tabella restringe le opzioni del filtro Progetto. Cliente e Progetto restringono le Attività disponibili. Quando generi un report raggruppato, i filtri di colonna della tabella vengono sospesi. Tornano attivi quando generi di nuovo il report senza raggruppamenti. Il CSV usa la configurazione del report effettivamente generato.

Puoi impostare fino a tre raggruppamenti distinti e ordinati fra data, utente, cliente, progetto e attività. Il risultato mostra i dettagli, i subtotali gerarchici e il totale generale. **Solo totali** rimuove le righe di dettaglio ed è disponibile solo quando esiste almeno un raggruppamento.

La durata è mostrata in formato `H:MM`; il costo usa la valuta configurata. Se il risultato supera il limite della tabella, Praetor mostra un avviso: conteggio e totale generale continuano a includere tutte le registrazioni.

La matita sulle righe di dettaglio è disponibile solo con i permessi Timesheet effettivi di lettura e aggiornamento. Dopo il salvataggio, il report corrente viene rigenerato.

## Preferiti personali

Inserisci un nome e usa **Salva** per memorizzare la configurazione. Il nome deve essere univoco fra i tuoi preferiti del report. Selezionare un preferito compila il modulo senza eseguirlo automaticamente.

Se la connessione si interrompe durante il salvataggio di una nuova vista o di un preferito, riprova senza modificare i dati nello stesso modulo aperto. Praetor può recuperare il salvataggio per 24 ore. Dopo aver ricaricato la pagina, controlla la lista prima di salvare di nuovo. Un salvataggio confermato conclude il tentativo.

I periodi relativi vengono ricalcolati quando applichi il preferito; un intervallo personalizzato conserva invece le date assolute. Se un utente o un'entità non è più visibile, Praetor rimuove il filtro e mostra un avviso. Anche il campo costo viene rimosso se il permesso non è più disponibile. I preferiti del report sono personali e non condivisibili.

## Esportazione CSV

**Esporta** usa l'ultima configurazione effettivamente generata, non le modifiche ancora presenti nel modulo. Il CSV include dettagli, subtotali e totale generale, ma non le azioni dell'interfaccia. È codificato UTF-8 con BOM e protegge le celle dall'esecuzione come formule.

L'esportazione completa è limitata a 50.000 registrazioni. Oltre tale limite il server restituisce un errore esplicito: restringi periodo o filtri e riprova.

Nella colonna Data ogni subtotale riporta il livello di raggruppamento, ad esempio **Subtotale 1**. Per evitare doppi conteggi, somma solo le righe con una data oppure, in modalità **Solo totali**, solo i subtotali di primo livello.
