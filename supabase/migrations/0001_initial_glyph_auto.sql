-- Glyph Auto DMS + CRM Multi-Tenant Schema & Strict RLS (Fase 2 Supabase Cloud)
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
  created_at timestamptz not null default now()
);

create table public.dealership_members (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) >= 2),
  role text not null default 'owner' check (role in ('owner', 'manager', 'sales', 'finance', 'pdi', 'legal')),
  created_at timestamptz not null default now(),
  unique (dealership_id, user_id)
);

create index dealership_members_dealership_id_idx on public.dealership_members (dealership_id);
create index dealership_members_user_id_idx on public.dealership_members (user_id);

create table public.pricing_policies (
  id bigint generated always as identity primary key,
  dealership_id bigint not null unique references public.dealerships(id) on delete cascade,
  exchange_rate_local numeric(14,4) not null default 46.5000 check (exchange_rate_local > 0),
  min_down_payment_pct numeric(5,2) not null default 30.00 check (min_down_payment_pct >= 0),
  monthly_interest_rate_pct numeric(5,2) not null default 1.80 check (monthly_interest_rate_pct >= 0),
  admin_fee_usd numeric(14,2) not null default 350.00 check (admin_fee_usd >= 0),
  max_discount_pct numeric(5,2) not null default 4.00 check (max_discount_pct >= 0),
  commission_rate_pct numeric(5,2) not null default 2.50 check (commission_rate_pct >= 0),
  reservation_hours integer not null default 48 check (reservation_hours > 0),
  updated_at timestamptz not null default now()
);

create table public.vehicles (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  stock_code text not null,
  brand text not null,
  model text not null,
  version text not null default '',
  year integer not null check (year between 1970 and 2035),
  color text not null default '',
  body_type text not null check (body_type in ('SUV', 'Sedán', 'Pickup', 'Compacto')),
  vin text not null,
  plate text not null default '',
  condition text not null check (condition in ('Nuevo', 'Usado-Retoma')),
  mileage_km integer not null default 0 check (mileage_km >= 0),
  location text not null default '',
  status text not null check (status in ('En Tránsito', 'En Alistamiento (PDI)', 'Disponible', 'Reservado', 'Vendido (En Trámite)', 'Entregado')),
  entered_patio_at timestamptz not null default now(),
  acquisition_cost_usd numeric(14,2) not null default 0 check (acquisition_cost_usd >= 0),
  list_price_usd numeric(14,2) not null default 0 check (list_price_usd >= 0),
  reserved_by_user_id uuid references auth.users(id) on delete set null,
  reserved_until timestamptz,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (dealership_id, vin),
  unique (dealership_id, stock_code)
);

create index vehicles_dealership_id_idx on public.vehicles (dealership_id);
create index vehicles_dealership_status_idx on public.vehicles (dealership_id, status);
create index vehicles_reserved_by_user_idx on public.vehicles (reserved_by_user_id);

create trigger vehicles_touch_updated_at
  before update on public.vehicles
  for each row execute function public.touch_updated_at();

create table public.vehicle_expenses (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  vehicle_id bigint not null references public.vehicles(id) on delete cascade,
  kind text not null check (kind in ('Alistamiento PDI', 'Legal', 'Operativo')),
  category text not null,
  description text not null,
  amount_usd numeric(14,2) not null check (amount_usd >= 0),
  added_by_name text not null,
  created_at timestamptz not null default now()
);

create index vehicle_expenses_dealership_id_idx on public.vehicle_expenses (dealership_id);
create index vehicle_expenses_vehicle_id_idx on public.vehicle_expenses (vehicle_id);

create table public.leads (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  customer_name text not null,
  phone text not null,
  email text not null default '',
  source text not null check (source in ('Showroom', 'Meta Ads', 'Referido', 'Web')),
  interested_vehicle_id bigint references public.vehicles(id) on delete set null,
  stage text not null check (stage in ('Nuevo Lead', 'Contactado', 'Visita / Test Drive', 'Cotizado', 'Reservado', 'Cerrado Ganado', 'Perdido')),
  loss_reason text check (loss_reason in ('Precio', 'Financiamiento rechazado', 'Compró en competencia', 'Sin respuesta')),
  advisor_user_id uuid references auth.users(id) on delete set null,
  last_interaction_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint leads_loss_reason_required check (stage <> 'Perdido' or loss_reason is not null)
);

