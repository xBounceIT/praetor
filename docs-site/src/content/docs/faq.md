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

Per questa versione serve un database PostgreSQL vuoto. Il primo avvio crea lo schema e l'amministratore. Ai riavvii Praetor verifica il registro e salta le migrazioni già applicate. Se il database contiene dati di una versione precedente, conserva i dati e i volumi e configura un nuovo database. Non cancellare il registro. Se l'avvio è stato interrotto, controlla i log, correggi la causa e riavvia la stessa versione.

## La documentazione tecnica è ancora disponibile?

Sì. La documentazione API Swagger è disponibile su `/docs/api`.
