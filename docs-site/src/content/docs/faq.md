---
title: FAQ e risoluzione problemi
description: Risposte rapide ai problemi piu comuni durante l'uso di Praetor.
sidebar:
  order: 8
---

## Non vedo un modulo

La visibilità dei moduli dipende dai permessi del ruolo e da alcune impostazioni globali. Chiedi a un amministratore di verificare il ruolo assegnato e l'abilitazione del modulo.

## Non riesco a salvare un documento

Controlla i campi obbligatori, i valori numerici e le date. Nei moduli, i campi obbligatori sono contrassegnati da un asterisco rosso (*) accanto all'etichetta. Nei documenti commerciali verifica anche che righe, quantità, prezzi e anagrafica siano completi.

## I totali non sono quelli attesi

Rivedi sconti, tipo di sconto, unità di misura, quantità e prezzo unitario. Se il documento è stato generato da un altro documento, controlla anche il collegamento di origine.

## La sessione è scaduta

Effettua di nuovo l'accesso. Le sessioni scadono per proteggere i dati quando l'applicazione resta inattiva.

## L'inizializzazione del database si interrompe

Per aggiornare dalla v0.14.0 alla v0.14.1, mantieni il database, i volumi e i segreti esistenti. Dopo aver fermato le scritture e verificato il backup, avvia la nuova versione. Praetor applica automaticamente le migrazioni prima di accettare richieste. Se l’avvio si interrompe, controlla i log, correggi la causa e riavvia la stessa versione. Non cancellare il registro delle migrazioni. Solo una nuova installazione richiede un database vuoto e crea il primo amministratore.

## La documentazione tecnica è ancora disponibile?

Sì. La documentazione API Swagger è disponibile su `/docs/api`.
