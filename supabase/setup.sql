-- Vohra Firehawks: online booking and the admin panel, for a Supabase project.
-- Made from shared/venue.ts by scripts/setup-sql.ts. After changing a price or a rule, make it again and run it again:
-- running it twice is safe, and keeps every booking.
--
-- The website can only call public.api(). Nobody can read or change the tables directly.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists turf;
revoke all on schema turf from public;

create table if not exists turf.bookings (
  seq bigint generated always as identity, ref text primary key, date date not null, start int not null, hours int not null,
  name text not null, phone text not null, team text not null, format text not null, players int not null, amount int not null,
  status text not null default 'confirmed', paid int not null default 0, created text not null, source text not null default 'online'
);
-- This key is what makes a double booking impossible: an hour of a day can be in here only once
create table if not exists turf.slots (date date not null, hour int not null, ref text references turf.bookings(ref), constraint one_team_per_hour primary key (date, hour));
create table if not exists turf.owner (only_one boolean primary key default true check (only_one), password text not null);
create table if not exists turf.sessions (id text primary key, until bigint not null);
create table if not exists turf.tries (key text primary key, count int not null, until bigint not null);
create index if not exists bookings_by_date on turf.bookings(date);
create index if not exists bookings_by_phone on turf.bookings(phone);
alter table turf.bookings enable row level security;
alter table turf.slots enable row level security;
alter table turf.owner enable row level security;
alter table turf.sessions enable row level security;
alter table turf.tries enable row level security;

