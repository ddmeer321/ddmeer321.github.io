-- Konto loeschen, auch wenn jemand im Cursor Clicker getauscht hat.
--
-- Problem bisher: Beim Loeschen eines Kontos loescht die Datenbank per
-- CASCADE auch seine Gegenstaende (cc_inventory_items). Kommt einer davon in
-- irgendeinem Tausch vor - auch einem laengst abgeschlossenen -, verbietet
-- cc_trade_items das (ON DELETE RESTRICT, item_id ist Teil des
-- Primaerschluessels). Damit scheiterte das Loeschen fuer jedes Konto mit
-- Tauschhistorie, auch ueber das Admin-Panel. Am 06.12.2026 betraf das
-- 6 von 21 Konten.
--
-- Loesung: Gegenstaende, die in einer Tauschhistorie stehen, verlieren beim
-- Loeschen nur ihren Besitzer (owner_id = null) statt selbst geloescht zu
-- werden. Ein Gegenstand ohne Besitzer taucht in keinem Inventar mehr auf und
-- enthaelt nur Spieldaten. Die Historie des Handelspartners bleibt
-- vollstaendig; angezeigt wird ohnehin die Kopie in item_snapshot.
--
-- Vorher in einer zurueckgerollten Transaktion am Konto mit der groessten
-- Tauschhistorie geprobt: 10 offene Tausche abgebrochen, 50 Gegenstaende weg,
-- 7 Historien-Eintraege erhalten, Name ueberall ersetzt, Konto geloescht.

alter table public.cc_inventory_items alter column owner_id drop not null;

-- Wird von den Edge Functions delete-own-account und admin-delete-user
-- direkt vor auth.admin.deleteUser() aufgerufen. Nur der Server darf das.
create or replace function public.konto_loeschen_vorbereiten(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trade record;
  v_offen int := 0;
  v_ereignis text;
  v_verwaist int;
begin
  if p_user_id is null then
    raise exception 'user_id fehlt';
  end if;

  -- Offene Tausche abbrechen. Wie cc_close_trade: Sperren aller beteiligten
  -- Gegenstaende loesen (auch die des Partners - sonst blieben seine Sachen
  -- fuer immer gesperrt), Status setzen, Ereignis protokollieren. Anders als
  -- cc_close_trade auch fuer 'accepted' und ohne cc_assert_active_user, das
  -- bei gesperrten oder nicht freigegebenen Konten abbrechen wuerde.
  for v_trade in
    select id, initiator_id from public.cc_trades
    where p_user_id in (initiator_id, recipient_id)
      and status in ('draft', 'offered', 'accepted')
    for update
  loop
    v_ereignis := case when v_trade.initiator_id = p_user_id then 'cancelled' else 'declined' end;
    update public.cc_inventory_items set trade_lock_id = null where trade_lock_id = v_trade.id;
    update public.cc_trades set status = v_ereignis where id = v_trade.id;
    insert into public.cc_trade_events (trade_id, actor_id, event_type)
      values (v_trade.id, p_user_id, v_ereignis);
    v_offen := v_offen + 1;
  end loop;

  -- Gegenstaende aus der Tauschhistorie vom Konto loesen (siehe oben).
  update public.cc_inventory_items set owner_id = null
    where owner_id = p_user_id
      and id in (select item_id from public.cc_trade_items);
  get diagnostics v_verwaist = row_count;

  -- Der Name steht als Text in der Historie des Partners - der muss weg.
  update public.cc_trades
    set initiator_username = 'Gelöschtes Konto', initiator_player_id = '—'
    where initiator_id = p_user_id;
  update public.cc_trades
    set recipient_username = 'Gelöschtes Konto', recipient_player_id = '—'
    where recipient_id = p_user_id;

  -- Verweis ohne CASCADE, wuerde das Loeschen sonst blockieren.
  update public.cc_accounts set freigegeben_von = null where freigegeben_von = p_user_id;

  return jsonb_build_object('offene_abgebrochen', v_offen, 'gegenstaende_aus_historie_geloest', v_verwaist);
end;
$$;

revoke all on function public.konto_loeschen_vorbereiten(uuid) from public, anon, authenticated;
grant execute on function public.konto_loeschen_vorbereiten(uuid) to service_role;
