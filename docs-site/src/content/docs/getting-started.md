---
title: Primi passi
description: Accesso, navigazione e impostazioni iniziali per iniziare a lavorare in Praetor.
sidebar:
  order: 1
---

## Accesso

Accedi con l'email e la password fornite dall'amministratore oppure scegli il provider di identità aziendale indicato nella pagina di accesso. Se il provider richiede una verifica aggiuntiva, completala nella sua pagina di accesso.

Per il primo avvio su un database vuoto, l'operatore imposta `BOOTSTRAP_ADMIN_EMAIL` e `BOOTSTRAP_ADMIN_PASSWORD`. Dopo la creazione dell'amministratore può rimuoverli entrambi. Consulta **Amministrazione → Autenticazione** per i provider configurati e il timeout di inattività.

In sviluppo locale (`NODE_ENV=development`), Praetor può generare e conservare il segreto di firma e la chiave di cifratura dell'applicazione. Conserva i segreti generati insieme al database di sviluppo per mantenere sessioni, token API e impostazioni cifrate tra i riavvii.

Il modello Compose per l'avvio dai sorgenti include un amministratore di esempio per lo sviluppo locale su un database vuoto. Usa l'indirizzo email e la password di `.env.example` per accedere tramite loopback. Per gli altri ambienti, imposta credenziali di avvio dedicate.

## Navigazione

Se la sessione è attiva, aprendo la radice di Praetor (`/`) arrivi alla prima pagina disponibile per il tuo ruolo.

La barra superiore mostra il percorso della pagina corrente, per esempio **Presenze › Time Tracker**. Nelle pagine con più schede, l’ultima voce indica la scheda attiva. In **Progetti › Commesse**, per esempio, il percorso passa da **Progetti › Commesse › Commesse** a **Progetti › Commesse › Attività** quando selezioni **Attività**. Qui trovi anche la data locale, che si aggiorna a mezzanotte, e le notifiche. L'azione principale, quando disponibile, si trova a destra nella prima riga dell'area dei contenuti, accanto alle tab nelle pagine che le prevedono.

Dopo aver aperto una commessa e selezionato **Torna alle commesse**, usa **Indietro** nel browser per riaprire quella commessa e **Avanti** per tornare alla lista. Se passi direttamente da una commessa a un’altra nella cronologia, si riapre la commessa selezionata.

Apri le notifiche dalla campanella. Premi **Tab** per raggiungere le azioni, inclusa **Elimina**, oppure **Esc** per chiudere il pannello e tornare alla campanella.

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

La maggior parte degli elenchi in Praetor (progetti, attività, clienti, fornitori, documenti contabili, utenti) usa una tabella comune con cui puoi mostrare o nascondere colonne, ordinare e applicare filtri. Puoi salvare una combinazione come **vista con nome** per richiamarla in seguito. Il nome può contenere fino a 255 caratteri.

Quando apri una tabella, **Adatta colonne al contenuto** (↔) è già attivo accanto a **Riduci dimensione testo**. La tabella adatta le colonne visibili alle intestazioni e ai valori più larghi. La tabella scorre in orizzontale se lo spazio non basta. Puoi cambiare la dimensione del testo anche mentre il pulsante è attivo.

Il calcolo include tutte le righe disponibili nella tabella, anche quelle nelle altre pagine locali o escluse dai filtri della tabella. Se il server invia solo una parte dei risultati, Praetor usa le righe ricevute e aggiorna le larghezze quando cambiano i dati. Per tornare alle larghezze manuali e riprendere a trascinare i bordi, premi il pulsante. Anche **Ripristina colonne** disattiva l’adattamento. La scelta è temporanea e non modifica le viste salvate.

In modalità manuale puoi restringere una colonna fino a lasciare spazio al titolo e ai comandi dell’intestazione. Alcuni campi di modifica richiedono più spazio. Se un valore appare abbreviato, riattiva **Adatta colonne al contenuto** per leggerlo per intero.

Nelle righe della tabella, un bordo indica i campi in cui puoi inserire testo o numeri. Premi **Tab** per passare al controllo successivo.

Le tendine modificabili nelle righe hanno il bordo e la freccia dei campi dei moduli. Premi **Tab** per raggiungerle e vedere il contorno del focus. Premi **Invio** per aprire il menu, usa le frecce per spostarti tra le opzioni e premi **Invio** per confermare.

