// UI strings for the extension (PL / EN). The language comes from the settings; "auto" follows
// the browser (Polish browsers get Polish, everyone else English).

export const LANGS = { auto: 'Auto', en: 'English', pl: 'Polski' };

const EN = {
  // navigation and header
  navInbox: 'Inbox', navSearches: 'Phrases & groups', navSettings: 'Alerts & settings', scanNow: 'Scan now', scanning: 'Scanning…',
  // inbox
  st_new: 'New', st_saved: 'Saved', st_contacted: 'Contacted', st_hidden: 'Hidden', st_all: 'All',
  gr_high: 'Request', gr_medium: 'Maybe', gr_low: 'Noise',
  anyIntent: 'Any intent', mediumUp: 'Maybe and better', highOnly: 'Requests only', searchInbox: 'Search the inbox…',
  found: (a) => 'found ' + a, more: ' more', matchedPhrase: 'Matched phrase: ', notePh: 'Private note…', openPost: 'Open the original post ↗',
  save: 'Save', contacted: 'Contacted', restore: 'Back to new', hide: 'Hide',
  emptyStart: 'Start by adding phrases under “Phrases & groups”, then click “Scan now”.', emptyFilter: 'Nothing for these filters.', emptyServer: 'Connected to a server: matching posts are in the server panel, not here.', openServerPanel: 'Open the panel', windowCovered: 'the scan window was covered, so the page loaded only its first posts',
  shownOf: (n) => `Showing 300 of ${n}. Narrow the filters.`,
  justNow: 'just now', minAgo: (m) => `${m} min ago`, hAgo: (h) => `${h} h ago`, dAgo: (d) => `${d} days ago`,
  // phrases and groups
  add: 'Add', remove: 'Remove',
  phrases: 'Phrases', phrasesHint: 'Write the way a customer would (“can anyone recommend an accountant”, “looking for a plumber”). Each phrase is a separate alternative. Its words may appear close together in any order; word endings are tolerated. No limit.', phrasesPh: 'e.g. recommend an accountant',
  exclusions: 'Always ignore', exclusionsHint: 'A post containing an exclusion is dropped even if it matches a phrase. A single word matches as a substring (“intern” also catches “internship”).', exclusionsPh: 'e.g. we are hiring',
  groups: 'Groups', groupsHint: 'Scans read pages through your signed-in session in this Chrome profile. Nothing is posted and no messages are sent.',
  fbGroups: 'Facebook groups', fbGroupsHint: 'Groups your account belongs to, public and private.',
  groupLinksPh: 'Paste group links, one per line\nhttps://www.facebook.com/groups/123456789', addGroups: 'Add groups',
  fetchGroups: 'Fetch my groups from Facebook', fetching: 'Fetching…', fetchLogin: 'Sign in to Facebook and try again', fetchNone: 'No groups found — paste links instead',
  groupsCycle: (n, mins, par) => `${n} groups · full cycle about ${mins} min with ${par} windows`,
  groupsSlow: (i) => ` — longer than the scan interval (${i} min); raise the number of windows in settings`,
  // settings
  schedule: 'Schedule', autoScan: 'Scan automatically', every: 'Every (minutes)', everyHint: 'Minimum 5. Scans run only while Chrome is open and the computer is awake.',
  lookback: 'How far back (hours)', lookbackHint: 'Older posts are skipped when their date is known.',
  scrolls: 'Page scrolls', scrollsHint: 'More = more posts per group, but a longer scan.',
  parallel: 'Windows scanning at once', parallelHint: 'More windows = a faster cycle with many groups, but more traffic from one account. Range 1–4.',
  scanMode: 'Where to open pages during a scan', scanWindow: 'Separate background window (recommended)', scanTab: 'Inactive tab in the current window',
  scanModeHint: 'Facebook loads posts only on a visible page — a separate window gives fuller results.',
  language: 'Language',
  // telegram
  tgHint: 'Every match goes to the chosen chat: private or a group. 1) Create a bot with @BotFather and paste its token. 2) Send the bot /start, or add it to a group and send /start there. 3) Click “Detect chat”.',
  tgToken: 'Bot token', tgChat: 'Chat (ID)', tgChatPh: 'e.g. 123456789, or -1001234567890 for a group', detectChat: 'Detect chat', sendTest: 'Send test',
  tgNeedToken: 'Paste the bot token first.', tgNoChats: 'The bot has not received any message yet. Send it /start (private chat), or add it to a group and send /start there, then click again.',
  tgNeedBoth: 'Fill in the token and the chat.', tgTestText: 'Leadhowl: test message works ✅', tgTestSent: 'Test message sent.', picked: (n) => 'Selected: ' + n,
  chatPrivate: 'Private', chatGroup: 'Group',
  // server
  server: 'Leadhowl server', connected: 'connected',
  serverOnHint: 'The extension works as a collector: it reads groups and sends posts to the server. The server handles phrases, exclusions, the inbox and alerts — the settings below are unused then.',
  serverOffHint: 'Optional: send posts to your own Leadhowl server (docker compose). Without a server the extension works on its own.',
  serverUrl: 'Server address', serverUrlPh: 'e.g. http://192.168.1.10:8787 or https://leadhowl.example.com', apiToken: 'API token', apiTokenPh: 'LEADHOWL_COLLECTOR_TOKEN from the .env file',
  apiTokenHint: 'Use the collector token (LEADHOWL_COLLECTOR_TOKEN): it can only send posts. The admin token (LEADHOWL_API_TOKEN) is needed only to hand over a Facebook session.',
  collectorName: 'Name of this collector', collectorNamePh: 'e.g. office-laptop', checkConnection: 'Check connection', connect: 'Connect', disconnect: 'Disconnect',
  needUrlToken: 'Enter the server address and token.', badUrl: 'Invalid server address.', noPermission: 'Chrome did not get permission to connect to this address.', httpsOnly: 'Use https:// for a server outside your own network: plain http would send the token unencrypted.', allowHost: 'Allow this address', hostAllowed: 'Allowed',
  connectedMsg: 'Connected. Next scans send posts to the server.', disconnectedMsg: 'Disconnected — the extension works on its own again.',
  fbSession: 'Facebook session for the server',
  fbSessionHint: 'Optional: hand the signed-in session from this Chrome profile to an account on the server, so the server-side worker reads its groups (no computer needed). This is full access to the account — the server stores it encrypted; outside your home network use https.',
  sendSession: 'Send Facebook session', sessionSent: 'Session sent. The server-side worker can now read this account’s groups.',
  noFbCookies: 'The server found no Facebook login cookies.', needAdminToken: 'This token can only send posts. Handing over a session needs the admin token.', createAccountFirst: 'Create an account in the server panel first (Accounts tab).',
  srvBadToken: 'The server rejected the token', srvUnreachable: (m) => 'Cannot reach the server: ' + m,
  // other alerts and data
  otherAlerts: 'Other alerts', desktop: 'Desktop notifications', notifyAbout: 'Notify about',
  minHigh: 'Clear requests only', minMedium: 'Requests and maybes', minLow: 'Everything that matches a phrase',
  webhook: 'Webhook (POST JSON)', webhookHint: 'Works with Make, Zapier, n8n, Slack/Discord through a relay.',
  data: 'Data', dataHint: (n) => `${n} items stored locally in this Chrome profile. Nothing goes to any server.`,
  exportCsv: 'Export CSV', exportJson: 'Export JSON (with settings)', clearInbox: 'Clear inbox', clearConfirm: 'Click again to delete everything',
  // about
  aboutNoWarranty: 'no warranty', aboutSource: 'Source code', aboutUnaffiliated: 'Not affiliated with Meta, Facebook or any other platform.',
  // scan panel
  neverScanned: 'Not scanned yet', scanProgress: (d, n) => `${d} of ${n} sources…`,
  interrupted: 'Interrupted', lastScan: 'Last scan', sourcesDone: (d, n) => `${d}/${n} sources`, newN: (n) => `${n} new`, onServer: ' on the server',
  errorsN: (n) => (n === 1 ? '1 error' : `${n} errors`), queuedN: (n) => `${n} queued`, noJobs: 'No jobs — switch on Facebook groups and add at least one group.',
  jobResult: (f, m) => `${f} posts · ${m} match`, alertErr: 'Alert: ',
  // background
  err_login: 'Sign-in required — sign in in this Chrome profile',
  err_nofeed: 'No post feed — check that you are a member of the group', 'err_no-result': 'The page returned no result',
  err_queued: 'Server unreachable — posts are queued and will go with the next scan',
  notifOne: (w) => `New lead · ${w}`, notifMany: (n) => `${n} new leads`,
};

