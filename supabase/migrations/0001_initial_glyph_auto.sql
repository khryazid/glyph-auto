-- Glyph Auto Initial Multi-Tenant Schema & RLS
create extension if not exists pgcrypto with schema extensions;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create table public.dealerships (
  id bigint generated always as identity primary key,
  name text not null check (char_length(trim(name)) between 2 and 120),
  slug text not null unique,
  rif text not null default '',
  city text not null default 'San Cristóbal, Táchira',
  whatsapp_phone text not null default '',
  default_mode text not null default 'autos' check (default_mode in ('autos', 'motos')),
  bcv_rate numeric(14,4) not null default 46.5000 check (bcv_rate > 0),
  cop_rate numeric(14,4) not null default 4320.0000 check (cop_rate > 0),
  created_at timestamptz not null default now()
);

create table public.dealership_members (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) >= 2),
  role text not null default 'owner' check (role in ('owner', 'admin', 'sales', 'workshop')),
  created_at timestamptz not null default now(),
  unique (dealership_id, user_id)
);

create index dealership_members_dealership_id_idx on public.dealership_members (dealership_id);
create index dealership_members_user_id_idx on public.dealership_members (user_id);

create table public.vehicles (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  stock_code text not null check (char_length(trim(stock_code)) >= 2),
  mode text not null check (mode in ('autos', 'motos')),
  condition text not null default 'Usado' check (condition in ('Nuevo', 'Usado')),
  brand text not null check (char_length(trim(brand)) >= 1),
  model text not null check (char_length(trim(model)) >= 1),
  year integer not null check (year between 1970 and 2035),
  color text not null default '',
  vin text not null default '',
  plate text not null default '',
  mileage_km integer not null default 0 check (mileage_km >= 0),
  purchase_price_usd numeric(14,2) not null default 0 check (purchase_price_usd >= 0),
  list_price_usd numeric(14,2) not null default 0 check (list_price_usd >= 0),
  status text not null default 'En Patio' check (status in ('En Patio', 'En Taller', 'Reservado', 'Vendido')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (dealership_id, stock_code)
);

create index vehicles_dealership_id_idx on public.vehicles (dealership_id);
create index vehicles_dealership_status_idx on public.vehicles (dealership_id, status);
create index vehicles_dealership_mode_idx on public.vehicles (dealership_id, mode);

create trigger vehicles_touch_updated_at
  before update on public.vehicles
  for each row execute function public.touch_updated_at();

create table public.vehicle_costs (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  vehicle_id bigint not null references public.vehicles(id) on delete cascade,
  category text not null check (category in (
    'Repuestos',
    'Latonería y Pintura',
    'Mecánica y Alistamiento',
    'Gestoría y Traspaso',
    'Comisión',
    'Otros'
  )),
  description text not null check (char_length(trim(description)) >= 2),
  amount_usd numeric(14,2) not null check (amount_usd >= 0),
  incurred_on date not null default current_date,
  created_at timestamptz not null default now()
);

create index vehicle_costs_dealership_id_idx on public.vehicle_costs (dealership_id);
create index vehicle_costs_vehicle_id_idx on public.vehicle_costs (vehicle_id);

create table public.sales (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  vehicle_id bigint not null references public.vehicles(id) on delete restrict,
  customer_name text not null check (char_length(trim(customer_name)) >= 2),
  customer_doc text not null default '',
  customer_whatsapp text not null default '',
  payment_mode text not null check (payment_mode in ('Contado', 'Financiamiento', 'Parte de Pago')),
  sale_price_usd numeric(14,2) not null check (sale_price_usd >= 0),
  unit_cost_snapshot_usd numeric(14,2) not null default 0 check (unit_cost_snapshot_usd >= 0),
  trade_in_description text not null default '',
  trade_in_value_usd numeric(14,2) not null default 0 check (trade_in_value_usd >= 0),
  down_payment_usd numeric(14,2) not null default 0 check (down_payment_usd >= 0),
  months integer not null default 0 check (months >= 0 and months <= 60),
  monthly_rate_pct numeric(5,2) not null default 0 check (monthly_rate_pct >= 0),
  monthly_installment_usd numeric(14,2) not null default 0 check (monthly_installment_usd >= 0),
  commission_pct numeric(5,2) not null default 0 check (commission_pct >= 0 and commission_pct <= 100),
  commission_usd numeric(14,2) not null default 0 check (commission_usd >= 0),
  net_profit_usd numeric(14,2) not null default 0,
  paid_total_usd numeric(14,2) not null default 0 check (paid_total_usd >= 0),
  balance_usd numeric(14,2) not null default 0 check (balance_usd >= 0),
  checklist jsonb not null default '{"titulo":false,"intt":false,"notaria":false,"entrega":false}'::jsonb,
  status text not null default 'Pagada' check (status in ('Pagada', 'En Cuotas', 'Anulada')),
  sold_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index sales_dealership_id_idx on public.sales (dealership_id);
create index sales_vehicle_id_idx on public.sales (vehicle_id);
create index sales_dealership_status_idx on public.sales (dealership_id, status);

create table public.installment_payments (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  sale_id bigint not null references public.sales(id) on delete cascade,
  amount_usd numeric(14,2) not null check (amount_usd > 0),
  currency text not null default 'USD' check (currency in ('USD', 'VES', 'COP')),
  amount_original numeric(14,2) not null check (amount_original > 0),
  exchange_rate numeric(14,4) not null default 1 check (exchange_rate > 0),
  payment_method text not null default 'Efectivo / Transferencia',
  reference text not null default '',
  paid_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index installment_payments_dealership_id_idx on public.installment_payments (dealership_id);
create index installment_payments_sale_id_idx on public.installment_payments (sale_id);

create table public.workshop_orders (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  vehicle_id bigint references public.vehicles(id) on delete set null,
  mode text not null check (mode in ('autos', 'motos')),
  is_internal_patio boolean not null default false,
  owner_name text not null check (char_length(trim(owner_name)) >= 2),
  owner_phone text not null default '',
  vehicle_label text not null check (char_length(trim(vehicle_label)) >= 2),
  plate text not null default '',
  mileage_km integer not null default 0 check (mileage_km >= 0),
  service_type text not null check (char_length(trim(service_type)) >= 2),
  technician_name text not null default '',
  labor_usd numeric(14,2) not null default 0 check (labor_usd >= 0),
  parts_usd numeric(14,2) not null default 0 check (parts_usd >= 0),
  total_usd numeric(14,2) not null default 0 check (total_usd >= 0),
  scheduled_date date not null default current_date,
  scheduled_time text not null default '09:00',
  status text not null default 'Agendada' check (status in (
    'Agendada',
    'En Recepción',
    'En Taller',
    'Listo para Entrega',
    'Entregada y Cobrada'
  )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index workshop_orders_dealership_id_idx on public.workshop_orders (dealership_id);
create index workshop_orders_vehicle_id_idx on public.workshop_orders (vehicle_id);
create index workshop_orders_dealership_status_idx on public.workshop_orders (dealership_id, status);

create trigger workshop_orders_touch_updated_at
  before update on public.workshop_orders
  for each row execute function public.touch_updated_at();

create table public.parts_requests (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  mode text not null check (mode in ('autos', 'motos')),
  customer_name text not null check (char_length(trim(customer_name)) >= 2),
  customer_phone text not null default '',
  vehicle_model text not null check (char_length(trim(vehicle_model)) >= 2),
  year integer not null check (year between 1970 and 2035),
  vin_or_serial text not null check (char_length(trim(vin_or_serial)) >= 4),
  part_description text not null check (char_length(trim(part_description)) >= 2),
  urgency text not null default 'Normal' check (urgency in ('Normal', 'Urgente (Vehículo varado)')),
  estimated_usd numeric(14,2) not null default 0 check (estimated_usd >= 0),
  status text not null default 'Por Cotizar' check (status in (
    'Por Cotizar',
    'Cotizado',
    'Pedido Confirmado',
    'Entregado'
  )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index parts_requests_dealership_id_idx on public.parts_requests (dealership_id);
create index parts_requests_dealership_status_idx on public.parts_requests (dealership_id, status);

create trigger parts_requests_touch_updated_at
  before update on public.parts_requests
  for each row execute function public.touch_updated_at();

create table public.cash_movements (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  movement_type text not null check (movement_type in ('Ingreso', 'Egreso')),
  category text not null check (char_length(trim(category)) >= 2),
  description text not null check (char_length(trim(description)) >= 2),
  amount_usd numeric(14,2) not null check (amount_usd >= 0),
  currency text not null default 'USD' check (currency in ('USD', 'VES', 'COP')),
  amount_original numeric(14,2) not null check (amount_original >= 0),
  exchange_rate numeric(14,4) not null default 1 check (exchange_rate > 0),
  related_entity_type text not null default '',
  related_entity_id text not null default '',
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index cash_movements_dealership_id_idx on public.cash_movements (dealership_id);
create index cash_movements_dealership_occurred_idx on public.cash_movements (dealership_id, occurred_at desc);

-- Permisos base
revoke all on all tables in schema public from anon, public;
revoke all on all sequences in schema public from anon, public;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- RLS estricto multi-tenant
alter table public.dealerships enable row level security;
alter table public.dealerships force row level security;
alter table public.dealership_members enable row level security;
alter table public.dealership_members force row level security;
alter table public.vehicles enable row level security;
alter table public.vehicles force row level security;
alter table public.vehicle_costs enable row level security;
alter table public.vehicle_costs force row level security;
alter table public.sales enable row level security;
alter table public.sales force row level security;
alter table public.installment_payments enable row level security;
alter table public.installment_payments force row level security;
alter table public.workshop_orders enable row level security;
alter table public.workshop_orders force row level security;
alter table public.parts_requests enable row level security;
alter table public.parts_requests force row level security;
alter table public.cash_movements enable row level security;
alter table public.cash_movements force row level security;

create policy "dealership_members_select_own" on public.dealership_members
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "dealership_members_insert_own" on public.dealership_members
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "dealership_members_update_own" on public.dealership_members
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "dealerships_select_member" on public.dealerships
  for select to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = dealerships.id and m.user_id = (select auth.uid())
  ));

create policy "dealerships_update_admin" on public.dealerships
  for update to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = dealerships.id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ))
  with check (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = dealerships.id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

create policy "vehicles_select_member" on public.vehicles
  for select to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = vehicles.dealership_id and m.user_id = (select auth.uid())
  ));
create policy "vehicles_insert_member" on public.vehicles
  for insert to authenticated
  with check (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = vehicles.dealership_id and m.user_id = (select auth.uid())
  ));
create policy "vehicles_update_member" on public.vehicles
  for update to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = vehicles.dealership_id and m.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = vehicles.dealership_id and m.user_id = (select auth.uid())
  ));
