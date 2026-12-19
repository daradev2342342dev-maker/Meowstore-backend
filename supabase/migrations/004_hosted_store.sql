begin;

-- Provider SKUs are strings, separate from the UUID products table.
create table if not exists public.provider_orders (
  order_number text primary key,
  payload jsonb not null,
  revision integer not null default 0,
  created_at timestamptz not null default now(),
  check (payload->>'order_number' = order_number)
);
create unique index if not exists provider_payment_id on public.provider_orders ((payload->>'payment_id'));
create index if not exists provider_payment_state on public.provider_orders ((payload->>'payment_status'), (payload->>'topup_status'));
create table if not exists public.package_overrides (
  product_id text primary key,
  fields jsonb not null
);
alter table public.provider_orders enable row level security;
alter table public.package_overrides enable row level security;
revoke all on public.provider_orders, public.package_overrides from public, anon, authenticated;
grant select, insert, update, delete on public.provider_orders, public.package_overrides to service_role;

-- Protect role membership and account status even when a user edits their own profile.
revoke insert, update, delete on public.profiles from public, anon, authenticated;
grant update (full_name, phone, avatar_url) on public.profiles to authenticated;
revoke all on public.roles, public.role_permissions, public.api_providers, public.api_products,
  public.api_transactions, public.payment_events, public.webhook_events, public.admin_logs,
  public.coupons, public.coupon_redemptions, public.payment_methods, public.refunds,
  public.system_settings from public, anon, authenticated;
insert into public.roles (name) values ('SUPER_ADMIN'), ('ADMIN'), ('STAFF'), ('CUSTOMER')
on conflict (name) do nothing;
create or replace function public.meow_new_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is not null then
    insert into public.profiles (id, email, full_name, role_id)
    values (new.id, new.email, left(new.raw_user_meta_data->>'full_name', 150),
      (select id from public.roles where name = 'CUSTOMER'))
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;
revoke execute on function public.meow_new_profile() from public, anon, authenticated;
drop trigger if exists meow_new_profile on auth.users;
create trigger meow_new_profile after insert on auth.users
  for each row execute function public.meow_new_profile();
insert into public.profiles (id, email, full_name, role_id)
select u.id, u.email, left(u.raw_user_meta_data->>'full_name',150), r.id
from auth.users u cross join public.roles r
where u.email is not null and r.name='CUSTOMER'
on conflict do nothing;
commit;
