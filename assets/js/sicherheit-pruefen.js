/* "Glaub's nicht, pruef es selbst" auf sicherheit.html.

   Jeder Test schickt aus dem Browser des Besuchers einen echten Angriff an
   den echten Server und zeigt die echte Antwort. Bestanden ist ein Test nur,
   wenn der Server ablehnt. Faellt eine Schutzmassnahme irgendwann weg, steht
   hier rot - und genau das soll so sein.

   Keiner der Tests kann etwas anlegen, aendern oder loeschen:
   - Lesen: es wird nur gelesen.
   - Registrierung: mit einer ungueltigen E-Mail-Adresse. Selbst wenn die
     Direkt-Registrierung wieder offen waere, entstuende kein Konto.
   - Verwaltung: ohne Anmeldung, an eine Kennung, die es nicht gibt.
   - Rahmen: in einer Sandbox, die das Umleiten dieses Fensters verbietet.
     Zeigt die Seite nur an, die Verwaltung selbst prueft serverseitig.
   - Pruefwert: liest nur Dateien. */
(() => {
  const cfg = window.DS_SUPABASE;
  const liste = document.getElementById("pruef-liste");
  const alleKnopf = document.getElementById("pruef-alle");
  if (!liste || !alleKnopf) return;
  if (!cfg || !window.supabase) {
    liste.insertAdjacentHTML("beforebegin",
      '<p class="pruef-hinweis">Die Prüfungen konnten nicht geladen werden. Lädt ein Skriptblocker hier etwas nicht?</p>');
    return;
  }

  // Eigene Verbindung ohne gespeicherte Sitzung: Auch wer gerade angemeldet
  // ist, prueft hier wie ein Fremder - sonst saehe er beim Lese-Test sein
  // eigenes Profil und hielte das fuer ein Leck.
  const gast = window.supabase.createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "ds-sicherheitstest" },
  });

  const LIB = "/assets/vendor/supabase-js-2.120.0.js";
  const LIB_ORIGINAL = "https://data.jsdelivr.com/v1/packages/npm/@supabase/supabase-js@2.120.0?structure=flat";

  async function lesen(tabelle) {
    const { data, error } = await gast.from(tabelle).select("*").limit(5);
    if (error) return { ok: true, text: `Server: „${error.message}“ – Zugriff verweigert.` };
    const n = (data || []).length;
    return n === 0
      ? { ok: true, text: "Server antwortet mit 0 Einträgen. Ohne Anmeldung ist nichts zu sehen." }
      : { ok: false, text: `Server liefert ${n} Einträge an einen Fremden aus. Das darf nicht sein.` };
  }

  const tests = {
    profile: () => lesen("profiles"),
    spielstaende: () => lesen("game_saves"),

    async registrierung() {
      const { error } = await gast.auth.signUp({ email: "kein-gueltiges-format", password: "x" });
      if (error && error.code === "signup_disabled") {
        return { ok: true, text: `Server: „${error.message}“ – Konten entstehen nur über das Formular mit Bot-Prüfung.` };
      }
      return { ok: false, text: `Der Server hat die Registrierung nicht grundsätzlich abgelehnt („${error ? error.message : "keine Fehlermeldung"}“).` };
    },

    async verwaltung() {
      const res = await fetch(cfg.url + "/functions/v1/admin-update-role", {
        method: "POST",
        headers: { apikey: cfg.anonKey, Authorization: "Bearer " + cfg.anonKey, "Content-Type": "application/json" },
        body: JSON.stringify({ targetId: "00000000-0000-0000-0000-000000000000", newRole: "owner" }),
      });
      const body = await res.json().catch(() => ({}));
      const meldung = body.error || body.message || "";
      return res.status === 401 || res.status === 403
        ? { ok: true, text: `Versuch „Rolle auf Owner setzen“ → HTTP ${res.status}${meldung ? ` „${meldung}“` : ""}. Abgewiesen.` }
        : { ok: false, text: `Unerwartete Antwort: HTTP ${res.status}.` };
    },

    rahmen() {
      return new Promise((fertig) => {
        const box = document.getElementById("pruef-rahmen");
        box.hidden = false;
        box.textContent = "";
        const frame = document.createElement("iframe");
        // Die Verwaltungsseite, nicht die Login-Seite: Dort ist Clickjacking am
        // gefaehrlichsten, und sie laedt nichts von fremden Servern - die
        // Login-Seite wuerde Cloudflare Turnstile mitladen.
        // Ohne allow-top-navigation: Der Rahmenschutz der Seite will
        // ausbrechen und dieses Fenster umleiten - das wuerde den Besucher
        // von hier wegwerfen. allow-same-origin, damit wir nachsehen koennen.
        frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
        frame.title = "Verwaltungsseite in einem Rahmen (Test)";
        frame.src = "/admin/?rahmentest=" + Date.now();
        const uhr = setTimeout(() => fertig({ ok: false, text: "Die Seite im Rahmen hat nicht rechtzeitig geladen." }), 8000);
        frame.addEventListener("load", () => {
          clearTimeout(uhr);
          let anzeige = "";
          try { anzeige = frame.contentWindow.getComputedStyle(frame.contentDocument.documentElement).display; } catch (e) { /* egal */ }
          fertig(anzeige === "none"
            ? { ok: true, text: "Die Verwaltungsseite hat erkannt, dass sie eingebettet ist, und sich unsichtbar gemacht – der Kasten oben bleibt leer." }
            : { ok: false, text: "Die Verwaltungsseite ist im fremden Rahmen sichtbar geblieben." });
        });
        box.appendChild(frame);
      });
    },

    async bibliothek() {
      const [eigen, original] = await Promise.all([
        fetch(LIB, { cache: "no-store" }).then((r) => r.arrayBuffer()),
        fetch(LIB_ORIGINAL).then((r) => r.json()),
      ]);
      const digest = await crypto.subtle.digest("SHA-256", eigen);
      const hierWert = btoa(String.fromCharCode(...new Uint8Array(digest)));
      const datei = (original.files || []).find((f) => f.name === "/dist/umd/supabase.js");
      const dortWert = datei ? datei.hash : "";
      const kurz = (s) => s.slice(0, 12) + "…";
      return dortWert && hierWert === dortWert
        ? { ok: true, text: `Prüfwert hier ${kurz(hierWert)}, beim Original ${kurz(dortWert)} – identisch, Byte für Byte.` }
        : { ok: false, text: `Prüfwerte weichen ab: hier ${kurz(hierWert)}, Original ${dortWert ? kurz(dortWert) : "nicht abrufbar"}.` };
    },
  };

  async function pruefe(zeile) {
    const name = zeile.dataset.test;
    const knopf = zeile.querySelector(".pruef-knopf");
    const ergebnis = zeile.querySelector(".pruef-ergebnis");
    knopf.disabled = true;
    zeile.dataset.zustand = "laeuft";
    ergebnis.textContent = "Wird geprüft …";
    let r;
    try {
      r = await tests[name]();
    } catch (e) {
      r = { ok: null, text: "Der Test konnte nicht durchlaufen (keine Verbindung?). Das sagt nichts über die Sicherheit." };
    }
    zeile.dataset.zustand = r.ok === true ? "ok" : r.ok === false ? "fehler" : "unklar";
    ergebnis.textContent = (r.ok === true ? "Bestanden. " : r.ok === false ? "Nicht bestanden. " : "") + r.text;
    knopf.disabled = false;
    knopf.textContent = "Nochmal";
  }

  liste.querySelectorAll(".pruef-zeile").forEach((zeile) => {
    zeile.querySelector(".pruef-knopf").addEventListener("click", () => pruefe(zeile));
  });
  alleKnopf.addEventListener("click", async () => {
    alleKnopf.disabled = true;
    for (const zeile of liste.querySelectorAll(".pruef-zeile")) await pruefe(zeile);
    alleKnopf.disabled = false;
  });
})();