I filtri attivi restano associati alla singola tabella nel browser: se passi a un'altra sezione e poi torni, Praetor ripristina automaticamente la selezione. Nell'apertura normale, il pulsante **Rimuovi filtri** cancella sia i filtri visibili sia quelli memorizzati per quella tabella. I filtri ricevuti da un collegamento diretto hanno sempre la precedenza ma restano temporanei: rimuoverli dalla vista non sostituisce la selezione memorizzata nel browser.

Nel menu **Colonne**, trascina la maniglia accanto al nome di una colonna per spostarla. Con la tastiera, porta il focus sulla maniglia e usa le frecce sinistra e destra oppure **Alt + ↑** e **Alt + ↓**. Seleziona il nome per mostrare o nascondere la colonna dove consentito. Dopo una modifica manuale dell'ordine o della visibilità, il suggerimento **Salvare la vista personalizzata?** alla sinistra di **Esporta** apre il modale per creare una nuova vista personalizzata già impostata con la configurazione corrente. Puoi modificare l'ordine anche nell'elenco delle colonne quando aggiungi o modifichi una vista, trascinando la maniglia oppure usando le frecce su e giù. **Ripristina colonne** ripristina sia la visibilità sia l'ordine predefinito. Le modifiche manuali non salvate sono temporanee, mentre una vista con nome conserva e condivide visibilità e ordine delle colonne insieme a ordinamento dei dati e filtri.

I campi aggiuntivi dei moduli, come le note dei documenti, partono nascosti. Le colonne disponibili dipendono dai permessi del tuo ruolo.

In **Colonne → Viste personalizzate**, seleziona la stella **Imposta come predefinita** accanto a una vista, anche condivisa in sola lettura. La stella piena indica la tua scelta per quella tabella. Se cambi vista, filtri, ordinamento o colonne, al rientro o alla ricarica ritrovi la predefinita. I filtri di un link diretto hanno priorità. Seleziona un’altra stella per cambiare preferenza o quella piena per rimuoverla. La preferenza segue il tuo account sui dispositivi per le viste sul server. Per le viste locali resta in questo browser.

Le viste con nome sono memorizzate sul server e appartengono a chi le crea, quindi restano disponibili da qualsiasi dispositivo e possono essere condivise. Il proprietario può **condividere** una vista con utenti specifici assegnando a ciascuno il permesso **lettura** (può solo applicarla) o **scrittura** (può modificarla, rinominarla e risalvarla, e la modifica diventa effettiva per tutti coloro con cui è condivisa). Solo il proprietario può **eliminare** una vista o gestirne la condivisione; chi ha accesso in sola lettura può comunque **duplicarla** in una copia propria e modificabile. Le viste condivise con te mostrano un'etichetta con l'autore e il livello di accesso, e le modifiche di chi ha accesso in scrittura si propagano al successivo caricamento o applicazione della vista, non in tempo reale. Se cambi solo il nome, Praetor conserva le modifiche alle colonne salvate da un altro utente mentre avevi la finestra aperta.

Il browser salva filtri, larghezze delle colonne, viste locali, ordine delle viste e vista attiva separatamente per account e ruolo. La dimensione del testo si applica a tutte le tabelle comuni e ai badge di stato nello stesso account e ruolo. Tornando al ruolo precedente ritrovi le tue preferenze. Il numero di righe per pagina resta associato all'account anche quando cambi ruolo.

Dopo un aggiornamento, Praetor rimuove i vecchi filtri senza proprietario quando apri la tabella. Le viste locali senza proprietario restano sul dispositivo senza essere applicate o caricate sul server. Se ti servono, ricreale con il tuo account. Le viste già salvate sul server mantengono i permessi esistenti.

Le viste condivise sono gestite dagli endpoint `GET/POST/PUT/DELETE /api/views/*` documentati nella sezione **API**. Lato sviluppo, una tabella abilita la modalità con server e condivisione solo quando riceve una `viewKey` stabile (per esempio `projects.directory`): la chiave definisce lo spazio dei nomi della vista ed evita collisioni tra tabelle diverse; le tabelle senza `viewKey` continuano a salvare le viste solo nel browser.

Se la connessione si interrompe durante il salvataggio di una nuova vista o di un preferito, riprova senza modificare i dati nello stesso modulo aperto. Praetor può recuperare il salvataggio per 24 ore. Dopo aver ricaricato la pagina, controlla la lista prima di salvare di nuovo. Un salvataggio confermato conclude il tentativo.

## Impostazioni personali

Quando salvi il profilo, Praetor aggiorna solo i campi modificati e rimuove gli spazi iniziali e finali dal nome. Se un’altra scheda ha modificato lo stesso campo, copia le modifiche e ricarica la pagina per controllare il valore aggiornato.