create policy "vehicles_delete_member" on public.vehicles
  for delete to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = vehicles.dealership_id and m.user_id = (select auth.uid())
  ));

create policy "vehicle_costs_select_member" on public.vehicle_costs
  for select to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = vehicle_costs.dealership_id and m.user_id = (select auth.uid())
  ));
create policy "vehicle_costs_insert_member" on public.vehicle_costs
  for insert to authenticated
  with check (
    exists (
      select 1 from public.dealership_members m
      where m.dealership_id = vehicle_costs.dealership_id and m.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.vehicles v
      where v.id = vehicle_costs.vehicle_id and v.dealership_id = vehicle_costs.dealership_id
    )
  );
create policy "vehicle_costs_update_member" on public.vehicle_costs
  for update to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = vehicle_costs.dealership_id and m.user_id = (select auth.uid())
  ))
  with check (
    exists (
      select 1 from public.dealership_members m
      where m.dealership_id = vehicle_costs.dealership_id and m.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.vehicles v
      where v.id = vehicle_costs.vehicle_id and v.dealership_id = vehicle_costs.dealership_id
    )
  );
create policy "vehicle_costs_delete_member" on public.vehicle_costs
  for delete to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = vehicle_costs.dealership_id and m.user_id = (select auth.uid())
  ));

