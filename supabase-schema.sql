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

-- What the buyer pays on top of the winning bid; null on listings made before this existed
alter table public.listings add column if not exists shipping_price numeric(10,2)
  check (shipping_price >= 0 and shipping_price <> 'NaN');

create table if not exists public.bids (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  bidder_id uuid not null references public.profiles(id),
  amount numeric(10,2) not null check (amount > 0 and amount <> 'NaN'),
  created_at timestamptz not null default now()
);

-- One row per sold listing. The title and photo are copied so the record
-- survives changes to the listing.
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null unique references public.listings(id),
  seller_id uuid not null references public.profiles(id),
  buyer_id uuid not null references public.profiles(id),
  title text not null,
  image text,
  item_price numeric(10,2) not null,
  shipping_price numeric(10,2) not null,
  total numeric(10,2) generated always as (item_price + shipping_price) stored,
  status text not null default 'awaiting_payment' check (
    status in ('awaiting_payment', 'paid', 'shipped', 'delivered', 'seller_paid', 'cancelled')
  ),
  carrier text,
  tracking_number text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  shipped_at timestamptz,
  delivered_at timestamptz,
  seller_paid_at timestamptz,
  cancelled_at timestamptz
);

-- Kept apart from sales so the seller only sees it once the sale is paid
create table if not exists public.sale_addresses (
  sale_id uuid primary key references public.sales(id) on delete cascade,
  full_name text not null check (length(full_name) between 1 and 200),
  line1 text not null check (length(line1) between 1 and 200),
  line2 text check (length(line2) <= 200),
  city text not null check (length(city) between 1 and 100),
  state text not null check (state ~ '^[A-Z]{2}$'),
  zip text not null check (zip ~ '^[0-9]{5}(-[0-9]{4})?$')
);

create index if not exists sales_buyer on public.sales (buyer_id);
create index if not exists sales_seller on public.sales (seller_id);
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
    and (new.starting_price, new.reserve_price, new.shipping_price, new.start_time, new.end_time, new.status)
      is distinct from
        (old.starting_price, old.reserve_price, old.shipping_price, old.start_time, old.end_time, old.status)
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
    select id, reserve_met, seller_id, title, images, current_price, shipping_price
    from public.listings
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

    if top_bidder is not null then
      insert into public.sales (listing_id, seller_id, buyer_id, title, image, item_price, shipping_price)
      values (l.id, l.seller_id, top_bidder, l.title, l.images[1], l.current_price, coalesce(l.shipping_price, 0))
      on conflict (listing_id) do nothing;
    end if;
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

-- ── After the sale ───────────────────────────────────────────────────────────

-- Give a sale record to anything that sold before sales existed
insert into public.sales (listing_id, seller_id, buyer_id, title, image, item_price, shipping_price)
select id, seller_id, winner_id, title, images[1], current_price, coalesce(shipping_price, 0)
from public.listings
where status = 'sold' and winner_id is not null and current_price is not null
on conflict (listing_id) do nothing;

