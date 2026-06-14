# Cursus naar lichte tekst

Mobile-first webapp om cursuspagina's automatisch te scannen en om te zetten naar lichte tekstbestanden.

## Lichte GitHub Pages-versie

Deze uploadmap bevat geen zware lokale OCR-bestanden. De app laadt Tesseract.js, de OCR-core en taalbestanden via CDN. Je cursusfoto's worden niet naar die CDN's gestuurd: de OCR blijft lokaal in de browser draaien.

## Lokaal starten

Gebruik op Windows:

```powershell
.\start-local.cmd
```

Open daarna in je browser:

```text
http://localhost:4173
```

## Op iPhone gebruiken

Een iPhone geeft de camera alleen aan een veilige webpagina. Publiceer de app daarom via HTTPS, bijvoorbeeld met GitHub Pages.

### GitHub Pages

1. Zet deze map in een GitHub-repository.
2. Ga in GitHub naar `Settings` -> `Pages`.
3. Kies bij `Build and deployment` voor `Deploy from a branch`.
4. Kies branch `main` en folder `/root`.
5. Open de Pages-link op je iPhone.
6. Tik op `Start scannen` en geef cameratoegang.

De app stuurt geen cursusfoto's naar een server. OCR draait lokaal in de browser; alleen de statische appbestanden worden vanaf GitHub geladen.

## Export

De gescande tekst kan worden geexporteerd als:

- `.txt`
- `.md`
- `.docx`
