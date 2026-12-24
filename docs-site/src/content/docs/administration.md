---
title: Amministrazione
description: Gestione di utenti, ruoli, autenticazione, impostazioni, email, log e webhook.
sidebar:
  order: 7
---

## Utenti e ruoli

Gli amministratori gestiscono utenti, ruoli e permessi. Ogni ruolo dovrebbe concedere solo le funzioni necessarie al lavoro quotidiano.

La pagina **Utenti** resta focalizzata sull'accesso applicativo: username, ruolo, permessi, metodo di autenticazione e stato account. I dati HR come telefono aziendale, email operativa, ruolo, dipartimento derivato dai Competence Center, responsabile, contratto, sede, anagrafica personale e indirizzo completo si gestiscono dal modulo **HR**, non da Amministrazione.

In **Amministrazione → Gestione Utenti**, apri le azioni della riga dell’utente e scegli **Gestisci Assegnazioni**. La finestra **Attività assegnate** mostra un’attività per riga. Puoi usare i filtri nella tabella per cercare per attività, progetto o cliente. Se hai i permessi di modifica, seleziona **Associa attività**, cerca l’attività e conferma. Per rimuovere un’associazione consentita, apri il menu con i tre puntini nella colonna **Azioni** della riga e scegli **Rimuovi associazione**. L’accesso al progetto e al cliente resta disponibile. La colonna compare quando puoi rimuovere almeno un’associazione. Seleziona **Salva Assegnazioni** per applicare le modifiche oppure **Annulla** per scartarle. Chiudendo la finestra, torni alla riga dell’utente e le modifiche non salvate vengono scartate. Una nuova associazione include l’accesso al progetto e al cliente necessari per usare l’attività. Usa **Gestisci accesso a clienti e progetti** dalle azioni dell’utente per modificare o revocare quell’accesso.

**Ore registrate** mostra le ore salvate dall’utente selezionato per ciascuna attività, su tutto lo storico disponibile. Il riepilogo usa le registrazioni effettive collegate all’attività tramite ID ed esclude i segnaposto. Da **Colonne** puoi aggiungere **Ultimo giorno lavorato** (data di lavoro della registrazione più recente), **Registrazioni** (numero di registrazioni incluse), **Origine assegnazione** (origine attuale dell’associazione) e **Stato attività** (abilitata o disabilitata per tutti). Per vedere i dati di registrazione serve l’accesso in lettura al Tracker per quell’utente. Il trattino indica un dato assente o non disponibile. Una registrazione effettiva di zero ore mostra **0**. Il CSV comprende le colonne visibili e le righe filtrate e ordinate. Sugli schermi stretti puoi scorrere la tabella in orizzontale.

Quando salvi l’assegnazione di un progetto, l’utente ottiene anche l’accesso al relativo cliente. Rimuovere il progetto può revocare l’accesso derivato. Le assegnazioni dirette a clienti e attività si modificano separatamente. Se un altro operatore salva prima una modifica alle stesse assegnazioni, scegli **Ricarica assegnazioni** e applica di nuovo le modifiche.

In **Ruoli** scegli il ruolo in alto oppure premi **Crea**. Seleziona una sezione o cerca tra tutte le azioni. Le modifiche restano in sospeso anche quando cambi pagina o sezione. Ogni interruttore Sì/No controlla una sola azione. Salva o annulla prima di cambiare ruolo. Se manca un requisito, abilitalo separatamente. Le notifiche personali sono sempre disponibili. Il ruolo Admin è protetto.

Un'azione su tutti i record vale anche per quelli non assegnati della stessa area. L’azione con ambito più ristretto indica quando l’accesso deriva dall’ambito esteso. I costi orari propri e altrui sono separati. Per approvare un’offerta, registrare un pagamento, ripristinare una versione, modificare assegnazioni o importare in blocco servono autorizzazioni specifiche.

Nella sezione di accesso e condivisione puoi gestire viste salvate, esportazioni delle tabelle e token. Un token MCP completo richiede sia lettura sia scrittura. Ogni richiesta verifica il ruolo selezionato e l’ambito del token. Un token di sola lettura resta tale anche quando cambia il ruolo.

