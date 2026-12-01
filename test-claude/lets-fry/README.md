# Let's Fry – Rise of the Brot (Testbereich auf deepscheitern.de)

- `index.html` + `seite.css` + `img/`: die Infoseite unter https://deepscheitern.de/test-claude/lets-fry/ (nur für Tester/Admin/Owner, über `test-gate.js`)
- `spielen/`: das fertig gebaute Spiel (Kopie von `game/dist` aus dem Repo `ddmeer321/Lets-Fry_Rise-of-the-Brot-`, Branch `claude/game`)
- Karte im Testbereich: `test-claude/index.html`
- Öffentlich machen: Ordner nach `/lets-fry/` verschieben, Test-Gate und `noindex` entfernen, `games/lets-fry/config.json` anlegen und in `config/games.js` eintragen

## Neue Spielversion einspielen

1. Im Spiel-Repo: `cd game && npm run build`
2. Hier `spielen/assets/` und `spielen/data/` durch die aus `game/dist` ersetzen und in `spielen/index.html` die beiden `index-….js/.css`-Namen anpassen (die Test-Gate-Zeilen dort behalten)
3. Versionsliste in `index.html` anpassen