create index leads_dealership_id_idx on public.leads (dealership_id);
create index leads_vehicle_id_idx on public.leads (interested_vehicle_id);
create index leads_advisor_user_id_idx on public.leads (advisor_user_id);

create table public.lead_interactions (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  lead_id bigint not null references public.leads(id) on delete cascade,
  channel text not null check (channel in ('WhatsApp', 'Llamada', 'Visita', 'Sistema')),
  summary text not null,
  actor_name text not null,
  created_at timestamptz not null default now()
);

create index lead_interactions_dealership_id_idx on public.lead_interactions (dealership_id);
create index lead_interactions_lead_id_idx on public.lead_interactions (lead_id);

create table public.discount_requests (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  vehicle_id bigint not null references public.vehicles(id) on delete cascade,
  lead_id bigint references public.leads(id) on delete set null,
  advisor_name text not null,
  requested_pct numeric(5,2) not null check (requested_pct > 0),
  base_price_usd numeric(14,2) not null,
  requested_price_usd numeric(14,2) not null,
  reason text not null,
  status text not null default 'Pendiente' check (status in ('Pendiente', 'Aprobada', 'Rechazada')),
  reviewed_by_name text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index discount_requests_dealership_id_idx on public.discount_requests (dealership_id);
create index discount_requests_vehicle_id_idx on public.discount_requests (vehicle_id);
create index discount_requests_lead_id_idx on public.discount_requests (lead_id);

create table public.sale_operations (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  vehicle_id bigint not null references public.vehicles(id) on delete restrict,
  lead_id bigint references public.leads(id) on delete set null,
  advisor_name text not null,
  customer_name text not null,
  customer_doc text not null default '',
  customer_phone text not null default '',
  payment_mode text not null check (payment_mode in ('Contado', 'Financiado')),
  base_price_usd numeric(14,2) not null,
  discount_pct numeric(5,2) not null default 0,
  admin_fee_usd numeric(14,2) not null default 0,
  final_price_usd numeric(14,2) not null,
  required_initial_or_cash_usd numeric(14,2) not null,
  financed_amount_usd numeric(14,2) not null default 0,
  months integer not null default 0,
  monthly_rate_pct numeric(5,2) not null default 0,
  monthly_installment_usd numeric(14,2) not null default 0,
  total_cost_snapshot_usd numeric(14,2) not null default 0,
  net_profit_snapshot_usd numeric(14,2) not null default 0,
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);

create index sale_operations_dealership_id_idx on public.sale_operations (dealership_id);
create index sale_operations_vehicle_id_idx on public.sale_operations (vehicle_id);
create index sale_operations_lead_id_idx on public.sale_operations (lead_id);

create table public.payment_records (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  operation_id bigint not null references public.sale_operations(id) on delete cascade,
  concept text not null,
  amount_usd numeric(14,2) not null check (amount_usd > 0),
  currency text not null check (currency in ('USD', 'LOCAL')),
  amount_original numeric(14,2) not null check (amount_original > 0),
  exchange_rate_applied numeric(14,4) not null check (exchange_rate_applied > 0),
  method text not null,
  reference text not null default '',
  status text not null default 'Pendiente de Verificación' check (status in ('Pendiente de Verificación', 'Verificado', 'Rechazado')),
  recorded_by_name text not null,
  verified_by_name text,
  created_at timestamptz not null default now(),
  verified_at timestamptz
);

create index payment_records_dealership_id_idx on public.payment_records (dealership_id);
create index payment_records_operation_id_idx on public.payment_records (operation_id);

create table public.installments (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  operation_id bigint not null references public.sale_operations(id) on delete cascade,
  installment_number integer not null check (installment_number >= 1),
  due_date date not null,
  amount_usd numeric(14,2) not null check (amount_usd > 0),
  paid_usd numeric(14,2) not null default 0 check (paid_usd >= 0),
  status text not null check (status in ('Pagada', 'Al día', 'Por vencer', 'Vencida'))
);

create index installments_dealership_id_idx on public.installments (dealership_id);
create index installments_operation_id_idx on public.installments (operation_id);

create table public.commissions (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  operation_id bigint not null unique references public.sale_operations(id) on delete cascade,
  vehicle_id bigint not null references public.vehicles(id) on delete cascade,
  advisor_name text not null,
  sale_price_usd numeric(14,2) not null,
  amount_usd numeric(14,2) not null check (amount_usd >= 0),
  status text not null default 'Proyectada' check (status in ('Proyectada', 'Aprobada para pago', 'Pagada')),
  updated_at timestamptz not null default now()
);

create index commissions_dealership_id_idx on public.commissions (dealership_id);
create index commissions_vehicle_id_idx on public.commissions (vehicle_id);

create table public.pdi_checklists (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  vehicle_id bigint not null unique references public.vehicles(id) on delete cascade,
  operation_id bigint references public.sale_operations(id) on delete set null,
  mechanical_inspection boolean not null default false,
  detailing_clean boolean not null default false,
  gps_install boolean not null default false,
  accessories_check boolean not null default false,
  road_test boolean not null default false,
  notes text not null default '',
  approved boolean not null default false,
  approved_by_name text,
  approved_at timestamptz
);

create index pdi_checklists_dealership_id_idx on public.pdi_checklists (dealership_id);
create index pdi_checklists_operation_id_idx on public.pdi_checklists (operation_id);

create table public.legal_dossiers (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  operation_id bigint not null unique references public.sale_operations(id) on delete cascade,
  vehicle_id bigint not null references public.vehicles(id) on delete cascade,
  factura boolean not null default false,
  certificado_origen boolean not null default false,
  poliza_seguro boolean not null default false,
  placas boolean not null default false,
  titulo_notaria boolean not null default false,
  notes text not null default '',
  updated_at timestamptz not null default now()
);

create index legal_dossiers_dealership_id_idx on public.legal_dossiers (dealership_id);
create index legal_dossiers_vehicle_id_idx on public.legal_dossiers (vehicle_id);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  dealership_id bigint not null references public.dealerships(id) on delete cascade,
  category text not null,
  action text not null,
  actor_name text not null,
  actor_role text not null,
  entity_type text not null,
  entity_id text not null,
  previous_value text not null default '',
  new_value text not null default '',
  created_at timestamptz not null default now()
);

