-- Records two fixes that were applied by hand in the Supabase SQL editor,
-- so a database rebuilt from these migrations matches production.
-- Every statement is safe to run again.

-- 1. pg_net's body argument is jsonb. The original send_push_for_notification
--    (00024) passed text, the call failed, and the exception handler hid it,
--    so no push was ever sent from the database.
create or replace function public.send_push_for_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  token_rec record;
begin
  for token_rec in
    select token from public.push_tokens where user_id = new.user_id
  loop
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Accept', 'application/json'
      ),
      body := jsonb_build_object(
        'to', token_rec.token,
        'title', new.title,
        'body', coalesce(new.body, ''),
        'sound', 'default',
        'priority', 'high',
        'data', jsonb_build_object(
          'notificationId', new.id,
          'type', new.type,
          'errandId', new.errand_id
        )
      )
    );
  end loop;
  return new;
exception when others then
  raise warning 'send_push_for_notification failed: %', sqlerrm;
  return new;
end;
$$;

-- 2. One row per device token, so a phone shared between accounts only
--    notifies whoever is signed in. register_push_token moves the token
--    to the current user.
delete from public.push_tokens a
using public.push_tokens b
where a.token = b.token
  and (a.created_at, a.id) < (b.created_at, b.id);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.push_tokens'::regclass and conname = 'push_tokens_token_key'
  ) then
    alter table public.push_tokens add constraint push_tokens_token_key unique (token);
  end if;
end $$;

create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.push_tokens (user_id, token, platform)
  values (auth.uid(), p_token, p_platform)
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform;
$$;

revoke all on function public.register_push_token(text, text) from public;
grant execute on function public.register_push_token(text, text) to authenticated;
