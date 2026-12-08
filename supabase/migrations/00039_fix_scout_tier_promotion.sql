-- Scout tier promotion never completed in production. Two causes:
--
-- 1. The column guard from 00030 (protect_admin_only_scout_columns)
--    blocks any change to trust_tier unless is_admin() is true, and
--    is_admin() reads auth.uid(), which is still the REQUESTER while the
--    errand-confirmation trigger runs. So when the requester confirmed a
--    delivery, the automatic promotion hit the guard, raised, and the
--    "exception when others" in maybe_upgrade_scout_trust_tier swallowed
--    it as a warning. The tier simply never changed.
--    Fix: updates made from inside another trigger (depth > 1) are
--    internal and allowed. Direct client updates run at depth 1 and stay
--    guarded exactly as before.
--
-- 2. Make the counting and promotion triggers (re)created idempotently,
--    then recount from the errands table and backfill any scout who
--    already qualifies.

create or replace function protect_admin_only_scout_columns()
returns trigger as $$
begin
  if is_admin() then
    return new;
  end if;

  -- Internal writes from our own security-definer triggers.
  if pg_trigger_depth() > 1 then
    return new;
  end if;

  if old.verification_status = 'rejected' and new.verification_status = 'pending' then
    if new.trust_tier is distinct from old.trust_tier
       or new.banned_at is distinct from old.banned_at
       or new.rejection_reason is distinct from old.rejection_reason
    then
      raise exception 'trust_tier, banned_at, and rejection_reason are admin-only writes';
    end if;
    return new;
  end if;

  if new.verification_status is distinct from old.verification_status
     or new.trust_tier is distinct from old.trust_tier
     or new.banned_at is distinct from old.banned_at
     or new.rejection_reason is distinct from old.rejection_reason
  then
    raise exception 'verification_status, trust_tier, banned_at, and rejection_reason are admin-only writes';
  end if;

  return new;
end;
$$ language plpgsql security definer;

create or replace function increment_completed_errands()
returns trigger as $$
begin
  if new.status = 'confirmed' and old.status is distinct from 'confirmed' and new.scout_id is not null then
    update scouts
    set completed_errands_count = completed_errands_count + 1
    where profile_id = new.scout_id;
  end if;
  return new;
end;
$$ language plpgsql security definer;

create or replace function maybe_upgrade_scout_trust_tier()
returns trigger as $$
declare
  scout_row scouts%rowtype;
  has_unresolved_dispute boolean;
  threshold int;
begin
  if new.status = 'confirmed' and old.status is distinct from 'confirmed' and new.scout_id is not null then
    select * into scout_row from scouts where profile_id = new.scout_id;
    select trust_tier_threshold into threshold from platform_settings where id = 1;

    if scout_row.trust_tier = 'new' and scout_row.completed_errands_count >= threshold then
      select exists (
        select 1
        from disputes d
        join errands e on e.id = d.errand_id
        where e.scout_id = new.scout_id
        and d.status = 'open'
      ) into has_unresolved_dispute;

      if not has_unresolved_dispute then
        update scouts set trust_tier = 'trusted' where profile_id = new.scout_id;
      end if;
    end if;
  end if;

  return new;
exception when others then
  raise warning 'maybe_upgrade_scout_trust_tier failed: %', SQLERRM;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists trg_increment_completed_errands on errands;
create trigger trg_increment_completed_errands
  after update on errands
  for each row
  execute function increment_completed_errands();

drop trigger if exists trg_maybe_upgrade_scout_trust_tier on errands;
create trigger trg_maybe_upgrade_scout_trust_tier
  after update on errands
  for each row
  execute function maybe_upgrade_scout_trust_tier();

-- Recount from the source of truth, then promote anyone who already
-- qualifies (same rule as the trigger: threshold reached, no open dispute).
update scouts s
set completed_errands_count = (
  select count(*) from errands e
  where e.scout_id = s.profile_id and e.status = 'confirmed'
);

alter table scouts disable trigger trg_protect_admin_only_scout_columns;

update scouts s
set trust_tier = 'trusted'
where s.trust_tier = 'new'
  and s.completed_errands_count >= (select trust_tier_threshold from platform_settings where id = 1)
  and not exists (
    select 1
    from disputes d
    join errands e on e.id = d.errand_id
    where e.scout_id = s.profile_id and d.status = 'open'
  );

alter table scouts enable trigger trg_protect_admin_only_scout_columns;