I fornitori non hanno un confine di assegnazione per utente. Per questo la directory completa richiede `crm.suppliers_all.view` e le modifiche o eliminazioni globali richiedono rispettivamente `crm.suppliers_all.update` o `crm.suppliers_all.delete`. I permessi base dei fornitori e i permessi di visualizzazione di preventivi, ordini o fatture fornitore consentono soltanto di caricare il selettore con identificativo, nome e stato; contatti, dati fiscali, indirizzo, termini di pagamento e note restano nascosti.

L'eliminazione di un utente richiede il permesso **Delete** adatto al tipo di dipendente. Senza `administration.user_management_all.view`, il chiamante può eliminare soltanto utenti che gestisce tramite un Competence Center condiviso; l'ambito **All** consente invece di eliminare qualsiasi utente idoneo, escluso il proprio account.

La consultazione e la modifica dei ruoli assegnati seguono lo stesso ambito: con **User Management - Update** ma senza `administration.user_management_all.view` puoi intervenire soltanto sugli utenti gestiti tramite un Competence Center condiviso. La modifica dei ruoli richiede inoltre una sessione interattiva del browser, non accetta token API personali e non consente mai di cambiare i propri ruoli.

Il permesso `timesheets.expired_projects.create` abilita registrazioni con data successiva alla data fine della commessa. Le presenze storiche comprese nel periodo della commessa non lo richiedono. I ruoli di sistema **Manager** e **Top Manager** lo ricevono per impostazione predefinita; per gli altri ruoli assegnalo solo quando è necessario consentire consuntivazioni tardive oltre il periodo previsto.

Il permesso di sola lettura `projects.details.view` separa l'archivio commesse dai dati avanzati della singola commessa. Per aprire il dettaglio servono anche `projects.manage.view` o `projects.manage_all.view`; Manager e Top Manager ricevono il nuovo permesso per impostazione predefinita, mentre User e Admin no. I ruoli personalizzati possono riceverlo manualmente.

Il ruolo di sistema **Top Manager** include tutti i permessi Competence Center, compreso l'ambito **All** per visualizzare, creare, aggiornare ed eliminare. Gli altri ruoli non possono ricevere permessi Competence Center.

Quando modifichi un ruolo, considera l'impatto su tutti gli utenti assegnati. Praetor impedisce l'eliminazione di un ruolo ancora assegnato a un utente, sia come ruolo principale sia come ruolo aggiuntivo. Dopo modifiche importanti, verifica l'accesso con un profilo di prova o con un utente rappresentativo.

## Autenticazione

Praetor esegue Better Auth sul proprio server. Gli account con password accedono con **email di accesso** e password. Crea ogni account in **Amministrazione → Gestione utenti**, seleziona il ruolo Praetor e comunica la password iniziale in modo sicuro. L'email di accesso è distinta dall'indirizzo di contatto in **Impostazioni → Profilo**. Lo username rimane visibile nell'elenco e nei log.

Per gli account locali usa una password univoca di massimo 128 caratteri. Praetor rifiuta i valori vuoti, quelli composti solo da spazi e le password predefinite pubblicate. Per cambiare la password, apri **Impostazioni → Sicurezza** e scegli un valore diverso da quello attuale.

In produzione, termina HTTPS sull’ingress esterno e imposta `BETTER_AUTH_URL` sull’origine HTTPS pubblica. Per usare l’indirizzo IP inoltrato del client, imposta `TRUST_PROXY` sugli indirizzi IP o sui CIDR dell’ingress così come li vede Praetor.

Su una rete di sviluppo isolata e fidata, con `NODE_ENV=development` puoi impostare `BETTER_AUTH_URL` sull’origine HTTP esatta di app e API, per esempio `http://praetor.example.test:3000`. HTTP trasmette password e cookie di sessione in chiaro. La password di esempio e l’uso di HTTP nei test restano limitati al loopback.

Se usi Compose con un database vuoto fuori dal loopback, esegui `openssl rand -base64 24` in un terminale privato e imposta `BOOTSTRAP_ADMIN_PASSWORD` in `.env` con il risultato prima dell’avvio. Se l’account esiste già con la password di esempio, cambiala prima in loopback. Dopo la configurazione svuota entrambe le variabili di bootstrap. Modificarle non reimposta la password di un account esistente.

### Provider di identità

