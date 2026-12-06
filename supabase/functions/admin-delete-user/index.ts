import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const AVATAR_BUCKET = "avatars";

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
    "Vary": "Origin",
  };
}

function json(cors: Record<string, string>, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

type AdminClient = ReturnType<typeof createClient>;

/**
 * Entfernt die Profilbilder eines Nutzers ueber die Storage-API.
 *
 * Frueher machte das der Datenbank-Trigger `profiles_delete_avatar` per
 * `delete from storage.objects`. Genau das verbietet Supabase aber
 * (`protect_objects_delete`), und weil dieser Schutz FOR EACH STATEMENT
 * greift, scheiterte er auch bei Nutzern ganz ohne Profilbild - das Loeschen
 * war dadurch komplett kaputt, nicht nur die Bildbereinigung.
 *
 * Der Trigger loeschte ausserdem nur die Zeile in storage.objects; die
 * Bilddatei selbst waere im Bucket liegengeblieben. Die Storage-API raeumt
 * beides ab, deshalb gehoert der Schritt hierher und nicht in die Datenbank.
 *
 * Rueckgabe: leerer String, wenn alles weg ist, sonst ein kurzer Grund.
 */
async function loescheAvatare(admin: AdminClient, userId: string): Promise<string> {
  const bucket = admin.storage.from(AVATAR_BUCKET);

  const { data: dateien, error: listeFehler } = await bucket.list(userId);
  if (listeFehler) return "Profilbild konnte nicht gelesen werden";
  if (!dateien || dateien.length === 0) return "";

  // list() gibt bei leeren Ordnern einen Platzhalter ohne id zurueck; der
  // laesst sich nicht loeschen und wuerde die ganze Anfrage scheitern lassen.
  const pfade = dateien.filter((d) => d.id).map((d) => `${userId}/${d.name}`);
  if (pfade.length === 0) return "";

  const { error: loeschFehler } = await bucket.remove(pfade);
  return loeschFehler ? "Profilbild konnte nicht geloescht werden" : "";
}

Deno.serve(async (req) => {
  const cors = corsHeadersFor(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const { targetId } = await req.json();
    if (!targetId) return json(cors, { error: "Ungültige Anfrage." }, 400);

    const authHeader = req.headers.get("Authorization") ?? "";
    const callerClient = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } });
    const { data: callerAuth } = await callerClient.auth.getUser();
    if (!callerAuth?.user) return json(cors, { error: "Nicht angemeldet." }, 401);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: callerProfile } = await admin.from("profiles").select("role").eq("id", callerAuth.user.id).maybeSingle();
    if (callerProfile?.role !== "owner") return json(cors, { error: "Keine Berechtigung." }, 403);

    if (targetId === callerAuth.user.id) {
      return json(cors, { error: "Du kannst dich nicht selbst löschen." }, 400);
    }

    const { data: targetProfile } = await admin.from("profiles").select("role").eq("id", targetId).maybeSingle();
    if (!targetProfile) return json(cors, { error: "Benutzer nicht gefunden." }, 404);

    if (targetProfile.role === "owner") {
      const { count } = await admin.from("profiles").select("*", { count: "exact", head: true }).eq("role", "owner");
      if ((count ?? 0) <= 1) {
        return json(cors, { error: "Der letzte Owner kann nicht gelöscht werden." }, 400);
      }
    }

    // Seit 06.12.2026: Ohne diesen Schritt scheiterte das Loeschen bei jedem
    // Konto, dessen Gegenstaende in einer Cursor-Clicker-Tauschhistorie
    // stehen (ON DELETE RESTRICT in cc_trade_items). Bricht offene Tausche
    // ab, ersetzt den Namen in der Historie und loest die Verweise. Siehe
    // Migration 20261206094919_konto_loeschen_vorbereiten.
    const { error: vorbereitungsFehler } = await admin.rpc("konto_loeschen_vorbereiten", { p_user_id: targetId });
    if (vorbereitungsFehler) {
      console.error("admin-delete-user: Vorbereitung fehlgeschlagen", vorbereitungsFehler.message);
      return json(cors, { error: "Benutzer konnte nicht gelöscht werden." }, 500);
    }

    // Reihenfolge mit Absicht: erst das Konto, dann das Bild. Scheitert das
    // Aufraeumen, bleibt eine Datei liegen - aergerlich, aber das Konto ist
    // weg, und darum ging es. Andersherum haetten wir jemandem sein
    // Profilbild genommen, ohne dass die Loeschung ueberhaupt klappt.
    const { error } = await admin.auth.admin.deleteUser(targetId);
    if (error) return json(cors, { error: "Benutzer konnte nicht gelöscht werden." }, 500);

    const aufraeumen = await loescheAvatare(admin, targetId);
    if (aufraeumen) {
      // Sichtbar machen statt verschlucken: ein liegengebliebenes Profilbild
      // ist ein personenbezogenes Datum, das eigentlich mitgehen sollte.
      console.warn(`admin-delete-user: ${aufraeumen} (${targetId})`);
      return json(cors, {
        ok: true,
        hinweis: "Konto gelöscht — das Profilbild konnte aber nicht entfernt werden und liegt noch im Bucket „avatars\".",
      });
    }

    return json(cors, { ok: true });
  } catch {
    return json(cors, { error: "Ungültige Anfrage." }, 400);
  }
});
