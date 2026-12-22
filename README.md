# Signal Grid US

Animowany dashboard pokazujący, co robi aplikacja monitorująca akcje spółek z USA: skąd biorą się sygnały KUP/SPRZEDAJ, jak wpływają na portfel i jak wygląda rynek w tej chwili. Wzorowany na Signal Grid Crypto (`K0V4L/signal-grid`).

- **Źródła danych** (menu **Dane**, wszystkie pobierane w **procesie głównym Electron**, klucze nie trafiają do strony):
  | Źródło | Klucz | Notowania | Historia | Limity (darmowy plan) |
  |---|---|---|---|---|
  | Yahoo Finance ([yahoo-finance2](https://github.com/gadicc/yahoo-finance2) 4.x) | nie | co 5 s (2–30 s) | 1m–1wk | brak jawnych |
  | [Alpaca](https://docs.alpaca.markets/docs/about-market-data-api) | tak (Key ID + Secret) | `/v2/stocks/snapshots` IEX, jedno zapytanie dla wszystkich | `/v2/stocks/{s}/bars` 1m–1wk | 200 zapytań/min |
  | [Twelve Data](https://twelvedata.com/docs) | tak | `/quote` (z ceną pozasesyjną) | `/time_series` 1m–1wk | 800 kredytów/dzień, 8/min, 1 kredyt na symbol |
  | [EODHD](https://eodhd.com/financial-apis/) | tak | `/real-time`, opóźnienie 15–20 min | `/intraday` 1m/5m/1h, `/eod` 1d/1wk | ok. 20 wywołań/dzień, 1 na ticker, intraday 5 |
  | Stooq.pl (CSV) | tak, od 2026 (`apikey`) | `/q/l/` jedno zapytanie dla wszystkich | `/q/d/l/` tylko 1d/1wk | limity IP, najwyżej 2 zapytania/min |
  Klucze i limity ustawia się w **Dane → Klucze API i limity…** (⌘K); są szyfrowane w pęku kluczy macOS. Odstęp odpytywania dostawców z limitami wynika z budżetu (dzienny limit rozłożony na 6,5 h sesji z 20% zapasu na historię), a poza sesją czekają do otwarcia. Historia, której dostawca nie ma (albo gdy kończy się limit), przychodzi z Yahoo i panel to pokazuje. Historia startowa i wyszukiwarka spółek korzystają z Yahoo (Twelve Data ma własną darmową wyszukiwarkę), żeby nie zużywać limitów. Tryb **Auto** próbuje po kolei: Yahoo, Alpaca, Twelve Data, EODHD, Stooq, symulacja.
- **Handel przez Alpaca** (menu **Handel → Konto Alpaca…**, ⌘T): stan konta, pozycje, ostatnie zlecenia, nowe zlecenie (rynkowe lub z limitem, akcje lub kwota USD, ułamki akcji, DAY/GTC, opcjonalnie poza sesją), anulowanie zleceń i zamykanie pozycji. Domyślnie **konto papierowe** (wirtualne pieniądze); przełączenie na konto na żywo wymaga potwierdzenia, a każde zlecenie na żywo potwierdza okno systemowe. Konto papierowe i na żywo mają osobne pary kluczy (⌘K). Zapytania do Alpaki (`macos/broker/alpaca.js`) wykonuje tylko proces główny; okno konta (`macos/broker.html`) dostaje wyłącznie dane przez `preload-broker.js`. Na koncie papierowym nic nie wymaga potwierdzenia.
- **Value investing** (Handel → **Skaner wartości…**, ⌘U; `macos/value/`): skaner spółek notowanych poniżej wartości wewnętrznej. Kandydaci: filtry Yahoo `undervalued_large_caps` i `undervalued_growth_stocks`, ok. 100 dużych spółek z S&P 500 i lista użytkownika; fundamenty z Yahoo (`quote` + `quoteSummary` dla ~60 najlepiej zapowiadających się), skan najwyżej co 6 h, zapis w `wartosc.json`. **Wartość godziwa** = mediana z liczby Grahama, wzoru Grahama ze wzrostem i DCF wolnych przepływów; **margines bezpieczeństwa** = 1 − cena/wartość (domyślnie od 25%). **Ocena 0–10** z 6 filarów po 0–2 pkt: niskie C/Z, niskie C/WK, silne wolne przepływy (FCF/kapitalizacja), niskie zadłużenie, wysokie ROE, fosa ekonomiczna (marża brutto, marża operacyjna, stabilna sprzedaż, skala). Okazja = margines i ocena od progów, żaden filar bez punktów. Ranking premiuje spółki daleko od szczytu z 52 tygodni (kontrarianizm). Model: `macos/value/model.js`, testy: `macos/test/value.test.js`.
- **Panele pod value investing** (`web/value.js` + wspólny model `web/value-model.js`): wycena śledzonych spółek liczona przy bieżącej cenie zasila wszystkie okna. 8 wejść paneli to 6 filarów (C/Z, C/WK, FCF, zadłużenie, ROE, fosa), margines bezpieczeństwa i spadek od szczytu 52 tyg.; „score” w panelach to ocena value (55% margines, 45% jakość). Okazje = cena jako % wartości godziwej ze strefą zakupu, sieć decyzyjna = karty filarów z wartościami z wyceny, wykres historyczny = linie wartości i ceny zakupu. Sygnały w panelach (papierowe): KUP, gdy spółka staje się okazją, SPRZEDAJ, gdy pozycja doszła do wartości albo zepsuły się fundamenty. W symulacji fundamenty są udawane. Wskaźniki techniczne zostają tylko jako tło (`a.tech`).
- **Lista spółek w panelach z okazji** (Dane → „Panele: przypięte spółki + okazje ze skanera”, domyślnie włączone; `macos/value/list.js`): panele pokazują najlepsze okazje z rankingu skanera (domyślnie tylko one; spółki przypięte 📌 w oknie skanera są dodawane na początku), razem do 10. Po każdym skanie lista się odświeża (przeładowanie strony). Ręczna zmiana w oknie Spółki wyłącza ten tryb.
- **Automat value investing** (⇧⌘T albo przełącznik w oknie skanera / konta, `macos/value/auto.js`): **tylko konto papierowe**, raz dziennie w trakcie sesji. Sprzedaje spółki ze swojego portfela, gdy cena dojdzie do wartości godziwej albo zepsują się fundamenty; kupuje najlepsze okazje za stałą kwotę (domyślnie 000, całe akcje, zlecenie rynkowe DAY), do 10 spółek. Bez stop-lossa i take-profitu (długi horyzont). Spółki kupione przez automat są zapamiętane w ustawieniach (`valueHeld`); spółek z inną pozycją lub czekającym zleceniem nie kupuje. Zlecenia mają `client_order_id` `sg-auto-val-…`. Zastąpił automat sygnałów minutowych (12.2026, decyzja użytkownika); `macos/broker/auto.js` zostaje nieużywany.
- **Stan rynku** w nagłówku: otwarty / przed sesją / po sesji / zamknięty, z odliczaniem do otwarcia lub zamknięcia. Stan bierze się z `marketState` Yahoo, odliczanie z kalendarza NYSE (`MARKET` w `web/live.js`, święta 2026–2027). Poza sesją ceny stoją i nie powstają nowe sygnały. W handlu pozasesyjnym używana jest cena pre/post-market, jeśli jest nowsza.
- **Wykres historyczny** ze świec Yahoo (`chart`): 1m, 5m, 15m, 1h, 1d, 1wk, EMA20/50, zoom, sygnały sesji.
- **Własna lista spółek**: przycisk **Spółki** w górnym pasku albo menu **Dane → Spółki do śledzenia…** (⌘E). Wyszukiwarka Yahoo (akcje i ETF-y), od 3 do 12 pozycji, kolejność strzałkami (pierwsza spółka jest domyślna w panelach). Lista jest zapisana w `localStorage` (`sg-symbols-v1`); zapis zaczyna nową sesję papierową. Domyślnie: AAPL, MSFT, NVDA, TSLA, AMZN, META.
- **Wybór spółki dla wszystkich paneli**: klik w zakładkę spółki w panelu **Okazje** (albo wybór w wykresie historycznym) przełącza na nią księgę, metryki, profil ceny, sieć decyzyjną i wykres. Ponowny klik w wybraną zakładkę wraca do trybu auto (panele idą za najnowszym sygnałem).
- **Sygnały minutowe — tylko podgląd** (`web/strategy.js`, ten sam kod w aplikacji i w backteście; nie składają zleceń od wprowadzenia value investing): powrót do średniej na świecach 1-min z notowań sesji regularnej, tylko pozycje długie. KUP gdy cena jest ponad 2,5 odchylenia poniżej średniej 120 min; zamknięcie przy stop-loss −1% / take-profit +2% (każde notowanie), powrocie do średniej 60 min, po 120 min albo 5 min przed końcem sesji. Backtest: `cd macos && node ../backtest/backtest.js [dni] [koszt_pb] [SYMBOLE…]` (świece 1-min z Yahoo, ok. 30 dni). Wynik z 12.2026 (19 sesji, 12 spółek, 0,02% kosztu na stronę): ok. 300 transakcji, trafność ok. 60%, wynik bliski zera — strategia ogranicza ryzyko, ale nie ma udowodnionej przewagi. 8 wskaźników zostaje jako podgląd w panelach; w symulacji sygnały nadal daje demonstracyjny score.
- Transakcje w panelach są **papierowe**. Księga zleceń to najlepszy bid/ask z Yahoo plus model głębszych poziomów (Yahoo nie udostępnia pełnej księgi). To nie jest porada inwestycyjna.

## Legenda okien

Opis każdego okna (co pokazuje i jak to czytać) jest w [`macos/LEGENDA.txt`](macos/LEGENDA.txt). W aplikacji: menu **Pomoc → Legenda okien** (⌘/). Plik jest też dołączany do każdego wydania.

## Struktura

| Plik / katalog | Zawartość |
|---|---|
| `web/core.js` | symulator, silnik sygnałów, lista spółek (`WATCH`), `Panels.register` |
| `web/live.js` | kalendarz NYSE (`MARKET`), feed Yahoo (`makeYahooFeed`), lista `SOURCES` |
| `web/panels/*.js` | 11 paneli (portfel, model, księga, portret, sieć decyzyjna, strumień, metryki, rozkład, profil ceny, mapa wejść, wykres historyczny) |
| `web/watch.js` | okno „Spółki”: wyszukiwanie, dodawanie, usuwanie i kolejność śledzonych akcji |
| `web/layout.js` | układ okien: przeciąganie, zmiana rozmiaru, zamykanie, menu Panele, zapisane układy |
| `web/index.html` | układ strony, nagłówek ze stanem rynku, start (wybór źródła) |
| `macos/main.js` | aplikacja Electron: menu Dane / Sygnały / Widok / Aktualizacje, powiadomienia |
| `macos/feed.js` | odpytywanie notowań, budżet zapytań, pamięć podręczna historii, zapas z Yahoo |
| `macos/providers/*.js` | dostawcy: Yahoo (tryb testowy `SG_YAHOO_MOCK=1`), Alpaca, Twelve Data, EODHD, Stooq |
| `macos/broker/alpaca.js`, `macos/broker.*`, `macos/preload-broker.js` | konto maklerskie Alpaca (papierowe / na żywo) i okno „Konto Alpaca” |
| `macos/value/`, `macos/value.html`, `macos/value-page.js`, `macos/preload-value.js` | value investing: model wyceny, skaner (Yahoo), automat i okno „Skaner wartości” |
| `macos/keys.html` | okno kluczy API i limitów |
| `web/market.js` | kalendarz NYSE, wspólny dla strony i procesu głównego |
| `macos/updater.js` | aktualizacje z GitHub Releases |

## Okna paneli

Na ekranie szerszym niż 900 px każdy panel jest osobnym oknem na siatce 12 kolumn:
- **przeniesienie**: przeciągnij nagłówek panelu; sąsiednie panele same się rozsuwają,
- **zmiana rozmiaru**: przeciągnij uchwyt w prawym dolnym rogu,
- **zamknięcie**: × w nagłówku; ponowne otwarcie w menu **Panele** w górnym pasku,
- **układy**: „Domyślne ustawienia okien” oraz zapisywanie własnych układów pod nazwą (menu **Panele** albo w aplikacji menu **Widok**: ⌥⌘0 domyślny, ⌥⌘S zapisz, ⌥⌘1…9 moje układy),
- **dopasowanie do ekranu**: Widok → „Dopasuj okno do ekranu” (⌥⌘F) i „Dopasuj panele do wysokości okna” (⌥⌘H).

Bieżący układ jest w `localStorage` (`sg-layout-v1`), zapisane układy w `sg-layouts-v1`.

## Uruchomienie

**macOS (wymaga Node.js 22+, bo yahoo-finance2 4.x tego wymaga):**
```bash
cd macos
npm install
npm start            # uruchomienie z notowaniami Yahoo
npm test             # testy bez sieci (normalizacja, kalendarz NYSE, feed)
npm run build:mac    # paczki .app (Apple Silicon i Intel) w macos/out/
```
`SG_YAHOO_MOCK=1 npm start` uruchamia aplikację na udawanych notowaniach (bez sieci).

Niepodpisaną paczkę przed pierwszym uruchomieniem odblokuj:
```bash
xattr -cr "/Applications/Signal Grid US.app" && codesign --force --deep --sign - "/Applications/Signal Grid US.app"
```

**Web (jeden plik HTML, tylko symulacja):**
```bash
cd web && ./build.sh dist.html && open dist.html
```
Yahoo blokuje zapytania ze zwykłej przeglądarki, więc wersja web pokazuje symulację.

## Aktualizacje

Po każdym pushu (merge'u PR) do `main` workflow **Wydanie macOS** (`.github/workflows/release-macos.yml`) buduje paczki, podpisuje je ad-hoc i publikuje GitHub Release `v1.0.<numer>` z plikami `Signal-Grid-US-macOS-arm64.zip` i `Signal-Grid-US-macOS-x64.zip`.

Aplikacja sprawdza najnowsze wydanie przy uruchomieniu i co 6 godzin (menu **Aktualizacje**). Nową wersję pobiera w tle i instaluje przy ponownym uruchomieniu albo zamknięciu: podmienia `Signal Grid US.app`, zdejmuje kwarantannę i podpisuje ad-hoc. Działa bez certyfikatu Apple.

Repozytorium jest prywatne, więc aplikacja potrzebuje tokenu: **Aktualizacje → Token GitHub…**. Wklej token *fine-grained* z dostępem tylko do `K0V4L/signal-grid-us` i uprawnieniem **Contents: Read-only**. Token jest szyfrowany w pęku kluczy macOS.

## Bezpieczeństwo

- `macos/security.js`: każdy kanał IPC przyjmuje wywołania tylko z głównej ramki okna, dla którego powstał, i tylko gdy jest w nim strona aplikacji. Okna nie mogą nawigować poza swoją stronę ani otwierać nowych okien.
- `web/build.sh` dopisuje Content-Security-Policy z sumami SHA-256 wklejonych skryptów. Po każdej zmianie skryptu trzeba zbudować stronę od nowa. Tekst od dostawców danych trafia do HTML tylko przez `esc()`.
- `macos/updater.js` instaluje paczkę tylko z wydań właściciela repozytorium i tylko przy zgodnej sumie SHA-256 z API GitHuba. To chroni przed podmianą w transporcie, ale nie przed przejęciem konta GitHub, bo paczki nie mają podpisu Developer ID.
- `macos/fuses.mjs` wyłącza w paczkach `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` i `--inspect`.
- Wydanie: zadanie `build` ma tylko odczyt repozytorium, publikuje osobne zadanie `publish`.
