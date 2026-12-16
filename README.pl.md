# Leadhowl

[English](README.md) · **Polski** · [Deutsch](README.de.md)

Powiadomienia o leadach z grup na Facebooku, Reddita i innych społeczności, na Twoim własnym serwerze. Gdy ktoś pyta o to, co sprzedajesz, dostajesz powiadomienie. Tylko odczyt, open source.

W Leadhowl wpisujesz frazy, które napisaliby Twoi klienci („czy ktoś poleci gazownika”, „szukam księgowej”), oraz grupy i społeczności do obserwowania. Leadhowl czyta nowe posty, porównuje je z Twoimi frazami, ocenia, czy autor o coś pyta, czy się reklamuje, może dać je do oceny modelowi AI i wysyła dopasowania na Telegram, Discord, Slack, ntfy, e-mail albo webhook. Otwierasz post i odpisujesz sam.

Autor: [Wulf Code it](https://wulf-code.eu).

> [!WARNING]
> **Przeczytaj, zanim zainstalujesz.** Leadhowl nie jest powiązany z firmą Meta, Facebookiem ani żadną inną platformą, którą czyta, nie jest też przez nie popierany. Automatyczne czytanie Facebooka, z kontem lub bez, **łamie regulamin Facebooka**, a zależnie od tego, gdzie mieszkasz i co robisz z postami, może też łamać prawo (na przykład przepisy o ochronie danych, takie jak RODO). Używasz go na własne ryzyko i sam odpowiadasz za to, jak go używasz. Szczegóły: [Nota prawna](#nota-prawna-i-odpowiedzialne-używanie).

> **Stan: wersja 0.1, wczesna.** Grupy na Facebooku działają w pełni na serwerze (grupy otwarte bez konta, zamknięte przez konto członka) i przez rozszerzenie przeglądarki. Leadhowl nie był jeszcze testowany na dużą skalę.

**Leadhowl tylko czyta. Nigdy nie publikuje, nie komentuje, nie reaguje, nie dołącza do grup i do nikogo nie pisze.**

## Spis treści

- [Kto co czyta](#kto-co-czyta)
- [Wymagania](#wymagania)
- [Szybki start: serwer](#szybki-start-serwer)
- [Szybki start: rozszerzenie przeglądarki](#szybki-start-rozszerzenie-przeglądarki)
- [Ile to kosztuje](#ile-to-kosztuje)
- [Grupy z Facebooka na serwerze](#grupy-z-facebooka-na-serwerze)
- [Proxy](#proxy)
- [Dopasowanie: frazy, wykluczenia i intencja](#dopasowanie-frazy-wykluczenia-i-intencja)
- [Filtr AI (opcjonalny)](#filtr-ai-opcjonalny)
- [Powiadomienia](#powiadomienia)
- [Inne źródła (serwer)](#inne-źródła-serwer)
- [Konta i worker (opcjonalnie)](#konta-i-worker-opcjonalnie)
- [Rozszerzenie przeglądarki](#rozszerzenie-przeglądarki)
- [Tokeny i API](#tokeny-i-api)
- [Zmienne konfiguracyjne](#zmienne-konfiguracyjne)
- [Twoje dane](#twoje-dane)
- [Rozwiązywanie problemów](#rozwiązywanie-problemów)
- [Funkcje](#funkcje)
- [Plan rozwoju](#plan-rozwoju)
- [Struktura repozytorium](#struktura-repozytorium)
- [Nota prawna i odpowiedzialne używanie](#nota-prawna-i-odpowiedzialne-używanie)
- [Licencja](#licencja)

## Kto co czyta

Posty czytają cztery części. Trzy z nich czytają grupy na Facebooku:

1. **Serwer czyta otwarte (publiczne) grupy na Facebooku bez konta.** Jedno zwykłe zapytanie HTTP na grupę, bez przeglądarki i bez sesji, opcjonalnie przez Twoje proxy. Posty są brane z danych, które Facebook osadza w stronie.
2. **Serwer czyta inne źródła:** Reddit, X, kanały Telegrama, Hacker News, Mastodon, Bluesky, Lemmy, Discourse, Stack Exchange i kanały RSS/Atom. Część z nich wymaga Twoich własnych kluczy; zobacz [Inne źródła](#inne-źródła-serwer).
3. **Rozszerzenie przeglądarki czyta grupy, do których należysz**, w Twoim własnym Chrome (albo innej przeglądarce opartej na Chromium), na Twojej sesji Facebooka. Albo samo wysyła powiadomienia (powiadomienie na pulpicie, Telegram, jeden webhook), albo przesyła przeczytane posty na Twój serwer, który zajmuje się dopasowaniem i powiadomieniami.
4. **Opcjonalny worker czyta grupy zamknięte na serwerze**, w przeglądarce bez okna, z sesją Facebooka przekazaną z rozszerzenia.

```
 CO CZYTA                                    SERWER (Docker)                POWIADOMIENIA
+------------------------------------+      +-------------------------+     +------------------+
| serwer: otwarte grupy Facebooka,   |----->| dopasowanie fraz        |---->| Telegram         |
| zwykłe HTTP, bez konta, proxy      |      | wykluczenia             |     | Discord, Slack   |
+------------------------------------+      | ocena intencji          |     | ntfy             |
| serwer: Reddit, X, Telegram, HN,   |----->| filtr AI (opcjonalny)   |     | e-mail           |
| Mastodon, Bluesky, Lemmy, ...      |      | skrzynka (Postgres)     |     | webhook, OpenBot |
+------------------------------------+      | kolejka powiadomień     |     +------------------+
| rozszerzenie: grupy, w których     |----->| panel WWW               |
| jesteś; Twoja przeglądarka, sesja  |      +-------------------------+
+------------------------------------+
| worker (opcjonalnie): grupy        |----->
| zamknięte, przeglądarka bez okna,  |
| Twoja sesja, stałe proxy na konto  |
+------------------------------------+

 Samo rozszerzenie, bez serwera:
 Twoja przeglądarka czyta Twoje grupy -> dopasowanie lokalnie -> powiadomienie na pulpicie, Telegram, jeden webhook
```

## Wymagania

| Co | Do czego |
|---|---|
| git | pobranie kodu |
| Docker z Compose v2 (`docker compose`) | serwer |
| Node.js 22.9 lub nowszy | zbudowanie rozszerzenia albo uruchomienie serwera natywnie |
| Chrome albo inna przeglądarka oparta na Chromium | rozszerzenie |

## Szybki start: serwer

**1. Pobierz kod i utwórz `.env`:**

```bash
git clone https://github.com/adrian-wulf/leadhowl.git
cd leadhowl
cp .env.example .env
```

**2. Uzupełnij trzy wartości w `.env`.** Cała reszta jest opcjonalna.

| Zmienna | Co to jest | Jak ją wygenerować |
|---|---|---|
| `POSTGRES_PASSWORD` | hasło bazy danych, którą tworzy Docker | `openssl rand -hex 24` |
| `LEADHOWL_SECRET` | klucz szyfrujący wszystkie sekrety zapisane w bazie | `openssl rand -hex 32` |
| `LEADHOWL_API_TOKEN` | token administratora: nim logujesz się do panelu | `openssl rand -hex 32` |

Bez openssl użyj Node.js: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

- Serwer nie wystartuje, jeśli `LEADHOWL_SECRET` albo `LEADHOWL_API_TOKEN` ma mniej niż 24 znaki albo wygląda na wartość zastępczą (na przykład `change-me-change-me-change-me`). Wypisuje wtedy, o którą zmienną chodzi, i kończy działanie.
- Zachowaj kopię `LEADHOWL_SECRET`. Jeśli ta wartość się zmieni albo zginie, żadnego zapisanego sekretu (hasła proxy, tokeny kanałów, klucze AI, sesje Facebooka) nie da się już odczytać. Zobacz [Zmiana LEADHOWL_SECRET](#zmiana-leadhowl_secret).
- `POSTGRES_PASSWORD` jest używane przy pierwszym utworzeniu bazy. Późniejsza zmiana w `.env` nie zmienia hasła w istniejącej bazie.

**3. Uruchom:**

```bash
docker compose up -d --build
curl http://localhost:8787/api/health
```

Odpowiedź wygląda tak: `{"ok":true,"name":"leadhowl","version":"0.1.0","source":"https://github.com/adrian-wulf/leadhowl"}`. Serwer startuje dopiero wtedy, gdy baza jest gotowa, więc jeśli `curl` nie może się połączyć zaraz po pierwszym uruchomieniu, odczekaj kilka sekund i spróbuj ponownie.

**4. Otwórz panel** pod adresem `http://localhost:8787` i zaloguj się wartością `LEADHOWL_API_TOKEN`. Panel jest po angielsku albo po polsku: domyślnie w języku przeglądarki, a przełączysz go w nagłówku. Potem:

1. **Frazy:** dodaj frazy, które napisaliby Twoi klienci, a w **Zawsze ignoruj** słowa oznaczające posty, których nigdy nie chcesz dostawać (na przykład `hiring`).
2. **Grupy:** wklej linki do grup, otwartych i zamkniętych, po jednym w wierszu, i kliknij **Dodaj grupy**.
3. **Powiadomienia:** kliknij **Dodaj kanał**, uzupełnij go i kliknij **Wyślij test**.
4. Zalecane, zanim dodasz dużo grup: w zakładce **Grupy**, na karcie **Kontrola czasu alertu**, ustaw **Dzienny limit transferu proxy** i **Grup czytanych naraz**. Oba są wyłączone (0), dopóki ich nie ustawisz. Zobacz [Proxy](#proxy).
5. Opcjonalnie: **Proxy**, **Źródła**, **Filtr AI** w zakładce **Frazy**, **Konta** dla grup zamkniętych.

**Porty.** Docker publikuje panel na `127.0.0.1:8787`, a bazę na `127.0.0.1:5432`, więc oba są dostępne tylko z tego komputera.

- Jeśli port 5432 zajmuje już lokalny Postgres, `docker compose up` kończy się błędem, bo port jest zajęty. Ustaw w `.env` zmienną `LEADHOWL_DB_PORT` (na przykład `LEADHOWL_DB_PORT=5433`).
- `PORT` w `.env` zmienia port panelu na tym komputerze (domyślnie 8787). Wewnątrz kontenera zostaje 8787.
- `LEADHOWL_BIND` decyduje, na jakim adresie panel jest publikowany (domyślnie `127.0.0.1`). Żeby wchodzić do panelu z innych maszyn, najlepiej postaw na tej samej maszynie reverse proxy z TLS (HTTPS), skierowane na `127.0.0.1:8787`. Jeśli ustawisz `LEADHOWL_BIND=0.0.0.0`, postaw przed panelem HTTPS: przez ten port idzie token i, jeśli przekazujesz konto, ciasteczka sesji Facebooka.

Żeby uruchomić serwer bez Dockera (Node.js i baza danych, którą prowadzisz sam), zobacz [CONTRIBUTING.md](CONTRIBUTING.md#setup). Ten plik, podobnie jak [SECURITY.md](SECURITY.md), jest tylko po angielsku.

## Szybki start: rozszerzenie przeglądarki

Rozszerzenie działa samodzielnie (bez serwera) albo jako kolektor dla Twojego serwera.

**1. Zbuduj je:**

```bash
git clone https://github.com/adrian-wulf/leadhowl.git
cd leadhowl
npm run build:extension
```

Na tym etapie `npm install` nie jest potrzebne: skrypt budujący używa tylko Node.js. Wynik jest w `dist/extension`. Gdy zostanie otagowana pierwsza wersja, każde wydanie na GitHubie będzie też zawierać gotowy plik zip (`leadhowl-extension-<version>.zip`); rozpakuj go i załaduj ten folder zamiast `dist/extension`.

**2. Załaduj je:** otwórz `chrome://extensions`, włącz **Tryb dewelopera**, kliknij **Załaduj rozpakowane** i wskaż `dist/extension`. Użyj profilu przeglądarki, który jest zalogowany na Facebooku.

**3. Używaj go samodzielnie:**

1. **Frazy i grupy:** dodaj frazy i wykluczenia, potem wklej linki do grup albo kliknij **Pobierz moje grupy z Facebooka**.
2. **Alerty i ustawienia:** utwórz bota Telegrama u [@BotFather](https://t.me/BotFather), wklej jego token, wyślij botowi `/start` (albo dodaj go do grupy i wyślij `/start` tam), kliknij **Wykryj czat**, potem **Wyślij test**. Powiadomienia na pulpicie są domyślnie włączone.
3. Kliknij **Skanuj teraz**. Gdy **Skanuj automatycznie** jest włączone, skany powtarzają się co 20 minut, dopóki przeglądarka jest otwarta, a komputer nie śpi.

**Okno skanu musi zostać widoczne.** Domyślnie skan otwiera strony grup w osobnym oknie przeglądarki. Nie zasłaniaj tego okna całkowicie innymi oknami: przeglądarka przestaje rysować całkowicie zasłonięte okno, strona wczytuje wtedy tylko pierwsze posty, a skan zgłasza „okno skanu było zasłonięte, więc strona wczytała tylko pierwsze posty”.

**4. Albo podłącz je do swojego serwera:**

1. W `.env` ustaw `LEADHOWL_COLLECTOR_TOKEN` (wygeneruj go tak jak pozostałe tokeny) i uruchom `docker compose up -d`, żeby serwer go wczytał.
2. W rozszerzeniu: **Alerty i ustawienia → Serwer Leadhowl**: wpisz **Adres serwera** (na przykład `http://localhost:8787`), a jako **Token API** token kolektora. Kliknij **Połącz**. Dla adresu innego niż `localhost` albo `127.0.0.1` przeglądarka raz poprosi o zgodę na połączenie z nim.
3. Token administratora (`LEADHOWL_API_TOKEN`) jest potrzebny w rozszerzeniu tylko do przekazania sesji Facebooka workerowi (**Wyślij sesję Facebooka**). Token kolektora pozwala tylko wysyłać posty, więc jego kopia, która wycieknie z przeglądarki, nie daje dostępu do niczego innego.

Serwer poza Twoją własną siecią musi używać `https://`; rozszerzenie odrzuca zwykłe `http://` dla wszystkiego poza tym komputerem i adresami sieci prywatnej. Po podłączeniu rozszerzenie czyta grupy i wysyła posty na serwer; dopasowania pojawiają się w panelu serwera, a nie w skrzynce rozszerzenia. Jeśli serwer jest nieosiągalny, posty czekają w rozszerzeniu i idą przy następnym skanie.

## Ile to kosztuje

Leadhowl nie ma płatnej wersji. Jedyne koszty to opcjonalne usługi zewnętrzne: proxy, dostawcy AI i maszyna, na której go uruchamiasz.

| Co | Dodatkowy koszt | Działa z |
|---|---|---|
| Frazy, wykluczenia, ocena intencji regułami | brak | samo rozszerzenie i serwer |
| Grupy, do których należysz, czytane w Twojej przeglądarce | brak | samo rozszerzenie albo rozszerzenie + serwer |
| Otwarte grupy na Facebooku bez konta, z adresu IP serwera | brak, w granicach limitów opisanych niżej | serwer |
| Regularne czytanie więcej niż kilku otwartych grup | rotacyjne proxy residential (płatne) | serwer |
| Grupy zamknięte czytane na serwerze (worker) | brak; proxy opcjonalne | serwer + worker |
| Powiadomienia na pulpicie | brak | samo rozszerzenie |
| Telegram, jeden webhook | brak | samo rozszerzenie i serwer |
| Discord, Slack, ntfy, e-mail, OpenBot, kilka kanałów z własnymi frazami | nic po stronie Leadhowl (e-mail wymaga konta SMTP) | serwer |
| Reddit, kanały Telegrama, Hacker News, Mastodon, Bluesky, Lemmy, Discourse, Stack Exchange, RSS | nic po stronie Leadhowl; Reddit i Bluesky wymagają Twoich własnych danych dostępowych | serwer |
| X | płatny plan deweloperski X | serwer |
| Filtr AI z lokalnym modelem (Ollama, LM Studio) | brak (Twój sprzęt) | serwer |
| Filtr AI u zewnętrznego dostawcy | cennik dostawcy | serwer |

### Limity czytania grup otwartych bez proxy

Facebook ogranicza, ile stron bez logowania może pobrać jeden adres IP. Z jednego domowego adresu IP licz się z mniej więcej setką odczytów grup dziennie, przychodzących falami: kilkadziesiąt odczytów, potem strona logowania na kilka godzin. Gdy adres IP serwera dostaje stronę logowania, Leadhowl za każdym razem daje mu 30 minut odpoczynku i próbuje ponownie.

Do regularnego czytania więcej niż kilku grup rotacyjne proxy residential jest w praktyce konieczne. Proxy z centrów danych (datacenter) zwykle dostają stronę logowania już przy pierwszym odczycie.

## Grupy z Facebooka na serwerze

Panel → **Grupy**. Wklejasz tu linki do wszystkich grup, otwartych i zamkniętych; serwer sam rozpoznaje, które są które.

- **Dodawanie grup.** Wklej linki (`https://www.facebook.com/groups/<id or name>`) albo same ID grup, po jednym w wierszu, i kliknij **Dodaj grupy**. Do 5000 naraz. **Import CSV…** przyjmuje dowolny eksport CSV, TSV albo tekstowy: dodawany jest każdy wiersz z linkiem do grupy albo numerycznym ID, a pierwsza inna komórka z tekstem (nie link i nie liczba) staje się nazwą grupy.
- **Grupy otwarte** są czytane bez konta: jedno zapytanie na grupę co *N* minut (**co … min**, domyślnie 10, od 2 do 1440), a jednocześnie czytanych jest najwyżej tyle grup, ile ustawisz w polu *naraz* (domyślnie 3, od 1 do 20). Jedno zapytanie widzi tylko posty, które Facebook osadza na pierwszej stronie, więc ruchliwa grupa potrzebuje krótkiego odstępu.
- **Grupy zamknięte** są automatycznie przydzielane kontu: zalogowanemu kontu z najmniejszą liczbą grup. Czyta je worker. Jeśli to konto nie jest członkiem, próbowane jest następne; gdy żadne nie zostanie, grupa pokazuje „zamknięta — dodaj konto, które jest członkiem”. W kolumnie **Czyta** możesz wybrać konto ręcznie. Zobacz [Konta i worker](#konta-i-worker-opcjonalnie).
- **Pierwszy odczyt grupy tylko wypełnia skrzynkę**, żeby nie zasypać Cię starymi postami. Powiadomienia dotyczą postów, które pojawią się po nim.
- **Grupy bez nowych postów są czytane rzadziej.** Każda grupa pamięta posty, które pokazała ostatnio. Odczyt bez niczego nowego podwaja odstęp tej grupy, domyślnie najwyżej do ×8 (**Grupy bez nowych postów czytaj rzadziej, maksymalnie**, od 1 do 32); nowy post przywraca normalny odstęp.
- **Wiek postów.** Posty starsze niż 24 godziny są pomijane, ze wszystkich źródeł (**Ignoruj posty starsze niż**, od 0 do 720 godzin, 0 = bez limitu).
- **Sprawdź grupę** czyta jedną grupę od razu, bez zapisywania postów i leadów (jej transfer i tak się liczy), i pokazuje, co widzi serwer. Przydaje się do testowania listy proxy.
- **Kontrola czasu alertu** (na górze strony): ustaw cel (**Alert w ciągu**, domyślnie 40 minut), a panel pokaże grupy otwarte i zamknięte, sprawne proxy, zmierzony czas jednego pełnego obiegu i najgorszy przypadek od posta do powiadomienia (odstęp + obieg). Ostrzega, gdy najgorszy przypadek przekracza cel (i podpowiada, jaka wartość *naraz* albo jaki odstęp to naprawi), gdy grupy nie zostały przeczytane w ramach celu i gdy odczyt grup kończy się błędem. Pod spodem: czasy post → znaleziony → powiadomienie dla każdego źródła z ostatnich 7 dni (mediana i 90. percentyl), liczone od czasu widocznego na poście.
- `LEADHOWL_PUBLIC_SCAN=off` w `.env` wyłącza czytanie grup otwartych.

### Grupy muszą zasłużyć na miejsce

Te ustawienia są na karcie **Kontrola czasu alertu**. Domyślnie wszystkie są wyłączone (0).

- **Grup czytanych naraz** (0 = wszystkie, do 5000): reszta czeka w kolejce.
- **Próba** (godziny, 0 = wyłączona, do 720): próba grupy zaczyna się od pierwszego odczytu, który do niej dotrze. Grupa, która została przeczytana co najmniej 3 razy i w czasie próby nie dała żadnego leada o średniej lub wysokiej ocenie intencji (ani żadnego leada przepuszczonego przez filtr AI), jest usuwana, a jej miejsce zajmuje następna czekająca grupa. Usuwana jest też grupa zamknięta, która po próbie nadal nie ma konta.
- **Usuń sprawdzoną grupę po** (dni, 0 = nigdy, do 365): grupa, która kiedyś dawała leady, jest usuwana po tylu dniach bez nowego.
- **Czekające grupy najpierw, gdy nazwa zawiera** / **Czekające grupy na końcu, gdy nazwa zawiera**: fragmenty nazw rozdzielone przecinkami (na przykład `jobs, hiring` najpierw, `buy and sell` na końcu). Ustalają tylko kolejność czekających grup; nic nie jest usuwane z powodu nazwy.
- Usunięte grupy zostają na liście razem z powodem (widać je po kliknięciu **Pokaż usunięte**) i przyciskiem, który je przywraca. Ponowny import ich nie przywraca. Ręczne wstrzymanie grupy też wyjmuje ją z rotacji.

Próba zależy od oceny intencji, która zna tylko niektóre języki i wyszła od jednej branży: zanim ją włączysz, przeczytaj o tym ograniczeniu w części [Dopasowanie](#dopasowanie-frazy-wykluczenia-i-intencja).

## Proxy

Panel → **Proxy**: jedna pula na wszystko. Wklej po jednym proxy w wierszu, opcjonalnie z krajem (dwie litery, na przykład `GB`) i etykietą, i kliknij **Dodaj proxy**.

| Format | Przykład |
|---|---|
| `host:port:user:pass` | `proxy.example.net:8000:user:secret` |
| `http://user:pass@host:port` | `http://user:secret@proxy.example.net:8000` |
| `https://user:pass@host:port` | `https://user:secret@proxy.example.net:8443` |
| `socks5://user:pass@host:port` | `socks5://user:secret@proxy.example.net:1080` |

Użytkownik i hasło są opcjonalne. Hasła są przechowywane w postaci zaszyfrowanej i nigdy nie wracają do przeglądarki. SOCKS5 działa, ale jest oznaczony jako eksperymentalny: serwer używa biblioteki HTTP, w której obsługa SOCKS5 jest jeszcze eksperymentalna, więc sprawdzoną drogą są proxy HTTP. SOCKS4 nie jest obsługiwany.

**Jak używane są proxy:**

- **Grupy otwarte rotują** po sprawnych proxy. Proxy, które dostanie stronę logowania Facebooka albo błąd, odpoczywa 30 minut; odczyt przechodzi do następnego proxy (do trzech prób na jeden odczyt grupy).
- **Bramka rotacyjna** (adres proxy, który daje nowe IP przy każdym zapytaniu; rozpoznawana po `rotat` w nazwie użytkownika albo w etykiecie, na przykład po nazwie użytkownika kończącej się na `-rotate`) jest używana zamiast pozostałych proxy i nigdy nie odpoczywa. Jedyne proxy w puli też nie odpoczywa.
- **Najpierw własne IP serwera.** Domyślnie serwer czyta ze swojego IP i używa proxy tylko wtedy, gdy Facebook każe temu IP odpocząć (**Najpierw czytaj z własnego IP serwera**, domyślnie włączone). To oszczędza transfer proxy. Jeśli to wyłączysz, serwer spróbuje raz ze swojego IP, gdy każde proxy dostało stronę logowania, o ile włączone jest **Gdy każde proxy dostaje stronę logowania, spróbuj raz z własnego IP tego serwera** (domyślnie jest).
- **Konta dostają stałe proxy:** za każdym razem to samo, w pierwszej kolejności z kraju konta. Gdy zawiedzie, konto wstrzymuje się zamiast zmieniać IP. Zobacz [Konta i worker](#konta-i-worker-opcjonalnie).
- **Źródła** też mogą korzystać z puli (Reddit, Telegram, Discourse i RSS: zaznacz **przez pulę proxy**).

**Dzienny budżet.** W **Grupy** → **Kontrola czasu alertu** pole **Dzienny limit transferu proxy** podajesz w MB. **Dopóki go nie ustawisz, wynosi 0 (bez limitu); zalecamy je ustawić**, razem z **Grup czytanych naraz**. Gdy włączone jest **Rozłóż dzienny limit proxy na całą dobę** (domyślnie tak), co godzinę odblokowuje się 1/24 limitu, licząc od północy UTC, więc wieczorem nadal zostaje transfer. Gdy przydział się wyczerpie, grupy są czytane tylko z własnego IP serwera, dopóki znowu się nie odblokuje; kanały OpenBot raz dziennie dostają informację, gdy wyczerpany jest cały limit. Karta pokazuje transfer z dzisiaj i z ostatnich 30 dni oraz to, jak często każda grupa jest czytana w ramach limitu.

**Sprawdzanie stanu.** Serwer co 10 minut sprawdza każde proxy (`LEADHOWL_PROXY_CHECK_MINUTES`, 0 = wyłączone), pobierając przez nie `LEADHOWL_PROXY_CHECK_URL` (domyślnie `https://www.gstatic.com/generate_204`). Każda odpowiedź HTTP oznacza, że proxy działa. Dwa błędy z rzędu oznaczają proxy jako niedziałające; jeden sukces przywraca je i wznawia konta wstrzymane z jego powodu. **Sprawdź**, **Sprawdź wszystkie** i **Oznacz jako działające** w zakładce **Proxy** robią to ręcznie.

### Zakup proxy i przykładowe koszty

1. Wybierz **rotacyjne proxy residential** (adresy domowe, nowy adres przy każdym zapytaniu) albo mobilne. Proxy z centrów danych zwykle dostają stronę logowania już przy pierwszym odczycie; gdy dzieje się tak z każdym proxy, panel o tym informuje.
2. Panel → **Proxy**: wklej wiersze w jednym z formatów podanych wyżej, potem **Sprawdź wszystkie**.
3. Panel → **Grupy** → **Kontrola czasu alertu**: ustaw **Dzienny limit transferu proxy**, żeby pakiet rozliczany za transfer nie skończył się w jeden dzień, oraz **Grup czytanych naraz**.

**Transfer.** Jeden odczyt grupy pobiera około 200 KB (po kompresji). Przykład: 20 grup co 10 minut to 20 × 144 odczyty dziennie × 0,2 MB, czyli najwyżej około 600 MB na dobę. Rzeczywisty transfer przez proxy jest zwykle mniejszy, bo grupy bez nowych postów są czytane rzadziej, a własne IP serwera jest używane w pierwszej kolejności, dopóki Facebook na to pozwala.

## Dopasowanie: frazy, wykluczenia i intencja

Panel → **Frazy** (w rozszerzeniu: **Frazy i grupy**).

- **Frazy** to sformułowania, których używają Twoi klienci. Każda fraza jest osobną alternatywą. Fraza pasuje, gdy wszystkie jej słowa występują w poście blisko siebie (najwyżej sześć innych słów pomiędzy), w dowolnej kolejności. Wielkość liter i znaki diakrytyczne nie mają znaczenia, a końcówki słów są tolerowane: słowa od pięciu liter wzwyż pasują po rdzeniu, więc `need gas engineer` pasuje do „I need a good gas engineer”, a polska fraza `polecicie księgową` pasuje do innych form tych samych słów. Słowa czteroliterowe pasują też do dłuższych słów, które się od nich zaczynają (`need` pasuje do „needs”); słowa krótsze niż cztery litery muszą pasować dokładnie.
- **Zawsze ignoruj** (wykluczenia): post zawierający wykluczenie jest odrzucany, nawet jeśli pasuje do frazy. Wykluczenie pasuje, gdy każde jego słowo występuje gdziekolwiek w poście, także wewnątrz dłuższego słowa (`intern` łapie „internship”).
- **Ocena intencji.** Każde dopasowanie dostaje ocenę z wbudowanych reguł: **Zapytanie** (wysoka), **Możliwe** (średnia; w rozszerzeniu nazywa się tak samo) albo **Szum** (niska). Prośba w pierwszej osobie („I'm looking for”, „can anyone recommend”, „szukam”, „ich suche”) dodaje 3 punkty, a znak zapytania 1; sygnały oferty („we offer”, „DM me”, „my portfolio”) odejmują po 2, a sygnały tonu reklamowego („your business”) po 1. 3 punkty lub więcej to zapytanie, 1 albo 2 to „możliwe”. Ocena decyduje, które leady trafią do kanałów z minimalną oceną intencji i czy grupa przetrwa próbę.

> [!IMPORTANT]
> Wbudowane reguły intencji znają tylko angielski, polski i niemiecki, a ich listy sygnałów wyszły od jednej branży (tworzenie stron internetowych). Przy innych językach albo branżach zostaw kanały na **wszystko**, nie włączaj próby grup albo użyj [filtra AI](#filtr-ai-opcjonalny).

## Filtr AI (opcjonalny)

Panel → **Frazy** → **Filtr AI (opcjonalny)**. W polu **Co sprzedajesz i komu** opisz, co sprzedajesz i komu. Model językowy czyta wtedy każdy post, który pasował do frazy, i ocenia w skali od 0 do 100, na ile prawdopodobne jest, że autor jest klientem. Leady poniżej progu **Minimalna ocena** (domyślnie 60) trafiają do **Ukrytych** i nie wywołują powiadomień; ocena i jednozdaniowe uzasadnienie są widoczne w skrzynce. Lead, który przejdzie filtr, trafia do każdego kanału, który przyjmuje jego frazę, niezależnie od minimalnej oceny intencji ustawionej w kanale.

- Wysyłane są tylko posty, które pasowały do frazy, więc koszt zależy od liczby leadów, a nie od liczby przeczytanych postów. Model dostaje nazwę grupy, dopasowaną frazę i treść posta (do 2000 znaków), ale nie imię i nazwisko autora.
- Jeśli dostawca zawiedzie, powiadomienia o leadach są wysyłane jak zwykle, a błąd widać w panelu: filtr nigdy nie gubi leada po cichu.
- **Wypróbuj na poście** ocenia wklejony post przy bieżących ustawieniach. **pobierz modele** pokazuje modele dostępne dla Twojego klucza; w polu modelu możesz też wpisać ręcznie dowolne ID modelu.
- Wyniki zależą od wybranego modelu. Zanim mu zaufasz, wypróbuj kilka prawdziwych postów.

Wybierz dostawcę i wklej jego klucz (przechowywany w postaci zaszyfrowanej, osobno dla każdego dostawcy, więc przełączanie się między nimi niczego nie kasuje) albo ustaw jego zmienną środowiskową w `.env`:

| Dostawca | Klucz lub ustawienie |
|---|---|
| Anthropic (Claude) | `ANTHROPIC_API_KEY` |
| OpenAI | `OPENAI_API_KEY` |
| Google Gemini | `GEMINI_API_KEY` |
| Mistral, Groq, DeepSeek, xAI | `MISTRAL_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, `XAI_API_KEY` |
| OpenRouter | `OPENROUTER_API_KEY` (wiele modeli na jednym kluczu) |
| TypeSafe (Jev) | `TYPESAFE_API_KEY`; zobacz [niżej](#jev-typesafe-krok-po-kroku) |
| Ollama (local), czyli lokalnie | bez klucza; domyślnie `http://localhost:11434/v1` |
| OpenAI-compatible (custom URL), czyli serwer zgodny z OpenAI pod własnym adresem | bazowy adres serwera, zwykle kończący się na `/v1` (LM Studio, vLLM, LocalAI, firmowa bramka), klucz opcjonalny |
| Command-line tool (subscription), czyli narzędzie wiersza poleceń na abonamencie | narzędzie wiersza poleceń zainstalowane i zalogowane na maszynie serwera; zobacz niżej |

**Ollama i Docker.** Z kontenera Dockera Ollama działająca na tej samej maszynie jest zwykle pod adresem `http://host.docker.internal:11434/v1`. Na Linuksie Ollama musi nasłuchiwać na adresie, do którego kontener ma dostęp (uruchom ją z `OLLAMA_HOST=0.0.0.0`); port 11434 trzymaj zamknięty w zaporze.

**Narzędzia wiersza poleceń.** Dostawca *Command-line tool* (narzędzie wiersza poleceń) uruchamia program na serwerze (gotowe ustawienia dla Gemini CLI i Codex CLI): prompt trafia na jego wejście, a odpowiedź w JSON-ie jest czytana z jego wyjścia. Ponieważ uruchamia programy na serwerze, jest wyłączony, dopóki nie ustawisz `LEADHOWL_AI_CLI=on`, i działa tylko w instalacji natywnej (`npm run dev:server`, zobacz [CONTRIBUTING.md](CONTRIBUTING.md#setup)): obraz Dockera nie zawiera Twojego narzędzia ani jego logowania, a Docker nie przekazuje tej zmiennej do kontenera. Gdy jest włączony, każdy, kto ma token administratora, może wybrać polecenie, które uruchomi serwer. Polecenie działa bez powłoki i bez własnych sekretów Leadhowl w swoim środowisku. To regulamin każdego dostawcy decyduje, czy abonamentu konsumenckiego wolno używać w ten sposób; sprawdź go.

### Jev (TypeSafe) krok po kroku

Jev to jedna z opcji. To klasyfikator, a nie model czatu: dla każdego posta wybiera jedną z trzech odpowiedzi i każdej przypisuje prawdopodobieństwo. Ocena to prawdopodobieństwo pierwszej odpowiedzi („klient”) × 100. Leadhowl wysyła jedno zapytanie na post.

1. Utwórz klucz na [console.typesafe.ai/keys](https://console.typesafe.ai/keys).
2. Panel → **Frazy** → **Filtr AI**: **Dostawca** „TypeSafe (Jev)”, model `jev-1.14.0`, wklej klucz.
3. W polu **Co sprzedajesz i komu** opisz firmę w 2–4 zdaniach: co robisz, kto jest klientem, kto nim nie jest.
4. Ustaw pole **Minimalna ocena** i zaznacz **włączony**. Domyślnie to 60; ponieważ ocena Jev jest prawdopodobieństwem, lepiej może się sprawdzić niższy start (na przykład 30). Dostrój ją przyciskiem **Wypróbuj na poście**.

**Według czego sortuje Jev.** Pod tym nagłówkiem możesz każdą z trzech odpowiedzi opisać własnymi słowami, w dowolnym języku. Gdy pole jest puste, używany jest wbudowany tekst (widoczny na szaro).

| Odpowiedź | Co wpisać | Przykład dla hydraulika |
|---|---|---|
| **Przechodzi (liczy się jako lead)** | kto jest dla Ciebie leadem | „Autor ma przeciek albo planuje remont i szuka hydraulika, albo pyta o polecenie lub cenę.” |
| **Odrzucone: oferta albo reklama** | kto się reklamuje | „Autor oferuje usługi hydrauliczne, sprzedaje sprzęt albo szuka pracy.” |
| **Odrzucone: cała reszta** | wszystko inne | „Pytania, jak naprawić coś samemu, ogłoszenia grupy, inne tematy.” |

Wskazówki:

- Pisz konkretnie i z punktu widzenia autora posta („Autor szuka…”, „Autor oferuje…”).
- Przypadki graniczne wpisz tam, gdzie mają trafić, na przykład „pytanie o samą cenę też przechodzi”.
- Sprawdź ustawienia przyciskiem **Wypróbuj na poście**: wklej prawdziwy post i zobacz ocenę.
- Przechodzi za dużo reklam: podnieś minimalną ocenę. Giną dobre posty: obniż ją albo doprecyzuj pierwszą odpowiedź.

## Powiadomienia

Panel → **Powiadomienia** → **Dodaj kanał**. Kanałów możesz dodać dowolnie dużo. Każdy kanał może dostawać tylko wybrane frazy (nic nie zaznaczone = wszystkie frazy) i ma próg **Minimum**: **wszystko**, **możliwe i zapytania** albo **tylko zapytania**.

| Kanał | Co wpisujesz |
|---|---|
| Telegram | token bota od [@BotFather](https://t.me/BotFather), potem **Wykryj czat** (czat prywatny albo grupa) |
| Discord | adres URL webhooka kanału (Ustawienia kanału → Integracje → Webhooki) |
| Slack | adres URL incoming webhooka |
| ntfy (push na telefon) | adres URL tematu, na przykład `https://ntfy.sh/your-long-random-topic`, oraz token dostępu do chronionego tematu |
| Webhook | dowolny adres URL; opcjonalnie nazwa i wartość nagłówka (na przykład do uwierzytelniania); zobacz [Treść webhooka](#treść-webhooka) |
| OpenBot | adres URL i sekret podpisu rutyny z webhookiem w [OpenBot](https://openbot.run); opcjonalnie jedno zdarzenie na skan |
| E-mail (SMTP) | serwer SMTP, port, TLS, użytkownik, hasło, nadawca, odbiorca; jeden e-mail na paczkę leadów |

Tokeny, adresy URL webhooków, token ntfy, wartości nagłówków, sekrety podpisu i hasła są przechowywane w postaci zaszyfrowanej i nigdy nie wracają do przeglądarki.

**ntfy:** na publicznym serwerze ntfy jedyną ochroną jest nazwa tematu. Każdy, kto ją zna, może czytać Twoje powiadomienia, a zawierają one imię i nazwisko autora i treść posta. Użyj długiej, losowej nazwy tematu, chronionego tematu z tokenem albo własnego serwera ntfy.

**Jak wygląda wiadomość** (Telegram, Discord, Slack; e-mail ma ten sam tekst):

```
🔔 "recommend gas engineer" · Example Home Repairs Group
https://www.facebook.com/groups/example-home-repairs/posts/1111111111111111/

Alex Example: Can anyone recommend a gas engineer for a boiler service next week?
```

Treść posta jest w tych wiadomościach ucinana po 700 znakach (w ntfy po 3000). E-mail z jednym leadem ma temat `Leadhowl: "<phrase>" · <group>`, a z kilkoma `Leadhowl: <n> new leads`.

### Kolejka powiadomień

Każdy lead czeka w kolejce danego kanału, dopóki kanał go nie przyjmie. Gdy kanał zawodzi (host niedostępny, zły token), jego leady są ponawiane po 1, 5, 15, 60 i 180 minutach, a potem co 6 godzin. Lead jest porzucany po 8 nieudanych próbach, a lead, który po 24 godzinach nadal nie został dostarczony, wygasa. Karta kanału pokazuje, ile leadów czeka i ilu nie udało się dostarczyć w ostatnich 7 dniach.

### Alarm, gdy Leadhowl przestanie działać

- **Powiadomienie o zastoju.** Gdy przez 3 godziny nie zostanie przeczytana żadna grupa ani żadne źródło (`LEADHOWL_STALL_HOURS`, 0 = wyłączone), każdy włączony kanał oprócz e-maila dostaje krótką wiadomość, a gdy odczyt wróci, kolejną („Leadhowl: reading again.”). Kanały e-mail nie dostają tych komunikatów. Typowe przyczyny: każde proxy odpoczywa albo nie działa, dzienny limit proxy jest wyczerpany, Facebook pokazuje stronę logowania każdemu adresowi.
- **Heartbeat.** Ustaw `LEADHOWL_HEARTBEAT_URL` na adres push z usługi monitorującej dostępność (na przykład [healthchecks.io](https://healthchecks.io) albo Uptime Kuma). Leadhowl wywołuje go co 5 minut, dopóki odczyt działa. Gdy wywołania ustaną, bo odczyt stanął, baza nie działa albo cała maszyna jest wyłączona, ta usługa Cię zaalarmuje. To jedyna kontrola, która działa nawet wtedy, gdy sam serwer nie działa.
- **`GET /healthz`** nie wymaga tokenu i odpowiada 200, dopóki baza odpowiada, a odczyt nie stoi; w przeciwnym razie 503. Skieruj na niego monitor dostępności. Własny health check Dockera używa `/api/health` (tylko baza), a kontenery same się restartują (`restart: unless-stopped`).

### Treść webhooka

Kanał **Webhook** wysyła jeden `POST` na lead z `Content-Type: application/json` i Twoim opcjonalnym nagłówkiem. Ten kanał nie ma podpisu. Nazwy pól do `timestamp` włącznie odpowiadają webhookowi Groups Watcher, innego narzędzia do obserwowania grup na Facebooku, więc automatyzacje zbudowane pod niego (n8n, Make, Zapier) dalej działają; pozostałe pola są własne dla Leadhowl.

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

- `poster_url` to link do profilu autora taki, jak widać go na poście, więc wiesz, kto pytał, zanim odpiszesz. Jest pusty, gdy czytnik go nie dostał: przy postach z innych źródeł i przy postach czytanych przez workera.
- `group_url` jest wypełniany tylko dla grup na Facebooku. `group_id` to ID grupy na Facebooku albo `source:<n>` dla innych źródeł. `posted_at` ma wartość `null`, gdy źródło nie podaje czasu. `label` to `High`, `Medium` albo `Low`.
- Powiadomienia o zastoju trafiają do webhooka jako `{ "message": "...", "data": { "type": "notice", "kind": "stalled", "timestamp": "..." } }` (`kind` to `stalled` albo `recovered`).

**OpenBot** dostaje te same pola wewnątrz podpisanego zdarzenia:

- `leadhowl.lead`: jeden lead. `data` zawiera `lead_id`, pola opisane wyżej, `ai_score` i `ai_reason`.
- `leadhowl.leads`: gdy zaznaczone jest **Jedno zdarzenie na skan ze wszystkimi nowymi leadami**, do 100 leadów w jednym zdarzeniu: `data` to `{ "count": n, "leads": [ ... ] }`.
- `leadhowl.notice`: własne komunikaty Leadhowl (zastój, powrót do pracy, wyczerpany limit proxy): `data` to `{ "kind": "...", "message": "..." }`.
- Samo zdarzenie wygląda tak: `{ "type": "leadhowl.lead", "occurredAt": "<ISO time>", "data": { ... } }`.

Nagłówki wysyłane z każdym zapytaniem do OpenBot:

| Nagłówek | Wartość |
|---|---|
| `X-OpenBot-Timestamp` | czas uniksowy w sekundach |
| `X-OpenBot-Delivery-Id` | `leadhowl-`, a po nim 32 znaki szesnastkowe wyliczone z ID leadów, więc powtórka tych samych leadów ma to samo ID |
| `X-OpenBot-Signature` | `sha256=`, a po nim HMAC-SHA256 z `<timestamp>.<delivery id>.<body>` zapisany szesnastkowo małymi literami, z sekretem podpisu jako kluczem |

Gdy host OpenBot odpowie 429 albo 503, Leadhowl ponawia raz po krótkiej przerwie, a potem sprawę przejmuje kolejka powiadomień.

**Własny webhook rozszerzenia** (rozszerzenie bez serwera) wysyła prostszą treść dla każdego skanu grupy, który znalazł nowe leady: `{ "event": "new_leads", "count": 1, "leads": [ ... ] }`, gdzie każdy lead ma `id`, `source`, `where`, `author`, `url`, `text`, `ts` i `foundAt` (milisekundy od 1970 roku), `phrase`, `intent` (`score`, `grade`, `signals`), `status` i `note`. Nie ma podpisu ani dodatkowego nagłówka.

## Inne źródła (serwer)

Panel → **Źródła** → **Dodaj źródło**. Każde źródło ma własne ustawienia i odstęp (**co … min**, domyślnie 15, minimum 2). Dopasowania przechodzą przez te same frazy, wykluczenia, filtr AI i powiadomienia. Pierwszy odczyt nowego źródła wypełnia skrzynkę bez wysyłania powiadomień. **Uruchom teraz** czyta źródło od razu. `LEADHOWL_SOURCES=off` wyłącza je wszystkie.

| Źródło | Co czyta | Czego potrzebuje | Pula proxy |
|---|---|---|---|
| Reddit | najnowsze posty z wybranych subredditów albo wyniki wyszukiwania w Reddicie (w obrębie subredditów, jeśli je podasz) | aplikacja na reddit.com/prefs/apps (typ „script”): jej ID i sekret | tak |
| X (Twitter) | wyszukiwanie z ostatnich 7 dni, bez repostów | bearer token z płatnego planu deweloperskiego na developer.x.com (darmowy plan nie pozwala wyszukiwać) | nie |
| Telegram | publiczne kanały przez podgląd WWW t.me/s/ | nic; podgląd mają tylko kanały z publiczną nazwą użytkownika | tak |
| Hacker News | posty i komentarze pasujące do zapytania (API wyszukiwania Algolia) | nic | nie |
| Mastodon | oś czasu hashtagu na dowolnej instancji | nic | nie |
| Bluesky | wyszukiwanie postów | Twój handle i hasło aplikacji (Ustawienia → Prywatność i bezpieczeństwo → Hasła aplikacji), nigdy główne hasło | nie |
| Lemmy | najnowsze posty społeczności i/lub wyszukiwanie, dowolna instancja | nic | nie |
| Discourse | najnowsze posty dowolnego publicznego forum Discourse | nic | tak |
| Stack Exchange | najnowsze pytania w serwisie, według tagów i/lub wyszukiwania | nic; opcjonalny darmowy klucz ze stackapps.com podnosi limit z 300 do 10 000 zapytań dziennie | nie |
| RSS / Atom | dowolny kanał: Google Alerts, fora, blogi, portale z ofertami pracy | adres URL kanału | tak |

**Reddit** jest czytany wyłącznie przez oficjalne API Reddita. Sprawdź warunki Data API Reddita: użycie komercyjne może wymagać zgody Reddita.

Zapytania do Reddita, Telegrama, Lemmy, Discourse i kanałów RSS przedstawiają się nagłówkiem User-Agent `Leadhowl/<version> (self-hosted social listening; +<source link>)`. Sekrety źródeł są przechowywane w postaci zaszyfrowanej i nigdy nie wracają do przeglądarki.

## Konta i worker (opcjonalnie)

> [!CAUTION]
> To najbardziej ryzykowny tryb dla konta. Przekazana sesja daje pełny dostęp do tego konta na Facebooku. Licz się z prośbami o ponowne zalogowanie, a może też z ograniczeniem albo wyłączeniem konta. Używaj tylko własnego konta.

Zamiast trzymać otwartą przeglądarkę na swoim komputerze, możesz zlecić czytanie grup zamkniętych **workerowi** na serwerze, w przeglądarce bez okna:

```bash
docker compose --profile worker up -d --build
```

1. Panel → **Konta** → **Nowe konto Facebook**: nadaj mu nazwę i kraj (dwie litery). Kraj decyduje, jakie proxy konto dostanie w pierwszej kolejności.
2. Przydziel mu grupy: albo wklej grupy zamknięte w zakładce **Grupy** (są automatycznie przydzielane kontom), albo wklej linki na karcie konta i kliknij **Dodaj grupy**.
3. W rozszerzeniu, w profilu przeglądarki zalogowanym na to konto Facebooka: **Alerty i ustawienia → Serwer Leadhowl**, połączone tokenem administratora; wybierz konto i kliknij **Wyślij sesję Facebooka**. Rozszerzenie odczytuje ciasteczka facebook.com tego profilu tylko w tym momencie i wysyła je tylko na Twój serwer. Serwer przechowuje je zaszyfrowane kluczem `LEADHOWL_SECRET`. Używaj HTTPS, gdy serwer nie jest w Twojej własnej sieci.
4. Worker co 60 sekund pyta serwer o konta, na które przyszła kolej (domyślnie każde konto co 20 minut, minimum 5), otwiera ich grupy jedna po drugiej (w odstępach 4 sekund) i zgłasza posty jak każdy inny kolektor.

**Proxy dla konta.** Ustawienie **Proxy** na karcie konta ma domyślnie wartość **stałe (ten sam IP)**: za pierwszym razem konto dostaje najmniej używane sprawne proxy, w pierwszej kolejności ze swojego kraju, i je zatrzymuje. Jeśli to proxy zawiedzie, konto pokazuje „proxy nie działa” i wstrzymuje się, zamiast przejść na inne IP; wznawia pracę, gdy proxy znowu działa. Pozostałe opcje to **rotacyjne** i **bez proxy**. Gdy pula jest pusta, worker łączy się bezpośrednio.

**Gdy Facebook poprosi o ponowne zalogowanie,** konto pokazuje „wymaga logowania” i się zatrzymuje. Zaloguj się sam na Facebooku w swojej przeglądarce i wyślij sesję ponownie. Leadhowl nigdy nie wpisuje hasła i nigdy nie obsługuje checkpointów.

**Język konta.** Na kontach workera używaj Facebooka po angielsku, polsku albo niemiecku: worker rozwija długie posty, klikając „See more”, a ten przycisk rozpoznaje tylko w tych językach. W innych językach długie posty zostają ucięte, a frazy w ukrytej części są pomijane.

Ustawienia workera (`.env`): `LEADHOWL_WORKER_PARALLEL` (liczba kont czytanych jednocześnie, domyślnie 1), `LEADHOWL_POLL_SECONDS` (60), `LEADHOWL_SCROLLS` (ile razy przewijana jest strona każdej grupy, 2), `LEADHOWL_PAGE_DELAY_MS` (4000), `LEADHOWL_WORKER_NAME` (`worker`). Ustaw `LEADHOWL_WORKER_TOKEN`, żeby dać workerowi własny token: wtedy tylko worker może pobierać odszyfrowane sesje, a token administratora już nie.

Proxy SOCKS5 z nazwą użytkownika i hasłem też działają z workerem: przeglądarka nie potrafi używać ich bezpośrednio, więc worker przekazuje ruch przez lokalne proxy nasłuchujące na 127.0.0.1.

## Rozszerzenie przeglądarki

Rozszerzenie czyta tylko grupy na Facebooku. Reddit, X i pozostałe źródła działają tylko na serwerze.

**Zakładki:** **Skrzynka**, **Frazy i grupy**, **Alerty i ustawienia** oraz przycisk **Skanuj teraz**.

**Ustawienia** (**Alerty i ustawienia**):

| Ustawienie | Domyślnie | Co robi |
|---|---|---|
| Skanuj automatycznie, co ile minut | włączone, 20 | minimum 5; skany działają tylko wtedy, gdy przeglądarka jest otwarta, a komputer nie śpi |
| Jak daleko wstecz (godziny) | 72 | starsze posty są pomijane, jeśli strona pokazuje datę |
| Ile razy przewinąć stronę | 3 | więcej przewinięć to więcej postów z grupy i dłuższy skan |
| Ile okien skanuje jednocześnie | 2 | od 1 do 4; więcej okien to szybszy obieg i większy ruch z jednego konta |
| Gdzie otwierać strony podczas skanu | osobne okno w tle | druga opcja to nieaktywna karta w bieżącym oknie |
| Język | zgodnie z przeglądarką | angielski albo polski |

**Powiadomienia bez serwera:** powiadomienia na pulpicie (domyślnie włączone), Telegram i jeden webhook; **Powiadamiaj o** ustawia minimalną ocenę intencji. **Dane:** **Eksport CSV**, **Eksport JSON (z ustawieniami)** (bez tokenów i adresu webhooka) i **Wyczyść skrzynkę**. Na dole strony widać wersję, licencję, link do kodu źródłowego i informację o braku powiązań z platformami.

### Uprawnienia rozszerzenia

| Uprawnienie lub host | Po co | Kiedy jest używane |
|---|---|---|
| `storage`, `unlimitedStorage` | ustawienia, lokalna skrzynka i kolejka postów do wysłania na serwer | zawsze |
| `alarms` | zegar skanów | gdy automatyczne skany są włączone |
| `notifications` | powiadomienia na pulpicie | gdy pojawi się nowy lead, a powiadomienia na pulpicie są włączone |
| `tabs`, `scripting` | otwieranie stron grup w oknie skanu i czytanie z nich postów | w czasie skanu i przy **Pobierz moje grupy z Facebooka** |
| `cookies` | odczyt ciasteczek facebook.com z tego profilu | tylko gdy klikniesz **Wyślij sesję Facebooka**; ciasteczka trafiają tylko na Twój serwer |
| `https://*.facebook.com/*` | czytanie stron grup | w czasie skanu |
| `https://api.telegram.org/*` | wysyłanie powiadomień na Telegram | gdy ustawiony jest bot Telegrama |
| `http://localhost/*`, `http://127.0.0.1/*` | połączenie z serwerem Leadhowl na tym komputerze | gdy rozszerzenie jest połączone z takim serwerem |
| opcjonalne `https://*/*`, `http://*/*` | połączenie z Twoim serwerem albo webhookiem pod innym adresem | nigdy nie są przyznawane w całości: przeglądarka pyta osobno o każdy adres (origin), gdy podłączasz serwer albo wpisujesz webhook |

## Tokeny i API

| Token | Kto go używa | Co może wywołać |
|---|---|---|
| `LEADHOWL_API_TOKEN` (administrator) | Ty w panelu; skrypty | wszystko, oprócz tras workera, gdy ustawiony jest token workera |
| `LEADHOWL_COLLECTOR_TOKEN` (opcjonalny) | rozszerzenia przeglądarki | tylko `POST /api/ingest` i `GET /api/whoami` |
| `LEADHOWL_WORKER_TOKEN` (opcjonalny) | worker | `POST /api/ingest`, `GET /api/whoami`, `POST /api/worker/claim`, `POST /api/worker/report` |

- Tokeny o węższych uprawnieniach muszą mieć co najmniej 24 znaki i różnić się od tokenu administratora, inaczej serwer nie wystartuje.
- Wysyłaj token jako `Authorization: Bearer <token>`. Po 10 błędnych tokenach z jednego adresu w ciągu 10 minut każda kolejna błędna próba czeka 2 sekundy. Poprawny token nigdy nie jest opóźniany.
- Bez tokenu dostępne są: `GET /api/health` (sprawdzenie bazy, wersja i link do kodu źródłowego: `{"ok":true,"name":"leadhowl","version":"0.1.0","source":"..."}`), `GET /healthz` (zobacz [Alarm, gdy Leadhowl przestanie działać](#alarm-gdy-leadhowl-przestanie-działać)) i pliki statyczne panelu.

Główne trasy (token administratora, chyba że zaznaczono inaczej):

| Metoda | Trasa | Co robi |
|---|---|---|
| `GET` | `/api/leads?status=new` | skrzynka: `new`, `saved`, `contacted`, `hidden` albo `all`; zwraca 300 najnowszych leadów o danym statusie |
| `PATCH` | `/api/leads/:id` | ustawia `status` i/lub `note` |
| `DELETE` | `/api/leads/:id` | trwale usuwa jeden lead (zobacz [Twoje dane](#twoje-dane)); `404`, gdy takiego leada nie ma |
| `GET`, `PUT` | `/api/settings` | frazy, wykluczenia, ustawienia grup, wiek postów, czas przechowywania leadów, filtr AI (klucze tylko do zapisu) |
| `GET`, `POST` | `/api/public-groups` | lista grup; `POST { "links": [...] }` albo `{ "groups": [{ "link": "...", "name": "..." }] }`, do 5000 |
| `PATCH` | `/api/public-groups/:id` | wstrzymuje albo wznawia grupę, wybiera konto, które ją czyta |
| `GET` | `/api/public-groups/health` | kontrola czasu alertu |
| `POST` | `/api/public-groups/test` | czyta jedną grupę od razu, bez zapisywania: `{ "link": "..." }` |
| `GET`, `POST` | `/api/proxies` | pula proxy; `POST { "proxies": ["host:port:user:pass"], "country": "GB", "label": "..." }` |
| `PATCH`, `DELETE` | `/api/proxies/:id` | zmienia albo usuwa jedno proxy |
| `POST` | `/api/proxies/check`, `/api/proxies/:id/check` | sprawdzenie stanu od razu |
| `GET`, `POST` | `/api/channels` | kanały powiadomień (sekrety tylko do zapisu); `POST /api/channels/:id/test` wysyła test |
| `PATCH`, `DELETE` | `/api/channels/:id` | zmienia albo usuwa jeden kanał |
| `GET`, `POST` | `/api/sources` | inne źródła; `POST /api/sources/:id/test` (tylko odczyt), `/run` (odczyt, zapis, powiadomienia) |
| `PATCH`, `DELETE` | `/api/sources/:id` | zmienia albo usuwa jedno źródło |
| `GET`, `POST` | `/api/accounts` | konta dla workera; `PUT /api/accounts/:id/session` przyjmuje sesję |
| `PATCH`, `DELETE` | `/api/accounts/:id` | zmienia albo usuwa jedno konto |
| `POST` | `/api/ai/test`, `/api/ai/models` | ocenia przykładowy post; pokazuje modele dostępne dla klucza |
| `GET` | `/api/stats/latency?days=7` | czasy post → znaleziony → powiadomienie dla każdego źródła (od 1 do 90 dni) |
| `GET` | `/api/collectors`, `/api/targets` | które kolektory się zgłosiły, które grupy i źródła zostały przeczytane |
| `POST` | `/api/ingest` | token administratora, kolektora albo workera. Kolektory wysyłają surowe posty: `{ "collector", "platform", "target": { "externalId", "name" }, "posts": [{ "id", "url", "text", "author", "authorUrl", "where", "ts" }] }`, do 500 postów i 1 MiB JSON-a na zapytanie; serwer dopasowuje, zapisuje i wysyła powiadomienia |

## Zmienne konfiguracyjne

Wszystko w `.env`; `.env.example` wymienia każde ustawienie z wartością domyślną. Zmienne używane tylko przez testy (`TEST_DATABASE_URL`, `LEADHOWL_FACEBOOK_URL`, `LEADHOWL_COOKIE_DOMAIN`) są opisane w [CONTRIBUTING.md](CONTRIBUTING.md). W Dockerze zmienne są przekazywane do kontenerów pojedynczo (zobacz `docker-compose.yml`), a nie jako cały plik.

| Zmienna | Domyślnie | Co robi |
|---|---|---|
| `POSTGRES_PASSWORD` | (wymagane w Dockerze) | hasło bazy, ustawiane przy pierwszym utworzeniu bazy |
| `DATABASE_URL` | (wymagane natywnie) | `postgres://leadhowl:<password>@localhost:5432/leadhowl` przy uruchomieniu natywnym; Docker buduje własny |
| `LEADHOWL_DB_PORT` | `5432` | Docker: port na 127.0.0.1, na którym publikowany jest Postgres |
| `LEADHOWL_SECRET` | (wymagane) | klucz szyfrujący zapisane sekrety; co najmniej 24 znaki, nie wartość zastępcza |
| `LEADHOWL_API_TOKEN` | (wymagane) | token administratora; co najmniej 24 znaki, nie wartość zastępcza |
| `LEADHOWL_COLLECTOR_TOKEN` | puste | token, który może tylko wysyłać posty |
| `LEADHOWL_WORKER_TOKEN` | puste | token workera; gdy jest ustawiony, tylko on może pobierać odszyfrowane sesje |
| `PORT` | `8787` | Docker: port panelu na tym komputerze. Natywnie: port, na którym nasłuchuje serwer |
| `LEADHOWL_BIND` | `127.0.0.1` | Docker: adres, na którym publikowany jest panel |
| `HOST` | `127.0.0.1` | uruchomienie natywne: adres, na którym nasłuchuje serwer (obraz Dockera ustawia `0.0.0.0` wewnątrz kontenera) |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` albo `silent` |
| `LEADHOWL_PUBLIC_SCAN` | `on` | `off` wyłącza czytanie grup otwartych |
| `LEADHOWL_SOURCES` | `on` | `off` wyłącza inne źródła |
| `LEADHOWL_PROXY_CHECK_MINUTES` | `10` | minuty między sprawdzeniami stanu proxy; `0` = wyłączone |
| `LEADHOWL_PROXY_CHECK_URL` | `https://www.gstatic.com/generate_204` | adres pobierany przez każde proxy, żeby je sprawdzić |
| `LEADHOWL_STALL_HOURS` | `3` | liczba godzin bez żadnego odczytu, po której wysyłane jest powiadomienie o zastoju; `0` = wyłączone |
| `LEADHOWL_HEARTBEAT_URL` | puste | adres URL wywoływany co 5 minut, dopóki odczyt działa |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, `XAI_API_KEY`, `OPENROUTER_API_KEY`, `TYPESAFE_API_KEY` | puste | klucze dostawców AI (można je też wkleić w panelu) |
| `LEADHOWL_AI_CLI` | `off` | `on` pozwala używać dostawcy AI w postaci narzędzia wiersza poleceń; tylko instalacja natywna |
| `LEADHOWL_WORKER_NAME` | `worker` | nazwa workera na liście kolektorów |
| `LEADHOWL_WORKER_PARALLEL` | `1` | liczba kont, które worker czyta jednocześnie |
| `LEADHOWL_POLL_SECONDS` | `60` | sekundy między zapytaniami workera o konta, na które przyszła kolej |
| `LEADHOWL_SCROLLS` | `2` | ile razy worker przewija stronę każdej grupy |
| `LEADHOWL_PAGE_DELAY_MS` | `4000` | przerwa między dwiema grupami jednego konta |
| `LEADHOWL_SERVER_URL` | `http://server:8787` | adres serwera widziany przez workera; worker uruchomiony natywnie potrzebuje na przykład `http://localhost:8787` |
| `CHROMIUM_PATH` | puste | natywne uruchomienia workera i jego testy przeglądarkowe: ścieżka do pliku wykonywalnego Chrome albo Chromium |
| `LEADHOWL_SOURCE_URL` | `https://github.com/adrian-wulf/leadhowl` | link do kodu źródłowego kopii, którą uruchamiasz; widoczny w stopce panelu i w `/api/health`, wysyłany też w User-Agent źródeł. Jeśli uruchamiasz zmienioną kopię, wskaż w nim swój fork |

W Dockerze worker dostaje jako swój `LEADHOWL_API_TOKEN` wartość `LEADHOWL_WORKER_TOKEN`, jeśli jest ustawiona, a w przeciwnym razie token administratora.

## Twoje dane

**Co jest przechowywane i gdzie:**

| Dane | Gdzie | Jak długo |
|---|---|---|
| Leady: treść posta, link, nazwa grupy, imię i nazwisko autora oraz link do jego profilu, dopasowana fraza, ocena intencji, ocena AI i jej uzasadnienie, status, Twoja notatka, znaczniki czasu | baza Postgres serwera (wolumin Dockera `db`) | na zawsze, chyba że ustawisz **Usuwaj leady po … dniach** albo je usuniesz |
| Grupy i źródła: ID, nazwy, stan odczytu, ID ostatnich 100 postów widzianych w każdej grupie | baza danych | dopóki ich nie usuniesz |
| Ustawienia: frazy, wykluczenia, ustawienia kanałów, proxy, konta | baza danych | dopóki ich nie usuniesz |
| Sekrety: hasła proxy, sekrety kanałów i źródeł, klucze AI, sesje Facebooka | baza danych, zaszyfrowane kluczem `LEADHOWL_SECRET` (AES-256-GCM) | dopóki ich nie usuniesz |
| Klucze usuniętych leadów | baza danych: tylko skrót SHA-256 ID leada | bezterminowo |
| Rozszerzenie: ustawienia (w tym token Telegrama, adres webhooka i token serwera, niezaszyfrowane), jego skrzynka i posty czekające na nieosiągalny serwer (do 100 paczek) | pamięć rozszerzenia w przeglądarce, w danym profilu | dopóki nie wyczyścisz skrzynki albo nie usuniesz rozszerzenia |

**Co opuszcza Twój serwer:** kanały powiadomień dostają post, link do niego, nazwę grupy i imię i nazwisko autora, a webhooki i OpenBot także link do profilu autora. Dostawca AI dostaje nazwę grupy, dopasowaną frazę i treść posta, ale nie autora. Zapytania przez proxy przechodzą przez Twojego dostawcę proxy. Nic nie jest wysyłane do autorów Leadhowl.

**Przechowywanie.** **Grupy** → **Kontrola czasu alertu** → **Usuwaj leady po … dniach (0 = nigdy)** (domyślnie 0, do 3650). Raz na godzinę i przy starcie serwer usuwa leady starsze niż ta liczba dni, które nadal są w **Nowe** albo **Ukryte**. Leady w **Zapisane** i **Skontaktowane** zostają, dopóki sam ich nie usuniesz.

**Usuwanie jednego leada.** W skrzynce kliknij **Usuń**, potem **Na pewno usunąć?**. Albo wywołaj `DELETE /api/leads/<id>` (ID wygląda jak `facebook:<post id>`; zakoduj je w URL). Usuwany jest lead i jego powiadomienia czekające w kolejce. Zostaje tylko skrót SHA-256 ID leada, żeby ten sam post nie został ponownie zapisany ani wysłany, gdy kolektor zobaczy go później; nie zostaje żaden tekst, imię i nazwisko, link ani nazwa grupy. Lead usunięty bezpośrednio w bazie (przez `psql`) nie zostawia takiego skrótu, więc ten post może wrócić.

**Jak znaleźć dane, które masz o danej osobie.** Skrzynka pokazuje 300 najnowszych leadów dla każdego statusu, a jej pole wyszukiwania przeszukuje treść posta, nazwę grupy i notatkę tych leadów, ale nie imię i nazwisko autora. Żeby znaleźć leady według autora, odpytaj bazę, na przykład:

```bash
docker compose exec db psql -U leadhowl -c "SELECT id, found_at, where_name FROM leads WHERE author ILIKE '%Alex Example%'"
```

Potem usuń je w panelu albo przez `DELETE /api/leads/<id>`, żeby skrót został zapisany.

### Kopia zapasowa

```bash
docker compose exec -T db pg_dump -U leadhowl leadhowl > ~/leadhowl-backup.sql
```

Trzymaj `.env` razem z kopią: bez tego samego `LEADHOWL_SECRET` zapisanych w niej sekretów nie da się odczytać. Przywracanie na świeżej instalacji: uruchom tylko bazę (`docker compose up -d db`), potem `docker compose exec -T db psql -U leadhowl leadhowl < ~/leadhowl-backup.sql`, a na końcu `docker compose up -d`.

### Aktualizacja

Najpierw zrób kopię zapasową: migracje bazy uruchamiają się automatycznie przy starcie i działają tylko w przód, więc zaktualizowana baza nie zadziała ze starszą wersją.

```bash
git pull
docker compose up -d --build
# jeśli używasz workera:
docker compose --profile worker up -d --build
```

Bez `--build` Docker dalej uruchamia stary obraz. Rozszerzenie: `npm run build:extension`, potem kliknij przycisk przeładowania na karcie rozszerzenia w `chrome://extensions` (albo załaduj nowy plik zip z wydania).

### Odinstalowanie i usunięcie wszystkiego

```bash
docker compose --profile worker down -v --rmi local
```

To zatrzymuje kontenery i usuwa wolumin bazy (wszystkie leady, ustawienia i sekrety) oraz obrazy zbudowane z tego folderu. Potem usuń folder razem z `.env`. Rozszerzenie usuń w `chrome://extensions`; to kasuje jego dane. **Wyczyść skrzynkę** w rozszerzeniu usuwa tylko jego leady.

### Zmiana LEADHOWL_SECRET

Każdy zapisany sekret jest zaszyfrowany kluczem `LEADHOWL_SECRET`. Jeśli ta wartość się zmieni (na przykład `.env` utworzono od nowa z `.env.example`, a baza została), tych sekretów nie da się odczytać. Panel pokazuje wtedy przy danym kanale, proxy, koncie albo źródle „Zapisanego sekretu nie da się odczytać: czy zmieniono LEADHOWL_SECRET? Przywróć poprzednią wartość albo wpisz ten sekret ponownie.”, a na karcie AI „Zapisanego klucza API nie da się odczytać”. Leady są dalej czytane i zapisywane; kanały z nieczytelnym sekretem trzymają swoje leady w kolejce (do 24 godzin), a pozostałe kanały dalej dostarczają powiadomienia.

Napraw to na jeden z dwóch sposobów: przywróć starą wartość w `.env` i uruchom `docker compose up -d` albo wpisz ponownie każdy sekret (tokeny kanałów, wiersze proxy, klucze AI, sekrety źródeł i **Wyślij sesję Facebooka** dla każdego konta).

## Rozwiązywanie problemów

| Co widzisz | Co zrobić |
|---|---|
| Grupy pokazują „strona logowania — dodaj proxy” albo „strona logowania — Facebook odrzucił proxy”; albo błąd „all proxies are resting after Facebook login walls” | Facebook pokazuje tym adresom stronę logowania. Każdy z nich odpoczywa 30 minut, a potem jest próbowany ponownie. Dodaj rotacyjne proxy residential, czytaj mniej grup (**Grup czytanych naraz**) albo rzadziej (**co … min**). Jeśli panel pisze „Facebook odrzuca wszystkie proxy”, to niemal na pewno są to proxy z centrów danych. |
| „Dzienny limit transferu proxy (… MB) wyczerpany” albo błąd „daily proxy transfer limit reached” | Komunikat w panelu oznacza, że wyczerpał się cały limit na dziś: do północy UTC grupy są czytane tylko z własnego IP serwera. Sam błąd oznacza, że rozkładanie limitu na dobę wstrzymuje jego resztę; kolejna część odblokowuje się co godzinę. Zwiększ **Dzienny limit transferu proxy** albo zmniejsz liczbę grup lub wydłuż odstęp. |
| Logowanie: „Serwer odrzucił ten token.” | Użyj dokładnie wartości `LEADHOWL_API_TOKEN` z `.env`. Po zmianie `.env` uruchom `docker compose up -d`, żeby kontener dostał nową wartość. |
| Logowanie: „Ten token służy tylko do wysyłania postów na serwer (token kolektora lub workera). Panel wymaga tokenu administratora, LEADHOWL_API_TOKEN.” | Zaloguj się tokenem administratora (`LEADHOWL_API_TOKEN`). Tokeny o węższych uprawnieniach nie otwierają panelu. |
| Logowanie: „Brak połączenia z serwerem.” | Sprawdź, czy serwer działa (`docker compose ps`) i czy odpowiada na `curl http://localhost:8787/api/health`. |
| Rozszerzenie: „Ten token pozwala tylko wysyłać posty. Przekazanie sesji wymaga tokenu administratora.” | Żeby kliknąć **Wyślij sesję Facebooka**, na ten jeden krok połącz rozszerzenie tokenem administratora, a potem wróć do tokenu kolektora. |
| „Zapisanego sekretu nie da się odczytać: czy zmieniono LEADHOWL_SECRET?…” | Zobacz [Zmiana LEADHOWL_SECRET](#zmiana-leadhowl_secret). |
| Skan rozszerzenia: „okno skanu było zasłonięte, więc strona wczytała tylko pierwsze posty” | W czasie skanów trzymaj okno skanu przynajmniej częściowo widoczne. |
| `docker compose up` kończy się błędem, bo port 5432 albo 8787 jest już zajęty | Ustaw w `.env` zmienną `LEADHOWL_DB_PORT` (baza) albo `PORT` (panel) na wolny port. |
| Serwer kończy działanie przy starcie z komunikatem „… is too short” albo „… looks like a placeholder” | Wygeneruj wartość poleceniem `openssl rand -hex 32` i wpisz ją do `.env`. |
| Grupa pokazuje „zamknięta — dodaj konto, które jest członkiem” | Grupa jest zamknięta. Dodaj konto workera, które jest jej członkiem (zobacz [Konta i worker](#konta-i-worker-opcjonalnie)), albo czytaj ją rozszerzeniem. |
| Konto pokazuje „wymaga logowania” | Zaloguj się sam na Facebooku w przeglądarce, potem ponownie kliknij **Wyślij sesję Facebooka**. |

## Funkcje

- Serwer czyta otwarte grupy na Facebooku bez konta, z pulą proxy, bramkami rotacyjnymi, sprawdzaniem stanu proxy, dziennym limitem transferu proxy rozłożonym na całą dobę i rzadszym czytaniem grup bez nowych postów.
- Jedna lista grup otwartych i zamkniętych: import CSV, automatyczne przydzielanie grup zamkniętych kontom, które są ich członkami, próba i automatyczne usuwanie, kolejka ustalana według nazw, kontrola czasu alertu i statystyki opóźnień.
- Opcjonalny worker do grup zamkniętych: przeglądarka bez okna, sesja przekazana z rozszerzenia, jedno stałe proxy na konto, wstrzymanie zamiast zmiany IP.
- Inne źródła na serwerze: Reddit, X, kanały Telegrama, Hacker News, Mastodon, Bluesky, Lemmy, Discourse, Stack Exchange, RSS/Atom.
- Dopasowanie fraz, które toleruje dodatkowe słowa, dowolną kolejność słów i różne końcówki; wykluczenia; ocena intencji regułami (angielski, polski, niemiecki).
- Opcjonalny filtr AI z wieloma dostawcami, modelem lokalnym albo narzędziem wiersza poleceń.
- Powiadomienia na Telegram, Discord, Slack, ntfy, e-mail, webhooki i rutyny OpenBot, każdy kanał z własnymi frazami i minimalną oceną intencji; kolejka powiadomień z ponawianiem; powiadomienia o zastoju, heartbeat, `/healthz`.
- Skrzynka ze statusami, notatkami, usuwaniem i automatycznym usuwaniem starych leadów; usunięte posty nie wracają.
- Trzy role tokenów, sekrety przechowywane w postaci zaszyfrowanej, odmowa startu przy słabych sekretach, panel domyślnie publikowany na 127.0.0.1.
- Rozszerzenie przeglądarki, które działa samodzielnie albo jako kolektor dla serwera.
- Panel i rozszerzenie po angielsku i po polsku. Wersja i link do kodu źródłowego w panelu, rozszerzeniu i `/api/health`.

## Plan rozwoju

Otwarte sprawy, bez ustalonej kolejności i bez terminów: to pomysły, a nie obietnice. Propozycje i dyskusja: [zgłoszenia (issues) na GitHubie](https://github.com/adrian-wulf/leadhowl/issues).

- Skrzynka na serwerze: stronicowanie poza 300 najnowszych leadów, wyszukiwanie we wszystkich leadach, eksport.
- Reguły intencji, które można konfigurować, zamiast wbudowanych list.
- Worker czytający dane posta osadzone w stronie, tak jak robi to rozszerzenie, żeby długie posty nie zależały od napisu na przycisku.
- Niemiecki interfejs użytkownika.

## Struktura repozytorium

```
apps/server        API, panel WWW (public/), skanery, źródła, migracje Postgres
apps/extension     rozszerzenie przeglądarki (działa samodzielnie albo jako kolektor)
apps/worker        opcjonalny czytnik po stronie serwera (Chromium bez okna)
packages/core      wspólny kod: dopasowanie fraz, ocena intencji, czytniki stron, pula proxy, wysyłka powiadomień
scripts/           skrypty pomocnicze do budowania (build-extension.mjs)
```

`npm test` uruchamia testy wszystkich pakietów. Przygotowanie środowiska, testy i zasady wprowadzania zmian: [CONTRIBUTING.md](CONTRIBUTING.md). Zgłaszanie problemów z bezpieczeństwem: [SECURITY.md](SECURITY.md).

## Nota prawna i odpowiedzialne używanie

Ta część jest celowo napisana wprost. To nie jest porada prawna. Jeśli Twoja firma zależy od tego narzędzia, zapytaj prawnika w swoim kraju.

### Czego Leadhowl nie robi

- Nie publikuje, nie komentuje, nie reaguje, nie dołącza do grup i nie wysyła wiadomości, na żadnej platformie.
- Nie rozwiązuje CAPTCHA, nie obsługuje checkpointów Facebooka i nie automatyzuje logowania. Konto workera, które dostanie prośbę o ponowne zalogowanie, zatrzymuje się („wymaga logowania”), dopóki sam się nie zalogujesz i nie przekażesz nowej sesji.
- Nie ma funkcji do fałszywych, kupionych ani wynajętych kont.
- Nie pobiera o ludziach niczego poza dopasowanym postem. Imię i nazwisko autora i link do jego profilu pochodzą z samego posta.

### Co Leadhowl robi

- **Otwarte grupy na Facebooku (serwer).** Pobiera publiczne strony grup bez sesji, z User-Agentem i nagłówkami zapytań takimi jak w przeglądarce. Gdy adres dostanie stronę logowania Facebooka, Leadhowl każe mu odpocząć 30 minut i kontynuuje przez pozostałe Twoje proxy (do trzech prób na jeden odczyt grupy) oraz, zależnie od ustawień, przez własne IP serwera. Bramka rotacyjna daje nowy adres przy każdym zapytaniu i nie odpoczywa. Jak często i ile czyta (odstęp, liczba odczytów naraz, liczba grup, dzienny limit proxy), ustalasz Ty.
- **Rozszerzenie przeglądarki.** Otwiera strony grup w Twojej przeglądarce, zalogowanej na Twoje konto, i czyta z nich posty.
- **Worker.** Otwiera strony grup w przeglądarce bez okna z przekazanymi przez Ciebie ciasteczkami sesji, przez jedno stałe proxy na konto, jeśli masz proxy.
- Regulamin Meta zabrania zbierania danych z Facebooka zautomatyzowanymi środkami bez zgody Meta. Wszystkie trzy sposoby właśnie to robią. Nie ma do tego oficjalnego API i Meta tego nie zatwierdziła.

### Inne źródła

- **Oficjalne API z Twoimi danymi dostępowymi:** Reddit (ID i sekret Twojej aplikacji), X (Twój bearer token), Bluesky (Twój handle i hasło aplikacji). API Stack Exchange działa z opcjonalnym kluczem.
- **Publiczne endpointy bez kluczy:** Hacker News (API wyszukiwania Algolia), osie czasu hashtagów na Mastodonie, Lemmy, fora Discourse, kanały RSS/Atom oraz Stack Exchange bez klucza.
- **Telegram:** publiczne strony podglądu kanałów (t.me/s/…), czytane jako HTML, a nie przez API.
- Leadhowl czyta je w ustawionym przez Ciebie odstępie. Za trzymanie się limitów i regulaminów każdej usługi oraz zasad każdej strony odpowiadasz Ty. Warunki Data API Reddita mogą wymagać zgody na użycie komercyjne.

### Co może się stać

- Facebook może zablokować Twoje adresy IP, ograniczyć albo trwale wyłączyć konto, którego używasz z Leadhowl, wysłać Tobie lub Twojej firmie wezwanie do zaprzestania naruszeń albo podjąć kroki prawne.
- Odczyt publicznych stron może przestać działać z dnia na dzień: opiera się na tym, jak Facebook buduje swoje strony, a nie na umowie.
- Dostawcy proxy mają własne regulaminy; część z nich zabrania takiego użycia.

### Dane osobowe

- Posty zawierają dane osobowe: imiona i nazwiska, linki do profili, to, co ludzie napisali. Gdy uruchamiasz Leadhowl, to **Ty** decydujesz, po co i jak te dane są przetwarzane, więc w rozumieniu RODO (i podobnych przepisów) administratorem danych jesteś Ty, a nie autorzy tego oprogramowania. Autorzy Leadhowl nie prowadzą Twojej kopii i nie mają żadnych jej danych.
- Z tym wiążą się obowiązki:
  - **Podstawa prawna** zbierania i wykorzystywania danych.
  - **Minimalizacja:** obserwuj tylko to, czego potrzebujesz. Wąskie frazy, wykluczenia, limit wieku postów i filtr AI ograniczają to, co jest przechowywane.
  - **Ograniczenie przechowywania:** trzymaj leady tylko tak długo, jak ich potrzebujesz. Ustaw **Usuwaj leady po … dniach**; pojedyncze leady usuwaj przyciskiem **Usuń**. Zobacz [Twoje dane](#twoje-dane).
  - **Odpowiadanie na żądania:** ludzie mogą zapytać, jakie dane o nich masz, albo poprosić o ich usunięcie. W części [Twoje dane](#twoje-dane) opisano, jak znaleźć i usunąć ich leady.
  - **Ostrożność przy przekazywaniu leadów** innym usługom: komunikatorowi, dostawcy AI, botowi. Każdy kanał i dostawca dostaje dane wymienione w części [Twoje dane](#twoje-dane).
- Grupy zamknięte nie są publiczne. To, co czytasz w nich przez swoje konto, to nadal dane osobowe innych ludzi.

### Zasady projektu

- **Tylko odczyt i powiadomienia.** Leadhowl nie dostanie funkcji publikowania, komentowania, reagowania, dołączania do grup ani wysyłania wiadomości.
- **Posty publiczne albo grupy, których jesteś członkiem.** Nie używaj go, żeby dostać się do społeczności, które Cię nie wpuściły.
- **Tylko Twoje własne konta.** Żadnych kupionych, wynajętych, pożyczonych ani fałszywych kont.
- **Z umiarem.** Im więcej grup i krótszy odstęp, tym więcej zapytań trafia do Facebooka i tym szybciej Facebook zareaguje. Ustaw dzienny limit proxy i liczbę grup czytanych naraz.
- **Odpowiadaj jak człowiek.** Lead to osoba, która poprosiła o pomoc. Odpisz sam, raz, tam, gdzie zapytała. Nie buduj na tym masowej wysyłki ani automatycznego kontaktu.
- **Żadnego profilowania.** Nie używaj go do śledzenia konkretnych osób ani do zbierania teczek na ludzi.

### Znaki towarowe

Facebook i Meta są znakami towarowymi Meta Platforms, Inc. Wszystkie inne nazwy produktów i znaki towarowe należą do ich właścicieli; są tu używane wyłącznie opisowo i nie oznaczają żadnego poparcia.

### Kontakt

Platformy, właściciele praw i osoby pytające o swoje dane mogą założyć [zgłoszenie (issue)](https://github.com/adrian-wulf/leadhowl/issues) (prosimy, bez danych osobowych) albo skorzystać z prywatnego formularza w zakładce **Security** repozytorium → **Report a vulnerability** ([bezpośredni link](https://github.com/adrian-wulf/leadhowl/security/advisories/new)). Prośby dotyczące danych przechowywanych w konkretnej kopii Leadhowl kieruj do osoby, która tę kopię prowadzi.

### Brak gwarancji

Leadhowl jest dostarczany bez jakiejkolwiek gwarancji, a jego autorzy nie odpowiadają za to, co z nim zrobisz, ani za to, co stanie się z Twoimi kontami, adresami IP albo firmą (punkty 15 i 16 [licencji](LICENSE)).

## Licencja

Leadhowl jest udostępniany na licencji GNU Affero General Public License, version 3 only (AGPL-3.0-only). Zobacz [LICENSE](LICENSE).

Copyright (C) 2026 Wulf Code it

Możesz go używać, analizować, zmieniać i udostępniać. Jeśli uruchamiasz zmienioną wersję dla innych ludzi przez sieć, musisz udostępnić im jej kod źródłowy: ustaw `LEADHOWL_SOURCE_URL` na źródła swojej kopii (pokazują je stopka panelu i `/api/health`), a w rozszerzeniu zmień `SOURCE_URL` na początku pliku `apps/extension/ui/app.js`. Leadhowl jest dostarczany bez gwarancji.
