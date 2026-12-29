-- Punk Rock Flea Market — Auction Platform Schema
-- Paste this whole file into the Supabase SQL Editor and run it.
-- It either all succeeds or changes nothing, and is safe to run again.
--
-- To make yourself an admin, register on the site first, then run:
--   update public.profiles set role = 'admin'
--   where id = (select id from auth.users where email = 'you@example.com');

begin;

-- ── Tables ───────────────────────────────────────────────────────────────────

-- Profiles are publicly readable, so emails are NOT stored here.
-- They live in auth.users, which the public cannot read.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role text not null default 'bidder' check (role in ('admin', 'seller', 'bidder')),
  bio text,
  avatar_url text,
  created_at timestamptz not null default now()
);

-- Emails an admin has pre-approved to become sellers when they sign up
create table if not exists public.seller_authorizations (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  authorized_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- An "upcoming" auction is an active listing whose start_time is in the future.
create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id),
  title text not null,
  description text,
  images text[] default '{}',
  category text,
  condition text check (condition in ('new', 'like_new', 'good', 'fair', 'for_parts')),
  starting_price numeric(10,2) not null default 1.00
    check (starting_price > 0 and starting_price <> 'NaN'),
  reserve_price numeric(10,2)
    check (reserve_price >= 0 and reserve_price <> 'NaN'),
  current_price numeric(10,2),
  bid_count integer not null default 0,
  status text not null default 'draft' check (status in ('draft', 'active', 'ended', 'sold', 'cancelled')),
  start_time timestamptz default now(),
  end_time timestamptz,
  winner_id uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint listing_times_in_order check (end_time > start_time),
  constraint active_listing_has_times check (
    status <> 'active' or (start_time is not null and end_time is not null)
  )
);

-- Lets bidders see whether the reserve has been met without revealing it
alter table public.listings add column if not exists reserve_met boolean
  generated always as (
    reserve_price is null or (current_price is not null and current_price >= reserve_price)
  ) stored;

-- True once a late bid has used up the auction's one extension
alter table public.listings add column if not exists extended boolean not null default false;

create table if not exists public.bids (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  bidder_id uuid not null references public.profiles(id),
  amount numeric(10,2) not null check (amount > 0 and amount <> 'NaN'),
  created_at timestamptz not null default now()
);

create index if not exists listings_status_end_time on public.listings (status, end_time);
create index if not exists listings_seller on public.listings (seller_id);
create index if not exists bids_listing_amount on public.bids (listing_id, amount desc);

-- ── Helpers ──────────────────────────────────────────────────────────────────

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin'
  );
$$;

