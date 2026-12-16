# Leadhowl

[English](README.md) · [Polski](README.pl.md) · **Deutsch**

Selbst gehostete Lead-Benachrichtigungen aus Facebook-Gruppen, Reddit und anderen Communitys. Du bekommst eine Nachricht, sobald jemand nach dem fragt, was du verkaufst. Nur lesend, Open Source.

Du gibst Leadhowl Phrasen, die deine Kunden schreiben würden („kann jemand einen Heizungsinstallateur empfehlen“, „suche Buchhalter“), und die Gruppen und Communitys, die es beobachten soll. Es liest neue Beiträge, gleicht sie mit deinen Phrasen ab, stuft ein, ob der Verfasser etwas sucht oder Werbung macht, kann sie von einem KI-Modell bewerten lassen und schickt die Treffer an Telegram, Discord, Slack, ntfy, E-Mail oder einen Webhook. Du öffnest den Beitrag und antwortest selbst.

Von [Wulf Code it](https://wulf-code.eu).

> [!WARNING]
> **Lies das, bevor du installierst.** Leadhowl gehört nicht zu Meta, Facebook oder einer anderen Plattform, die es liest, wird von ihnen weder unterstützt noch empfohlen und steht in keiner Verbindung zu ihnen. Facebook automatisiert zu lesen, mit oder ohne Konto, **verstößt gegen die Nutzungsbedingungen von Facebook**, und je nachdem, wo du lebst und was du mit den Beiträgen machst, kann es auch gegen Gesetze verstoßen (zum Beispiel gegen Datenschutzrecht wie die DSGVO). Du betreibst es auf eigenes Risiko, und wie du es nutzt, liegt in deiner Verantwortung. Details: [Rechtliche Hinweise](#rechtliche-hinweise-und-verantwortungsvolle-nutzung).

> **Status: 0.1, frühes Stadium.** Facebook-Gruppen funktionieren durchgängig auf dem Server (offene Gruppen ohne Konto, geschlossene Gruppen über ein Mitgliedskonto) und über die Browser-Erweiterung. Noch nicht in größerem Maßstab getestet.

**Leadhowl liest nur. Es veröffentlicht nie etwas, kommentiert nicht, reagiert nicht, tritt keinen Gruppen bei und schreibt niemandem Nachrichten.**

> **Zur Sprache:** Panel und Erweiterung gibt es auf Englisch und Polnisch. Bezeichnungen aus der Oberfläche stehen in dieser Anleitung deshalb auf Englisch, so wie du sie auf dem Bildschirm siehst. Die verlinkten Dateien CONTRIBUTING.md und SECURITY.md gibt es nur auf Englisch.

## Inhalt

- [Was liest was](#was-liest-was)
- [Voraussetzungen](#voraussetzungen)
- [Schnellstart: Server](#schnellstart-server)
- [Schnellstart: Browser-Erweiterung](#schnellstart-browser-erweiterung)
- [Was es kostet](#was-es-kostet)
- [Facebook-Gruppen auf dem Server](#facebook-gruppen-auf-dem-server)
- [Proxys](#proxys)
- [Abgleich: Phrasen, Ausschlüsse und Absicht](#abgleich-phrasen-ausschlüsse-und-absicht)
- [KI-Filter (optional)](#ki-filter-optional)
- [Benachrichtigungen](#benachrichtigungen)
- [Weitere Quellen (Server)](#weitere-quellen-server)
- [Konten und der Worker (optional)](#konten-und-der-worker-optional)
- [Die Browser-Erweiterung](#die-browser-erweiterung)
- [Tokens und API](#tokens-und-api)
- [Konfigurationsreferenz](#konfigurationsreferenz)
- [Deine Daten](#deine-daten)
- [Fehlerbehebung](#fehlerbehebung)
- [Funktionen](#funktionen)
- [Roadmap](#roadmap)
- [Aufbau des Repositorys](#aufbau-des-repositorys)
- [Rechtliche Hinweise und verantwortungsvolle Nutzung](#rechtliche-hinweise-und-verantwortungsvolle-nutzung)
- [Lizenz](#lizenz)

## Was liest was

Vier Teile lesen Beiträge. Drei davon lesen Facebook-Gruppen:

1. **Der Server liest offene (öffentliche) Facebook-Gruppen ohne Konto.** Eine einfache HTTP-Anfrage pro Gruppe, kein Browser und keine Session, auf Wunsch über deine Proxys. Die Beiträge stammen aus den Daten, die Facebook in die Seite einbettet.
2. **Der Server liest weitere Quellen:** Reddit, X, Telegram-Kanäle, Hacker News, Mastodon, Bluesky, Lemmy, Discourse, Stack Exchange und RSS/Atom-Feeds. Für manche brauchst du eigene Schlüssel; siehe [Weitere Quellen](#weitere-quellen-server).
3. **Die Browser-Erweiterung liest Gruppen, in denen du Mitglied bist**, in deinem eigenen Chrome (oder einem anderen Chromium-Browser) mit deiner eigenen Facebook-Session. Sie benachrichtigt entweder selbst (Desktop-Benachrichtigung, Telegram, ein Webhook) oder schickt die gelesenen Beiträge an deinen Server, der den Abgleich und die Benachrichtigungen übernimmt.
4. **Der optionale Worker liest geschlossene Gruppen auf dem Server**, in einem Headless-Browser, mit einer Facebook-Session, die du aus der Erweiterung übergibst.

```
 LESER                                       SERVER (Docker)                BENACHRICHTIGUNGEN
+------------------------------------+      +-------------------------+     +------------------+
| Server: offene Facebook-Gruppen,   |----->| Phrasen-Abgleich        |---->| Telegram         |
| reines HTTP, kein Konto, Proxys    |      | Ausschlüsse             |     | Discord, Slack   |
+------------------------------------+      | Absichtseinstufung      |     | ntfy             |
| Server: Reddit, X, Telegram, HN,   |----->| KI-Filter (optional)    |     | E-Mail           |
| Mastodon, Bluesky, Lemmy, ...      |      | Posteingang (Postgres)  |     | Webhook, OpenBot |
+------------------------------------+      | Versand-Warteschlange   |     +------------------+
| Erweiterung: Gruppen, in denen du  |----->| Web-Panel               |
| Mitglied bist; dein Browser,       |      +-------------------------+
| deine Session                      |
+------------------------------------+
| Worker (optional): geschlossene    |----->
| Gruppen, Headless-Browser, deine   |
| Session, je Konto ein fester Proxy |
+------------------------------------+

 Nur die Erweiterung, ohne Server:
 dein Browser liest deine Gruppen -> Abgleich lokal -> Desktop-Benachrichtigung, Telegram, ein Webhook
```

## Voraussetzungen

| Was | Wofür |
|---|---|
| git | Code holen |
| Docker mit Compose v2 (`docker compose`) | den Server |
| Node.js 22.9 oder neuer | Erweiterung bauen oder den Server nativ betreiben |
| Chrome oder ein anderer Chromium-basierter Browser | die Erweiterung |

## Schnellstart: Server

**1. Code holen und `.env` anlegen:**

```bash
git clone https://github.com/adrian-wulf/leadhowl.git
cd leadhowl
cp .env.example .env
```

**2. Drei Werte in `.env` eintragen.** Alles andere ist optional.

| Variable | Bedeutung | Erzeugen mit |
|---|---|---|
| `POSTGRES_PASSWORD` | Passwort der Datenbank, die Docker anlegt | `openssl rand -hex 24` |
| `LEADHOWL_SECRET` | Schlüssel, mit dem jedes in der Datenbank gespeicherte Secret verschlüsselt wird | `openssl rand -hex 32` |
| `LEADHOWL_API_TOKEN` | Admin-Token: damit meldest du dich im Panel an | `openssl rand -hex 32` |

Ohne openssl geht es mit Node.js: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

- Der Server startet nicht, wenn `LEADHOWL_SECRET` oder `LEADHOWL_API_TOKEN` kürzer als 24 Zeichen ist oder wie ein Platzhalter aussieht (zum Beispiel `change-me-change-me-change-me`). Er gibt aus, welcher Wert betroffen ist, und beendet sich.
- Bewahre eine Kopie von `LEADHOWL_SECRET` auf. Ändert es sich oder geht es verloren, wird jedes gespeicherte Secret (Proxy-Passwörter, Kanal-Tokens, KI-Schlüssel, Facebook-Sessions) unlesbar. Siehe [LEADHOWL_SECRET ändern](#leadhowl_secret-ändern).
- `POSTGRES_PASSWORD` wird beim ersten Anlegen der Datenbank verwendet. Änderst du es später in `.env`, ändert sich das Passwort in der bestehenden Datenbank nicht.

**3. Starten:**

```bash
docker compose up -d --build
curl http://localhost:8787/api/health
```

Die Antwort des Health-Checks sieht so aus: `{"ok":true,"name":"leadhowl","version":"0.1.0","source":"https://github.com/adrian-wulf/leadhowl"}`. Der Server startet erst, wenn die Datenbank bereit ist. Bekommt `curl` direkt nach dem ersten Start keine Verbindung, warte ein paar Sekunden und versuch es noch einmal.

**4. Öffne das Panel** unter `http://localhost:8787` und melde dich mit `LEADHOWL_API_TOKEN` an. Das Panel ist auf Englisch oder Polnisch: Es folgt deinem Browser, und du kannst in der Kopfzeile umschalten. Danach:

1. **Phrases:** Trag die Phrasen ein, die deine Kunden schreiben würden, und unter **Always ignore** die Wörter, an denen du Beiträge erkennst, die du nie haben willst (zum Beispiel `hiring`).
2. **Groups:** Füge Gruppenlinks ein, offene und geschlossene, einen pro Zeile, und klicke auf **Add groups**.
3. **Alerts:** Klicke auf **Add channel**, füll die Felder aus und klicke auf **Send test**.
4. Empfohlen, bevor du viele Gruppen hinzufügst: Setze unter **Groups** in der Karte **Alert time check** die Werte **Proxy transfer limit per day** und **Groups watched at once**. Beide sind aus (0), bis du sie setzt. Siehe [Proxys](#proxys).
5. Optional: **Proxies**, **Sources**, der **AI filter** im Tab **Phrases**, **Accounts** für geschlossene Gruppen.

**Ports.** Docker veröffentlicht das Panel auf `127.0.0.1:8787` und die Datenbank auf `127.0.0.1:5432`; beide sind also nur von diesem Computer aus erreichbar.

- Belegt ein lokales Postgres schon Port 5432, schlägt `docker compose up` fehl, weil der Port vergeben ist. Setze dann `LEADHOWL_DB_PORT` in `.env` (zum Beispiel `LEADHOWL_DB_PORT=5433`).
- `PORT` in `.env` ändert den Port des Panels auf diesem Computer (Standard 8787). Im Container bleibt es 8787.
- `LEADHOWL_BIND` legt die Adresse fest, auf der das Panel veröffentlicht wird (Standard `127.0.0.1`). Um das Panel von anderen Rechnern aus zu erreichen, ist der empfohlene Weg ein Reverse Proxy mit TLS (HTTPS) auf demselben Rechner, der auf `127.0.0.1:8787` zeigt. Setzt du `LEADHOWL_BIND=0.0.0.0`, schalte HTTPS davor: Über diesen Port laufen das Token und, wenn du ein Konto übergibst, Facebook-Session-Cookies.

Wie du den Server ohne Docker betreibst (Node.js und eine Datenbank, die du selbst betreibst), steht in [CONTRIBUTING.md](CONTRIBUTING.md#setup).

## Schnellstart: Browser-Erweiterung

Die Erweiterung funktioniert allein (kein Server nötig) oder als Collector für deinen Server.

**1. Bauen:**

```bash
git clone https://github.com/adrian-wulf/leadhowl.git
cd leadhowl
npm run build:extension
```

Für diesen Schritt ist kein `npm install` nötig: Das Build-Skript nutzt nur Node.js. Das Ergebnis liegt in `dist/extension`. Sobald die erste Version getaggt ist, enthält jedes GitHub-Release zusätzlich eine fertig gebaute ZIP-Datei (`leadhowl-extension-<version>.zip`); entpack sie und lade stattdessen diesen Ordner.

**2. Laden:** Öffne `chrome://extensions`, schalte den **Entwicklermodus** (Developer mode) ein, klicke auf **Entpackte Erweiterung laden** (Load unpacked) und wähle `dist/extension`. Nutze das Browserprofil, das bei Facebook angemeldet ist.

**3. Allein nutzen:**

1. **Phrases & groups:** Trag Phrasen und Ausschlüsse ein, dann füge Gruppenlinks ein oder klicke auf **Fetch my groups from Facebook**.
2. **Alerts & settings:** Erstelle mit [@BotFather](https://t.me/BotFather) einen Telegram-Bot, füge sein Token ein, schick dem Bot `/start` (oder füge ihn einer Gruppe hinzu und schick `/start` dort), klicke auf **Detect chat** und dann auf **Send test**. Desktop-Benachrichtigungen sind standardmäßig an.
3. Klicke auf **Scan now**. Ist **Scan automatically** an, wiederholen sich die Scans alle 20 Minuten, solange der Browser offen ist und der Computer nicht schläft.

**Das Scan-Fenster muss sichtbar bleiben.** Standardmäßig öffnet ein Scan die Gruppenseiten in einem eigenen Browserfenster. Verdecke dieses Fenster nicht vollständig mit anderen Fenstern: Der Browser zeichnet ein vollständig verdecktes Fenster nicht mehr, die Seite lädt dann nur ihre ersten Beiträge, und der Scan meldet „the scan window was covered, so the page loaded only its first posts“.

**4. Oder mit deinem Server verbinden:**

1. Setze in `.env` den Wert `LEADHOWL_COLLECTOR_TOKEN` (erzeug ihn wie die anderen Tokens) und führe `docker compose up -d` aus, damit der Server ihn übernimmt.
2. In der Erweiterung unter **Alerts & settings → Leadhowl server**: Trag die **Server address** ein (zum Beispiel `http://localhost:8787`) und als **API token** das Collector-Token. Klicke auf **Connect**. Bei einer anderen Adresse als `localhost` oder `127.0.0.1` fragt der Browser einmal nach der Erlaubnis, sie zu erreichen.
3. Das Admin-Token (`LEADHOWL_API_TOKEN`) brauchst du in der Erweiterung nur, um eine Facebook-Session für den Worker zu übergeben (**Send Facebook session**). Das Collector-Token kann nur Beiträge einliefern; gelangt eine Kopie aus dem Browser nach außen, verrät sie also nichts weiter.

Ein Server außerhalb deines eigenen Netzwerks muss `https://` verwenden; die Erweiterung lehnt unverschlüsseltes `http://` für alles außer diesem Computer und privaten Netzwerkadressen ab. Ist sie verbunden, liest die Erweiterung Gruppen und schickt die Beiträge an den Server; die Treffer erscheinen im Panel des Servers, nicht im Posteingang der Erweiterung. Ist der Server nicht erreichbar, warten die Beiträge in der Erweiterung und werden mit dem nächsten Scan gesendet.

## Was es kostet

Leadhowl hat keine kostenpflichtige Edition. Kosten entstehen nur durch optionale Dienste von Drittanbietern: Proxys, KI-Anbieter und den Rechner, auf dem du es betreibst.

| Was | Zusätzliche Kosten | Funktioniert mit |
|---|---|---|
| Phrasen, Ausschlüsse, regelbasierte Absichtseinstufung | keine | Erweiterung allein und Server |
| Gruppen, in denen du Mitglied bist, in deinem Browser gelesen | keine | Erweiterung allein oder Erweiterung + Server |
| Offene Facebook-Gruppen ohne Konto, von der eigenen IP des Servers | keine, innerhalb der unten beschriebenen Grenzen | Server |
| Offene Gruppen regelmäßig lesen, mehr als ein paar | ein rotierender Residential-Proxy (kostenpflichtig) | Server |
| Geschlossene Gruppen auf dem Server lesen (Worker) | keine; Proxys optional | Server + Worker |
| Desktop-Benachrichtigungen | keine | Erweiterung allein |
| Telegram, ein Webhook | keine | Erweiterung allein und Server |
| Discord, Slack, ntfy, E-Mail, OpenBot, mehrere Kanäle mit eigenen Phrasen | keine durch Leadhowl (E-Mail braucht ein SMTP-Konto) | Server |
| Reddit, Telegram-Kanäle, Hacker News, Mastodon, Bluesky, Lemmy, Discourse, Stack Exchange, RSS | keine durch Leadhowl; Reddit und Bluesky brauchen eigene Zugangsdaten | Server |
| X | ein kostenpflichtiger X-Entwicklertarif | Server |
| KI-Filter mit lokalem Modell (Ollama, LM Studio) | keine (deine Hardware) | Server |
| KI-Filter mit gehostetem Anbieter | die Preise des Anbieters | Server |

### Grenzen beim Lesen offener Gruppen ohne Proxy

Facebook begrenzt, wie viele Seitenabrufe ohne Anmeldung eine IP-Adresse machen darf. Von einer einzelnen privaten IP-Adresse aus kannst du mit Gruppenabrufen in der Größenordnung von hundert am Tag rechnen, und zwar in Schüben: ein paar Dutzend Abrufe, dann für mehrere Stunden die Login-Seite. Bekommt die eigene IP des Servers die Login-Seite, lässt Leadhowl sie jeweils 30 Minuten ruhen und versucht es dann erneut.

Für das regelmäßige Lesen von mehr als ein paar Gruppen ist ein rotierender Residential-Proxy in der Praxis Pflicht. Datacenter-Proxys bekommen in der Regel schon beim ersten Abruf die Login-Seite.

## Facebook-Gruppen auf dem Server

Panel → **Groups**. Füge hier jeden Gruppenlink ein, offene und geschlossene; der Server erkennt selbst, welche Gruppe was ist.

- **Gruppen hinzufügen.** Füge Links (`https://www.facebook.com/groups/<id or name>`) oder reine Gruppen-IDs ein, einen pro Zeile, und klicke auf **Add groups**. Bis zu 5000 auf einmal. **Import CSV…** nimmt jeden CSV-, TSV- oder Text-Export: Jede Zeile mit einem Gruppenlink oder einer numerischen ID wird hinzugefügt, und die erste andere Zelle, die Text enthält (kein Link und keine Zahl), wird zu ihrem Namen.
- **Offene Gruppen** werden ohne Konto gelesen: eine Anfrage pro Gruppe, alle *N* Minuten (**every … min**, Standard 10, von 2 bis 1440), wobei bis zu *parallel* Gruppen gleichzeitig gelesen werden (Standard 3, von 1 bis 20). Eine Anfrage sieht nur die Beiträge, die Facebook in die erste Seite einbettet; eine aktive Gruppe braucht also ein kurzes Intervall.
- **Geschlossene Gruppen** werden automatisch einem Konto zugeteilt, und zwar dem angemeldeten Konto mit den wenigsten Gruppen. Der Worker liest sie. Ist dieses Konto kein Mitglied, wird das nächste Konto versucht; bleibt keines übrig, zeigt die Gruppe „closed — add an account that is a member“. In der Spalte **Read by** kannst du das Konto von Hand wählen. Siehe [Konten und der Worker](#konten-und-der-worker-optional).
- **Der erste Abruf einer Gruppe füllt nur den Posteingang**, damit du nicht mit alten Beiträgen überflutet wirst. Benachrichtigungen gibt es für Beiträge, die danach erscheinen.
- **Ruhige Gruppen werden seltener gelesen.** Jede Gruppe merkt sich die Beiträge, die sie beim letzten Mal gezeigt hat. Ein Abruf ohne Neues verdoppelt das Intervall dieser Gruppe, standardmäßig bis zum Achtfachen (**Read quiet groups less often, up to**, von 1 bis 32); ein neuer Beitrag setzt es wieder auf normal zurück.
- **Alter der Beiträge.** Beiträge, die älter als 24 Stunden sind, werden ignoriert, aus allen Quellen (**Ignore posts older than**, von 0 bis 720 Stunden, 0 = keine Grenze).
- **Check a group** liest sofort eine Gruppe, ohne Beiträge oder Leads zu speichern (das Datenvolumen zählt trotzdem), und zeigt, was der Server sieht. Nützlich, um eine Proxyliste zu testen.
- **Alert time check** (oben auf der Seite): Setze das Ziel (**Alert within**, Standard 40 Minuten), und das Panel zeigt offene und geschlossene Gruppen, funktionierende Proxys, die gemessene Dauer eines vollen Durchlaufs und den schlimmsten Fall vom Beitrag bis zur Benachrichtigung (Intervall + Durchlauf). Es warnt, wenn der schlimmste Fall über dem Ziel liegt (und nennt den *parallel*-Wert oder das Intervall, mit dem es passen würde), wenn Gruppen nicht innerhalb des Ziels gelesen wurden und wenn bei Gruppen Fehler auftreten. Darunter stehen die Zeiten Beitrag → gefunden → Benachrichtigung pro Quelle über die letzten 7 Tage (Median und 90. Perzentil), gemessen ab der Zeit, die am Beitrag angezeigt wird.
- `LEADHOWL_PUBLIC_SCAN=off` in `.env` schaltet das Lesen offener Gruppen ab.

### Gruppen müssen sich ihren Platz verdienen

Diese Einstellungen stehen in der Karte **Alert time check**. Alle sind standardmäßig aus (0).

- **Groups watched at once** (0 = alle, bis 5000): Die übrigen warten in einer Warteschlange.
- **Trial** (Stunden, 0 = aus, bis 720): Die Probezeit einer Gruppe beginnt mit dem ersten Abruf, der sie erreicht. Eine Gruppe, die mindestens dreimal gelesen wurde und während ihrer Probezeit keinen Lead mit mittlerer oder hoher Absicht gebracht hat (oder keinen Lead, den der KI-Filter durchgelassen hat), wird entfernt, und die nächste wartende Gruppe beginnt. Eine geschlossene Gruppe, die nach der Probezeit immer noch kein Konto hat, wird ebenfalls entfernt.
- **Remove a proven group after** (Tage, 0 = nie, bis 365): Eine Gruppe, die schon einmal Leads gebracht hat, wird nach so vielen Tagen ohne neuen Lead entfernt.
- **Waiting groups first / last, when the name contains:** durch Kommas getrennte Namensteile (zum Beispiel `jobs, hiring` zuerst, `buy and sell` zuletzt). Sie legen nur die Reihenfolge der wartenden Gruppen fest; nach Namen wird nichts entfernt.
- Entfernte Gruppen bleiben mit dem Grund in der Liste (sichtbar über **Show removed**) und haben einen Button, um sie zurückzuholen. Ein erneuter Import holt sie nicht zurück. Auch eine von Hand pausierte Gruppe fällt aus der Rotation.

Die Probezeit hängt von der Absichtseinstufung ab, die nur einige Sprachen kennt und von einer einzigen Branche ausging: Lies die Einschränkung unter [Abgleich](#abgleich-phrasen-ausschlüsse-und-absicht), bevor du sie einschaltest.

## Proxys

Panel → **Proxies**: ein Pool für alles. Füge einen Proxy pro Zeile ein, optional mit einem Land (zwei Buchstaben, zum Beispiel `GB`) und einer Bezeichnung, und klicke auf **Add proxies**.

| Format | Beispiel |
|---|---|
| `host:port:user:pass` | `proxy.example.net:8000:user:secret` |
| `http://user:pass@host:port` | `http://user:secret@proxy.example.net:8000` |
| `https://user:pass@host:port` | `https://user:secret@proxy.example.net:8443` |
| `socks5://user:pass@host:port` | `socks5://user:secret@proxy.example.net:1080` |

Benutzer und Passwort sind optional. Passwörter werden verschlüsselt gespeichert und nie an den Browser zurückgeschickt. SOCKS5 funktioniert, ist aber als experimentell markiert: Der Server nutzt eine HTTP-Bibliothek, deren SOCKS5-Unterstützung noch experimentell ist; HTTP-Proxys sind daher der erprobte Weg. SOCKS4 wird nicht unterstützt.

**So werden Proxys verwendet:**

- **Offene Gruppen rotieren** über die funktionierenden Proxys. Ein Proxy, der die Login-Seite von Facebook oder einen Fehler bekommt, ruht 30 Minuten; der Abruf geht beim nächsten Proxy weiter (bis zu drei Versuche pro Gruppenabruf).
- **Ein rotierendes Gateway** (eine Proxy-Adresse, die pro Anfrage eine neue IP vergibt; erkannt an `rotat` im Benutzernamen oder in der Bezeichnung, zum Beispiel an einem Benutzernamen, der auf `-rotate` endet) wird anstelle der anderen Proxys verwendet und ruht nie. Ein Pool mit nur einem Proxy ruht ebenfalls nicht.
- **Zuerst die eigene IP des Servers.** Standardmäßig liest der Server von seiner eigenen IP und nutzt Proxys nur, solange Facebook diese IP ruhen lässt (**Read from this server's own IP first**, standardmäßig an). Das spart Proxy-Datenvolumen. Schaltest du es aus, versucht der Server es einmal von seiner eigenen IP, wenn jeder Proxy die Login-Seite bekommen hat, sofern **When every proxy gets the login page, try once from this server's own IP** an ist (standardmäßig ist es das).
- **Konten bekommen einen festen Proxy:** jedes Mal denselben, zuerst aus dem Land des Kontos. Fällt er aus, pausiert das Konto, statt die IP zu wechseln. Siehe [Konten und der Worker](#konten-und-der-worker-optional).
- **Quellen** können ebenfalls über den Pool gehen (Reddit, Telegram, Discourse und RSS: **through the proxy pool** ankreuzen).

**Tageslimit.** Unter **Groups** → **Alert time check** wird **Proxy transfer limit per day** in MB angegeben. **Es ist 0 (kein Limit), bis du es setzt; wir empfehlen, es zu setzen**, zusammen mit **Groups watched at once**. Mit **Spread the daily proxy limit over the day** (standardmäßig an) wird jede Stunde ein Vierundzwanzigstel des Limits frei, gezählt ab Mitternacht UTC, damit am Abend noch Datenvolumen übrig ist. Ist das freigegebene Volumen aufgebraucht, werden Gruppen nur noch von der eigenen IP des Servers gelesen, bis wieder etwas frei wird; OpenBot-Kanäle bekommen einmal am Tag einen Hinweis, wenn das ganze Limit aufgebraucht ist. Die Karte zeigt das Datenvolumen von heute und der letzten 30 Tage und wie oft jede Gruppe innerhalb des Limits gelesen wird.

**Health-Check.** Der Server prüft jeden Proxy alle 10 Minuten (`LEADHOWL_PROXY_CHECK_MINUTES`, 0 = aus), indem er über ihn `LEADHOWL_PROXY_CHECK_URL` abruft (Standard `https://www.gstatic.com/generate_204`). Jede HTTP-Antwort gilt als funktionierend. Zwei Fehlschläge hintereinander markieren einen Proxy als ausgefallen; ein Erfolg holt ihn zurück und setzt Konten fort, die seinetwegen pausiert waren. **Check**, **Check all** und **Mark working** unter **Proxies** erledigen das von Hand.

### Proxys kaufen und ein Kostenbeispiel

1. Wähle einen **rotierenden Residential-Proxy** (Adressen von Privatanschlüssen, eine neue Adresse pro Anfrage) oder einen mobilen. Datacenter-Proxys bekommen in der Regel schon beim ersten Abruf die Login-Seite; passiert das bei allen Proxys, sagt das Panel es dir.
2. Panel → **Proxies**: Füge die Zeilen in einem der Formate oben ein, dann **Check all**.
3. Panel → **Groups** → **Alert time check**: Setze **Proxy transfer limit per day**, damit ein nach Datenvolumen abgerechneter Tarif nicht an einem Tag aufgebraucht ist, und **Groups watched at once**.

**Datenvolumen.** Ein Abruf einer Gruppe lädt etwa 200 KB herunter (komprimiert). Beispiel: 20 Gruppen alle 10 Minuten sind 20 × 144 Abrufe am Tag × 0,2 MB, also höchstens etwa 600 MB am Tag. Das tatsächliche Proxy-Datenvolumen ist meist niedriger, weil ruhige Gruppen seltener gelesen werden und zuerst die eigene IP des Servers genutzt wird, solange Facebook das zulässt.

## Abgleich: Phrasen, Ausschlüsse und Absicht

Panel → **Phrases** (in der Erweiterung: **Phrases & groups**).

- **Phrasen** sind das, was deine Kunden schreiben. Jede Phrase ist eine eigene Alternative. Eine Phrase passt, wenn alle ihre Wörter nah beieinander im Beitrag vorkommen (höchstens sechs andere Wörter dazwischen), in beliebiger Reihenfolge. Groß- und Kleinschreibung und Akzente werden ignoriert, und Wortendungen werden toleriert: Wörter mit fünf oder mehr Buchstaben werden über ihren Wortstamm verglichen, sodass `need gas engineer` auf „I need a good gas engineer“ passt und das polnische `polecicie księgową` auf andere Formen derselben Wörter. Wörter mit vier Buchstaben passen auch auf längere Wörter, die mit ihnen beginnen (`need` passt auf „needs“); Wörter mit weniger als vier Buchstaben müssen genau übereinstimmen.
- **Always ignore** (Ausschlüsse): Ein Beitrag, der einen Ausschluss enthält, wird verworfen, auch wenn er auf eine Phrase passt. Ein Ausschluss greift, wenn jedes seiner Wörter irgendwo im Beitrag vorkommt, auch innerhalb eines längeren Wortes (`intern` erfasst „internship“).
- **Absichtseinstufung.** Jeder Treffer bekommt nach eingebauten Regeln eine Stufe: **Request** (hoch), **Possible** (mittel; in der Erweiterung heißt sie **Maybe**) oder **Noise** (niedrig). Eine Anfrage in der ersten Person („I'm looking for“, „can anyone recommend“, „szukam“, „ich suche“) bringt 3 Punkte, ein Fragezeichen 1; Angebotssignale („we offer“, „DM me“, „my portfolio“) ziehen je 2 ab und Signale für einen Werbeton („your business“) je 1. Ab 3 Punkten ist es eine Anfrage (Request), bei 1 oder 2 „möglich“ (Possible). Die Stufe entscheidet, welche Leads Kanäle mit einer Mindeststufe erreichen und ob eine Gruppe ihre Probezeit übersteht.

> [!IMPORTANT]
> Die eingebauten Absichtsregeln kennen nur Englisch, Polnisch und Deutsch, und ihre Signallisten stammen ursprünglich aus einer einzigen Branche (Webentwicklung). Für andere Sprachen oder Branchen lass deine Kanäle auf **everything**, lass die Probezeit für Gruppen aus oder nutze den [KI-Filter](#ki-filter-optional).

## KI-Filter (optional)

Panel → **Phrases** → **AI filter (optional)**. Beschreibe unter **What you sell and to whom**, was du verkaufst und an wen. Ein Sprachmodell liest dann jeden Beitrag, der auf eine Phrase gepasst hat, und bewertet von 0 bis 100, wie wahrscheinlich der Verfasser ein Kunde ist. Leads unter **Minimum score** (Standard 60) landen unter **Hidden** und lösen keine Benachrichtigung aus; die Bewertung und eine Begründung in einem Satz stehen im Posteingang. Ein Lead, der durchkommt, erreicht jeden Kanal, der seine Phrase annimmt, unabhängig von der Mindeststufe des Kanals.

- Nur Beiträge, die auf eine Phrase gepasst haben, werden gesendet; die Kosten richten sich also nach der Zahl der Leads, nicht nach der Zahl der gelesenen Beiträge. Das Modell bekommt den Gruppennamen, die passende Phrase und den Text des Beitrags (bis zu 2000 Zeichen), nicht den Namen des Verfassers.
- Fällt der Anbieter aus, werden Leads wie gewohnt gemeldet, und der Fehler erscheint im Panel: Der Filter verwirft nie stillschweigend einen Lead.
- **Try a post** bewertet einen eingefügten Beitrag mit den aktuellen Einstellungen. **load models** listet die Modelle, die dein Schlüssel nutzen kann; das Modellfeld nimmt auch jede Modell-ID von Hand an.
- Die Ergebnisse hängen vom gewählten Modell ab. Probier ein paar echte Beiträge aus, bevor du dich darauf verlässt.

Wähle einen Anbieter und füge seinen Schlüssel ein (verschlüsselt gespeichert, einer pro Anbieter, sodass sie beim Wechseln erhalten bleiben), oder setze die zugehörige Umgebungsvariable in `.env`:

| Anbieter | Schlüssel oder Einstellung |
|---|---|
| Anthropic (Claude) | `ANTHROPIC_API_KEY` |
| OpenAI | `OPENAI_API_KEY` |
| Google Gemini | `GEMINI_API_KEY` |
| Mistral, Groq, DeepSeek, xAI | `MISTRAL_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, `XAI_API_KEY` |
| OpenRouter | `OPENROUTER_API_KEY` (viele Modelle mit einem Schlüssel) |
| TypeSafe (Jev) | `TYPESAFE_API_KEY`; siehe [unten](#jev-typesafe-schritt-für-schritt) |
| Ollama (local) | kein Schlüssel; Standard `http://localhost:11434/v1` |
| OpenAI-compatible (custom URL) | die Basis-URL des Servers, meist mit `/v1` am Ende (LM Studio, vLLM, LocalAI, ein Firmen-Gateway), Schlüssel optional |
| Command-line tool (subscription) | ein Kommandozeilen-Tool, das auf dem Rechner des Servers installiert und angemeldet ist; siehe unten |

**Ollama und Docker.** Aus dem Docker-Container heraus ist Ollama auf demselben Rechner meist unter `http://host.docker.internal:11434/v1` erreichbar. Unter Linux muss Ollama auf einer Adresse lauschen, die der Container erreicht (starte es mit `OLLAMA_HOST=0.0.0.0`); halte Port 11434 in deiner Firewall geschlossen.

**Kommandozeilen-Tools.** Der Anbieter *Command-line tool* startet ein Programm auf dem Server (Voreinstellungen für Gemini CLI und Codex CLI): Der Prompt geht an seine Eingabe, die JSON-Antwort wird aus seiner Ausgabe gelesen. Weil dabei Programme auf dem Server laufen, ist er aus, solange nicht `LEADHOWL_AI_CLI=on` gesetzt ist, und er funktioniert nur bei einer nativen Installation (`npm run dev:server`, siehe [CONTRIBUTING.md](CONTRIBUTING.md#setup)): Das Docker-Image enthält weder dein Tool noch dessen Anmeldung, und Docker reicht diese Variable nicht an den Container weiter. Ist er an, kann jeder, der das Admin-Token hat, den Befehl wählen, den der Server ausführt. Der Befehl läuft ohne Shell und ohne Leadhowls eigene Secrets in seiner Umgebung. Ob ein Verbraucher-Abo so genutzt werden darf, entscheiden die Nutzungsbedingungen des jeweiligen Anbieters; prüf sie.

### Jev (TypeSafe) Schritt für Schritt

Jev ist eine der Möglichkeiten. Es ist ein Klassifikator, kein Chatmodell: Für jeden Beitrag wählt es eine von drei Antworten und gibt jeder eine Wahrscheinlichkeit. Die Bewertung ist die Wahrscheinlichkeit der ersten Antwort („customer“) × 100. Leadhowl schickt eine Anfrage pro Beitrag.

1. Hol dir einen Schlüssel unter [console.typesafe.ai/keys](https://console.typesafe.ai/keys).
2. Panel → **Phrases** → **AI filter**: **Provider** „TypeSafe (Jev)“, Modell `jev-1.14.0`, Schlüssel einfügen.
3. Beschreibe unter **What you sell and to whom** das Geschäft in 2 bis 4 Sätzen: was du machst, wer Kunde ist, wer nicht.
4. Setze **Minimum score** und kreuze **on** an. Der Standard ist 60; weil Jevs Bewertung eine Wahrscheinlichkeit ist, passt ein niedrigerer Startwert (zum Beispiel 30) womöglich besser. Justiere ihn mit **Try a post**.

**What Jev sorts by.** Unter dieser Überschrift kannst du jede der drei Antworten in eigenen Worten beschreiben, in jeder Sprache. Ein leeres Feld behält den eingebauten Text (grau angezeigt).

| Antwort | Was du schreibst | Beispiel für einen Installateur |
|---|---|---|
| **Passes (counts as a lead)** | wer für dich ein Lead ist | „Der Verfasser hat eine undichte Leitung oder plant eine Renovierung und sucht einen Installateur, oder er fragt nach einer Empfehlung oder einem Preis.“ |
| **Rejected: an offer or an ad** | wer Werbung macht | „Der Verfasser bietet Installationsarbeiten an, verkauft Material oder sucht eine Stelle.“ |
| **Rejected: anything else** | alles andere | „Fragen zum Selbermachen, Ankündigungen der Gruppe, andere Themen.“ |

Tipps:

- Schreib konkret und aus Sicht des Verfassers („Der Verfasser sucht …“, „Der Verfasser bietet …“).
- Ordne Grenzfälle dort ein, wo du sie haben willst, zum Beispiel „eine Frage nur nach dem Preis zählt auch“.
- Prüf die Einstellungen mit **Try a post**: Füge einen echten Beitrag ein und schau dir die Bewertung an.
- Es kommen zu viele Anzeigen durch: Erhöhe den **Minimum score**. Gute Beiträge werden ausgeblendet: Senke ihn oder formuliere die erste Antwort genauer.

## Benachrichtigungen

Panel → **Alerts** → **Add channel**. Leg so viele Kanäle an, wie du willst. Jeder Kanal kann nur bestimmte Phrasen annehmen (keine angekreuzt = jede Phrase) und hat eine Mindeststufe (**Minimum**): **everything**, **possible and requests** oder **requests only**.

| Kanal | Was du einträgst |
|---|---|
| Telegram | Bot-Token von [@BotFather](https://t.me/BotFather), dann **Detect chat** (privater Chat oder Gruppe) |
| Discord | Webhook-URL des Kanals (Channel settings → Integrations → Webhooks) |
| Slack | URL eines Incoming Webhook |
| ntfy (Push aufs Handy) | Topic-URL, zum Beispiel `https://ntfy.sh/your-long-random-topic`, und ein Zugangstoken für ein geschütztes Topic |
| Webhook | beliebige URL; optional Name und Wert eines Headers (zum Beispiel für die Authentifizierung); siehe [Webhook-Payload](#webhook-payload) |
| OpenBot | URL und Signing-Secret einer Webhook-Routine auf [OpenBot](https://openbot.run); optional ein Event pro Scan |
| E-Mail (SMTP) | SMTP-Host, Port, TLS, Benutzer, Passwort, Absender, Empfänger; eine E-Mail pro Stapel von Leads |

Tokens, Webhook-URLs, das ntfy-Token, Header-Werte, Signing-Secrets und Passwörter werden verschlüsselt gespeichert und nie an den Browser zurückgeschickt.

**ntfy:** Auf einem öffentlichen ntfy-Server ist der Name des Topics der einzige Schutz. Wer ihn kennt, kann deine Benachrichtigungen lesen, und die enthalten den Namen des Verfassers und den Beitrag. Nimm einen langen, zufälligen Topic-Namen, ein geschütztes Topic mit Token oder deinen eigenen ntfy-Server.

**So sieht eine Nachricht aus** (Telegram, Discord, Slack; E-Mail nutzt denselben Text):

```
🔔 "recommend gas engineer" · Example Home Repairs Group
https://www.facebook.com/groups/example-home-repairs/posts/1111111111111111/

Alex Example: Can anyone recommend a gas engineer for a boiler service next week?
```

Der Text des Beitrags wird in diesen Nachrichten nach 700 Zeichen abgeschnitten (bei ntfy nach 3000). Eine E-Mail mit einem Lead hat den Betreff `Leadhowl: "<phrase>" · <group>`, eine mit mehreren `Leadhowl: <n> new leads`.

### Warteschlange für Benachrichtigungen

Jeder Lead wartet in einer Warteschlange pro Kanal, bis der Kanal ihn annimmt. Schlägt ein Kanal fehl (Host offline, falsches Token), werden seine Leads nach 1, 5, 15, 60 und 180 Minuten erneut versucht, danach alle 6 Stunden. Nach 8 fehlgeschlagenen Versuchen wird ein Lead aufgegeben, und ein Lead, der nach 24 Stunden immer noch nicht zugestellt ist, verfällt. Die Karte des Kanals zeigt, wie viele Leads warten und wie viele in den letzten 7 Tagen nicht zugestellt wurden.

### Wissen, wann es stehen bleibt

- **Stillstandsmeldung.** Wurde 3 Stunden lang keine Gruppe und keine Quelle gelesen (`LEADHOWL_STALL_HOURS`, 0 = aus), bekommt jeder aktivierte Kanal außer E-Mail eine kurze Nachricht und eine weitere („Leadhowl: reading again.“), sobald wieder gelesen wird. E-Mail-Kanäle bekommen keine Hinweise. Typische Ursachen: Alle Proxys ruhen oder sind ausgefallen, das tägliche Proxy-Limit ist aufgebraucht, Facebook zeigt jeder Adresse die Login-Seite.
- **Heartbeat.** Setze `LEADHOWL_HEARTBEAT_URL` auf eine Push-URL eines Uptime-Monitors (zum Beispiel [healthchecks.io](https://healthchecks.io) oder Uptime Kuma). Leadhowl ruft sie alle 5 Minuten auf, solange das Lesen funktioniert. Bleiben die Aufrufe aus, weil das Lesen stockt, die Datenbank nicht läuft oder der ganze Rechner aus ist, alarmiert dich dieser Monitor. Das ist die einzige Prüfung, die auch dann noch funktioniert, wenn der Server selbst nicht läuft.
- **`GET /healthz`** braucht kein Token und antwortet mit 200, solange die Datenbank antwortet und das Lesen nicht stockt, sonst mit 503. Richte einen Uptime-Monitor darauf. Der Health-Check von Docker selbst nutzt `/api/health` (nur Datenbank), und die Container starten von selbst neu (`restart: unless-stopped`).

### Webhook-Payload

Der Kanal **Webhook** schickt pro Lead einen `POST` mit `Content-Type: application/json`, dazu deinen optionalen Header. Dieser Kanal hat keine Signatur. Die Feldnamen bis einschließlich `timestamp` folgen dem Webhook von Groups Watcher, einem anderen Tool, das Facebook-Gruppen beobachtet, damit dafür gebaute Automatisierungen (n8n, Make, Zapier) weiter funktionieren; die übrigen sind Leadhowls eigene.

```json
{
  "message": "New post in Example Home Repairs Group",
  "data": {
    "group_name": "Example Home Repairs Group",
    "group_id": "example-home-repairs",
    "group_url": "https://www.facebook.com/groups/example-home-repairs/",
    "poster_name": "Alex Example",
    "poster_url": "https://www.facebook.com/alex.example",
    "post_url": "https://www.facebook.com/groups/example-home-repairs/posts/1111111111111111/",
    "post_id": "1111111111111111",
    "post_type": "regular_post",
    "body": "Can anyone recommend a gas engineer for a boiler service next week?",
    "images": [],
    "videos": [],
    "timestamp": "2026-12-15T09:41:07.000Z",
    "posted_at": "2026-12-15T09:32:00.000Z",
    "platform": "facebook",
    "phrase": "recommend gas engineer",
    "label": "High",
    "reason": "recommend, can anyone",
    "intent": "high",
    "intent_score": 4,
    "intent_reason": "request: recommend, can anyone"
  }
}
```

- `poster_url` ist der Profillink des Verfassers, wie er am Beitrag angezeigt wird, damit du siehst, wer gefragt hat, bevor du antwortest. Er ist leer, wenn beim Lesen keiner mitkam: bei Beiträgen aus den anderen Quellen und bei Beiträgen, die der Worker gelesen hat.
- `group_url` ist nur bei Facebook-Gruppen gefüllt. `group_id` ist die Facebook-Gruppen-ID oder `source:<n>` bei den anderen Quellen. `posted_at` ist `null`, wenn die Quelle keine Zeit liefert. `label` ist `High`, `Medium` oder `Low`.
- Stillstandsmeldungen kommen bei einem Webhook als `{ "message": "...", "data": { "type": "notice", "kind": "stalled", "timestamp": "..." } }` an (`kind` ist `stalled` oder `recovered`).

**OpenBot** bekommt dieselben Felder in einem signierten Event:

- `leadhowl.lead`: ein Lead. `data` enthält `lead_id`, die Felder oben, `ai_score` und `ai_reason`.
- `leadhowl.leads`: wenn **One event per scan with all new leads** angekreuzt ist, bis zu 100 Leads in einem Event: `data` ist `{ "count": n, "leads": [ ... ] }`.
- `leadhowl.notice`: Leadhowls eigene Meldungen (Stillstand, Wiederaufnahme, aufgebrauchtes Proxy-Limit): `data` ist `{ "kind": "...", "message": "..." }`.
- Das Event selbst ist `{ "type": "leadhowl.lead", "occurredAt": "<ISO time>", "data": { ... } }`.

Header, die mit jeder OpenBot-Anfrage gesendet werden:

| Header | Wert |
|---|---|
| `X-OpenBot-Timestamp` | Unix-Zeit in Sekunden |
| `X-OpenBot-Delivery-Id` | `leadhowl-`, gefolgt von 32 Hex-Zeichen, die aus den Lead-IDs abgeleitet sind; eine Wiederholung derselben Leads hat also dieselbe ID |
| `X-OpenBot-Signature` | `sha256=`, gefolgt vom HMAC-SHA256 als Hex-Zeichenfolge in Kleinbuchstaben über `<timestamp>.<delivery id>.<body>`, mit dem Signing-Secret als Schlüssel |

Antwortet der OpenBot-Host mit 429 oder 503, versucht Leadhowl es nach einer kurzen Pause einmal erneut; danach übernimmt die Warteschlange für Benachrichtigungen.

**Der eigene Webhook der Erweiterung** (Erweiterung ohne Server) schickt für jeden Gruppenscan, der neue Leads gefunden hat, einen einfacheren Body: `{ "event": "new_leads", "count": 1, "leads": [ ... ] }`, wobei jeder Lead `id`, `source`, `where`, `author`, `url`, `text`, `ts` und `foundAt` (Millisekunden seit 1970), `phrase`, `intent` (`score`, `grade`, `signals`), `status` und `note` hat. Er hat keine Signatur und keinen zusätzlichen Header.

## Weitere Quellen (Server)

Panel → **Sources** → **Add source**. Jede Quelle hat eigene Einstellungen und ein eigenes Intervall (**every … min**, Standard 15, mindestens 2). Treffer laufen durch dieselben Phrasen, Ausschlüsse, denselben KI-Filter und dieselben Benachrichtigungen. Der erste Abruf einer neuen Quelle füllt den Posteingang, ohne Benachrichtigungen zu senden. **Run now** liest eine Quelle sofort. `LEADHOWL_SOURCES=off` schaltet alle ab.

| Quelle | Was sie liest | Was sie braucht | Proxy-Pool |
|---|---|---|---|
| Reddit | neueste Beiträge in ausgewählten Subreddits oder die Reddit-Suche (innerhalb der Subreddits, falls angegeben) | eine App unter reddit.com/prefs/apps (Typ „script“): ihre ID und ihr Secret | ja |
| X (Twitter) | aktuelle Suche (letzte 7 Tage), Reposts werden übersprungen | ein Bearer-Token aus einem kostenpflichtigen Entwicklertarif auf developer.x.com (der kostenlose Tarif kann nicht suchen) | nein |
| Telegram | öffentliche Kanäle über ihre Webvorschau t.me/s/ | nichts; nur Kanäle mit öffentlichem Benutzernamen haben eine Vorschau | ja |
| Hacker News | Storys und Kommentare zu einer Suchanfrage (Algolia-Such-API) | nichts | nein |
| Mastodon | eine Hashtag-Timeline auf einer beliebigen Instanz | nichts | nein |
| Bluesky | Suche nach Beiträgen | dein Handle und ein App-Passwort (Settings → Privacy and security → App passwords), nie dein Hauptpasswort | nein |
| Lemmy | neueste Beiträge von Communitys und/oder Suche, beliebige Instanz | nichts | nein |
| Discourse | neueste Beiträge eines beliebigen öffentlichen Discourse-Forums | nichts | ja |
| Stack Exchange | neueste Fragen einer Seite, nach Tag und/oder Suche | nichts; ein optionaler kostenloser Schlüssel von stackapps.com hebt das Limit von 300 auf 10.000 Anfragen am Tag | nein |
| RSS / Atom | jeder Feed: Google Alerts, Foren, Blogs, Jobbörsen | die Feed-URL | ja |

**Reddit** wird ausschließlich über die offizielle API von Reddit gelesen. Prüf die Nutzungsbedingungen der Reddit Data API: Kommerzielle Nutzung kann eine Genehmigung von Reddit erfordern.

Anfragen an Reddit, Telegram, Lemmy, Discourse und RSS-Feeds geben sich mit dem User-Agent `Leadhowl/<version> (self-hosted social listening; +<source link>)` zu erkennen. Secrets von Quellen werden verschlüsselt gespeichert und nie an den Browser zurückgeschickt.

## Konten und der Worker (optional)

> [!CAUTION]
> Das ist der riskanteste Modus für das Konto. Eine Session, die du übergibst, bedeutet vollen Zugriff auf dieses Facebook-Konto. Rechne mit Aufforderungen zur erneuten Anmeldung und möglicherweise mit einem eingeschränkten oder gesperrten Konto. Nutze nur dein eigenes Konto.

Statt einen Browser auf deinem Computer offen zu halten, liest der **Worker** geschlossene Gruppen auf dem Server, in einem Headless-Browser:

```bash
docker compose --profile worker up -d --build
```

1. Panel → **Accounts** → **New Facebook account**: Gib ihm einen Namen und ein Land (zwei Buchstaben). Das Land entscheidet, welchen Proxy es zuerst bekommt.
2. Gib ihm Gruppen: Füge entweder geschlossene Gruppen unter **Groups** ein (sie werden automatisch einem Konto zugeteilt), oder füge Links in der Karte des Kontos ein und klicke auf **Add groups**.
3. In der Erweiterung, im Browserprofil, das bei diesem Facebook-Konto angemeldet ist: Unter **Alerts & settings → Leadhowl server**, verbunden mit dem Admin-Token, das Konto wählen und auf **Send Facebook session** klicken. Die Erweiterung liest die facebook.com-Cookies dieses Profils nur in diesem Moment und schickt sie nur an deinen Server. Der Server speichert sie verschlüsselt mit `LEADHOWL_SECRET`. Nutze HTTPS, wenn der Server nicht in deinem eigenen Netzwerk steht.
4. Der Worker fragt den Server alle 60 Sekunden nach fälligen Konten (jedes Konto standardmäßig alle 20 Minuten, frühestens alle 5), öffnet ihre Gruppen nacheinander (im Abstand von 4 Sekunden) und meldet die Beiträge wie jeder andere Collector.

**Proxy pro Konto.** Die Einstellung **Proxy** in der Karte des Kontos steht standardmäßig auf **sticky (same IP)**: Beim ersten Mal bekommt das Konto den am wenigsten genutzten funktionierenden Proxy, zuerst aus seinem eigenen Land, und behält ihn. Fällt dieser Proxy aus, zeigt das Konto „proxy down“ und pausiert, statt auf eine andere IP zu wechseln; es macht weiter, sobald der Proxy wieder funktioniert. **rotating** und **direct** sind die anderen Optionen. Ohne Proxys im Pool verbindet sich der Worker direkt.

**Wenn Facebook eine erneute Anmeldung verlangt,** zeigt das Konto „needs sign-in“ und hält an. Melde dich selbst in deinem Browser bei Facebook an und schick die Session erneut. Leadhowl gibt nie ein Passwort ein und bearbeitet nie Checkpoints.

**Sprache des Kontos.** Nutze Facebook auf Worker-Konten auf Englisch, Polnisch oder Deutsch: Der Worker klappt lange Beiträge auf, indem er auf „See more“ klickt, und er kennt diesen Button nur in diesen Sprachen. In anderen Sprachen bleiben lange Beiträge abgeschnitten, und Phrasen im verborgenen Teil werden übersehen.

Worker-Einstellungen (`.env`): `LEADHOWL_WORKER_PARALLEL` (Konten, die gleichzeitig gelesen werden, Standard 1), `LEADHOWL_POLL_SECONDS` (60), `LEADHOWL_SCROLLS` (wie oft jede Gruppenseite gescrollt wird, 2), `LEADHOWL_PAGE_DELAY_MS` (4000), `LEADHOWL_WORKER_NAME` (`worker`). Setze `LEADHOWL_WORKER_TOKEN`, um dem Worker ein eigenes Token zu geben: Dann kann nur der Worker entschlüsselte Sessions abrufen, das Admin-Token nicht mehr.

SOCKS5-Proxys mit Benutzername und Passwort funktionieren auch für den Worker: Der Browser kann sie nicht direkt nutzen, deshalb leitet der Worker sie über einen lokalen Proxy, der an 127.0.0.1 gebunden ist.

## Die Browser-Erweiterung

Die Erweiterung liest nur Facebook-Gruppen. Reddit, X und die anderen Quellen gibt es nur auf dem Server.

**Tabs:** **Inbox**, **Phrases & groups**, **Alerts & settings** und der Button **Scan now**.

**Einstellungen** (**Alerts & settings**):

| Einstellung | Standard | Was sie bewirkt |
|---|---|---|
| Scan automatically, every (minutes) | an, 20 | mindestens 5; Scans laufen nur, solange der Browser offen ist und der Computer nicht schläft |
| How far back (hours) | 72 | ältere Beiträge werden übersprungen, wenn die Seite ein Datum zeigt |
| Page scrolls | 3 | mehr Scrollen, mehr Beiträge pro Gruppe, längerer Scan |
| Windows scanning at once | 2 | 1 bis 4; mehr Fenster, schnellerer Durchlauf, mehr Verkehr von einem Konto |
| Where to open pages during a scan | eigenes Fenster im Hintergrund | die andere Option ist ein inaktiver Tab im aktuellen Fenster |
| Language | folgt dem Browser | Englisch oder Polnisch |

**Benachrichtigungen ohne Server:** Desktop-Benachrichtigungen (standardmäßig an), Telegram und ein Webhook; **Notify about** legt die Mindeststufe fest. **Daten:** **Export CSV**, **Export JSON (with settings)** (Tokens und die Webhook-Adresse werden weggelassen) und **Clear inbox**. Unten auf der Seite stehen die Version, die Lizenz, ein Link zum Quellcode und der Hinweis, dass Leadhowl mit den Plattformen nicht verbunden ist.

### Berechtigungen der Erweiterung

| Berechtigung oder Host | Wofür | Wann sie genutzt wird |
|---|---|---|
| `storage`, `unlimitedStorage` | Einstellungen, der lokale Posteingang und der Postausgang für den Server | immer |
| `alarms` | der Scan-Timer | wenn automatische Scans an sind |
| `notifications` | Desktop-Benachrichtigungen | wenn ein neuer Lead gefunden wird und Desktop-Benachrichtigungen an sind |
| `tabs`, `scripting` | Gruppenseiten im Scan-Fenster öffnen und die Beiträge darauf lesen | während eines Scans und für **Fetch my groups from Facebook** |
| `cookies` | die facebook.com-Cookies dieses Profils lesen | nur wenn du auf **Send Facebook session** klickst, und nur an deinen Server gesendet |
| `https://*.facebook.com/*` | Gruppenseiten lesen | während eines Scans |
| `https://api.telegram.org/*` | Telegram-Benachrichtigungen senden | wenn ein Telegram-Bot eingerichtet ist |
| `http://localhost/*`, `http://127.0.0.1/*` | einen Leadhowl-Server auf diesem Computer erreichen | wenn die Erweiterung mit so einem Server verbunden ist |
| optional `https://*/*`, `http://*/*` | deinen Server oder Webhook unter einer anderen Adresse erreichen | nie als Ganzes erteilt: Der Browser fragt für jede Adresse (Origin) einzeln, wenn du einen Server verbindest oder einen Webhook einträgst |

## Tokens und API

| Token | Wer es nutzt | Was es aufrufen darf |
|---|---|---|
| `LEADHOWL_API_TOKEN` (Admin) | du, im Panel; Skripte | alles, außer den Worker-Routen, sobald ein Worker-Token gesetzt ist |
| `LEADHOWL_COLLECTOR_TOKEN` (optional) | Browser-Erweiterungen | nur `POST /api/ingest` und `GET /api/whoami` |
| `LEADHOWL_WORKER_TOKEN` (optional) | der Worker | `POST /api/ingest`, `GET /api/whoami`, `POST /api/worker/claim`, `POST /api/worker/report` |

- Die eingeschränkten Tokens müssen mindestens 24 Zeichen lang sein und sich vom Admin-Token unterscheiden, sonst startet der Server nicht.
- Schick das Token als `Authorization: Bearer <token>`. Nach 10 falschen Tokens von einer Adresse innerhalb von 10 Minuten wartet jeder weitere falsche Versuch 2 Sekunden. Ein richtiges Token wird nie verzögert.
- Ohne Token erreichbar: `GET /api/health` (Datenbankprüfung, Version und Quellcode-Link: `{"ok":true,"name":"leadhowl","version":"0.1.0","source":"..."}`), `GET /healthz` (siehe [Wissen, wann es stehen bleibt](#wissen-wann-es-stehen-bleibt)) und die statischen Dateien des Panels.

Wichtigste Routen (Admin-Token, sofern nicht anders angegeben):

| Methode | Route | Was sie tut |
|---|---|---|
| `GET` | `/api/leads?status=new` | Posteingang: `new`, `saved`, `contacted`, `hidden` oder `all`; liefert die neuesten 300 mit diesem Status |
| `PATCH` | `/api/leads/:id` | `status` und/oder `note` setzen |
| `DELETE` | `/api/leads/:id` | einen Lead endgültig löschen (siehe [Deine Daten](#deine-daten)); `404`, wenn es keinen solchen Lead gibt |
| `GET`, `PUT` | `/api/settings` | Phrasen, Ausschlüsse, Gruppeneinstellungen, Alter der Beiträge, Aufbewahrung von Leads, KI-Filter (Schlüssel nur schreibbar) |
| `GET`, `POST` | `/api/public-groups` | die Gruppenliste; `POST { "links": [...] }` oder `{ "groups": [{ "link": "...", "name": "..." }] }`, bis zu 5000 |
| `PATCH` | `/api/public-groups/:id` | eine Gruppe pausieren oder fortsetzen, das Konto wählen, das sie liest |
| `GET` | `/api/public-groups/health` | der Alert time check |
| `POST` | `/api/public-groups/test` | eine Gruppe sofort lesen, ohne zu speichern: `{ "link": "..." }` |
| `GET`, `POST` | `/api/proxies` | der Proxy-Pool; `POST { "proxies": ["host:port:user:pass"], "country": "GB", "label": "..." }` |
| `PATCH`, `DELETE` | `/api/proxies/:id` | ein Proxy ändern oder entfernen |
| `POST` | `/api/proxies/check`, `/api/proxies/:id/check` | Health-Check sofort |
| `GET`, `POST` | `/api/channels` | Benachrichtigungskanäle (Secrets nur schreibbar); `POST /api/channels/:id/test` sendet einen Test |
| `PATCH`, `DELETE` | `/api/channels/:id` | einen Kanal ändern oder entfernen |
| `GET`, `POST` | `/api/sources` | weitere Quellen; `POST /api/sources/:id/test` (nur lesen), `/run` (lesen, speichern, benachrichtigen) |
| `PATCH`, `DELETE` | `/api/sources/:id` | eine Quelle ändern oder entfernen |
| `GET`, `POST` | `/api/accounts` | Konten für den Worker; `PUT /api/accounts/:id/session` nimmt eine Session entgegen |
| `PATCH`, `DELETE` | `/api/accounts/:id` | ein Konto ändern oder entfernen |
| `POST` | `/api/ai/test`, `/api/ai/models` | einen Beispielbeitrag bewerten; die Modelle auflisten, die ein Schlüssel nutzen kann |
| `GET` | `/api/stats/latency?days=7` | Zeiten Beitrag → gefunden → Benachrichtigung pro Quelle (1 bis 90 Tage) |
| `GET` | `/api/collectors`, `/api/targets` | welche Collectors gemeldet haben, welche Gruppen und Quellen gelesen wurden |
| `POST` | `/api/ingest` | Admin-, Collector- oder Worker-Token. Collectors schicken Rohbeiträge: `{ "collector", "platform", "target": { "externalId", "name" }, "posts": [{ "id", "url", "text", "author", "authorUrl", "where", "ts" }] }`, bis zu 500 Beiträge und 1 MiB JSON pro Anfrage; der Server gleicht ab, speichert und benachrichtigt |

## Konfigurationsreferenz

Alles in `.env`; `.env.example` listet jede Einstellung mit ihrem Standardwert. Die Variablen, die nur Tests verwenden (`TEST_DATABASE_URL`, `LEADHOWL_FACEBOOK_URL`, `LEADHOWL_COOKIE_DOMAIN`), sind in [CONTRIBUTING.md](CONTRIBUTING.md) beschrieben. In Docker werden die Variablen einzeln an die Container übergeben (siehe `docker-compose.yml`), nicht als ganze Datei.

| Variable | Standard | Was sie bewirkt |
|---|---|---|
| `POSTGRES_PASSWORD` | (Pflicht für Docker) | Datenbankpasswort, wird beim ersten Anlegen der Datenbank gesetzt |
| `DATABASE_URL` | (Pflicht bei nativem Betrieb) | `postgres://leadhowl:<password>@localhost:5432/leadhowl` für den nativen Betrieb; Docker baut sich seine eigene |
| `LEADHOWL_DB_PORT` | `5432` | Docker: der Port auf 127.0.0.1, auf dem Postgres veröffentlicht wird |
| `LEADHOWL_SECRET` | (Pflicht) | Schlüssel für gespeicherte Secrets; mindestens 24 Zeichen, kein Platzhalter |
| `LEADHOWL_API_TOKEN` | (Pflicht) | Admin-Token; mindestens 24 Zeichen, kein Platzhalter |
| `LEADHOWL_COLLECTOR_TOKEN` | leer | Token, das nur Beiträge einliefern darf |
| `LEADHOWL_WORKER_TOKEN` | leer | Token für den Worker; ist es gesetzt, kann nur er entschlüsselte Sessions abrufen |
| `PORT` | `8787` | Docker: der Port des Panels auf diesem Computer. Nativ: der Port, auf dem der Server lauscht |
| `LEADHOWL_BIND` | `127.0.0.1` | Docker: die Adresse, auf der das Panel veröffentlicht wird |
| `HOST` | `127.0.0.1` | nativer Betrieb: die Adresse, auf der der Server lauscht (das Docker-Image setzt im Container `0.0.0.0`) |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` oder `silent` |
| `LEADHOWL_PUBLIC_SCAN` | `on` | `off` schaltet das Lesen offener Gruppen ab |
| `LEADHOWL_SOURCES` | `on` | `off` schaltet die weiteren Quellen ab |
| `LEADHOWL_PROXY_CHECK_MINUTES` | `10` | Minuten zwischen den Health-Checks der Proxys; `0` = aus |
| `LEADHOWL_PROXY_CHECK_URL` | `https://www.gstatic.com/generate_204` | Adresse, die zur Prüfung über jeden Proxy abgerufen wird |
| `LEADHOWL_STALL_HOURS` | `3` | Stunden ohne jeden Abruf bis zur Stillstandsmeldung; `0` = aus |
| `LEADHOWL_HEARTBEAT_URL` | leer | URL, die alle 5 Minuten aufgerufen wird, solange das Lesen funktioniert |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, `XAI_API_KEY`, `OPENROUTER_API_KEY`, `TYPESAFE_API_KEY` | leer | Schlüssel der KI-Anbieter (können auch im Panel eingefügt werden) |
| `LEADHOWL_AI_CLI` | `off` | `on` erlaubt den KI-Anbieter über die Kommandozeile; nur bei nativer Installation |
| `LEADHOWL_WORKER_NAME` | `worker` | der Name des Workers in der Liste der Collectors |
| `LEADHOWL_WORKER_PARALLEL` | `1` | Konten, die der Worker gleichzeitig liest |
| `LEADHOWL_POLL_SECONDS` | `60` | Sekunden zwischen den Anfragen des Workers nach fälligen Konten |
| `LEADHOWL_SCROLLS` | `2` | wie oft der Worker jede Gruppenseite scrollt |
| `LEADHOWL_PAGE_DELAY_MS` | `4000` | Pause zwischen zwei Gruppen eines Kontos |
| `LEADHOWL_SERVER_URL` | `http://server:8787` | die Adresse des Servers aus Sicht des Workers; ein nativer Worker braucht zum Beispiel `http://localhost:8787` |
| `CHROMIUM_PATH` | leer | nativer Betrieb des Workers und Browser-Tests des Workers: Pfad zu einer Chrome- oder Chromium-Binärdatei |
| `LEADHOWL_SOURCE_URL` | `https://github.com/adrian-wulf/leadhowl` | Link zum Quellcode der Version, die du betreibst; wird in der Fußzeile des Panels und unter `/api/health` angezeigt und im User-Agent der Quellen mitgeschickt. Lass ihn auf deinen Fork zeigen, wenn du eine veränderte Version betreibst |

In Docker bekommt der Worker `LEADHOWL_WORKER_TOKEN`, falls gesetzt, sonst das Admin-Token, als sein eigenes `LEADHOWL_API_TOKEN`.

## Deine Daten

**Was wo gespeichert wird:**

| Daten | Wo | Wie lange |
|---|---|---|
| Leads: Text des Beitrags, Link, Gruppenname, Name und Profillink des Verfassers, passende Phrase, Absichtseinstufung, KI-Bewertung und Begründung, Status, deine Notiz, Zeitpunkte | die Postgres-Datenbank des Servers (Docker-Volume `db`) | für immer, außer du setzt **Delete leads after … days** oder löschst sie |
| Gruppen und Quellen: IDs, Namen, Lesestatus, die IDs der letzten 100 gesehenen Beiträge pro Gruppe | die Datenbank | bis du sie entfernst |
| Einstellungen: Phrasen, Ausschlüsse, Kanaleinstellungen, Proxys, Konten | die Datenbank | bis du sie entfernst |
| Secrets: Proxy-Passwörter, Secrets von Kanälen und Quellen, KI-Schlüssel, Facebook-Sessions | die Datenbank, verschlüsselt mit `LEADHOWL_SECRET` (AES-256-GCM) | bis du sie entfernst |
| Kennungen gelöschter Leads | die Datenbank: nur ein SHA-256-Hash der Lead-ID | unbegrenzt |
| Erweiterung: Einstellungen (einschließlich Telegram-Token, Webhook-Adresse und Server-Token, unverschlüsselt), ihr Posteingang und Beiträge, die auf einen nicht erreichbaren Server warten (bis zu 100 Stapel) | der Erweiterungsspeicher des Browsers, in diesem Profil | bis du den Posteingang leerst oder die Erweiterung entfernst |

**Was deinen Server verlässt:** Benachrichtigungskanäle bekommen den Beitrag, seinen Link, den Gruppennamen, den Namen des Verfassers und, bei Webhooks und OpenBot, den Profillink des Verfassers. Der KI-Anbieter bekommt den Gruppennamen, die passende Phrase und den Text des Beitrags, nicht den Verfasser. Anfragen über einen Proxy laufen über deinen Proxy-Anbieter. An die Autoren von Leadhowl wird nichts gesendet.

**Aufbewahrung.** **Groups** → **Alert time check** → **Delete leads after … days (0 = never)** (Standard 0, bis 3650). Einmal pro Stunde und beim Start löscht der Server Leads, die älter als diese Frist sind und noch unter **New** oder **Hidden** stehen. Leads unter **Saved** und **Contacted** bleiben, bis du sie selbst löschst.

**Einen Lead löschen.** Klicke im Posteingang auf **Delete**, dann auf **Really delete?**. Oder ruf `DELETE /api/leads/<id>` auf (die ID sieht aus wie `facebook:<post id>`; URL-kodiere sie). Der Lead und seine Benachrichtigungen in der Warteschlange werden entfernt. Übrig bleibt nur ein SHA-256-Hash der Lead-ID, damit derselbe Beitrag nicht erneut gespeichert oder gemeldet wird, wenn ein Collector ihn später sieht; kein Text, Name, Link oder Gruppenname bleibt erhalten. Ein Lead, der direkt in der Datenbank gelöscht wird (mit `psql`), hinterlässt keinen solchen Hash; dieser Beitrag kann also zurückkommen.

**Herausfinden, was du über eine Person gespeichert hast.** Der Posteingang zeigt die neuesten 300 Leads pro Status, und sein Suchfeld durchsucht Text des Beitrags, Gruppenname und Notiz dieser Leads, nicht den Namen des Verfassers. Um Leads nach Verfasser zu finden, frag die Datenbank ab, zum Beispiel:

```bash
docker compose exec db psql -U leadhowl -c "SELECT id, found_at, where_name FROM leads WHERE author ILIKE '%Alex Example%'"
```

Lösch sie dann über das Panel oder mit `DELETE /api/leads/<id>`, damit der Hash gespeichert wird.

### Backup

```bash
docker compose exec -T db pg_dump -U leadhowl leadhowl > ~/leadhowl-backup.sql
```

Bewahre `.env` zusammen mit dem Backup auf: Ohne dasselbe `LEADHOWL_SECRET` lassen sich die darin gespeicherten Secrets nicht lesen. Zum Wiederherstellen in eine frische Installation startest du nur die Datenbank (`docker compose up -d db`), dann `docker compose exec -T db psql -U leadhowl leadhowl < ~/leadhowl-backup.sql`, dann `docker compose up -d`.

### Aktualisieren

Mach vorher ein Backup: Datenbankmigrationen laufen beim Start automatisch und nur vorwärts; eine aktualisierte Datenbank funktioniert also nicht mit einer älteren Version.

```bash
git pull
docker compose up -d --build
# wenn du den Worker betreibst:
docker compose --profile worker up -d --build
```

Ohne `--build` läuft in Docker weiter das alte Image. Für die Erweiterung: `npm run build:extension`, dann in `chrome://extensions` auf der Karte der Erweiterung auf den Button zum Neuladen klicken (oder die ZIP-Datei des neuen Releases laden).

### Deinstallieren und alles löschen

```bash
docker compose --profile worker down -v --rmi local
```

Das stoppt die Container und löscht das Datenbank-Volume (jeden Lead, jede Einstellung und jedes Secret) sowie die aus diesem Ordner gebauten Images. Lösch danach den Ordner, einschließlich `.env`. Entferne die Erweiterung in `chrome://extensions`; damit wird ihr Speicher gelöscht. **Clear inbox** in der Erweiterung löscht nur ihre Leads.

### LEADHOWL_SECRET ändern

Jedes gespeicherte Secret ist mit `LEADHOWL_SECRET` verschlüsselt. Ändert sich der Wert (zum Beispiel, weil `.env` aus `.env.example` neu erstellt und die Datenbank behalten wurde), lassen sich diese Secrets nicht mehr lesen. Das Panel zeigt dann beim betroffenen Kanal, Proxy, Konto oder bei der betroffenen Quelle „A stored secret cannot be read: was LEADHOWL_SECRET changed? Put the old value back, or enter this secret again.“ und auf der KI-Karte „The saved API key cannot be read“. Leads werden weiterhin gelesen und gespeichert; Kanäle mit unlesbarem Secret behalten ihre Leads in der Warteschlange (bis zu 24 Stunden), und die anderen Kanäle stellen weiter zu.

Es gibt zwei Wege, das zu beheben: Trag den alten Wert wieder in `.env` ein und führe `docker compose up -d` aus, oder gib jedes Secret neu ein (Kanal-Tokens, Proxy-Zeilen, KI-Schlüssel, Secrets von Quellen und **Send Facebook session** für jedes Konto).

## Fehlerbehebung

| Was du siehst | Was du tun kannst |
|---|---|
| Gruppen zeigen „login page — add proxies“ oder „login page — Facebook rejected the proxies“, oder es erscheint der Fehler „all proxies are resting after Facebook login walls“ | Facebook zeigt diesen Adressen seine Login-Seite. Jede ruht 30 Minuten und wird dann erneut versucht. Füge rotierende Residential-Proxys hinzu, lies weniger Gruppen (**Groups watched at once**) oder seltener (**every … min**). Meldet das Panel „Facebook rejected every proxy“, handelt es sich fast sicher um Datacenter-Proxys. |
| „Today's proxy transfer limit (… MB) is used up“ oder der Fehler „daily proxy transfer limit reached“ | Die Meldung im Panel heißt, dass das ganze Tageslimit verbraucht ist: Bis Mitternacht UTC werden Gruppen nur von der eigenen IP des Servers gelesen. Der Fehler allein heißt, dass die Verteilung über den Tag den Rest des Limits zurückhält; jede Stunde wird ein weiterer Teil frei. Erhöhe **Proxy transfer limit per day**, verringere die Zahl der Gruppen oder verlängere das Intervall. |
| Anmeldung: „The server rejected this token.“ | Nutze genau das `LEADHOWL_API_TOKEN` aus `.env`. Wenn du `.env` geändert hast, führe `docker compose up -d` aus, damit der Container den neuen Wert bekommt. |
| Anmeldung: „This token only sends posts to the server (collector or worker token). The panel needs the admin token, LEADHOWL_API_TOKEN.“ | Melde dich mit dem Admin-Token (`LEADHOWL_API_TOKEN`) an. Die eingeschränkten Tokens können das Panel nicht öffnen. |
| Anmeldung: „Cannot reach the server.“ | Prüf, ob der Server läuft (`docker compose ps`) und auf `curl http://localhost:8787/api/health` antwortet. |
| Erweiterung: „This token can only send posts. Handing over a session needs the admin token.“ | Um auf **Send Facebook session** zu klicken, verbinde die Erweiterung für diesen Schritt mit dem Admin-Token und wechsle danach zurück zum Collector-Token. |
| „A stored secret cannot be read: was LEADHOWL_SECRET changed?…“ | Siehe [LEADHOWL_SECRET ändern](#leadhowl_secret-ändern). |
| Scan der Erweiterung: „the scan window was covered, so the page loaded only its first posts“ | Lass das Scan-Fenster während der Scans zumindest teilweise sichtbar. |
| `docker compose up` schlägt fehl, weil Port 5432 oder 8787 schon belegt ist | Setze `LEADHOWL_DB_PORT` (Datenbank) oder `PORT` (Panel) in `.env` auf einen freien Port. |
| Der Server beendet sich beim Start mit „… is too short“ oder „… looks like a placeholder“ | Erzeuge den Wert mit `openssl rand -hex 32` und trag ihn in `.env` ein. |
| Eine Gruppe zeigt „closed — add an account that is a member“ | Die Gruppe ist geschlossen. Füge ein Worker-Konto hinzu, das Mitglied ist (siehe [Konten und der Worker](#konten-und-der-worker-optional)), oder lies sie mit der Erweiterung. |
| Ein Konto zeigt „needs sign-in“ | Melde dich selbst im Browser bei Facebook an und klicke dann erneut auf **Send Facebook session**. |

## Funktionen

- Der Server liest offene Facebook-Gruppen ohne Konto, mit Proxy-Pool, rotierenden Gateways, Health-Checks, einem täglichen Limit für das Proxy-Datenvolumen, das über den Tag verteilt wird, und seltenerem Lesen ruhiger Gruppen.
- Eine Gruppenliste für offene und geschlossene Gruppen: CSV-Import, automatische Zuteilung geschlossener Gruppen an Mitgliedskonten, Probezeit und automatisches Entfernen, eine nach Namen geordnete Warteschlange, Alert time check und Latenzstatistik.
- Optionaler Worker für geschlossene Gruppen: Headless-Browser, aus der Erweiterung übergebene Session, ein fester Proxy pro Konto, Pause statt IP-Wechsel.
- Weitere Quellen auf dem Server: Reddit, X, Telegram-Kanäle, Hacker News, Mastodon, Bluesky, Lemmy, Discourse, Stack Exchange, RSS/Atom.
- Phrasenabgleich, der zusätzliche Wörter, beliebige Wortreihenfolge und Wortendungen toleriert; Ausschlüsse; regelbasierte Absichtseinstufung (Englisch, Polnisch, Deutsch).
- Optionaler KI-Filter mit vielen Anbietern, einem lokalen Modell oder einem Kommandozeilen-Tool.
- Benachrichtigungen an Telegram, Discord, Slack, ntfy, E-Mail, Webhooks und OpenBot-Routinen, jeweils mit eigenen Phrasen und eigener Mindeststufe; eine Warteschlange mit Wiederholungsversuchen; Stillstandsmeldungen, Heartbeat, `/healthz`.
- Posteingang mit Status, Notizen, Löschen und automatischer Aufbewahrungsfrist; gelöschte Beiträge kommen nicht zurück.
- Drei Token-Rollen, verschlüsselt gespeicherte Secrets, Startverweigerung bei schwachen Secrets, Panel standardmäßig nur auf 127.0.0.1 veröffentlicht.
- Browser-Erweiterung, die allein oder als Collector für den Server funktioniert.
- Panel und Erweiterung auf Englisch und Polnisch. Version und Quellcode-Link im Panel, in der Erweiterung und unter `/api/health`.

## Roadmap

Offene Punkte, ohne feste Reihenfolge und ohne Termine: Das sind Ideen, keine Zusagen. Vorschläge und Diskussion gehören in die [GitHub-Issues](https://github.com/adrian-wulf/leadhowl/issues).

- Posteingang des Servers: Blättern über die neuesten 300 hinaus, Suche über alle Leads, Export.
- Konfigurierbare Absichtsregeln statt eingebauter Listen.
- Der Worker liest die in die Seite eingebetteten Beitragsdaten, wie es die Erweiterung tut, damit lange Beiträge nicht von der Beschriftung eines Buttons abhängen.
- Deutsche Benutzeroberfläche.

## Aufbau des Repositorys

```
apps/server        API, Web-Panel (public/), Scanner, Quellen, Postgres-Migrationen
apps/extension     Browser-Erweiterung (allein oder als Collector)
apps/worker        optionaler Leser auf dem Server (Headless-Chromium)
packages/core      gemeinsamer Code: Phrasenabgleich, Absichtseinstufung, Auslesen von Seiten, Proxy-Pool, Benachrichtigungsversand
scripts/           Build-Hilfen (build-extension.mjs)
```

`npm test` führt die Tests aller Pakete aus. Einrichtung, Tests und Regeln für Änderungen: [CONTRIBUTING.md](CONTRIBUTING.md). Sicherheitsmeldungen: [SECURITY.md](SECURITY.md).

## Rechtliche Hinweise und verantwortungsvolle Nutzung

Dieser Abschnitt ist bewusst in einfacher Sprache gehalten. Er ist keine Rechtsberatung. Wenn dein Geschäft von diesem Tool abhängt, frag eine Anwältin oder einen Anwalt in deinem Land.

### Was Leadhowl nicht tut

- Es veröffentlicht nichts, kommentiert nicht, reagiert nicht, tritt keinen Gruppen bei und verschickt keine Nachrichten, auf keiner Plattform.
- Es löst keine CAPTCHAs, bearbeitet keine Facebook-Checkpoints und automatisiert keine Anmeldungen. Ein Worker-Konto, das zur erneuten Anmeldung aufgefordert wird, hält an („needs sign-in“), bis du dich selbst anmeldest und eine neue Session übergibst.
- Es hat keine Funktionen für gefälschte, gekaufte oder gemietete Konten.
- Es ruft über den gefundenen Beitrag hinaus nichts über Personen ab. Name und Profillink des Verfassers stammen aus dem Beitrag selbst.

### Was Leadhowl tut

- **Offene Facebook-Gruppen (Server).** Es ruft öffentliche Gruppenseiten ohne Session ab, mit einem browserähnlichen User-Agent und browserähnlichen Request-Headern. Bekommt eine Adresse die Login-Seite von Facebook, lässt Leadhowl diese Adresse 30 Minuten ruhen und macht über deine anderen Proxys weiter (bis zu drei Versuche pro Gruppenabruf) und, je nach deinen Einstellungen, über die eigene IP des Servers. Ein rotierendes Gateway vergibt pro Anfrage eine neue Adresse und ruht nicht. Wie oft und wie viel es liest (Intervall, parallele Abrufe, Zahl der Gruppen, tägliches Proxy-Limit), legst du fest.
- **Browser-Erweiterung.** Sie öffnet Gruppenseiten in deinem Browser, angemeldet mit deinem Konto, und liest die Beiträge darauf.
- **Worker.** Er öffnet Gruppenseiten in einem Headless-Browser mit den Session-Cookies, die du übergeben hast, über einen festen Proxy pro Konto, wenn du Proxys hast.
- Die Nutzungsbedingungen von Meta verbieten es, ohne Erlaubnis von Meta Daten von Facebook mit automatisierten Mitteln zu erheben. Alle drei Wege tun das. Es gibt dafür keine offizielle API, und Meta hat es nicht genehmigt.

### Die anderen Quellen

- **Offizielle APIs mit deinen Zugangsdaten:** Reddit (ID und Secret deiner App), X (dein Bearer-Token), Bluesky (dein Handle und App-Passwort). Die API von Stack Exchange funktioniert mit einem optionalen Schlüssel.
- **Öffentliche Endpunkte ohne Schlüssel:** Hacker News (Such-API von Algolia), Mastodon-Hashtag-Timelines, Lemmy, Discourse-Foren, RSS/Atom-Feeds und Stack Exchange ohne Schlüssel.
- **Telegram:** öffentliche Vorschauseiten von Kanälen (t.me/s/…), als HTML gelesen, nicht über eine API.
- Leadhowl liest sie in dem Intervall, das du einstellst. Die Limits und Nutzungsbedingungen jedes Dienstes und die Regeln jeder Website einzuhalten, liegt bei dir. Die Nutzungsbedingungen der Reddit Data API können für kommerzielle Nutzung eine Genehmigung verlangen.

### Was passieren kann

- Facebook kann deine IP-Adressen sperren, ein Konto, das du mit Leadhowl nutzt, einschränken oder dauerhaft sperren und dir oder deiner Firma eine Unterlassungsaufforderung schicken oder rechtliche Schritte einleiten.
- Das Lesen öffentlicher Seiten kann jederzeit aufhören zu funktionieren: Es hängt davon ab, wie Facebook seine Seiten aufbaut, nicht von einem Vertrag.
- Proxy-Anbieter haben eigene Nutzungsbedingungen; manche verbieten diese Nutzung.

### Personenbezogene Daten

- Beiträge enthalten personenbezogene Daten: Namen, Profillinks, was Menschen geschrieben haben. Wenn du Leadhowl betreibst, entscheidest **du**, warum und wie diese Daten verarbeitet werden; nach der DSGVO (und ähnlichen Gesetzen) bist also du der Verantwortliche, nicht die Autoren dieser Software. Die Autoren von Leadhowl betreiben deine Instanz nicht und verfügen über keine ihrer Daten.
- Daraus ergeben sich Pflichten:
  - **Eine Rechtsgrundlage** für das Erheben und Verwenden der Daten.
  - **Datenminimierung:** Beobachte nur, was du brauchst. Enge Phrasen, Ausschlüsse, die Altersgrenze für Beiträge und der KI-Filter halten die gespeicherte Menge klein.
  - **Aufbewahrung:** Bewahre Leads nur so lange auf, wie du sie brauchst. Setze **Delete leads after … days**; einzelne Leads löschst du mit **Delete**. Siehe [Deine Daten](#deine-daten).
  - **Anfragen beantworten:** Menschen können fragen, was du über sie gespeichert hast, oder verlangen, dass du es löschst. [Deine Daten](#deine-daten) zeigt, wie du ihre Leads findest und löschst.
  - **Sorgfalt bei der Weitergabe von Leads** an andere Dienste: eine Chat-App, einen KI-Anbieter, einen Bot. Jeder Kanal und jeder Anbieter bekommt die Daten, die unter [Deine Daten](#deine-daten) aufgeführt sind.
- Geschlossene Gruppen sind nicht öffentlich. Was du dort über dein Konto liest, sind trotzdem personenbezogene Daten anderer Menschen.

### Hausregeln dieses Projekts

- **Nur lesen und benachrichtigen.** Leadhowl bekommt keine Funktionen zum Posten, Kommentieren, Reagieren, Beitreten oder Nachrichtenschreiben.
- **Öffentliche Beiträge oder Gruppen, in denen du Mitglied bist.** Nutze es nicht, um in Communitys zu gelangen, die dich nicht hineingelassen haben.
- **Nur Konten, die dir gehören.** Keine gekauften, gemieteten, geliehenen oder gefälschten Konten.
- **Übertreib es nicht.** Je mehr Gruppen und je kürzer das Intervall, desto mehr Anfragen gehen an Facebook und desto schneller reagiert es. Setze ein tägliches Proxy-Limit und eine Zahl gleichzeitig beobachteter Gruppen.
- **Antworte wie ein Mensch.** Ein Lead ist ein Mensch, der um Hilfe gebeten hat. Antworte selbst, einmal, dort, wo gefragt wurde. Bau darauf keine Massennachrichten oder automatisierte Kontaktaufnahme auf.
- **Kein Profiling.** Nutze es nicht, um einzelne Personen zu verfolgen oder Dossiers über Menschen anzulegen.

### Marken

Facebook und Meta sind Marken der Meta Platforms, Inc. Alle anderen Produktnamen und Marken gehören ihren jeweiligen Inhabern; sie werden hier nur beschreibend verwendet, und daraus folgt keine Unterstützung oder Empfehlung.

### Kontakt

Plattformen, Rechteinhaber und Menschen, die Fragen zu ihren Daten haben, können ein [Issue](https://github.com/adrian-wulf/leadhowl/issues) eröffnen (bitte ohne personenbezogene Daten darin) oder das private Formular im Tab **Security** des Repositorys → **Report a vulnerability** nutzen ([direkter Link](https://github.com/adrian-wulf/leadhowl/security/advisories/new)). Anfragen zu Daten, die in einer bestimmten Leadhowl-Instanz gespeichert sind, gehen an den Betreiber dieser Instanz.

### Keine Gewährleistung

Leadhowl wird ohne jede Gewährleistung bereitgestellt, und seine Autoren haften weder für das, was du damit tust, noch für das, was mit deinen Konten, IP-Adressen oder deinem Geschäft passiert (Abschnitte 15 und 16 der [Lizenz](LICENSE)).

## Lizenz

Leadhowl steht unter der GNU Affero General Public License, version 3 only (AGPL-3.0-only). Siehe [LICENSE](LICENSE).

Copyright (C) 2026 Wulf Code it

Du darfst es nutzen, untersuchen, ändern und weitergeben. Wenn du eine veränderte Version für andere Menschen über ein Netzwerk betreibst, musst du ihnen den Quellcode dieser Version anbieten: Setze `LEADHOWL_SOURCE_URL` auf den Quellcode deiner Version (die Fußzeile des Panels und `/api/health` zeigen ihn an), und ändere in der Erweiterung `SOURCE_URL` oben in `apps/extension/ui/app.js`. Leadhowl wird ohne Gewährleistung bereitgestellt.