const PL = {
  navInbox: 'Skrzynka', navSearches: 'Frazy i grupy', navSettings: 'Alerty i ustawienia', scanNow: 'Skanuj teraz', scanning: 'Skanuję…',
  st_new: 'Nowe', st_saved: 'Zapisane', st_contacted: 'Skontaktowane', st_hidden: 'Ukryte', st_all: 'Wszystkie',
  gr_high: 'Zapytanie', gr_medium: 'Możliwe', gr_low: 'Szum',
  anyIntent: 'Każda intencja', mediumUp: 'Możliwe i lepsze', highOnly: 'Tylko zapytania', searchInbox: 'Szukaj w skrzynce…',
  found: (a) => 'znaleziono ' + a, more: ' więcej', matchedPhrase: 'Dopasowana fraza: ', notePh: 'Prywatna notatka…', openPost: 'Otwórz oryginalny post ↗',
  save: 'Zapisz', contacted: 'Skontaktowano', restore: 'Przywróć do nowych', hide: 'Ukryj',
  emptyStart: 'Zacznij od dodania fraz w zakładce „Frazy i grupy”, potem kliknij „Skanuj teraz”.', emptyFilter: 'Brak pozycji dla tych filtrów.', emptyServer: 'Połączono z serwerem: pasujące posty są w panelu serwera, nie tutaj.', openServerPanel: 'Otwórz panel', windowCovered: 'okno skanu było zasłonięte, więc strona wczytała tylko pierwsze posty',
  shownOf: (n) => `Pokazano 300 z ${n}. Zawęź filtry.`,
  justNow: 'przed chwilą', minAgo: (m) => `${m} min temu`, hAgo: (h) => `${h} godz. temu`, dAgo: (d) => `${d} dni temu`,
  add: 'Dodaj', remove: 'Usuń',
  phrases: 'Frazy', phrasesHint: 'Pisz tak, jak pisałby klient („polecacie księgową”, „szukam hydraulika”). Każda fraza to osobna alternatywa. Słowa frazy mogą stać blisko siebie w dowolnej kolejności; końcówki odmiany są tolerowane. Bez limitu.', phrasesPh: 'np. polecacie księgową',
  exclusions: 'Zawsze ignoruj', exclusionsHint: 'Post zawierający wykluczenie jest odrzucany, nawet jeśli pasuje do frazy. Jedno słowo działa jak podciąg („staż” złapie też „stażysta”).', exclusionsPh: 'np. zatrudnimy',
  groups: 'Grupy', groupsHint: 'Skan czyta strony przez Twoją zalogowaną sesję w tym profilu Chrome. Nic nie publikuje i nie wysyła wiadomości.',
  fbGroups: 'Grupy na Facebooku', fbGroupsHint: 'Grupy, do których należy Twoje konto — publiczne i prywatne.',
  groupLinksPh: 'Wklej linki do grup, po jednym w wierszu\nhttps://www.facebook.com/groups/123456789', addGroups: 'Dodaj grupy',
  fetchGroups: 'Pobierz moje grupy z Facebooka', fetching: 'Pobieram…', fetchLogin: 'Zaloguj się na Facebooku i spróbuj ponownie', fetchNone: 'Nie znaleziono grup — wklej linki ręcznie',
  groupsCycle: (n, mins, par) => `${n} grup · pełny obieg ok. ${mins} min przy ${par} oknach`,
  groupsSlow: (i) => ` — dłużej niż odstęp skanów (${i} min); zwiększ liczbę okien w ustawieniach`,
  schedule: 'Harmonogram', autoScan: 'Skanuj automatycznie', every: 'Co ile minut', everyHint: 'Minimum 5. Skany działają tylko, gdy Chrome jest uruchomiony i komputer nie śpi.',
  lookback: 'Jak daleko wstecz (godziny)', lookbackHint: 'Starsze posty są pomijane, gdy znana jest ich data.',
  scrolls: 'Ile razy przewinąć stronę', scrollsHint: 'Więcej = więcej postów z grupy, ale dłuższy skan.',
  parallel: 'Ile okien skanuje jednocześnie', parallelHint: 'Więcej okien = szybszy obieg przy dużej liczbie grup, ale większy ruch z jednego konta. Zakres 1–4.',
  scanMode: 'Gdzie otwierać strony podczas skanu', scanWindow: 'Osobne okno w tle (zalecane)', scanTab: 'Nieaktywna karta w bieżącym oknie',
  scanModeHint: 'Facebook doczytuje posty tylko na widocznej stronie — osobne okno daje pełniejsze wyniki.',
  language: 'Język',
  tgHint: 'Każdy znaleziony post trafia na wskazany czat: prywatny albo grupę. 1) Utwórz bota u @BotFather i wklej token. 2) Napisz do bota /start albo dodaj go do grupy i napisz tam /start. 3) Kliknij „Wykryj czat”.',
  tgToken: 'Token bota', tgChat: 'Czat (ID)', tgChatPh: 'np. 123456789 lub -1001234567890 dla grupy', detectChat: 'Wykryj czat', sendTest: 'Wyślij test',
  tgNeedToken: 'Najpierw wklej token bota.', tgNoChats: 'Bot nie dostał jeszcze żadnej wiadomości. Napisz do niego /start (czat prywatny) albo dodaj go do grupy i napisz tam /start, potem kliknij ponownie.',
  tgNeedBoth: 'Uzupełnij token i czat.', tgTestText: 'Leadhowl: test połączenia działa ✅', tgTestSent: 'Wiadomość testowa wysłana.', picked: (n) => 'Wybrano: ' + n,
  chatPrivate: 'Prywatny', chatGroup: 'Grupa',
  server: 'Serwer Leadhowl', connected: 'połączono',
  serverOnHint: 'Rozszerzenie działa jako kolektor: czyta grupy i wysyła posty na serwer. Frazy, wykluczenia, skrzynkę i alerty obsługuje serwer — ustawienia poniżej są wtedy nieużywane.',
  serverOffHint: 'Opcjonalnie: wysyłaj posty na własny serwer Leadhowl (docker compose). Bez serwera rozszerzenie działa samodzielnie.',
  serverUrl: 'Adres serwera', serverUrlPh: 'np. http://192.168.1.10:8787 lub https://leadhowl.example.com', apiToken: 'Token API', apiTokenPh: 'LEADHOWL_COLLECTOR_TOKEN z pliku .env',
  apiTokenHint: 'Użyj tokenu kolektora (LEADHOWL_COLLECTOR_TOKEN): pozwala tylko wysyłać posty. Token administratora (LEADHOWL_API_TOKEN) jest potrzebny tylko do przekazania sesji Facebooka.',
  collectorName: 'Nazwa tego kolektora', collectorNamePh: 'np. laptop-biuro', checkConnection: 'Sprawdź połączenie', connect: 'Połącz', disconnect: 'Rozłącz',
  needUrlToken: 'Podaj adres serwera i token.', badUrl: 'Nieprawidłowy adres serwera.', noPermission: 'Chrome nie dostał zgody na połączenie z tym adresem.', httpsOnly: 'Dla serwera spoza własnej sieci użyj https://: zwykłe http wysłałoby token bez szyfrowania.', allowHost: 'Zezwól na ten adres', hostAllowed: 'Dozwolony',
  connectedMsg: 'Połączono. Kolejne skany wysyłają posty na serwer.', disconnectedMsg: 'Rozłączono — rozszerzenie znowu działa samodzielnie.',
  fbSession: 'Sesja Facebooka dla serwera',
  fbSessionHint: 'Opcjonalnie: przekaż zalogowaną sesję z tego profilu Chrome do konta na serwerze, żeby grupy czytał serwerowy worker (bez włączonego komputera). To pełny dostęp do konta — serwer przechowuje go zaszyfrowanego; poza siecią domową używaj https.',
  sendSession: 'Wyślij sesję Facebooka', sessionSent: 'Sesja wysłana. Serwerowy worker może teraz czytać grupy tego konta.',
  noFbCookies: 'Serwer nie znalazł ciasteczek logowania Facebooka.', needAdminToken: 'Ten token pozwala tylko wysyłać posty. Przekazanie sesji wymaga tokenu administratora.', createAccountFirst: 'Najpierw utwórz konto w panelu serwera (zakładka Konta).',
  srvBadToken: 'Serwer odrzucił token', srvUnreachable: (m) => 'Brak połączenia z serwerem: ' + m,
  otherAlerts: 'Inne alerty', desktop: 'Powiadomienia na pulpicie', notifyAbout: 'Powiadamiaj o',
  minHigh: 'Tylko wyraźnych zapytaniach', minMedium: 'Zapytaniach i możliwych', minLow: 'Wszystkim, co pasuje do fraz',
  webhook: 'Webhook (POST JSON)', webhookHint: 'Działa z Make, Zapier, n8n, Slack/Discord przez pośrednika.',
  data: 'Dane', dataHint: (n) => `${n} pozycji zapisanych lokalnie w tym profilu Chrome. Nic nie trafia na żaden serwer.`,
  exportCsv: 'Eksport CSV', exportJson: 'Eksport JSON (z ustawieniami)', clearInbox: 'Wyczyść skrzynkę', clearConfirm: 'Kliknij ponownie, aby usunąć wszystko',
  aboutNoWarranty: 'bez gwarancji', aboutSource: 'Kod źródłowy', aboutUnaffiliated: 'Leadhowl nie jest powiązany z firmą Meta, Facebookiem ani żadną inną platformą.',
  neverScanned: 'Jeszcze nie skanowano', scanProgress: (d, n) => `${d} z ${n} źródeł…`,
  interrupted: 'Przerwano', lastScan: 'Ostatni skan', sourcesDone: (d, n) => `${d}/${n} źródeł`, newN: (n) => `${n} nowych`, onServer: ' na serwerze',
  errorsN: (n) => `${n} błędów`, queuedN: (n) => `${n} w kolejce`, noJobs: 'Brak zadań — włącz grupy z Facebooka i dodaj przynajmniej jedną grupę.',
  jobResult: (f, m) => `postów: ${f} · pasuje: ${m}`, alertErr: 'Alert: ',
  err_login: 'Wymagane logowanie — zaloguj się w tym profilu Chrome',
  err_nofeed: 'Brak tablicy postów — sprawdź, czy należysz do grupy', 'err_no-result': 'Strona nie zwróciła wyniku',
  err_queued: 'Serwer niedostępny — posty czekają w kolejce i pójdą przy następnym skanie',
  notifOne: (w) => `Nowy lead · ${w}`, notifMany: (n) => `${n} nowych leadów`,
};

export const DICT = { en: EN, pl: PL };

/** Language for a config: its explicit choice, else the browser's (Polish or English). */
export function langOf(cfg) {
  if (cfg?.lang === 'pl' || cfg?.lang === 'en') return cfg.lang;
  return String(globalThis.navigator?.language || '').toLowerCase().startsWith('pl') ? 'pl' : 'en';
}

let cur = 'en';
export const setLang = (l) => { cur = DICT[l] ? l : 'en'; };

export function t(key, ...args) {
  const v = DICT[cur][key] ?? EN[key] ?? key;
  return typeof v === 'function' ? v(...args) : v;
}

/** Translation for an error code, or the text itself when it is not a known code. */
export const tErr = (msg) => (DICT[cur]['err_' + msg] || EN['err_' + msg] ? t('err_' + msg) : msg);