-- The reserve price, for the listing's seller or an admin; null for anyone else
create or replace function public.get_reserve_price(listing_id uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select l.reserve_price from public.listings l
  where l.id = get_reserve_price.listing_id
    and (l.seller_id = auth.uid() or public.is_admin());
$$;

-- ── Approving sellers (admins only) ──────────────────────────────────────────

-- Works whether or not the person has registered yet
create or replace function public.approve_seller(seller_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  clean_email text := lower(trim(seller_email));
begin
  if not public.is_admin() then
    raise exception 'Admins only';
  end if;
  insert into public.seller_authorizations (email, authorized_by)
  values (clean_email, auth.uid())
  on conflict (email) do nothing;
  update public.profiles set role = 'seller'
  where role = 'bidder' and id in (select id from auth.users where lower(email) = clean_email);
end;
$$;

-- Stops new listings and edits; auctions already running carry on
create or replace function public.remove_seller(seller_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  clean_email text := lower(trim(seller_email));
begin
  if not public.is_admin() then
    raise exception 'Admins only';
  end if;
  delete from public.seller_authorizations where email = clean_email;
  update public.profiles set role = 'bidder'
  where role = 'seller' and id in (select id from auth.users where lower(email) = clean_email);
end;
$$;

-- display_name is null for people who haven't registered yet
create or replace function public.list_sellers()
returns table (email text, display_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only';
  end if;
  return query
    select a.email, p.display_name
    from public.seller_authorizations a
    left join auth.users u on lower(u.email) = a.email
    left join public.profiles p on p.id = u.id
    order by a.email;
end;
$$;

-- ── New accounts ─────────────────────────────────────────────────────────────

-- Create a profile on signup; pre-approved emails become sellers.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, role)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), 'Anonymous'),
    case when exists (
      select 1 from public.seller_authorizations where email = lower(new.email)
    ) then 'seller' else 'bidder' end
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Give a profile to anyone who registered before this file was run
insert into public.profiles (id, display_name)
select id, coalesce(nullif(trim(raw_user_meta_data->>'display_name'), ''), 'Anonymous')
from auth.users
on conflict (id) do nothing;

-- ── Bidding rules ────────────────────────────────────────────────────────────

-- Locking the listing makes simultaneous bids take turns, so each one is
-- checked against the latest price.
create or replace function public.validate_bid()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  min_increment constant numeric := 1.00;
  l public.listings%rowtype;
  minimum numeric;
begin
  select * into l from public.listings where id = new.listing_id for update;

  if not found
    or l.status <> 'active'
    or l.start_time > clock_timestamp()
    or l.end_time <= clock_timestamp()
  then
    raise exception 'This auction is not open for bidding';
  end if;

  if l.seller_id = new.bidder_id then
    raise exception 'You cannot bid on your own listing';
  end if;

  minimum := coalesce(l.current_price + min_increment, l.starting_price);
  if new.amount < minimum then
    raise exception 'Bid must be at least $%', minimum;
  end if;

  return new;
end;
$$;

drop trigger if exists before_bid_placed on public.bids;
create trigger before_bid_placed
  before insert on public.bids
  for each row execute function public.validate_bid();

create or replace function public.handle_new_bid()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- The first bid in the last 5 minutes adds 30 minutes. This happens once.
  update public.listings
  set current_price = new.amount,
      bid_count = bid_count + 1,
      extended = extended or end_time - clock_timestamp() <= interval '5 minutes',
      end_time = case
        when not extended and end_time - clock_timestamp() <= interval '5 minutes'
        then end_time + interval '30 minutes'
        else end_time
      end
  where id = new.listing_id;
  return new;
end;
$$;

drop trigger if exists on_bid_placed on public.bids;
create trigger on_bid_placed
  after insert on public.bids
  for each row execute function public.handle_new_bid();

-- Once a listing has bids, only an admin can change its terms.
-- (Trigger depth 1 means a direct edit, not the extension in handle_new_bid.)
create or replace function public.guard_listing_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() = 1
    and old.bid_count > 0
    and auth.uid() is not null
    and not public.is_admin()
    and (new.starting_price, new.reserve_price, new.start_time, new.end_time, new.status)
      is distinct from
        (old.starting_price, old.reserve_price, old.start_time, old.end_time, old.status)
  then
    raise exception 'Price, times and status are locked once a listing has bids';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists before_listing_update on public.listings;
create trigger before_listing_update
  before update on public.listings
  for each row execute function public.guard_listing_update();

-- ── Closing auctions ─────────────────────────────────────────────────────────

-- Finished auctions become 'sold' with a winner, or 'ended' if nobody bid or
-- the reserve wasn't met. A listing with a bid still being saved is skipped
-- and picked up on the next run, so a last-second bid is never missed.
create or replace function public.close_finished_auctions()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  l record;
  top_bidder uuid;
  closed integer := 0;
begin
  for l in
    select id, reserve_met from public.listings
    where status = 'active' and end_time <= clock_timestamp()
    for update skip locked
  loop
    top_bidder := null;
    if l.reserve_met then
      select bidder_id into top_bidder from public.bids
      where listing_id = l.id order by amount desc limit 1;
    end if;

    update public.listings
    set status = case when top_bidder is null then 'ended' else 'sold' end,
        winner_id = top_bidder
    where id = l.id;
    closed := closed + 1;
  end loop;
  return closed;
end;
$$;

-- Run it every minute, and clear the job's old log entries once a day
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('close-finished-auctions', '* * * * *',
  'select public.close_finished_auctions()');
select cron.schedule('clean-up-job-log', '0 9 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);

-- ── Permissions: which columns each kind of visitor can touch ────────────────
-- Anything not granted here (role, current_price, bid_count, winner_id...)
-- cannot be changed from the website, whatever the row policies below say.

revoke all on public.profiles, public.seller_authorizations, public.listings, public.bids
  from public, anon, authenticated;

grant select on public.profiles, public.bids to anon, authenticated;

-- Every listing column except reserve_price, which is secret.
-- Sellers read their own through get_reserve_price().
grant select (id, seller_id, title, description, images, category, condition,
              starting_price, current_price, bid_count, status, start_time, end_time,
              winner_id, reserve_met, extended, created_at, updated_at)
  on public.listings to anon, authenticated;

grant update (display_name, bio, avatar_url) on public.profiles to authenticated;

grant insert (seller_id, title, description, images, category, condition,
              starting_price, reserve_price, status, start_time, end_time)
  on public.listings to authenticated;
grant update (title, description, images, category, condition,
              starting_price, reserve_price, status, start_time, end_time)
  on public.listings to authenticated;
grant delete on public.listings to authenticated;

grant insert (listing_id, bidder_id, amount) on public.bids to authenticated;

grant select, insert, update, delete on public.seller_authorizations to authenticated;

grant all on public.profiles, public.seller_authorizations, public.listings, public.bids
  to service_role;

revoke execute on function public.is_admin(), public.handle_new_user(), public.validate_bid(),
  public.handle_new_bid(), public.guard_listing_update(), public.get_reserve_price(uuid),
  public.close_finished_auctions(), public.approve_seller(text), public.remove_seller(text),
  public.list_sellers() from public, anon, authenticated;
grant execute on function public.is_admin(), public.get_reserve_price(uuid),
  public.approve_seller(text), public.remove_seller(text), public.list_sellers() to authenticated;

-- ── Row policies: which rows each kind of visitor can touch ──────────────────

alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.bids enable row level security;
alter table public.seller_authorizations enable row level security;

drop policy if exists "Public profiles" on public.profiles;
create policy "Public profiles" on public.profiles for select using (true);

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles for update to authenticated
  using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "Public listings" on public.listings;
create policy "Public listings" on public.listings for select
  using (status in ('active', 'ended', 'sold'));

drop policy if exists "Sellers see own listings" on public.listings;
create policy "Sellers see own listings" on public.listings for select to authenticated
  using (auth.uid() = seller_id);

drop policy if exists "Sellers insert" on public.listings;
create policy "Sellers insert" on public.listings for insert to authenticated
  with check (
    auth.uid() = seller_id
    and status in ('draft', 'active')
    and exists (select 1 from public.profiles where id = auth.uid() and role in ('seller', 'admin'))
  );

drop policy if exists "Sellers update own" on public.listings;
create policy "Sellers update own" on public.listings for update to authenticated
  using (auth.uid() = seller_id)
  with check (
    auth.uid() = seller_id
    and status in ('draft', 'active', 'cancelled')
    and exists (select 1 from public.profiles where id = auth.uid() and role in ('seller', 'admin'))
  );

drop policy if exists "Admins full access listings" on public.listings;
create policy "Admins full access listings" on public.listings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Public bids" on public.bids;
create policy "Public bids" on public.bids for select using (true);

-- Amount, timing and own-item checks are in validate_bid() above
drop policy if exists "Authenticated users bid" on public.bids;
create policy "Authenticated users bid" on public.bids for insert to authenticated
  with check (auth.uid() = bidder_id);

drop policy if exists "Admins manage authorizations" on public.seller_authorizations;
create policy "Admins manage authorizations" on public.seller_authorizations for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ── Storage bucket for listing images ────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-images', 'listing-images', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Anyone can view listing images" on storage.objects;
create policy "Anyone can view listing images" on storage.objects
  for select using (bucket_id = 'listing-images');

drop policy if exists "Sellers can upload listing images" on storage.objects;
-- Sellers can only upload into their own folder
create policy "Sellers can upload listing images" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'listing-images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (select 1 from public.profiles where id = auth.uid() and role in ('seller', 'admin'))
  );

commit;