-- The buyer can add or change the address until the sale is paid
create or replace function public.save_shipping_address(
  p_sale_id uuid, p_full_name text, p_line1 text, p_line2 text, p_city text, p_state text, p_zip text
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.sales
  where id = p_sale_id and buyer_id = auth.uid() and status = 'awaiting_payment'
  for update;
  if not found then
    raise exception 'The address can no longer be changed';
  end if;

  insert into public.sale_addresses (sale_id, full_name, line1, line2, city, state, zip)
  values (p_sale_id, trim(p_full_name), trim(p_line1), nullif(trim(p_line2), ''),
          trim(p_city), upper(trim(p_state)), trim(p_zip))
  on conflict (sale_id) do update
    set full_name = excluded.full_name, line1 = excluded.line1, line2 = excluded.line2,
        city = excluded.city, state = excluded.state, zip = excluded.zip;
end;
$$;

-- Moves a sale one step along. Who can do what:
--   paid, seller_paid, cancelled: admins    shipped: the seller    delivered: the buyer
-- Admins can also do the seller's and buyer's steps for them.
create or replace function public.advance_sale(
  p_sale_id uuid, p_status text, p_carrier text default null, p_tracking text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.sales%rowtype;
  admin boolean := public.is_admin();
  allowed boolean;
begin
  select * into s from public.sales where id = p_sale_id for update;

  allowed := case p_status
    when 'paid' then admin and s.status = 'awaiting_payment'
    when 'shipped' then (admin or s.seller_id = auth.uid()) and s.status = 'paid'
    when 'delivered' then (admin or s.buyer_id = auth.uid()) and s.status = 'shipped'
    when 'seller_paid' then admin and s.status = 'delivered'
    when 'cancelled' then admin and s.status in ('awaiting_payment', 'paid')
    else false
  end;
  if not coalesce(allowed, false) then
    raise exception 'This sale can''t be updated that way';
  end if;

  if p_status = 'paid' and not exists (
    select 1 from public.sale_addresses where sale_id = s.id
  ) then
    raise exception 'The buyer needs to add a shipping address first';
  end if;

  if p_status = 'shipped' and (coalesce(trim(p_carrier), '') = '' or coalesce(trim(p_tracking), '') = '') then
    raise exception 'Enter the carrier and tracking number';
  end if;

  update public.sales
  set status = p_status,
      carrier = case when p_status = 'shipped' then left(trim(p_carrier), 50) else carrier end,
      tracking_number = case when p_status = 'shipped' then left(trim(p_tracking), 100) else tracking_number end,
      paid_at = case when p_status = 'paid' then now() else paid_at end,
      shipped_at = case when p_status = 'shipped' then now() else shipped_at end,
      delivered_at = case when p_status = 'delivered' then now() else delivered_at end,
      seller_paid_at = case when p_status = 'seller_paid' then now() else seller_paid_at end,
      cancelled_at = case when p_status = 'cancelled' then now() else cancelled_at end
  where id = s.id;

  -- Takes the item off the public Ended tab; the seller can relist it
  if p_status = 'cancelled' then
    update public.listings set status = 'cancelled', winner_id = null where id = s.listing_id;
  end if;
end;
$$;

-- Lets an admin contact both sides of a sale
create or replace function public.get_sale_contacts(p_sale_id uuid)
returns table (buyer_email text, seller_email text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only';
  end if;
  return query
    select b.email::text, u.email::text
    from public.sales s
    join auth.users b on b.id = s.buyer_id
    join auth.users u on u.id = s.seller_id
    where s.id = p_sale_id;
end;
$$;

-- ── Permissions: which columns each kind of visitor can touch ────────────────
-- Anything not granted here (role, current_price, bid_count, winner_id...)
-- cannot be changed from the website, whatever the row policies below say.

revoke all on public.profiles, public.seller_authorizations, public.listings, public.bids,
  public.sales, public.sale_addresses
  from public, anon, authenticated;

grant select on public.profiles, public.bids to anon, authenticated;

-- Read-only: every change goes through the functions above
grant select on public.sales, public.sale_addresses to authenticated;

-- Every listing column except reserve_price, which is secret.
-- Sellers read their own through get_reserve_price().
grant select (id, seller_id, title, description, images, category, condition,
              starting_price, current_price, bid_count, status, start_time, end_time,
              winner_id, reserve_met, extended, shipping_price, created_at, updated_at)
  on public.listings to anon, authenticated;

grant update (display_name, bio, avatar_url) on public.profiles to authenticated;

grant insert (seller_id, title, description, images, category, condition,
              starting_price, reserve_price, shipping_price, status, start_time, end_time)
  on public.listings to authenticated;
grant update (title, description, images, category, condition,
              starting_price, reserve_price, shipping_price, status, start_time, end_time)
  on public.listings to authenticated;
grant delete on public.listings to authenticated;

grant insert (listing_id, bidder_id, amount) on public.bids to authenticated;

grant select, insert, update, delete on public.seller_authorizations to authenticated;

grant all on public.profiles, public.seller_authorizations, public.listings, public.bids,
  public.sales, public.sale_addresses
  to service_role;

revoke execute on function public.is_admin(), public.handle_new_user(), public.validate_bid(),
  public.handle_new_bid(), public.guard_listing_update(), public.get_reserve_price(uuid),
  public.close_finished_auctions(), public.approve_seller(text), public.remove_seller(text),
  public.list_sellers(), public.get_sale_contacts(uuid),
  public.save_shipping_address(uuid, text, text, text, text, text, text),
  public.advance_sale(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.is_admin(), public.get_reserve_price(uuid),
  public.approve_seller(text), public.remove_seller(text), public.list_sellers(),
  public.get_sale_contacts(uuid),
  public.save_shipping_address(uuid, text, text, text, text, text, text),
  public.advance_sale(uuid, text, text, text) to authenticated;

-- ── Row policies: which rows each kind of visitor can touch ──────────────────

alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.bids enable row level security;
alter table public.seller_authorizations enable row level security;
alter table public.sales enable row level security;
alter table public.sale_addresses enable row level security;

drop policy if exists "Buyer, seller and admins see sale" on public.sales;
create policy "Buyer, seller and admins see sale" on public.sales for select to authenticated
  using (auth.uid() in (buyer_id, seller_id) or public.is_admin());

drop policy if exists "Address visible to buyer, admins, and seller once paid" on public.sale_addresses;
create policy "Address visible to buyer, admins, and seller once paid" on public.sale_addresses
  for select to authenticated using (
    public.is_admin() or exists (
      select 1 from public.sales s where s.id = sale_id and (
        s.buyer_id = auth.uid()
        or (s.seller_id = auth.uid() and s.status in ('paid', 'shipped', 'delivered', 'seller_paid'))
      )
    )
  );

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

-- ── Private storage for proof of authenticity ────────────────────────────────
-- Files are kept at <seller id>/<listing id>/<file>

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-proofs', 'listing-proofs', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Seller and admins view proof" on storage.objects;
create policy "Seller and admins view proof" on storage.objects
  for select to authenticated using (
    bucket_id = 'listing-proofs'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

drop policy if exists "Sellers add proof to own listings" on storage.objects;
create policy "Sellers add proof to own listings" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'listing-proofs'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.listings l
      where l.id::text = (storage.foldername(objects.name))[2] and l.seller_id = auth.uid()
    )
  );

-- Proof can't be taken back once someone has bid
drop policy if exists "Sellers remove proof before bids" on storage.objects;
create policy "Sellers remove proof before bids" on storage.objects
  for delete to authenticated using (
    bucket_id = 'listing-proofs'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.listings l
      where l.id::text = (storage.foldername(objects.name))[2]
        and l.seller_id = auth.uid() and l.bid_count = 0
    )
  );

commit;
