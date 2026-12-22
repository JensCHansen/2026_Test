# Side by Side

Städte und Flughäfen im echten Größenvergleich: zwei Satellitenkarten nebeneinander, gekoppelt auf denselben Maßstab, darunter die wichtigsten Fakten.

## Starten

```bash
npm install
npm run dev
```

Danach die angezeigte Adresse im Browser öffnen (meist http://localhost:5173). `npm run build` erzeugt in `dist/` eine statische Seite, die auf jedem Webserver läuft. API-Keys sind nicht nötig.

## Funktionen

- **Gleicher Maßstab:** Beide Karten zeigen gleich viele Meter pro Pixel. Die Verzerrung der Mercator-Karte je nach Breitengrad ist herausgerechnet.
- **Auflegen:** den Umriss des einen Orts auf die andere Karte legen, verschieben und drehen
- **Größenvergleich:** Fußballfeld, A380, Eiffelturm, Central Park oder Saarland einblenden und verschieben
- **Messen:** eine Strecke erscheint auf beiden Karten gleich lang
- **Fakten, Form und Klima** im direkten Vergleich
- **Zufallsduell, Link zur exakten Ansicht, Export als PNG**

## Daten

| Quelle | Wofür |
| --- | --- |
| Esri World Imagery | Satellitenbilder, Beschriftung, Straßen |
| OpenStreetMap (Photon, Nominatim) | Suche, Stadtgrenzen, Flughafengelände |
| Wikidata | Einwohner, Fläche, Gründung, Passagiere |
| Open-Meteo | Temperatur, Niederschlag, Zeitzone |
| OurAirports | Flughäfen und Landebahnen, gebündelt in `public/data/airports.json` |

Die Flughafendaten lassen sich mit `npm run data:airports` aktualisieren. Alle Dienste sind für private Nutzung in kleinem Umfang gedacht. Vor einer öffentlichen oder kommerziellen Nutzung bitte die Bedingungen prüfen, vor allem die von Esri, Nominatim und Open-Meteo.

Stadtgrenzen sind Verwaltungsgrenzen und nur bedingt vergleichbar. Entfernte Gebietsteile, etwa die Inseln Tokios, blendet die App aus.

## Tests

```bash
npm test
```