Imposta `BETTER_AUTH_SSO_PROVIDERS` come array JSON nell'ambiente del container Praetor e riavvialo. Ogni provider richiede un `id` univoco, il nome visualizzato `name`, il dominio `domain` e `protocol` con valore `oidc` o `saml`. Gli endpoint dei provider richiedono HTTPS, salvo su loopback in sviluppo o nei test. Imposta `BETTER_AUTH_URL` sull'origine pubblica e inoltra app e API dall'ingress TLS allo stesso listener HTTP di Praetor.

- OIDC usa i campi `issuer`, `authorizationEndpoint`, `tokenEndpoint`, `jwksEndpoint`, `clientId` e `clientSecret`. Imposta `userInfoEndpoint` quando il profilo arriva da UserInfo e `tokenEndpointAuthentication` se il provider richiede un metodo specifico. Registra il callback `/api/auth/sso/callback/<id>` sull'origine Praetor. Better Auth usa PKCE e identifica l'utente con issuer e subject verificati. Per un IdP privato, imposta `trustPrivateEndpoints` a `true` per il provider e assicurati che il backend di Praetor possa raggiungere gli URL configurati per i token, JWKS e, se presente, UserInfo. L’opzione è disattivata per impostazione predefinita e si applica solo a questi URL esatti per quel provider.
- SAML usa l'entity ID dell'IdP in `issuer`, l'URL di accesso in `entryPoint`, il certificato PEM di firma in `certificate` e l'attributo email in `emailAttribute`. Registra i metadati SP in `/api/auth/sso/saml2/sp/metadata?providerId=<id>` e l'ACS in `/api/auth/sso/saml2/sp/acs/<id>`. Configura l'accesso avviato dal servizio e le asserzioni firmate con condizioni temporali.

L’accesso automatico è disattivato per impostazione predefinita. Per indirizzare chi apre Praetor senza una sessione a un provider specifico, imposta entrambe le variabili e ricrea il container dell’app. Per esempio, se hai configurato un provider con `id` uguale a `entra`, usa queste impostazioni.

```dotenv
BETTER_AUTH_SSO_AUTO_REDIRECT=true
BETTER_AUTH_SSO_AUTO_REDIRECT_PROVIDER_ID=entra
```

L’ID deve corrispondere esattamente. Se è vuoto, sconosciuto o contiene un URL, oppure se l’elenco dei provider è vuoto, Praetor mostra l’accesso manuale. Come prima, un provider non valido o duplicato in `BETTER_AUTH_SSO_PROVIDERS` impedisce l’avvio. Imposta l’interruttore su `false` per disattivare l’accesso automatico.

Apri `/#/login` per scegliere un provider o usare un account amministrativo locale esistente. Dopo la disconnessione, un annullamento o un errore, Praetor offre l’accesso manuale senza riprovare automaticamente. Le sessioni attive restano valide. Durante l’accesso Praetor conserva nella stessa scheda la vista richiesta e l’eventuale `filterId`. Se il browser blocca il salvataggio dei dati nella scheda, usa l’accesso manuale. Restano validi i vincoli sulle identità associate e i permessi delle singole viste.

L'eventuale autenticazione a più fattori per l'accesso SSO è gestita dal provider di identità.

#### Aggiungere un utente

In **Amministrazione → Gestione Utenti → Aggiungi Utente**, nel menu **Metodo di autenticazione** scegli **Locale** per impostare una password o **Single sign-on** per usare l’identità aziendale. Per SSO servono una sessione interattiva e i permessi `administration.user_management.sso`, `administration.user_management.create` e `administration.authentication.update`. Se sono configurati più provider, seleziona quello dell’utente.

Per entrambi i metodi spunta uno o più **Ruoli assegnati** e scegli il **Ruolo principale** tra quelli selezionati. Il principale è predefinito a ogni nuovo accesso. Per rimuoverlo scegli prima un altro ruolo principale. Utente e ruoli vengono salvati insieme.

Per assegnare più ruoli in creazione servono la sessione browser, la visibilità del catalogo ruoli e i permessi `administration.user_management.create`, `administration.user_management.assign`, `administration.user_management.update` e `administration.user_management_all.view`. Un nuovo utente non appartiene ancora a un Competence Center condiviso. Con il solo permesso di creazione o un token API personale puoi assegnare unicamente il ruolo base `user`. Gli altri ruoli richiedono gli stessi permessi anche se assegnati singolarmente.