In **Impostazioni → Preferenze → Densità interfaccia**, **Auto** è la scelta predefinita. Usa **Standard** se la finestra del browser è larga almeno 1600 px e alta almeno 1000 px. Se una delle due dimensioni è inferiore, usa **Compatta**, con testo e spazi più piccoli.

Auto considera le dimensioni logiche della finestra, comprese le barre del browser. Se ridimensioni la finestra o la sposti su un altro schermo, Praetor ricalcola la densità in base alle dimensioni che il browser comunica. Se le dimensioni non sono disponibili, usa **Standard**. Il tuo account conserva **Auto**, così ogni finestra si adatta in modo indipendente.

Per mantenere sempre la stessa densità, scegli **Standard** o **Compatta**. Praetor rispetta lo zoom del browser. Alcuni browser possono comunicare dimensioni diverse anche quando cambi zoom.

In **Impostazioni → Preferenze**, scegli **Righe per pagina predefinite** per applicare 5, 10, 20 o 50 righe alle tabelle in cui non hai scelto il numero di righe per pagina. La scelta viene salvata nel tuo account. Il numero che scegli nel piè di pagina di una tabella ha la precedenza per quella tabella nel browser in uso. Seleziona **Usa il valore predefinito di ogni tabella** per ripristinare i valori originali delle tabelle senza una scelta individuale.

All’aggiornamento, Praetor ripristina la paginazione delle tabelle per cui il browser aveva salvato una scelta senza associarla a un account. Le scelte già associate al tuo account vengono conservate.

Apri il menu con il tuo nome e ruolo in fondo alla barra laterale per accedere alle impostazioni, consultare la documentazione, cambiare ruolo se hai più profili o uscire. Su uno schermo piccolo, apri la barra laterale dal pulsante in alto a sinistra.

Su desktop, usa il pulsante accanto al percorso, il bordo destro della barra o la scorciatoia **Ctrl+B** (**⌘+B** su Mac) per comprimerla o espanderla. Il browser ricorda la scelta per sette giorni. Quando la barra è compressa, le icone indicano le sezioni. Espandila per accedere alle singole voci. Il menu personale resta disponibile dall’avatar.

Scegli **Impostazioni** per aprire la finestra sopra la pagina corrente. Usa **Cerca nelle impostazioni**, sopra l’elenco delle sezioni, per trovare una sezione o una preferenza come tema, lingua o righe per pagina. Seleziona un risultato per aprire la sezione. Premi **Chiudi impostazioni** o **Esc** per tornare alla pagina.

Se chiudi e riapri le impostazioni durante il salvataggio, ritrovi le ultime scelte per lingua, densità, righe per pagina e preferenze RIL. Puoi modificarle di nuovo. Praetor salva le modifiche a ciascuna preferenza in ordine di selezione.

Le modifiche da altre schede a giorni RIL diversi vengono conservate. Se è cambiato lo stesso giorno, ricarica la pagina prima di riprovare.

Se ricevi un avviso di inattività, scegli **Rimani connesso** per riprendere il lavoro. Quando la sessione si avvicina alla durata massima, non puoi prolungarla. Scegli **Continua** per lavorare fino alla scadenza oppure esci e accedi di nuovo.

Se il logout dal server non può essere confermato, Praetor cancella comunque la sessione locale e mostra un avviso perché le altre sessioni Praetor e quella presso il provider di identità, se usato, potrebbero essere ancora attive. Prima di accedere di nuovo, chiudi il browser o esci direttamente dal provider, soprattutto su un dispositivo condiviso.

La scheda **Sicurezza** contiene il cambio password e il token di accesso personale per utilizzare le API. Quando cambi la password, mantieni il ruolo selezionato nella sessione corrente. Praetor revoca tutte le altre sessioni e invalida i token di accesso personale e i token MCP già emessi. Le altre sessioni aperte tornano alla schermata di accesso alla richiesta autenticata successiva. Configura di nuovo ogni integrazione API con un nuovo token. Praetor registra il cambio password nei log di audit. Il token di accesso personale eredita i tuoi permessi e viene mostrato in forma mascherata dopo la creazione o il rinnovo. Praetor lo rifiuta dopo 30 giorni di inattività, salvo diversa configurazione di `PAT_IDLE_TIMEOUT_MS` sul server da parte di un amministratore.

Controlla sempre di lavorare con il ruolo corretto prima di modificare dati amministrativi o contabili.