create or replace function turf.rules() returns jsonb language sql immutable as $$ select '{"opens":6,"closes":24,"rates":{"weekday":[{"from":6,"price":1000},{"from":17,"price":1500}],"weekend":[{"from":6,"price":1200},{"from":17,"price":1800}]},"daysAhead":14,"maxHours":4,"maxPlayers":40,"cancelHours":6,"maxPerPhone":4,"formats":["Friendly match","Net practice","Tournament","Office or party game"]}'::jsonb $$;
create or replace function turf.now_ms() returns bigint language sql volatile as $$ select floor(extract(epoch from clock_timestamp()) * 1000)::bigint $$;
create or replace function turf.iso(ms bigint) returns text language sql immutable as $$
  select to_char(to_timestamp(ms / 1000.0) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;
create or replace function turf.today() returns date language sql volatile as $$ select (to_timestamp(turf.now_ms() / 1000.0) at time zone 'Asia/Kolkata')::date $$;
create or replace function turf.hour_now() returns int language sql volatile as $$ select extract(hour from to_timestamp(turf.now_ms() / 1000.0) at time zone 'Asia/Kolkata')::int $$;
create or replace function turf.starts_at(day date, hour int) returns bigint language sql immutable as $$
  select (extract(epoch from (day::timestamp at time zone 'Asia/Kolkata')) * 1000)::bigint + hour * 3600000 $$;
create or replace function turf.price(day date, hour int) returns int language sql immutable as $$
  select (rate->>'price')::int from jsonb_array_elements(turf.rules()->'rates'->(case when extract(isodow from day) > 5 then 'weekend' else 'weekday' end)) rate
  where (rate->>'from')::int <= hour order by (rate->>'from')::int desc limit 1 $$;
create or replace function turf.clock(hour int) returns text language sql immutable as $$
  select coalesce(nullif(hour % 12, 0), 12) || case when hour % 24 < 12 then ' AM' else ' PM' end $$;

/* What people type */
create or replace function turf.words(value jsonb, most int) returns text language sql immutable as $$
  select case when jsonb_typeof(value) = 'string' then left(trim(regexp_replace(value #>> '{}', '\s+', ' ', 'g')), most) else '' end $$;
create or replace function turf.mobile(given text) returns text language sql immutable as $$
  select case when digits ~ '^[6-9]\d{9}$' then digits end from (select regexp_replace(regexp_replace(given, '\D', '', 'g'), '^(0|91)(?=\d{10}$)', '') as digits) d $$;
create or replace function turf.day(value jsonb) returns date language plpgsql immutable as $$
begin
  if jsonb_typeof(value) = 'string' and value #>> '{}' ~ '^\d{4}-\d{2}-\d{2}$' then return (value #>> '{}')::date; end if;
  return null;
exception when others then return null;
end $$;

/* A request that cannot be done, with words for the person who asked */
create or replace function turf.refuse(status int, words text, field text default '') returns void language plpgsql as $$
begin raise exception using errcode = 'VF000', message = words, detail = status::text, hint = field; end $$;

create or replace function turf.show(b turf.bookings) returns jsonb language sql stable as $$ select to_jsonb(b) - 'seq' $$;
create or replace function turf.for_player(b turf.bookings) returns jsonb language sql volatile as $$
  select turf.show(b) || jsonb_build_object('canCancel', b.status = 'confirmed' and turf.starts_at(b.date, b.start) - turf.now_ms() >= (turf.rules()->>'cancelHours')::int * 3600000) $$;
create or replace function turf.sums(first date, last date) returns jsonb language sql stable as $$
  select jsonb_build_object('bookings', count(*), 'hours', coalesce(sum(hours), 0), 'amount', coalesce(sum(amount), 0), 'paid', coalesce(sum(amount) filter (where paid = 1), 0))
  from turf.bookings where status = 'confirmed' and date between first and last $$;

/* Books every hour or none */
create or replace function turf.book(body jsonb, by_owner boolean) returns turf.bookings language plpgsql as $$
declare
  rules jsonb := turf.rules();
  today date := turf.today();
  the_day date := turf.day(body->'date');
  most int := case when by_owner then (rules->>'closes')::int - (rules->>'opens')::int else (rules->>'maxHours')::int end;
  hour_list int[];
  total int;
  who text := turf.words(body->'name', 60);
  given text := turf.words(body->'phone', 20);
  number text := turf.mobile(given);
  new_ref text;
  made turf.bookings;
begin
  if the_day is null then perform turf.refuse(400, 'Pick a day from the list.', case when by_owner then 'date' else '' end); end if;
  if by_owner and (the_day < today - 366 or the_day > today + 366) then perform turf.refuse(400, 'Pick a day within a year of today.', 'date'); end if;
  if not by_owner and (the_day < today or the_day >= today + (rules->>'daysAhead')::int) then perform turf.refuse(400, 'Pick a day from the list.'); end if;
  if jsonb_typeof(body->'hours') is distinct from 'array' or jsonb_array_length(body->'hours') not between 1 and most then
    perform turf.refuse(400, 'Pick between 1 and ' || most || ' hours.', case when by_owner then 'hours' else '' end);
  end if;
  if exists (select from jsonb_array_elements(body->'hours') h where jsonb_typeof(h) <> 'number' or h #>> '{}' !~ '^\d{1,2}$') then perform turf.refuse(400, 'Pick hours that follow each other.'); end if;
  select array_agg(h::int order by at) into hour_list from jsonb_array_elements_text(body->'hours') with ordinality x(h, at);
  if hour_list[1] < (rules->>'opens')::int or hour_list[array_length(hour_list, 1)] >= (rules->>'closes')::int
    or exists (select from unnest(hour_list) with ordinality x(h, at) where h <> hour_list[1] + at - 1) then perform turf.refuse(400, 'Pick hours that follow each other.'); end if;
  if not by_owner and turf.starts_at(the_day, hour_list[1]) <= turf.now_ms() then perform turf.refuse(409, turf.clock(hour_list[1]) || ' has already started. Pick a later hour.'); end if;
  if length(who) < 2 then perform turf.refuse(400, 'Enter your name.', 'name'); end if;
  if by_owner and given = '' then number := ''; end if;
  if number is null then perform turf.refuse(400, 'Enter a 10-digit Indian mobile number.', 'phone'); end if;
  if coalesce(body->>'players', '') !~ '^\d{1,4}$' or (body->>'players')::int not between 1 and (rules->>'maxPlayers')::int then
    perform turf.refuse(400, 'Enter between 1 and ' || (rules->>'maxPlayers') || ' players.', 'players'); end if;
  if not coalesce(rules->'formats' ? (body->>'format'), false) then perform turf.refuse(400, 'Pick what you are playing.', 'format'); end if;
  select sum(turf.price(the_day, h)) into total from unnest(hour_list) h;
  if by_owner and jsonb_typeof(body->'amount') is not null and jsonb_typeof(body->'amount') <> 'null' then
    if jsonb_typeof(body->'amount') <> 'number' or body->>'amount' !~ '^\d{1,6}$' or (body->>'amount')::int > 500000 then
      perform turf.refuse(400, 'Enter an amount in whole rupees, up to ₹5,00,000.', 'amount'); end if;
    total := (body->>'amount')::int;
  end if;
  if not by_owner then
    -- One at a time for each number, so that nobody slips past the limit by sending many at once
    perform pg_advisory_xact_lock(hashtext(number));
    if (select count(*) from turf.bookings b where b.phone = number and b.date >= today and b.status = 'confirmed') >= (rules->>'maxPerPhone')::int then
      perform turf.refuse(409, 'This number already has ' || (rules->>'maxPerPhone') || ' upcoming bookings.', 'phone'); end if;
  end if;
  loop
    -- No 0/O or 1/I: people read these out over the phone
    select 'VF-' || string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + get_byte(bytes, i) % 32, 1), '') into new_ref
      from (select extensions.gen_random_bytes(6) as bytes) r, generate_series(0, 5) i;
    exit when not exists (select from turf.bookings b where b.ref = new_ref);
  end loop;
  insert into turf.bookings (ref, date, start, hours, name, phone, team, format, players, amount, paid, created, source)
    values (new_ref, the_day, hour_list[1], array_length(hour_list, 1), who, number, turf.words(body->'team', 60), body->>'format', (body->>'players')::int, total,
      case when by_owner and body->'paid' = 'true'::jsonb then 1 else 0 end, turf.iso(turf.now_ms()), case when by_owner then 'owner' else 'online' end)
    returning * into made;
  insert into turf.slots (date, hour, ref) select the_day, h, new_ref from unnest(hour_list) h;
  return made;
exception when unique_violation then
  if by_owner then perform turf.refuse(409, 'One of those hours was just booked or is closed. Pick again.', 'hours');
  else perform turf.refuse(409, 'Someone just booked one of those hours. The list is updated, so please pick again.'); end if;
end $$;

create or replace function turf.cancel(which text) returns turf.bookings language plpgsql as $$
declare done turf.bookings;
begin
  update turf.bookings set status = 'cancelled' where ref = which returning * into done;
  delete from turf.slots where ref = which;
  return done;
end $$;

create or replace function turf.overview() returns jsonb language plpgsql as $$
declare
  now_day date := turf.today();
  now_hour int := turf.hour_now();
  last_day date := now_day + (turf.rules()->>'daysAhead')::int - 1;
  latest jsonb; days jsonb; owed jsonb; owed_sum jsonb;
begin
  select coalesce(jsonb_agg(turf.show(b) order by b.created desc, b.seq desc), '[]') into latest
    from (select * from turf.bookings order by created desc, seq desc limit 40) b;
  select jsonb_agg((s - 'paid') || jsonb_build_object('date', d::date, 'due', (s->>'amount')::int - (s->>'paid')::int,
      'closed', (select count(*) from turf.slots where date = d::date and ref is null)) order by d) into days
    from generate_series(now_day::timestamp, last_day::timestamp, interval '1 day') d, turf.sums(d::date, d::date) s;
  select jsonb_build_object('count', count(*), 'amount', coalesce(sum(amount), 0)) into owed_sum from turf.bookings
    where status = 'confirmed' and paid = 0 and amount > 0 and (date < now_day or (date = now_day and start <= now_hour));
  select coalesce(jsonb_agg(turf.show(b) order by b.date desc, b.start desc), '[]') into owed from (select * from turf.bookings
    where status = 'confirmed' and paid = 0 and amount > 0 and (date < now_day or (date = now_day and start <= now_hour)) order by date desc, start desc limit 200) b;
  return jsonb_build_object('today', now_day, 'hour', now_hour, 'latest', latest, 'days', days, 'unpaid', owed_sum || jsonb_build_object('list', owed),
    'sums', jsonb_build_object('today', turf.sums(now_day, now_day),
      'month', turf.sums(date_trunc('month', now_day)::date, (date_trunc('month', now_day) + interval '1 month - 1 day')::date),
      'year', turf.sums(date_trunc('year', now_day)::date, (date_trunc('year', now_day) + interval '1 year - 1 day')::date)));
end $$;

create or replace function turf.answer(path text, body jsonb, session text) returns jsonb language plpgsql as $$
declare
  b turf.bookings;
  the_day date;
  the_hour int;
  words text;
  digits text;
  the_year text;
  result jsonb;
begin
  if path = '/availability' then
    return jsonb_build_object('now', turf.now_ms(), 'taken', (select jsonb_object_agg(d::date, (select coalesce(jsonb_agg(s.hour order by s.hour), '[]') from turf.slots s where s.date = d::date))
      from generate_series(turf.today()::timestamp, turf.today()::timestamp + make_interval(days => (turf.rules()->>'daysAhead')::int - 1), interval '1 day') d));
  elsif path = '/bookings' then
    return turf.for_player(turf.book(body, false));
  elsif path in ('/bookings/find', '/bookings/cancel') then
    select * into b from turf.bookings where ref = upper(turf.words(body->'ref', 12)) and phone = turf.mobile(turf.words(body->'phone', 20));
    -- One answer for both mistakes, so nobody can find out which references exist
    if b.ref is null then perform turf.refuse(404, 'No booking matches that reference and mobile number.'); end if;
    if path = '/bookings/cancel' then
      if not (turf.for_player(b)->>'canCancel')::boolean then perform turf.refuse(409, 'Online cancelling closes ' || (turf.rules()->>'cancelHours') || ' hours before the start.'); end if;
      b := turf.cancel(b.ref);
    end if;
    return turf.for_player(b);
  elsif path = '/owner/login' then
    if not exists (select from turf.owner) then perform turf.refuse(503, 'No owner password is set yet. Run the last step of the setup.'); end if;
    if not exists (select from turf.owner o where o.password = extensions.crypt(left(coalesce(body->>'password', ''), 72), o.password)) then perform turf.refuse(401, 'That password is not right.'); end if;
    words := encode(extensions.gen_random_bytes(24), 'hex');
    delete from turf.sessions where until < turf.now_ms();
    insert into turf.sessions values (encode(sha256(convert_to(words, 'UTF8')), 'hex'), turf.now_ms() + 12 * 3600000);
    return jsonb_build_object('ok', true, 'session', words);
  end if;

  -- Everything from here on is for the owner only
  if not exists (select from turf.sessions where id = encode(sha256(convert_to(coalesce(session, ''), 'UTF8')), 'hex') and until >= turf.now_ms()) then
    perform turf.refuse(401, 'Please sign in.'); end if;
  if path = '/owner/logout' then
    delete from turf.sessions where id = encode(sha256(convert_to(session, 'UTF8')), 'hex');
    return '{"ok": true}';
  elsif path = '/owner/overview' then
    return turf.overview();
  elsif path = '/owner/day' then
    the_day := turf.day(body->'date');
    if the_day is null then perform turf.refuse(400, 'That is not a date.'); end if;
    return jsonb_build_object('date', the_day,
      'bookings', (select coalesce(jsonb_agg(turf.show(x) order by x.start, x.created), '[]') from turf.bookings x where x.date = the_day),
      'blocked', (select coalesce(jsonb_agg(s.hour order by s.hour), '[]') from turf.slots s where s.date = the_day and s.ref is null));
  elsif path = '/owner/revenue' then
    the_year := coalesce(body->>'year', '');
    if the_year !~ '^20\d\d$' then perform turf.refuse(400, 'That is not a year.'); end if;
    select jsonb_build_object('year', the_year,
      'first', least(extract(year from min(date))::text, extract(year from turf.today())::text),
      'last', greatest(extract(year from max(date))::text, extract(year from turf.today())::text)) into result from turf.bookings where status = 'confirmed';
    return result || jsonb_build_object('days', (select coalesce(jsonb_agg(turf.sums(d, d) || jsonb_build_object('date', d) order by d), '[]')
      from (select distinct date as d from turf.bookings where status = 'confirmed' and date between (the_year || '-01-01')::date and (the_year || '-12-31')::date) x));
  elsif path = '/owner/bookings' then
    return turf.show(turf.book(body, true));
  elsif path = '/owner/search' then
    words := turf.words(body->'words', 60);
    digits := regexp_replace(words, '\D', '', 'g');
    if length(words) < 2 then return '{"found": []}'; end if;
    words := '%' || regexp_replace(words, '([\\%_])', '\\\1', 'g') || '%';
    return jsonb_build_object('found', (select coalesce(jsonb_agg(turf.show(x::turf.bookings) order by x.date desc, x.start desc, x.created desc), '[]') from (select f from turf.bookings f
      where f.name ilike words or f.team ilike words or f.ref ilike words or (length(digits) >= 4 and f.phone like '%' || right(digits, 10) || '%')
      order by f.date desc, f.start desc, f.created desc limit 40) y, lateral (select (y.f).*) x));
  elsif path in ('/owner/block', '/owner/unblock') then
    the_day := turf.day(body->'date');
    if the_day is null or coalesce(body->>'hour', '') !~ '^\d{1,2}$' or (body->>'hour')::int not between (turf.rules()->>'opens')::int and (turf.rules()->>'closes')::int - 1 then
      perform turf.refuse(400, 'That is not one of the turf’s hours.'); end if;
    the_hour := (body->>'hour')::int;
    if path = '/owner/block' then
      insert into turf.slots (date, hour, ref) values (the_day, the_hour, null) on conflict do nothing;
      if not found then perform turf.refuse(409, 'That hour is already booked or closed.'); end if;
    else
      delete from turf.slots s where s.date = the_day and s.hour = the_hour and s.ref is null;
    end if;
    return jsonb_build_object('ok', found);
  elsif path = '/owner/paid' then
    update turf.bookings set paid = case when body->'paid' = 'true'::jsonb then 1 else 0 end where ref = turf.words(body->'ref', 12);
    return jsonb_build_object('ok', found);
  elsif path = '/owner/cancel' then
    b := turf.cancel(turf.words(body->'ref', 12));
    if b.ref is null then perform turf.refuse(404, 'That booking is not there.'); end if;
    return turf.show(b);
  end if;
  perform turf.refuse(404, 'Not found.');
end $$;

/* The only door. Counts tries first and outside the block that can fail, so that a refused try still counts */
create or replace function public.api(path text, body jsonb default '{}', session text default '') returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  most int := case path when '/bookings' then 12 when '/bookings/find' then 20 when '/bookings/cancel' then 20 when '/owner/login' then 8 end;
  headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
  visitor text := coalesce(headers->>'cf-connecting-ip', trim(split_part(headers->>'x-forwarded-for', ',', 1)), 'unknown');
  so_far int;
  words text; status text; field text;
begin
  if length(body::text) > 10000 then return jsonb_build_object('status', 413, 'error', 'That is too long.'); end if;
  if most is not null then
    delete from turf.tries t where t.until < turf.now_ms();
    insert into turf.tries as t values (md5(path || visitor), 1, turf.now_ms() + 600000)
      on conflict (key) do update set count = t.count + 1 returning t.count into so_far;
    if so_far > most then return jsonb_build_object('status', 429, 'error', 'Too many tries. Please wait ten minutes and try again.'); end if;
  end if;
  begin
    return jsonb_build_object('status', 200, 'data', turf.answer(path, coalesce(body, '{}'), session));
  exception when sqlstate 'VF000' then
    get stacked diagnostics words = message_text, status = pg_exception_detail, field = pg_exception_hint;
    return jsonb_strip_nulls(jsonb_build_object('status', status::int, 'error', words, 'field', nullif(field, '')));
  end;
end $$;
revoke all on function public.api(text, jsonb, text) from public;
grant execute on function public.api(text, jsonb, text) to anon, authenticated;
revoke all on all functions in schema turf from public;
revoke all on all tables in schema turf from public, anon, authenticated;

/* Sets the owner password, and signs out everybody who is in */
create or replace function turf.set_password(password text) returns text language plpgsql as $$
begin
  if length(password) < 10 then raise exception 'Use at least 10 characters.'; end if;
  insert into turf.owner values (true, extensions.crypt(left(password, 72), extensions.gen_salt('bf', 10))) on conflict (only_one) do update set password = excluded.password;
  delete from turf.sessions;
  return 'The owner password is set.';
end $$;
revoke all on function turf.set_password(text) from public;
notify pgrst, 'reload schema';