Con un provider OIDC abilitato al collegamento al primo accesso, inserisci nome, cognome, email di accesso verificata, nome utente esatto del provider e ruoli. Seleziona **Aggiungi**. L’utente deve accedere tramite quel provider. Praetor non crea una password locale e conserva i ruoli scelti dall’amministratore.

**Configurazione per Keycloak.** Usa un realm gestito dall’organizzazione in cui gli utenti non possano scegliere, modificare o riutilizzare il nome utente di un’altra persona. Disabilita la registrazione libera e la modifica del nome utente. Verifica l’indirizzo email prima di creare l’account e usa un nome utente distinto dall’email. Il client OIDC deve includere nel token ID firmato `preferred_username`, `email`, `email_verified` (booleano vero) e il normale `sub` stabile. Verifica i mapper degli scope `profile` ed `email`. Aggiungi `"bindOnFirstLogin": true` all’oggetto del provider in `BETTER_AUTH_SSO_PROVIDERS` sul server e riavvia Praetor. Non occorrono permessi amministrativi Keycloak.

Al primo accesso Praetor controlla il provider, l’issuer, il nome utente (incluse le maiuscole) e l’email verificata. Se corrispondono a un account SSO predisposto e attivo, Praetor registra il `sub` per gli accessi successivi. In caso di rifiuto verifica i dati e i claim nel token ID. La sola email non consente mai il collegamento. Se non puoi garantire questi requisiti, lascia disattivata l’opzione e indica il `sub` durante la creazione. SAML continua a richiedere il NameID firmato.

### Sessioni nel browser

Imposta il timeout di inattività in **Autenticazione**. Il backend applica il nuovo valore alla successiva richiesta autenticata. L'attività nell'applicazione estende il periodo di inattività consentito. Il controllo automatico delle notifiche lascia invariato il termine. Il limite assoluto predefinito è di otto ore e si configura con `SESSION_MAX_DURATION_MS`. L'uscita revoca le sessioni browser di Praetor dell'utente. L'IdP può mantenere attiva la propria sessione.

## Impostazioni generali ed email

Le impostazioni generali controllano funzioni trasversali come AI reporting e preferenze applicative. Le impostazioni email servono per invii e notifiche.

Nella scheda **Capacità AI**, abilita AI reporting e scegli **Gemini**, **OpenRouter**, **Anthropic**, **OpenAI** oppure **Locale (OpenAI-compatible)**. Ogni provider conserva credenziali e ID modello separati, così il passaggio da un provider all'altro non sovrascrive la configurazione precedente. Le chiavi dei provider sono cifrate a riposo e sono di sola scrittura: dopo il salvataggio il campo mostra una maschera e né gli amministratori né i client API possono recuperare il valore originale. Lascia invariata la maschera per conservare la chiave salvata oppure sostituiscila per ruotare la credenziale. Per Anthropic, crea la chiave nella Anthropic Console e inserisci l'ID esatto di un modello Claude disponibile per l'account. Per OpenAI, Praetor usa la Responses API e non richiede un ID assistente o una conversazione configurata sulla piattaforma. Usa **Verifica** prima di salvare. Le richieste AI reporting vengono inviate dal server direttamente al provider selezionato.

Il provider locale usa l'API OpenAI Chat Completions ed è compatibile con server come Ollama, vLLM e LocalAI. Configura una base URL che includa il prefisso API, per esempio `http://inference:11434/v1`, l'ID esatto del modello e, solo se richiesto dal server, un token Bearer. L'endpoint deve essere raggiungibile dal container Praetor: `localhost` indica quel container e non il computer dell'utente o l'host Docker. Usa quindi il nome DNS del servizio/container oppure un indirizzo di rete raggiungibile dal backend. Praetor accetta HTTP e HTTPS per consentire l'uso in LAN, non segue redirect e rifiuta destinazioni link-local o metadata.