create policy "sales_select_member" on public.sales
  for select to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = sales.dealership_id and m.user_id = (select auth.uid())
  ));
create policy "sales_insert_member" on public.sales
  for insert to authenticated
  with check (
    exists (
      select 1 from public.dealership_members m
      where m.dealership_id = sales.dealership_id and m.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.vehicles v
      where v.id = sales.vehicle_id and v.dealership_id = sales.dealership_id
    )
  );
create policy "sales_update_member" on public.sales
  for update to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = sales.dealership_id and m.user_id = (select auth.uid())
  ))
  with check (
    exists (
      select 1 from public.dealership_members m
      where m.dealership_id = sales.dealership_id and m.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.vehicles v
      where v.id = sales.vehicle_id and v.dealership_id = sales.dealership_id
    )
  );
create policy "sales_delete_member" on public.sales
  for delete to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = sales.dealership_id and m.user_id = (select auth.uid())
  ));

create policy "installment_payments_select_member" on public.installment_payments
  for select to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = installment_payments.dealership_id and m.user_id = (select auth.uid())
  ));
create policy "installment_payments_insert_member" on public.installment_payments
  for insert to authenticated
  with check (
    exists (
      select 1 from public.dealership_members m
      where m.dealership_id = installment_payments.dealership_id and m.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.sales s
      where s.id = installment_payments.sale_id and s.dealership_id = installment_payments.dealership_id
    )
  );
create policy "installment_payments_delete_member" on public.installment_payments
  for delete to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = installment_payments.dealership_id and m.user_id = (select auth.uid())
  ));

create policy "workshop_orders_select_member" on public.workshop_orders
  for select to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = workshop_orders.dealership_id and m.user_id = (select auth.uid())
  ));