create index audit_logs_dealership_created_idx on public.audit_logs (dealership_id, created_at desc);

-- Permisos base
revoke all on all tables in schema public from anon, public;
revoke all on all sequences in schema public from anon, public;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

alter table public.dealerships enable row level security;
alter table public.dealerships force row level security;
alter table public.dealership_members enable row level security;
alter table public.dealership_members force row level security;
alter table public.pricing_policies enable row level security;
alter table public.pricing_policies force row level security;
alter table public.vehicles enable row level security;
alter table public.vehicles force row level security;
alter table public.vehicle_expenses enable row level security;
alter table public.vehicle_expenses force row level security;
alter table public.leads enable row level security;
alter table public.leads force row level security;
alter table public.lead_interactions enable row level security;
alter table public.lead_interactions force row level security;
alter table public.discount_requests enable row level security;
alter table public.discount_requests force row level security;
alter table public.sale_operations enable row level security;
alter table public.sale_operations force row level security;
alter table public.payment_records enable row level security;
alter table public.payment_records force row level security;
alter table public.installments enable row level security;
alter table public.installments force row level security;
alter table public.commissions enable row level security;
alter table public.commissions force row level security;
alter table public.pdi_checklists enable row level security;
alter table public.pdi_checklists force row level security;
alter table public.legal_dossiers enable row level security;
alter table public.legal_dossiers force row level security;
alter table public.audit_logs enable row level security;
alter table public.audit_logs force row level security;

create policy "members_select_own" on public.dealership_members
  for select to authenticated using (user_id = (select auth.uid()));
create policy "members_insert_own" on public.dealership_members
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "members_update_own" on public.dealership_members
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "dealerships_select_member" on public.dealerships
  for select to authenticated
  using (exists (select 1 from public.dealership_members m where m.dealership_id = dealerships.id and m.user_id = (select auth.uid())));

create policy "pricing_policies_member" on public.pricing_policies
  for all to authenticated
  using (exists (select 1 from public.dealership_members m where m.dealership_id = pricing_policies.dealership_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.dealership_members m where m.dealership_id = pricing_policies.dealership_id and m.user_id = (select auth.uid())));

create policy "vehicles_member" on public.vehicles
  for all to authenticated
  using (exists (select 1 from public.dealership_members m where m.dealership_id = vehicles.dealership_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.dealership_members m where m.dealership_id = vehicles.dealership_id and m.user_id = (select auth.uid())));

