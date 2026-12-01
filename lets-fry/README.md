# Let's Fry – Rise of the Brot (auf deepscheitern.de)

- `index.html` + `seite.css` + `img/`: die Infoseite unter https://deepscheitern.de/lets-fry/
- `spielen/`: das fertig gebaute Spiel (Kopie von `game/dist` aus dem Repo `ddmeer321/Lets-Fry_Rise-of-the-Brot-`, Branch `claude/game`)
- Karte in DeepPlay: `games/lets-fry/config.json`

## Neue Spielversion einspielen

1. Im Spiel-Repo: `cd game && npm run build`
2. Hier `lets-fry/spielen/` leeren und `game/dist/index.html`, `game/dist/assets/`, `game/dist/data/` hineinkopieren (ohne `play.html`)
3. Version in `games/lets-fry/config.json` und die Versionsliste in `lets-fry/index.html` anpassen