create policy "workshop_orders_insert_member" on public.workshop_orders
  for insert to authenticated
  with check (
    exists (
      select 1 from public.dealership_members m
      where m.dealership_id = workshop_orders.dealership_id and m.user_id = (select auth.uid())
    )
    and (
      workshop_orders.vehicle_id is null
      or exists (
        select 1 from public.vehicles v
        where v.id = workshop_orders.vehicle_id and v.dealership_id = workshop_orders.dealership_id
      )
    )
  );
create policy "workshop_orders_update_member" on public.workshop_orders
  for update to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = workshop_orders.dealership_id and m.user_id = (select auth.uid())
  ))
  with check (
    exists (
      select 1 from public.dealership_members m
      where m.dealership_id = workshop_orders.dealership_id and m.user_id = (select auth.uid())
    )
    and (
      workshop_orders.vehicle_id is null
      or exists (
        select 1 from public.vehicles v
        where v.id = workshop_orders.vehicle_id and v.dealership_id = workshop_orders.dealership_id
      )
    )
  );
create policy "workshop_orders_delete_member" on public.workshop_orders
  for delete to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = workshop_orders.dealership_id and m.user_id = (select auth.uid())
  ));

create policy "parts_requests_select_member" on public.parts_requests
  for select to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = parts_requests.dealership_id and m.user_id = (select auth.uid())
  ));
create policy "parts_requests_insert_member" on public.parts_requests
  for insert to authenticated
  with check (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = parts_requests.dealership_id and m.user_id = (select auth.uid())
  ));
create policy "parts_requests_update_member" on public.parts_requests
  for update to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = parts_requests.dealership_id and m.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = parts_requests.dealership_id and m.user_id = (select auth.uid())
  ));
create policy "parts_requests_delete_member" on public.parts_requests
  for delete to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = parts_requests.dealership_id and m.user_id = (select auth.uid())
  ));

create policy "cash_movements_select_member" on public.cash_movements
  for select to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = cash_movements.dealership_id and m.user_id = (select auth.uid())
  ));
create policy "cash_movements_insert_member" on public.cash_movements
  for insert to authenticated
  with check (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = cash_movements.dealership_id and m.user_id = (select auth.uid())
  ));
create policy "cash_movements_update_member" on public.cash_movements
  for update to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = cash_movements.dealership_id and m.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = cash_movements.dealership_id and m.user_id = (select auth.uid())
  ));
create policy "cash_movements_delete_member" on public.cash_movements
  for delete to authenticated
  using (exists (
    select 1 from public.dealership_members m
    where m.dealership_id = cash_movements.dealership_id and m.user_id = (select auth.uid())
  ));

-- Bootstrap idempotente de concesionario tras primer inicio de sesión
create or replace function public.bootstrap_dealership(
  p_name text,
  p_display_name text,
  p_rif text default '',
  p_city text default 'San Cristóbal, Táchira',
  p_whatsapp text default '',
  p_default_mode text default 'autos'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_existing_id bigint;
  v_new_id bigint;
  v_slug text;
  v_mode text := case when p_default_mode in ('autos', 'motos') then p_default_mode else 'autos' end;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select dealership_id into v_existing_id
  from public.dealership_members
  where user_id = v_uid
  order by id
  limit 1;

  if v_existing_id is not null then
    return v_existing_id;
  end if;

  v_slug := regexp_replace(lower(trim(coalesce(p_name, 'concesionario'))), '[^a-z0-9]+', '-', 'g');
  v_slug := trim(both '-' from v_slug);
  if v_slug = '' then
    v_slug := 'concesionario';
  end if;
  v_slug := v_slug || '-' || substr(replace(v_uid::text, '-', ''), 1, 6);

  insert into public.dealerships (
    name,
    slug,
    rif,
    city,
    whatsapp_phone,
    default_mode
  )
  values (
    trim(p_name),
    v_slug,
    coalesce(trim(p_rif), ''),
    coalesce(nullif(trim(p_city), ''), 'San Cristóbal, Táchira'),
    coalesce(trim(p_whatsapp), ''),
    v_mode
  )
  returning id into v_new_id;

  insert into public.dealership_members (
    dealership_id,
    user_id,
    display_name,
    role
  )
  values (
    v_new_id,
    v_uid,
    coalesce(nullif(trim(p_display_name), ''), 'Propietario'),
    'owner'
  );

  return v_new_id;
end;
$$;

revoke execute on function public.bootstrap_dealership(text, text, text, text, text, text) from public, anon;
grant execute on function public.bootstrap_dealership(text, text, text, text, text, text) to authenticated;