create policy "vehicle_expenses_member" on public.vehicle_expenses
  for all to authenticated
  using (exists (select 1 from public.dealership_members m where m.dealership_id = vehicle_expenses.dealership_id and m.user_id = (select auth.uid())))
  with check (
    exists (select 1 from public.dealership_members m where m.dealership_id = vehicle_expenses.dealership_id and m.user_id = (select auth.uid()))
    and exists (select 1 from public.vehicles v where v.id = vehicle_expenses.vehicle_id and v.dealership_id = vehicle_expenses.dealership_id)
  );

create policy "leads_member" on public.leads
  for all to authenticated
  using (exists (select 1 from public.dealership_members m where m.dealership_id = leads.dealership_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.dealership_members m where m.dealership_id = leads.dealership_id and m.user_id = (select auth.uid())));

create policy "lead_interactions_member" on public.lead_interactions
  for all to authenticated
  using (exists (select 1 from public.dealership_members m where m.dealership_id = lead_interactions.dealership_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.dealership_members m where m.dealership_id = lead_interactions.dealership_id and m.user_id = (select auth.uid())));

create policy "discount_requests_member" on public.discount_requests
  for all to authenticated
  using (exists (select 1 from public.dealership_members m where m.dealership_id = discount_requests.dealership_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.dealership_members m where m.dealership_id = discount_requests.dealership_id and m.user_id = (select auth.uid())));

create policy "sale_operations_member" on public.sale_operations
  for all to authenticated
  using (exists (select 1 from public.dealership_members m where m.dealership_id = sale_operations.dealership_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.dealership_members m where m.dealership_id = sale_operations.dealership_id and m.user_id = (select auth.uid())));

create policy "payment_records_member" on public.payment_records
  for all to authenticated
  using (exists (select 1 from public.dealership_members m where m.dealership_id = payment_records.dealership_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.dealership_members m where m.dealership_id = payment_records.dealership_id and m.user_id = (select auth.uid())));

create policy "installments_member" on public.installments
  for all to authenticated
  using (exists (select 1 from public.dealership_members m where m.dealership_id = installments.dealership_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.dealership_members m where m.dealership_id = installments.dealership_id and m.user_id = (select auth.uid())));

create policy "commissions_member" on public.commissions
  for all to authenticated
  using (exists (select 1 from public.dealership_members m where m.dealership_id = commissions.dealership_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.dealership_members m where m.dealership_id = commissions.dealership_id and m.user_id = (select auth.uid())));

create policy "pdi_checklists_member" on public.pdi_checklists
  for all to authenticated
  using (exists (select 1 from public.dealership_members m where m.dealership_id = pdi_checklists.dealership_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.dealership_members m where m.dealership_id = pdi_checklists.dealership_id and m.user_id = (select auth.uid())));

create policy "legal_dossiers_member" on public.legal_dossiers
  for all to authenticated
  using (exists (select 1 from public.dealership_members m where m.dealership_id = legal_dossiers.dealership_id and m.user_id = (select auth.uid())))
  with check (exists (select 1 from public.dealership_members m where m.dealership_id = legal_dossiers.dealership_id and m.user_id = (select auth.uid())));

create policy "audit_logs_member" on public.audit_logs
  for select to authenticated
  using (exists (select 1 from public.dealership_members m where m.dealership_id = audit_logs.dealership_id and m.user_id = (select auth.uid())));

create policy "audit_logs_insert_member" on public.audit_logs
  for insert to authenticated
  with check (exists (select 1 from public.dealership_members m where m.dealership_id = audit_logs.dealership_id and m.user_id = (select auth.uid())));

create or replace function public.bootstrap_dealership(
  p_name text,
  p_display_name text,
  p_rif text default '',
  p_city text default 'San Cristóbal, Táchira'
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

  insert into public.dealerships (name, slug, rif, city)
  values (trim(p_name), v_slug, coalesce(trim(p_rif), ''), coalesce(nullif(trim(p_city), ''), 'San Cristóbal, Táchira'))
  returning id into v_new_id;

  insert into public.dealership_members (dealership_id, user_id, display_name, role)
  values (v_new_id, v_uid, coalesce(nullif(trim(p_display_name), ''), 'Propietario'), 'owner');

  insert into public.pricing_policies (dealership_id)
  values (v_new_id);

  return v_new_id;
end;
$$;

revoke execute on function public.bootstrap_dealership(text, text, text, text) from public, anon;
grant execute on function public.bootstrap_dealership(text, text, text, text) to authenticated;
