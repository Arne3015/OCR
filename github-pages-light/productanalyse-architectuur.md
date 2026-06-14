# Cursus naar lichte tekst

## Productanalyse

Het kernprobleem is niet "een foto maken van elke pagina", maar een rustige automatische workflow:

1. camera boven de pagina houden;
2. app beslist of de pagina goed zichtbaar is;
3. app scant vanzelf;
4. OCR zet de scan om naar echte tekst;
5. app zegt duidelijk wanneer de volgende pagina aan de beurt is;
6. eindresultaat blijft een licht tekstbestand.

De MVP is daarom gebouwd rond feedback en beslisregels. De gebruiker hoeft niet te raden of een pagina goed genoeg is: de interface toont steeds een korte opdracht, zoals "Pagina niet volledig zichtbaar", "Te donker", "Houd de camera stil" of "Pagina gescand, ga naar de volgende pagina".

## Aanbevolen architectuur

De gekozen stack is een lokale browserapp:

- Browsercamera via `getUserMedia`.
- Frameanalyse via Canvas 2D.
- Lokale OCR via Tesseract.js.
- Lokale Tesseract core-bestanden en lokale `nld`/`eng` taaldata.
- Geen server-side upload van cursusbeelden.
- Tekst opgeslagen in `localStorage`; beelden worden alleen tijdelijk in geheugen gebruikt tijdens OCR.
- Export naar `.txt`, `.md` en `.docx`.

Waarom geen Next.js of React in deze MVP:

- De werkmap had geen lokale React/Vite-toolchain.
- De belangrijkste risico's zitten in camera, scanbeslissing en OCR, niet in componentcomplexiteit.
- Een dependency-arme app is sneller lokaal te draaien en makkelijker privacy-first te houden.

## Automatische scanlogica

Elke paar honderd milliseconden analyseert de app een videoframe:

- Helderheid: gemiddelde lichtwaarde mag niet te laag of te hoog zijn.
- Scherpte: Laplacian-variantie schat blur.
- Stabiliteit: verschil met het vorige frame moet laag genoeg zijn.
- Paginazichtbaarheid: de app zoekt een groot, licht, rechthoekig vlak met marges in beeld.
- Confidence-score: gecombineerde score van licht, scherpte, stabiliteit en pagina-herkenning.

Pas als alle controles goed zijn en het beeld kort stabiel blijft, wordt automatisch gescand. Daarna wacht de app tot het frame duidelijk genoeg verandert, zodat dezelfde pagina niet dubbel wordt gescand.

## Bestandsstructuur

```text
.
├── index.html
├── package.json
├── server.mjs
├── start-local.ps1
├── public/
│   └── vendor/
│       ├── tesseract/
│       ├── tesseract-core/
│       └── tessdata/
├── src/
│   ├── app.js
│   ├── exporters.js
│   ├── ocr.js
│   ├── quality.js
│   └── styles.css
└── outputs/
    └── productanalyse-architectuur.md
```

## Lokaal draaien

Start in PowerShell vanuit deze map:

```powershell
.\start-local.ps1
```

Open daarna:

```text
http://localhost:4173
```

Camera's werken in browsers alleen in een veilige context. `localhost` werkt lokaal op dezelfde machine. Voor testen op een echte gsm via een LAN-adres is HTTPS nodig, bijvoorbeeld via een veilige tunnel of een lokaal vertrouwd certificaat.

## MVP nu

- Start/stop camera.
- Live camerabeeld.
- Automatische kwaliteitscontrole.
- Automatische scan zodra de pagina goed genoeg is.
- Lokale OCR naar echte tekst.
- Teller voor gescande pagina's.
- Tekst bekijken en verbeteren.
- Hoofdstuktitels per pagina.
- Pagina verwijderen of opnieuw scannen.
- Export naar `.txt`, `.md` en `.docx`.

## Verbeteringen na MVP

- OpenCV.js contourdetectie voor sterkere paginaranden en perspectiefcorrectie.
- Deskew en perspectiefcorrectie voordat OCR start.
- PWA-installatie en offline caching van OCR-assets.
- Betere taalkeuze per cursus.
- Optionele server-OCR voor moeilijke scans, met expliciete uploadmelding.
- Batchcontrole voor lage confidence-scores.
