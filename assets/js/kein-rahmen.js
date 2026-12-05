/* Schutz gegen Clickjacking.

   Dabei bettet eine fremde Seite diese hier unsichtbar in einen Rahmen ein
   und legt eigene Knoepfe darueber - wer dort klickt, klickt in Wahrheit
   hier: "Rolle aendern", "Sperren", "Konto loeschen".

   Normalerweise verbietet das ein Server-Header (X-Frame-Options bzw.
   frame-ancestors). GitHub Pages erlaubt aber keine eigenen Header, und im
   <meta>-Tag wirkt frame-ancestors nicht. Deshalb dieses Skript.

   Es blendet die Seite zuerst aus und versucht dann, aus dem Rahmen
   auszubrechen. Die Reihenfolge ist Absicht: Ein Angreifer kann den
   Ausbruch mit einem sandbox-Rahmen verhindern - das Ausblenden nicht.
   Dann sieht er eben eine leere Flaeche, auf die niemand klicken kann.

   Muss im <head> stehen, ohne defer/async, damit es vor dem ersten
   Bild greift. */
(function () {
  if (window.top === window.self) return;
  document.documentElement.style.display = 'none';
  try {
    window.top.location = window.self.location.href;
  } catch (e) {
    // Ausbruch blockiert (sandbox) - die Seite bleibt ausgeblendet.
  }
})();
