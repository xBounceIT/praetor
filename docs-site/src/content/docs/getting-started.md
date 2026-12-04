---
title: Primi passi
description: Accesso, navigazione e impostazioni iniziali per iniziare a lavorare in Praetor.
sidebar:
  order: 1
---

## Accesso

Accedi con le credenziali fornite dall'amministratore. Se l'azienda usa LDAP o single sign-on, potresti essere reindirizzato al provider aziendale prima di entrare nella piattaforma.

Prima di avviare un'installazione, l'operatore deve generare una password database univoca e impostarla in `POSTGRES_PASSWORD` (oppure `DB_PASSWORD` per un avvio diretto del backend). Praetor richiede sempre una password database esplicita; fuori dagli ambienti locali configurati come sviluppo o test, rifiuta anche valori predefiniti o segnaposto pubblicati.

In una nuova installazione, l'operatore deve generare una password univoca e impostarla in `ADMIN_DEFAULT_PASSWORD` prima del primo avvio. Praetor non crea l'account `admin` se il valore è vuoto o corrisponde a una credenziale predefinita pubblicata in precedenza. Negli aggiornamenti, la variabile non è necessaria quando l'account `admin` esiste già.

Se abiliti il dataset dimostrativo con `DEMO_SEEDING=true`, imposta anche una password univoca in `DEMO_USER_PASSWORD`. Negli stack Docker il backend rifiuta il seed demo quando `NODE_ENV=production` (il default dell'immagine): imposta un valore diverso da `production` (ad esempio `development`) insieme alle altre variabili. Il refresh si interrompe prima di pulire o riseminare i dati demo se il valore è vuoto o corrisponde alla vecchia password pubblica. Ogni refresh reimposta gli account demo a questa password senza cambiare le identità e le relazioni deterministiche del dataset.

Se la sessione resta inattiva troppo a lungo, Praetor richiede un nuovo accesso. Questa protezione evita che una sessione lasciata aperta venga usata da altri.

## Navigazione

Il titolo della pagina si trova sopra l'area dei contenuti scorrevole. La data e le notifiche sono in alto a destra. L'azione principale, quando disponibile, si trova a destra nella prima riga dell'area dei contenuti, accanto alle tab nelle pagine che le prevedono.

La barra laterale raggruppa i moduli principali. Le voci disponibili dipendono dal ruolo assegnato:

- **Presenze** per registrare ore e attività ricorrenti.
- **CRM** per clienti e fornitori.
- **Catalogo** per il listino interno.
- **Vendite** per preventivi e offerte.
- **Contabilità** per ordini e fatture.
- **Progetti** per attività, clienti e avanzamento.
- **HR** per profili dipendente, dati operativi e Competence Center.
- **Report** per analisi e AI reporting.
- **Amministrazione** per configurazioni e audit.

## Viste tabella e condivisione

La maggior parte degli elenchi in Praetor (progetti, attività, clienti, fornitori, documenti contabili, utenti) usa una tabella comune con cui puoi mostrare o nascondere colonne, ordinare e applicare filtri. Puoi salvare una combinazione come **vista con nome** per richiamarla in seguito.

I filtri attivi restano associati alla singola tabella nel browser: se passi a un'altra sezione e poi torni, Praetor ripristina automaticamente la selezione. Nell'apertura normale, il pulsante **Rimuovi filtri** cancella sia i filtri visibili sia quelli memorizzati per quella tabella. I filtri ricevuti da un collegamento diretto hanno sempre la precedenza ma restano temporanei: rimuoverli dalla vista non sostituisce la selezione memorizzata nel browser.

La maniglia nell'intestazione permette di trascinare le colonne nella posizione desiderata; con la tastiera puoi usare le frecce sinistra e destra sulla stessa maniglia. Dal menu **Colonne** puoi anche mostrare o nascondere le colonne disponibili. Dopo una modifica manuale dell'ordine o della visibilità, il suggerimento **Salvare la vista personalizzata?** alla sinistra di **Esporta** apre il modale per creare una nuova vista personalizzata già impostata con la configurazione corrente. Puoi modificare l'ordine anche nell'elenco delle colonne quando aggiungi o modifichi una vista, trascinando la maniglia oppure usando le frecce su e giù. **Ripristina colonne** ripristina sia la visibilità sia l'ordine predefinito. Le modifiche manuali non salvate sono temporanee, mentre una vista con nome conserva e condivide visibilità e ordine delle colonne insieme a ordinamento dei dati e filtri.

Le viste con nome sono memorizzate sul server e appartengono a chi le crea, quindi restano disponibili da qualsiasi dispositivo e possono essere condivise. Il proprietario può **condividere** una vista con utenti specifici assegnando a ciascuno il permesso **lettura** (può solo applicarla) o **scrittura** (può modificarla, rinominarla e risalvarla, e la modifica diventa effettiva per tutti coloro con cui è condivisa). Solo il proprietario può **eliminare** una vista o gestirne la condivisione; chi ha accesso in sola lettura può comunque **duplicarla** in una copia propria e modificabile. Le viste condivise con te mostrano un'etichetta con l'autore e il livello di accesso, e le modifiche di chi ha accesso in scrittura si propagano al successivo caricamento o applicazione della vista, non in tempo reale.

Restano invece locali al browser, e quindi privati per ciascun dispositivo, le preferenze di sola visualizzazione come densità delle righe, dimensione del testo, larghezza delle colonne e quale vista è attiva. La dimensione del testo è una preferenza unica condivisa da tutte le tabelle comuni: modificarla in una vista la applica anche alle altre e ridimensiona in modo coerente anche i badge di stato.

Le viste condivise sono gestite dagli endpoint `GET/POST/PUT/DELETE /api/views/*` documentati nella sezione **API**. Lato sviluppo, una tabella abilita la modalità con server e condivisione solo quando riceve una `viewKey` stabile (per esempio `projects.directory`): la chiave definisce lo spazio dei nomi della vista ed evita collisioni tra tabelle diverse; le tabelle senza `viewKey` continuano a salvare le viste solo nel browser.

## Impostazioni personali

Apri il menu in fondo alla barra laterale, dove compaiono il tuo nome e il tuo ruolo, per accedere alle impostazioni, consultare la documentazione, cambiare ruolo se hai più profili o uscire. Quando la barra laterale è compressa, apri lo stesso menu dall’avatar. Il pulsante nella parte superiore della barra laterale la comprime o la espande. Su uno schermo piccolo, aprila dal pulsante in alto a sinistra. Puoi cambiare lingua e tema dalle impostazioni.

Se il logout dal server non può essere confermato, Praetor cancella comunque la sessione locale e mostra un avviso perché le altre sessioni Praetor e quella presso il provider di identità, se usato, potrebbero essere ancora attive. Prima di accedere di nuovo, chiudi il browser o esci direttamente dal provider, soprattutto su un dispositivo condiviso.

La scheda **Sicurezza** contiene il cambio password e il token di accesso personale per usare le API. Quando cambi la password, tutte le altre sessioni attive del tuo utente vengono revocate immediatamente *e* anche tutti i token di accesso personale e i token MCP precedentemente emessi vengono invalidati: solo il dispositivo da cui hai effettuato il cambio resta connesso, ogni integrazione API deve essere reimpostata con un nuovo token, e l'operazione viene registrata nei log di audit. Il token eredita i permessi del tuo utente; copialo quando viene creato o rinnovato, perché in seguito verrà mostrato solo in forma mascherata. Il token viene inoltre rifiutato dopo 30 giorni di inattività — rinnovalo prima che scada o chiedi a un amministratore di regolare la finestra di inattività tramite la variabile d'ambiente `PAT_IDLE_TIMEOUT_MS` lato server.

Controlla sempre di lavorare con il ruolo corretto prima di modificare dati amministrativi o contabili.
