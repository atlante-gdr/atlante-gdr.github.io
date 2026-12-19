# Mappa dei GDR

Mappa interattiva dei giochi di ruolo geopolitici (per ora: Italia 1970).

- La vista giocatori è pubblica. La vista Master si apre con la password: i dati Master sono in `giochi/<gioco>/master.cifrato`, cifrati con AES-GCM (chiave da PBKDF2-SHA256), e si decifrano solo nel browser.
- Il rilievo viene caricato in tempo reale dai dati di altitudine [Mapterhorn](https://mapterhorn.com/attribution).
- I dati vengono estratti dal database del bot SegretarioGDR.