Nella scheda **Codici documento**, gli amministratori con permesso di modifica delle impostazioni generali definiscono i template globali usati per generare i codici di preventivi clienti, offerte clienti, preventivi fornitori, ordini clienti, ordini fornitori, fatture clienti e fatture fornitori. Ogni modulo ha un prefisso, un template e il numero di cifre della sequenza (da 1 a 9, predefinito 4). I placeholder disponibili sono `{PREFIX}`, `{YY}`, `{YYYY}` e `{SEQ}`; `{SEQ}` e un placeholder anno (`{YY}` o `{YYYY}`) sono obbligatori. Il testo fisso del template può contenere solo lettere, numeri, underscore e trattini, così i codici restano utilizzabili nelle URL dei documenti. Praetor mostra un'anteprima live e respinge template vuoti, placeholder sconosciuti, prefissi non validi o codici renderizzati più lunghi del limite di 100 caratteri.

Nella stessa scheda, **Codici revisione** configura il prefisso, il modello e il padding usati dagli snapshot inviati di preventivi e offerte. Il valore predefinito è prefisso `REV`, modello `{PREFIX}{SEQ}` e padding `1`, quindi la prima revisione è `REV1`. `{SEQ}` è obbligatorio e il contatore è separato per ogni singolo documento, non per modulo o anno. Le modifiche valgono solo per revisioni future: i codici delle revisioni già create restano immutati e i numeri già assegnati rimangono riservati anche dopo un ripristino.

I contatori sono separati per modulo e anno e ripartono da `0001` all'inizio di ogni anno: il progressivo di un nuovo anno nasce indipendente da quello dell'anno precedente. Le fatture usano l'anno della **Data emissione**, mentre preventivi, offerte e ordini usano la data corrente del server. Cambiare un template influenza solo i documenti creati in futuro: i codici già assegnati non vengono rinominati.

Quando un documento nasce da un documento sorgente, Praetor riusa anno e contatore del codice sorgente nel modulo di destinazione: un preventivo `PREV_26_0045` può generare un'offerta `OFF_26_0045` anche se `OFF_26_0044` non esiste. Questi buchi sono previsti. La stessa regola vale per codici sorgente o override manuali conformi alla forma `prefisso_anno_contatore_...` con separatore `_`; un override manuale parseabile riserva il contatore del proprio modulo almeno al valore successivo. Se il codice derivato è già occupato, Praetor segnala una collisione invece di avanzare automaticamente a un altro progressivo. Per le fatture clienti, se esiste già una fattura collegata allo stesso ordine, le fatture successive usano invece il progressivo sequenziale del modulo.

Nella scheda **Personalizzazione**, gli amministratori personalizzano il nome e il logo dell'azienda. La barra laterale mantiene sempre la scritta "PRAETOR" come marchio prodotto e mostra il nome azienda nella riga secondaria sotto il marchio, al posto dell'etichetta ruolo/area di lavoro; lo stesso nome identifica automaticamente il cliente delle commesse interne e viene sincronizzato quando cambia. L'etichetta di versione in basso resta "Praetor v...". Il logo caricato sostituisce sia l'icona nella barra laterale sia il logo della schermata di accesso. I logo accettano PNG, JPEG, WEBP o SVG fino a 2 MB; lasciando vuoto un campo si ripristina il valore predefinito di Praetor. La personalizzazione è leggibile pubblicamente affinché la schermata di accesso possa mostrarla prima dell'accesso, ma solo gli amministratori con il permesso di aggiornamento delle impostazioni generali possono modificarla.

Dalla scheda **Preferenze di Tracciamento** gli amministratori configurano anche i metadati usati dal prospetto RIL: nome azienda, orari di entrata e uscita predefiniti, minuti di pausa pranzo, opzioni Note e opzioni Trasferta. Le Note si configurano con campi separati **Codice** e **Nome**; le Trasferte si configurano con righe nome aggiungibili, con la prima opzione usata per i giorni in sede e la seconda per il telelavoro. Gli orari predefiniti popolano i giorni RIL validi, e il valore della pausa pranzo viene usato per ricalcolare Ore e PICAP dai valori modificabili di entrata e uscita; nessuna di queste impostazioni modifica le registrazioni esistenti.

La visibilità della pagina RIL si gestisce dai ruoli con il permesso **timesheets.ril.view**. Il primo avvio assegna questo permesso ai ruoli predefiniti `user`, `manager` e `top_manager`.

Dopo aver modificato SMTP, mittente o sicurezza, esegui sempre un test di invio prima di considerare conclusa la configurazione.

## Log

La scheda **Audit** aiuta a ricostruire accessi e operazioni rilevanti. Filtra per periodo per ridurre il rumore e concentrarti sull'evento da analizzare.

