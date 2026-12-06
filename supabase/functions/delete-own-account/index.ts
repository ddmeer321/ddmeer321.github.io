import { createClient } from "npm:@supabase/supabase-js@2.57.4";

// Konto selbst loeschen, aus dem Profil heraus.
//
// Ablauf:
//   1. Wer fragt an? (Sitzung aus dem Authorization-Header)
//   2. Owner-Konto? -> verweigern. Der Owner loescht sich nicht per Knopf.
//   3. Passwort noch einmal pruefen. Eine gestohlene oder vergessene offene
//      Sitzung allein darf kein Konto loeschen koennen.
//   4. konto_loeschen_vorbereiten(): offene Tausche abbrechen, Namen in der
//      Tauschhistorie ersetzen, Verweise loesen (siehe Migration
//      20261206094919).
//   5. Konto loeschen. Profil, Spielstaende und Cursor-Clicker-Daten gehen
//      per CASCADE mit.
//   6. Profilbilder aus dem Speicher entfernen.
//
// Gegen Passwort-Raten: Ein falsches Passwort zaehlt als fehlgeschlagener
// Login (login_attempts, art = 'login'). Damit greift dieselbe Sperre wie
// beim Anmelden, und wer hier raet, sperrt sich auch dort.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const AVATAR_BUCKET = "avatars";
const MAX_FEHLVERSUCHE = 5;
const FENSTER_MINUTEN = 15;

const ALLOWED_ORIGINS = [
  "https://ddmeer321.github.io",
  "https://deepscheitern.de",
  "https://www.deepscheitern.de",
  "http://127.0.0.1:8899",
  "http://localhost:8899",
];

function corsHeadersFor(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  const allowOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
}

function json(cors: Record<string, string>, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8" },
  });
}

type AdminClient = ReturnType<typeof createClient>;

async function zuVieleFehlversuche(admin: AdminClient, kennung: string) {
  const seit = new Date(Date.now() - FENSTER_MINUTEN * 60_000).toISOString();
  const { count } = await admin
    .from("login_attempts")
    .select("*", { count: "exact", head: true })
    .eq("identifier_normalized", kennung)
    .eq("art", "login")
    .eq("success", false)
    .gte("created_at", seit);
  return (count ?? 0) >= MAX_FEHLVERSUCHE;
}

// Gleiche Logik wie in admin-delete-user. Rueckgabe: leer = alles weg.
async function loescheAvatare(admin: AdminClient, userId: string): Promise<string> {
  const bucket = admin.storage.from(AVATAR_BUCKET);
  const { data: dateien, error: listeFehler } = await bucket.list(userId);
  if (listeFehler) return "Profilbild konnte nicht gelesen werden";
  if (!dateien || dateien.length === 0) return "";
  const pfade = dateien.filter((d) => d.id).map((d) => `${userId}/${d.name}`);
  if (pfade.length === 0) return "";
  const { error: loeschFehler } = await bucket.remove(pfade);
  return loeschFehler ? "Profilbild konnte nicht geloescht werden" : "";
}

Deno.serve(async (req) => {
  const cors = corsHeadersFor(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(cors, { error: "Methode nicht erlaubt." }, 405);

  try {
    const { password } = await req.json().catch(() => ({}));
    if (typeof password !== "string" || password.length === 0) {
      return json(cors, { error: "Bitte gib dein Passwort ein." }, 400);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) return json(cors, { error: "Nicht angemeldet." }, 401);
    const jwt = authHeader.slice("Bearer ".length).trim();

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: aufrufer, error: aufruferFehler } = await admin.auth.getUser(jwt);
    const user = aufrufer?.user;
    if (aufruferFehler || !user) return json(cors, { error: "Nicht angemeldet." }, 401);

    const { data: profil } = await admin
      .from("profiles")
      .select("role, username_normalized")
      .eq("id", user.id)
      .maybeSingle();
    if (profil?.role === "owner") {
      return json(cors, { error: "Das Owner-Konto lässt sich hier nicht löschen." }, 403);
    }

    const kennung = profil?.username_normalized ?? user.id;
    const ip = req.headers.get("x-forwarded-for") ?? "unknown";
    if (await zuVieleFehlversuche(admin, kennung)) {
      return json(cors, { error: "Zu viele falsche Passwörter. Bitte versuch es später noch einmal." }, 429);
    }

    // Passwort pruefen, mit einem frischen Client ohne Sitzung.
    if (!user.email) return json(cors, { error: "Konto ohne Anmeldedaten – bitte melde dich beim Support." }, 400);
    const anon = createClient(SUPABASE_URL, ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: pwFehler } = await anon.auth.signInWithPassword({ email: user.email, password });
    if (pwFehler) {
      await admin.from("login_attempts").insert({
        identifier_normalized: kennung, ip, success: false, art: "login",
      });
      // 403, nicht 401: Bei 401 erneuert invokeAuthenticatedFunction die
      // Sitzung und schickt die Anfrage ein zweites Mal - ein Tippfehler
      // zaehlte dann doppelt, und die Sperre kaeme nach 3 statt 5 Versuchen.
      return json(cors, { error: "Das Passwort stimmt nicht." }, 403);
    }

    const { error: vorbereitungsFehler } = await admin.rpc("konto_loeschen_vorbereiten", { p_user_id: user.id });
    if (vorbereitungsFehler) {
      console.error("delete-own-account: Vorbereitung fehlgeschlagen", vorbereitungsFehler.message);
      return json(cors, { error: "Dein Konto konnte gerade nicht gelöscht werden. Es wurde nichts verändert." }, 500);
    }

    const { error: loeschFehler } = await admin.auth.admin.deleteUser(user.id);
    if (loeschFehler) {
      console.error("delete-own-account: deleteUser fehlgeschlagen", loeschFehler.message);
      return json(cors, { error: "Dein Konto konnte gerade nicht gelöscht werden." }, 500);
    }

    const aufraeumen = await loescheAvatare(admin, user.id);
    if (aufraeumen) {
      // Konto ist weg; ein liegengebliebenes Bild sichtbar machen statt
      // verschlucken - es ist ein personenbezogenes Datum.
      console.warn(`delete-own-account: ${aufraeumen} (${user.id})`);
    }

    return json(cors, { ok: true });
  } catch {
    return json(cors, { error: "Ungültige Anfrage." }, 400);
  }
});
