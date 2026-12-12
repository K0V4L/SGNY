# Signal Grid US

Animowany dashboard pokazujący, co robi aplikacja monitorująca akcje spółek z USA: skąd biorą się sygnały KUP/SPRZEDAJ, jak wpływają na portfel i jak wygląda rynek w tej chwili. Wzorowany na Signal Grid Crypto (`K0V4L/signal-grid`).

- **Dane**: [yahoo-finance2](https://github.com/gadicc/yahoo-finance2) 4.x, pobierane w **procesie głównym Electron** (`macos/yahoo.js`) i przekazywane stronie przez `macos/preload.js` (`window.sgYahoo`).
- Yahoo nie daje strumienia na żywo jak Binance, więc notowania (`quote`) są **odpytywane co 5 s** (menu **Dane → Odświeżanie notowań**: 2–30 s). Poza sesją co najwyżej co 30 s.
- **Stan rynku** w nagłówku: otwarty / przed sesją / po sesji / zamknięty, z odliczaniem do otwarcia lub zamknięcia. Stan bierze się z `marketState` Yahoo, odliczanie z kalendarza NYSE (`MARKET` w `web/live.js`, święta 2026–2027). Poza sesją ceny stoją i nie powstają nowe sygnały. W handlu pozasesyjnym używana jest cena pre/post-market, jeśli jest nowsza.
- **Wykres historyczny** ze świec Yahoo (`chart`): 1m, 5m, 15m, 1h, 1d, 1wk, EMA20/50, zoom, sygnały sesji.
- **Własna lista spółek**: przycisk **Spółki** w górnym pasku albo menu **Dane → Spółki do śledzenia…** (⌘E). Wyszukiwarka Yahoo (akcje i ETF-y), od 3 do 12 pozycji, kolejność strzałkami (pierwsza spółka jest domyślna w panelach). Lista jest zapisana w `localStorage` (`sg-symbols-v1`); zapis zaczyna nową sesję papierową. Domyślnie: AAPL, MSFT, NVDA, TSLA, AMZN, META.
- **Wybór spółki dla wszystkich paneli**: klik w zakładkę spółki w panelu **Okazje** (albo wybór w wykresie historycznym) przełącza na nią księgę, metryki, profil ceny, sieć decyzyjną i wykres. Ponowny klik w wybraną zakładkę wraca do trybu auto (panele idą za najnowszym sygnałem).
- Sygnały liczone lokalnie z 8 wskaźników na serii notowań; transakcje są **papierowe**. Księga zleceń to najlepszy bid/ask z Yahoo plus model głębszych poziomów (Yahoo nie udostępnia pełnej księgi). To nie jest porada inwestycyjna.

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
| `macos/yahoo.js` | odpytywanie Yahoo (`quote`, `chart`, `search`), normalizacja notowań, tryb testowy `SG_YAHOO_MOCK=1` |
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