La scheda **SIEM** configura lo streaming dei log runtime e degli audit applicativi verso un collector syslog. Gli eventi sono codificati in UTF-8 come LEEF 2.0, con intestazione RFC 5424 e delimitatore `^`. Sono supportati UDP, TCP e TLS; per TCP/TLS puoi scegliere framing newline o octet-counting. Con TLS la verifica del certificato server è sempre attiva (TLS 1.2 minimo); puoi aggiungere una CA privata e credenziali client per mTLS. La chiave privata client viene cifrata e l'interfaccia applica il flusso Mantieni/Sostituisci. CA, certificato client e chiave privata possono essere importati da file PEM fino a 64 KB.

La configurazione segue il flusso **Salva → Testa → Abilita**. Una modifica a destinazione, framing, identità syslog o materiale TLS disabilita automaticamente lo streaming e richiede un nuovo test. Per UDP il test conferma soltanto che il sistema operativo ha accettato il datagramma; per TCP/TLS conferma connessione e scrittura, non l'ingestione applicativa del SIEM.

La coda PostgreSQL conserva gli eventi durante errori o riavvii e ritenta con attesa crescente. Disabilitare lo streaming conserva il backlog. Retention e capacità sono configurabili; al superamento dei limiti Praetor elimina prima gli eventi più vecchi e mostra i contatori nella scheda SIEM. Il backlog usa sempre la configurazione di destinazione corrente. Per modificare la configurazione serve `administration.logs.update`; con il solo permesso `view` la scheda resta consultabile.

## Webhook

I webhook consentono agli amministratori di registrare destinazioni HTTPS pubbliche in uscita che Praetor può chiamare per notificare sistemi esterni. La pagina **Webhook** elenca tutte le destinazioni configurate ed è disponibile agli amministratori con i permessi `administration.webhooks` corrispondenti.

Ogni destinazione definisce:

- **Nome** e una **Descrizione** facoltativa per identificare l'integrazione.
- **URL** — l'endpoint HTTPS pubblico che Praetor chiama. Non sono accettati URL con credenziali incorporate né destinazioni loopback, private, link-local o riservate. Praetor risolve e vincola l'indirizzo prima della connessione e non segue i reindirizzamenti.
- **Metodo HTTP** — `GET`, `POST` (predefinito), `PUT`, `PATCH` o `DELETE`.
- **Autenticazione** — come Praetor si autentica verso la destinazione: **Nessuna**, **Bearer token**, **Basic** (nome utente e password) o **Chiave API** (un valore inviato in un header personalizzato che assegni). La credenziale segreta è cifrata a riposo e non viene mai restituita al browser; in modifica mostra un badge **Memorizzato — Sostituisci**, e lo stesso comportamento Mantieni / Sostituisci degli altri campi segreti la preserva finché non la sostituisci o la rimuovi esplicitamente.
- **Header personalizzati** — coppie chiave/valore facoltative allegate a ogni richiesta, sovrapposte all'header di autenticazione. Ogni valore è cifrato a riposo e mascherato nell'API e nel browser. La modifica usa i controlli **Salvato — Sostituisci**: lascia invariato un valore salvato per conservarlo oppure scegli **Sostituisci** per impostarlo o cancellarlo.
- **Abilitato** — un interruttore che marca la destinazione come attiva o inattiva.

Le azioni di creazione, modifica ed eliminazione sono regolate rispettivamente dai permessi create, update e delete, e ogni modifica viene scritta nel log di audit.

Questa pagina configura solo le destinazioni; gli eventi che attivano ciascun webhook vengono collegati separatamente, ad esempio nelle azioni delle regole commessa.

> Nota di aggiornamento: le destinazioni `http://` salvate da versioni precedenti non vengono più inviate. Modificale con un endpoint HTTPS pubblico prima di riabilitare le regole che le usano.
>
> Per aggiornare una versione che salvava in chiaro i valori degli header personalizzati, arresta tutte le istanze API precedenti ed esegui un backup del database prima di avviare la nuova versione. All'avvio i valori esistenti vengono cifrati sul posto; un'immagine precedente non può inviare questi header cifrati. Per eseguire il rollback, ripristina il backup precedente all'aggiornamento prima di riavviare l'immagine precedente.
