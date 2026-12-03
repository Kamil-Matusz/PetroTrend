# Krótszy zimny start backendu: obraz natywny GraalVM

## Po co

Backend stoi na Azure Container Apps w darmowym planie, więc po kilku minutach bez ruchu
usypia (zero replik). Pierwsze wejście po przerwie czeka na start kontenera i Springa na JVM,
co na małym CPU trwa kilkanaście-kilkadziesiąt sekund. Cel: skrócić to o rząd wielkości,
nie wychodząc poza darmowy plan.

## Cele

- Backend w produkcji startuje jako obraz natywny GraalVM (start Springa w ułamku sekundy).
- Użytkownik czekający na uśpiony backend widzi, że serwer się budzi, a nie samo „Pobieranie”.
- Dalej 0 zł: bez `minReplicas: 1`, bez zewnętrznego pingowania.

## Poza zakresem

- Zmiana bazy (Postgres/Neon) i formularz Google to osobne tematy.
- Lokalny dev zostaje na JVM (`./gradlew bootRun`, testy jak dziś).
- Brak zmian w API i kontrakcie z frontendem.

## Porażka mimo „działa”

- Obraz natywny buduje się, ale któryś endpoint pada w runtime (brak refleksji/serializacji),
  a CI tego nie łapie.
- Lokalny workflow wymaga instalowania GraalVM.

## Rozważone podejścia

| Podejście | Za | Przeciw |
|---|---|---|
| **A. Obraz natywny GraalVM** (wybrane) | start Springa < 1 s, mniej RAM, mniejszy obraz | dłuższy build w CI, ryzyko błędów refleksji w runtime |
| B. Java 25 + Spring AOT + AOT cache | prawie bez ryzyka | start skraca się ok. 2×, dalej odczuwalny |
| `minReplicas: 1` | zero kodu | ok. 4 $/mies. (szacunek), nie jest darmowe |
| Ping z crona GitHub Actions | zero kodu | koszt jak `minReplicas: 1`, cron bywa opóźniony |

Wybrane: A - jedyne, które zmienia rząd wielkości i zostaje w darmowym planie.
A i B się nie łączą: AOT cache to mechanizm JVM, a obraz natywny nie uruchamia JVM.

## Projekt

**Build (backend).**
- `build.gradle`: plugin `org.graalvm.buildtools.native` (wersja zgodna ze Spring Boot 4.1).
  Spring AOT włącza się przez niego automatycznie.
- `Dockerfile`: etap budowania na `ghcr.io/graalvm/native-image-community:21`
  (`./gradlew nativeCompile -x test`), etap runtime na `gcr.io/distroless/base-debian12`
  z użytkownikiem `nonroot`. Lokalnie wystarczy Docker - GraalVM nie jest potrzebny.
- Java zostaje na 21.
- Jeśli coś wymaga hintów (springdoc/Scalar, Jackson dla `PagedModel`, konwersje Mongo),
  dodajemy `RuntimeHintsRegistrar` tylko dla tego, co faktycznie pada.

**CI.**
- Job `backend` bez zmian (testy na JVM).
- Job `docker` buduje obraz natywny, a przed `push` robi smoke test: kontener `mongo:8` +
  świeży obraz, czekanie na `/actuator/health`, potem `POST /api/fuelPrices`,
  `GET /api/fuelPrices/latest`, `GET /api/fuelPrices/search`, `GET /v3/api-docs`.
  Czerwony smoke test blokuje push na Docker Hub.

**Frontend.**
- `Loading` po ok. 3 s bez odpowiedzi dokleja drugą linię, np. „Serwer budzi się po przerwie,
  to potrwa kilka sekund”. Żadnego nowego pingu - prawdziwe zapytania same budzą backend,
  a Container Apps trzyma je do czasu wstania repliki.

**Dokumentacja.** README: sekcje Dockerfile/Tests and CI/Deployment opisują obraz natywny.

## Sukces

- CI na `main` buduje obraz natywny i przechodzi smoke test.
- W logach Container Apps `Started PetroTrendApplication in …` spada z kilkunastu sekund
  do poniżej 1 s; pierwsze wejście po przerwie trwa kilka sekund.

## Zostawione wykonawcy

- Dokładna wersja pluginu GraalVM i ewentualne hinty.
- Forma skryptu smoke testu (krok bash w jobie `docker`).
- Dokładny próg i treść komunikatu w `Loading`.
