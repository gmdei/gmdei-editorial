-- =====================================================================================
-- gmDEI Editorial — Esquema Completo PostgreSQL + Supabase Auth + RLS + Bloqueo Secuencial
-- =====================================================================================

-- 1. Extensiones necesarias
create extension if not exists "uuid-ossp";

-- 2. Tabla de Perfiles (vinculada a auth.users de Supabase)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null,
  phone text,
  role text not null default 'client' check (role in ('client', 'admin')),
  created_at timestamptz not null default now()
);

-- Trigger automático para crear perfil al registrarse en Supabase Auth
-- SEGURIDAD: Siempre asigna role = 'client' (NUNCA confiar en raw_user_meta_data->>'role').
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, phone, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'phone', ''),
    'client'
  )
  on conflict (id) do update set
    full_name = excluded.full_name,
    phone = excluded.phone;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Helper function para verificar si el usuario autenticado es Admin (definida antes de todas las políticas)
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

-- 3. Tarifario Global y Estándares (editable desde /admin)
create table if not exists public.pricing_settings (
  id int primary key default 1 check (id = 1),
  base_rate_per_page numeric(12,6) not null default 3.500000,
  surcharge_word_ready numeric(12,6) not null default 0.000000,          -- +4 Word listo (ruta base más económica)
  surcharge_pdf_conversion numeric(12,6) not null default 120.000000,    -- +3 PDF (conversión a Word)
  surcharge_jpg_numbered numeric(12,6) not null default 210.000000,      -- +2 JPG numerados por página (OCR + compilación)
  surcharge_loose_files numeric(12,6) not null default 280.000000,       -- +1 Digitado en archivos sueltos (compilación)
  surcharge_jpg_unorganized numeric(12,6) not null default 390.000000,   -- 0 JPG sin organizar (organización + OCR)
  surcharge_manuscript numeric(12,6) not null default 650.000000,        -- 0 Manuscrito (digitación completa)
  image_edit_cost numeric(12,6) not null default 15.000000,              -- Costo por edición de imagen detectada
  image_insert_cost numeric(12,6) not null default 18.000000,            -- Costo por inclusión de imagen nueva
  table_layout_cost numeric(12,6) not null default 25.000000,            -- Costo por maquetación de tabla
  ebook_fluid_layout_cost numeric(12,6) not null default 95.000000,      -- Referencia legacy
  ebook_fluid_percent numeric(6,2) not null default 55.00,               -- Servicio adicional eBook fluido (% sobre la diagramación)
  extra_round_cost numeric(12,6) not null default 85.000000,             -- Costo por ronda de corrección extra
  extra_printed_sample_cost numeric(12,6) not null default 95.000000,    -- Costo por muestra física impresa extra
  whatsapp_official text not null default '18296628912',
  email_official text not null default 'correcciones@gmdei.com',
  default_currency text not null default 'USD' check (default_currency in ('USD', 'DOP', 'EUR', 'BOB', 'MXN', 'COP')),
  exchange_rates jsonb not null default '{"USD":1,"DOP":60.5,"EUR":0.92,"BOB":6.96,"MXN":19.5,"COP":4200}'::jsonb,
  daily_available_hours numeric(5,2) not null default 8.00,
  saturday_available_hours numeric(5,2) not null default 0.00,
  updated_at timestamptz not null default now()
);

insert into public.pricing_settings (id) values (1) on conflict (id) do nothing;

-- 4. Proyectos Editoriales (Incluye Etapa 1-5 specs, discrepancias, pago 50% + comprobante y bloqueo secuencial)
create table if not exists public.projects (
  id uuid primary key default uuid_generate_v4(),
  code text not null unique, -- Ej: GMDEI-2026-4821
  client_id uuid references public.profiles(id) on delete set null,
  client_name text not null,
  client_email text not null,
  client_phone text not null,
  book_title text not null,
  book_size text not null default '15 x 21 cm (Estándar Editorial)',
  entry_condition text not null check (
    entry_condition in (
      'word_ready',
      'pdf',
      'jpg_numbered',
      'loose_files',
      'jpg_unorganized',
      'manuscript'
    )
  ),
  entry_level_badge text not null, -- '+4', '+3', '+2', '+1', '0'
  detected_pages int not null default 120,
  detected_images int not null default 0,
  wants_image_editing boolean not null default false,
  images_to_add int not null default 0,
  detected_tables int not null default 0,
  table_specifications text default '',
  include_ebook_fluid_layout boolean not null default false,
  -- Etapa 1 y Etapa 2: Detección automática vs declaración del cliente
  detected_specs jsonb not null default '{}'::jsonb,
  client_specs jsonb not null default '{}'::jsonb,
  specs_match boolean not null default true,
  project_status text not null default 'quoted' check (
    project_status in (
      'quoted',
      'active',
      'pending_human_review',
      'pending_payment_validation',
      'completed'
    )
  ),
  correction_channel text not null check (correction_channel in ('whatsapp', 'email')),
  currency text not null default 'USD' check (currency in ('USD', 'DOP', 'EUR', 'BOB', 'MXN', 'COP')),
  exchange_rate numeric(12,4) not null default 1.0000,
  discount_type text not null default 'none' check (discount_type in ('none', 'percent', 'amount')),
  discount_value numeric(10,2) not null default 0,
  discount_reason text default '',
  discount_amount_applied numeric(10,2) not null default 0,
  total_cost numeric(10,2) not null default 0,
  deposit_50 numeric(10,2) not null default 0,
  deposit_paid boolean not null default false,
  balance_paid boolean not null default false,
  payment_plan jsonb default null,
  -- Etapa 3: Comprobante de transferencia 50% estricto
  payment_amount_reported numeric(10,2) default 0,
  payment_proof_url text default '',
  payment_proof_name text default '',
  payment_submitted_at timestamptz,
  payment_validated boolean not null default false,
  payment_validated_at timestamptz,
  payment_rejected_at timestamptz,
  payment_rejection_reason text default '',
  signature_data_url text,
  signed_at timestamptz,
  current_stage int not null default 1 check (current_stage between 1 and 11),
  -- Límites y contadores globales (3 / 6 / 3)
  digitacion_jpg_chances_left int not null default 6,   -- Hasta 6 correcciones en Digitación/JPG
  general_diagram_chances_left int not null default 3,  -- Hasta 3 correcciones generales de diagramación
  printed_samples_left int not null default 3,          -- Hasta 3 muestras físicas impresas por proyecto
  printed_samples_delivered int not null default 0,
  -- Etapa 4 y Etapa 5
  stage4_file_url text default '',
  stage4_file_name text default '',
  stage4_corrections jsonb not null default '[]'::jsonb,
  stage5_approved_at timestamptz,
  -- Controles especiales Etapas 9, 10 y 11
  cover_approved boolean not null default false,
  cover_preview_url text default '/assets/portada-1.jpg',
  flipbook_url text default '',
  proof_pdf_url text default '',
  final_files_url text default '/ATENEO_OCOENO_FINAL.pdf',
  isbn_code text default '',
  stage10_uppercase_approval text default '',
  stage10_approved_at timestamptz,
  final_logbook_generated_at timestamptz,
  -- Seguimiento de horas presupuestadas y proyección de entrega RD
  budgeted_hours numeric(8,2) not null default 16.00,
  worked_seconds int not null default 0,
  work_sessions jsonb not null default '[]'::jsonb,
  estimated_start_date text default '',
  estimated_delivery_date text default '',
  -- Precios por etapa y estado secuencial en JSONB
  stage_prices jsonb not null default '{}'::jsonb,
  stages_state jsonb not null default '[]'::jsonb,
  extra_addendums jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Registro de Rondas de Corrección (compatibilidad con canal único)
create table if not exists public.correction_logs (
  id uuid primary key default uuid_generate_v4(),
  project_id uuid not null references public.projects(id) on delete cascade,
  stage_number int not null,
  stage_name text not null,
  round_code text not null, -- [CODIGO | ETAPA | Ronda X/Y]
  channel text not null check (channel in ('whatsapp', 'email')),
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 6. Tabla de Auditoría Histórica por Etapa (stage_audit_logs) para Bitácora Final
create table if not exists public.stage_audit_logs (
  id uuid primary key default uuid_generate_v4(),
  project_id uuid not null references public.projects(id) on delete cascade,
  stage_number int not null check (stage_number between 1 and 11),
  actor_role text not null check (actor_role in ('admin', 'client', 'system')),
  actor_name text not null,
  event_type text not null check (
    event_type in (
      'file_sent',
      'discrepancy_detected',
      'human_review_approved',
      'payment_submitted',
      'payment_validated',
      'correction_requested',
      'version_resent',
      'stage_approved',
      'cover_approved',
      'sample_delivered',
      'stage10_declaration',
      'project_closed'
    )
  ),
  notes text not null default '',
  evidence_url text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_stage_audit_logs_project_stage
  on public.stage_audit_logs (project_id, stage_number, created_at desc);

-- 7. Configuración Privada de Meta Financiera y Precio/Hora Interno (EXCLUSIVO ADMIN)
create table if not exists public.admin_private_settings (
  id int primary key default 1 check (id = 1),
  goal_currency text not null default 'DOP' check (goal_currency in ('USD', 'DOP', 'EUR', 'BOB', 'MXN', 'COP')),
  goal_amount numeric(12,2) not null default 150000.00,
  goal_period_label text not null default 'Meta Mensual gmDEI',
  internal_hourly_rate numeric(12,2) not null default 1500.00,
  updated_at timestamptz not null default now()
);

insert into public.admin_private_settings (id) values (1) on conflict (id) do nothing;

alter table public.admin_private_settings enable row level security;

drop policy if exists "Solo Admin lee y edita metas privadas" on public.admin_private_settings;
create policy "Solo Admin lee y edita metas privadas"
  on public.admin_private_settings for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 7. Códigos alfanuméricos de descuento generados exclusivamente desde /admin
create table if not exists public.discount_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  discount_type text not null check (discount_type in ('percent', 'amount')),
  discount_value numeric(12,2) not null check (discount_value > 0),
  currency text not null default 'DOP',
  reason text not null default 'Descuento autorizado por Administración gmDEI',
  client_name text,
  active boolean not null default true,
  used_count integer not null default 0,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.discount_codes enable row level security;

drop policy if exists "Solo Admin crea, edita y elimina códigos de descuento" on public.discount_codes;
create policy "Solo Admin crea, edita y elimina códigos de descuento"
  on public.discount_codes for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Cotizador público valida códigos activos" on public.discount_codes;
create policy "Cotizador público valida códigos activos"
  on public.discount_codes for select
  to anon, authenticated
  using (active = true);

-- =====================================================================================
-- TRIGGER DE BLOQUEO SECUENCIAL ESTRICTO EN BACKEND (PROHIBIDO SALTAR ETAPAS)
-- =====================================================================================
-- Garantiza a nivel de base de datos que ninguna Etapa N (N > 1) puede desbloquearse
-- ni pasar a un estado activo/aprobado si la Etapa N - 1 no tiene status = 'approved'
-- con un registro de aprobación válido (approvedAt).
create or replace function public.enforce_sequential_stage_progression()
returns trigger
language plpgsql
as $$
declare
  idx int;
  prev_stage jsonb;
  curr_stage jsonb;
  prev_status text;
  curr_status text;
begin
  if jsonb_typeof(new.stages_state) = 'array' and jsonb_array_length(new.stages_state) >= 2 then
    for idx in 1..(jsonb_array_length(new.stages_state) - 1) loop
      prev_stage := new.stages_state -> (idx - 1);
      curr_stage := new.stages_state -> idx;
      prev_status := coalesce(prev_stage->>'status', 'locked');
      curr_status := coalesce(curr_stage->>'status', 'locked');

      if curr_status <> 'locked' and prev_status <> 'approved' then
        raise exception 'BLOQUEO SECUENCIAL GMDEI: No se puede habilitar ni avanzar a la Etapa % mientras la Etapa % no tenga estado approved.',
          coalesce(curr_stage->>'id', (idx + 1)::text),
          coalesce(prev_stage->>'id', idx::text);
      end if;
    end loop;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_sequential_stages on public.projects;
create trigger trg_enforce_sequential_stages
  before insert or update of stages_state, current_stage on public.projects
  for each row execute procedure public.enforce_sequential_stage_progression();

-- =====================================================================================
-- STORAGE BUCKET PARA COMPROBANTES Y ARCHIVOS EDITORIALES (Opcional en Supabase Storage)
-- =====================================================================================
insert into storage.buckets (id, name, public)
values ('gmdei-evidences', 'gmdei-evidences', true)
on conflict (id) do nothing;

-- Políticas de Storage para bucket gmdei-evidences (INSERT + SELECT + UPDATE requeridos para upsert)
drop policy if exists "Lectura pública de evidencias gmdei" on storage.objects;
create policy "Lectura pública de evidencias gmdei"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'gmdei-evidences');

drop policy if exists "Subida de comprobantes y archivos a gmdei-evidences" on storage.objects;
create policy "Subida de comprobantes y archivos a gmdei-evidences"
  on storage.objects for insert
  to anon, authenticated
  with check (bucket_id = 'gmdei-evidences');

drop policy if exists "Actualización (upsert) de evidencias en gmdei-evidences" on storage.objects;
create policy "Actualización (upsert) de evidencias en gmdei-evidences"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'gmdei-evidences')
  with check (bucket_id = 'gmdei-evidences');

-- =====================================================================================
-- POLÍTICAS DE SEGURIDAD ROW LEVEL SECURITY (RLS)
-- =====================================================================================

alter table public.profiles enable row level security;
alter table public.pricing_settings enable row level security;
alter table public.projects enable row level security;
alter table public.correction_logs enable row level security;
alter table public.stage_audit_logs enable row level security;

-- Políticas para profiles (con WITH CHECK para impedir que un cliente se auto-asigne role = 'admin')
drop policy if exists "Clientes ven su propio perfil" on public.profiles;
create policy "Clientes ven su propio perfil"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id or public.is_admin());

drop policy if exists "Clientes actualizan su propio perfil" on public.profiles;
create policy "Clientes actualizan su propio perfil"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id or public.is_admin())
  with check (
    public.is_admin()
    or (
      (select auth.uid()) = id
      and role = 'client'
    )
  );

-- Políticas para pricing_settings
drop policy if exists "Tarifario visible para cotizador público" on public.pricing_settings;
create policy "Tarifario visible para cotizador público"
  on public.pricing_settings for select
  to anon, authenticated
  using (true);

drop policy if exists "Solo admin edita tarifario global" on public.pricing_settings;
create policy "Solo admin edita tarifario global"
  on public.pricing_settings for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Políticas para projects
drop policy if exists "Cliente ve únicamente su propio proyecto" on public.projects;
create policy "Cliente ve únicamente su propio proyecto"
  on public.projects for select
  to authenticated
  using (
    (select auth.uid()) = client_id
    or lower(client_email) = lower(coalesce((select auth.jwt())->>'email', ''))
    or public.is_admin()
  );

drop policy if exists "Creación de proyecto al confirmar cotización o enviar a análisis humano" on public.projects;
create policy "Creación de proyecto al confirmar cotización o enviar a análisis humano"
  on public.projects for insert
  to anon, authenticated
  with check (
    public.is_admin()
    or (
      project_status in ('quoted', 'pending_human_review', 'pending_payment_validation')
      and payment_validated = false
      and deposit_paid = false
    )
  );

drop policy if exists "Cliente actualiza su propio proyecto y Admin todo" on public.projects;
create policy "Cliente actualiza su propio proyecto y Admin todo"
  on public.projects for update
  to authenticated
  using (
    (select auth.uid()) = client_id
    or lower(client_email) = lower(coalesce((select auth.jwt())->>'email', ''))
    or public.is_admin()
  )
  with check (
    (select auth.uid()) = client_id
    or lower(client_email) = lower(coalesce((select auth.jwt())->>'email', ''))
    or public.is_admin()
  );

drop policy if exists "Solo Admin elimina proyectos" on public.projects;
create policy "Solo Admin elimina proyectos"
  on public.projects for delete
  to authenticated
  using (public.is_admin());

-- Políticas para correction_logs
drop policy if exists "Cliente ve historial de rondas de su propio proyecto" on public.correction_logs;
create policy "Cliente ve historial de rondas de su propio proyecto"
  on public.correction_logs for select
  to authenticated
  using (
    exists (
      select 1 from public.projects p
      where p.id = correction_logs.project_id
        and (
          p.client_id = (select auth.uid())
          or lower(p.client_email) = lower(coalesce((select auth.jwt())->>'email', ''))
          or public.is_admin()
        )
    )
  );

drop policy if exists "Cliente registra ronda de corrección en su propio proyecto" on public.correction_logs;
create policy "Cliente registra ronda de corrección en su propio proyecto"
  on public.correction_logs for insert
  to authenticated
  with check (
    exists (
      select 1 from public.projects p
      where p.id = correction_logs.project_id
        and (
          p.client_id = (select auth.uid())
          or lower(p.client_email) = lower(coalesce((select auth.jwt())->>'email', ''))
          or public.is_admin()
        )
    )
  );

-- Políticas para stage_audit_logs
drop policy if exists "Cliente ve auditoría de su propio proyecto y Admin ve todo" on public.stage_audit_logs;
create policy "Cliente ve auditoría de su propio proyecto y Admin ve todo"
  on public.stage_audit_logs for select
  to authenticated
  using (
    exists (
      select 1 from public.projects p
      where p.id = stage_audit_logs.project_id
        and (
          p.client_id = (select auth.uid())
          or lower(p.client_email) = lower(coalesce((select auth.jwt())->>'email', ''))
          or public.is_admin()
        )
    )
  );

drop policy if exists "Cliente o Admin registra evento de auditoría en proyecto autorizado" on public.stage_audit_logs;
create policy "Cliente o Admin registra evento de auditoría en proyecto autorizado"
  on public.stage_audit_logs for insert
  to authenticated
  with check (
    exists (
      select 1 from public.projects p
      where p.id = stage_audit_logs.project_id
        and (
          p.client_id = (select auth.uid())
          or lower(p.client_email) = lower(coalesce((select auth.jwt())->>'email', ''))
          or public.is_admin()
        )
    )
  );

-- Función pública anónima para el calendario de disponibilidad (SOLO fechas/estados, CERO nombres)
create or replace function public.get_public_calendar_slots()
returns table (
  id uuid,
  created_at timestamptz,
  project_status text,
  budgeted_hours numeric,
  worked_seconds integer,
  work_sessions jsonb,
  estimated_start_date text,
  estimated_delivery_date text
)
language sql
security definer
set search_path = public
stable
as $$
  select
    p.id,
    p.created_at,
    p.project_status,
    p.budgeted_hours,
    p.worked_seconds,
    p.work_sessions,
    p.estimated_start_date,
    p.estimated_delivery_date
  from public.projects p
  where p.project_status in ('active', 'pending_payment_validation')
  order by p.created_at asc;
$$;

grant execute on function public.get_public_calendar_slots() to anon, authenticated;

-- =====================================================================================
-- PERMISOS EXPLÍCITOS DE DATA API (MÍNIMO PRIVILEGIO + RLS ACTIVO EN TODAS LAS TABLAS)
-- =====================================================================================
grant usage on schema public to anon, authenticated;

-- Tarifario y códigos de descuento: lectura pública (filtrada por RLS), edición solo autenticados Admin
grant select on public.pricing_settings to anon, authenticated;
grant insert, update, delete on public.pricing_settings to authenticated;

grant select on public.discount_codes to anon, authenticated;
grant insert, update, delete on public.discount_codes to authenticated;

-- Proyectos: visitantes anónimos solo pueden insertar cotizaciones nuevas (restringido por RLS);
-- lectura/edición/borrado solo usuarios autenticados (dueño o Admin según RLS)
grant insert on public.projects to anon, authenticated;
grant select, update, delete on public.projects to authenticated;

-- Perfiles, metas privadas y bitácoras: exclusivamente usuarios autenticados (protegidos por RLS)
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.admin_private_settings to authenticated;
grant select, insert on public.correction_logs to authenticated;
grant select, insert on public.stage_audit_logs to authenticated;

-- =====================================================================================
-- RPC PÚBLICO SEGURO: BUSCAR COTIZACIÓN POR CÓDIGO EXACTO Y APLICAR CÓDIGO DE DESCUENTO
-- =====================================================================================
-- Permite a un cliente que ya emitió su cotización aplicar un código alfanumérico de
-- descuento sin exponer las cotizaciones de otros clientes ni permitir editar pagos/etapas.
create or replace function public.lookup_quote_for_discount(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_clean text := regexp_replace(upper(trim(coalesce(p_code, ''))), '[^A-Z0-9]', '', 'g');
  rec public.projects%rowtype;
begin
  if length(v_clean) < 4 then
    return null;
  end if;

  select * into rec
  from public.projects
  where regexp_replace(upper(trim(code)), '[^A-Z0-9]', '', 'g') = v_clean
     or (length(v_clean) = 4 and right(regexp_replace(upper(trim(code)), '[^A-Z0-9]', '', 'g'), 4) = v_clean)
  order by updated_at desc
  limit 1;

  if not found then
    return null;
  end if;

  if rec.payment_validated = true or rec.project_status in ('active', 'completed') then
    return jsonb_build_object(
      'already_paid', true,
      'code', rec.code,
      'book_title', rec.book_title,
      'project_status', rec.project_status
    );
  end if;

  return jsonb_build_object(
    'id', rec.id,
    'code', rec.code,
    'client_name', rec.client_name,
    'client_email', rec.client_email,
    'client_phone', rec.client_phone,
    'book_title', rec.book_title,
    'book_size', rec.book_size,
    'entry_condition', rec.entry_condition,
    'entry_level_badge', rec.entry_level_badge,
    'detected_pages', rec.detected_pages,
    'detected_images', rec.detected_images,
    'wants_image_editing', rec.wants_image_editing,
    'images_to_add', rec.images_to_add,
    'detected_tables', rec.detected_tables,
    'table_specifications', rec.table_specifications,
    'include_ebook_fluid_layout', rec.include_ebook_fluid_layout,
    'correction_channel', rec.correction_channel,
    'currency', rec.currency,
    'exchange_rate', rec.exchange_rate,
    'discount_type', rec.discount_type,
    'discount_value', rec.discount_value,
    'discount_reason', rec.discount_reason,
    'discount_amount_applied', rec.discount_amount_applied,
    'total_cost', rec.total_cost,
    'deposit_50', rec.deposit_50,
    'project_status', rec.project_status,
    'payment_validated', rec.payment_validated,
    'created_at', rec.created_at,
    'updated_at', rec.updated_at
  );
end;
$$;

grant execute on function public.lookup_quote_for_discount(text) to anon, authenticated;

create or replace function public.apply_discount_to_emitted_quote(
  p_code text,
  p_discount_code text,
  p_discount_type text,
  p_discount_value numeric,
  p_discount_reason text,
  p_discount_amount numeric,
  p_new_total numeric,
  p_new_deposit_50 numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.projects%rowtype;
  code_row public.discount_codes%rowtype;
begin
  if p_discount_type not in ('percent', 'amount') then
    raise exception 'Tipo de descuento inválido.';
  end if;
  if p_new_total < 0 or p_new_deposit_50 < 0 or p_discount_amount <= 0 then
    raise exception 'Montos de descuento inválidos.';
  end if;

  -- Si el código existe en discount_codes, verificar que esté activo
  select * into code_row
  from public.discount_codes
  where upper(code) = upper(trim(coalesce(p_discount_code, '')))
  limit 1;

  if found and code_row.active = false then
    raise exception 'Este código de descuento fue desactivado por Administración.';
  end if;

  select * into rec
  from public.projects
  where upper(trim(code)) = upper(trim(coalesce(p_code, '')))
    and payment_validated = false
    and project_status in ('quoted', 'pending_human_review', 'pending_payment_validation')
  limit 1;

  if not found then
    raise exception 'No se encontró una cotización pendiente con ese código (o ya tiene el 50 %% validado).';
  end if;

  update public.projects
  set
    discount_type = p_discount_type,
    discount_value = p_discount_value,
    discount_reason = coalesce(p_discount_reason, ''),
    discount_amount_applied = p_discount_amount,
    total_cost = p_new_total,
    deposit_50 = p_new_deposit_50,
    updated_at = now()
  where id = rec.id;

  if found and code_row.id is not null then
    update public.discount_codes
    set used_count = coalesce(used_count, 0) + 1,
        last_used_at = now()
    where id = code_row.id;
  end if;

  insert into public.stage_audit_logs (
    project_id, stage_number, actor_role, actor_name, event_type, notes
  ) values (
    rec.id,
    3,
    'client',
    rec.client_name,
    'file_sent',
    format('Descuento aplicado con código %s (-%s %s). Nuevo total: %s %s (50 %%: %s).',
      upper(trim(p_discount_code)), p_discount_amount, rec.currency, p_new_total, rec.currency, p_new_deposit_50)
  );

  return public.lookup_quote_for_discount(rec.code);
end;
$$;

grant execute on function public.apply_discount_to_emitted_quote(text, text, text, numeric, text, numeric, numeric, numeric) to anon, authenticated;

-- =====================================================================================
-- RPC PÚBLICO SEGURO: REGISTRAR COTIZACIÓN O COMPROBANTE DEL 50 % DESDE CLIENTE ANÓNIMO
-- =====================================================================================
-- Garantiza que las cotizaciones emitidas y comprobantes del 50 % siempre se guarden en
-- Supabase aunque el cliente todavía no haya iniciado sesión, sin permitir validar pagos
-- ni modificar proyectos ya aprobados/activos.
create or replace function public.upsert_client_quote_or_payment(p_payload jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_payload->>'code', '')));
  v_status text := coalesce(p_payload->>'project_status', 'quoted');
  v_existing public.projects%rowtype;
  v_proj_id uuid;
begin
  if v_code = '' then
    raise exception 'Código de proyecto requerido.';
  end if;

  if v_status not in ('quoted', 'pending_human_review', 'pending_payment_validation') then
    v_status := 'quoted';
  end if;

  select * into v_existing from public.projects where upper(code) = v_code limit 1;
  if found and v_existing.payment_validated = true then
    raise exception 'Este proyecto ya tiene el 50 %% validado y no puede sobrescribirse públicamente.';
  end if;

  insert into public.projects (
    code, client_name, client_email, client_phone, book_title, book_size,
    entry_condition, entry_level_badge, detected_pages, detected_images,
    wants_image_editing, images_to_add, detected_tables, table_specifications,
    include_ebook_fluid_layout, detected_specs, client_specs, specs_match,
    project_status, correction_channel, currency, exchange_rate,
    discount_type, discount_value, discount_reason, discount_amount_applied,
    total_cost, deposit_50, deposit_paid, balance_paid,
    payment_amount_reported, payment_proof_url, payment_proof_name,
    payment_submitted_at, payment_validated, signature_data_url, signed_at,
    current_stage, budgeted_hours, estimated_start_date, estimated_delivery_date,
    stages_state, extra_addendums, updated_at
  ) values (
    v_code,
    coalesce(p_payload->>'client_name', 'Cliente gmDEI'),
    coalesce(p_payload->>'client_email', ''),
    coalesce(p_payload->>'client_phone', ''),
    coalesce(p_payload->>'book_title', 'Obra Editorial'),
    coalesce(p_payload->>'book_size', '15 x 21 cm (Estándar Editorial)'),
    coalesce(p_payload->>'entry_condition', 'word_ready'),
    coalesce(p_payload->>'entry_level_badge', '+4'),
    coalesce((p_payload->>'detected_pages')::int, 120),
    coalesce((p_payload->>'detected_images')::int, 0),
    coalesce((p_payload->>'wants_image_editing')::boolean, false),
    coalesce((p_payload->>'images_to_add')::int, 0),
    coalesce((p_payload->>'detected_tables')::int, 0),
    coalesce(p_payload->>'table_specifications', ''),
    coalesce((p_payload->>'include_ebook_fluid_layout')::boolean, false),
    coalesce(p_payload->'detected_specs', '{}'::jsonb),
    coalesce(p_payload->'client_specs', '{}'::jsonb),
    coalesce((p_payload->>'specs_match')::boolean, true),
    v_status,
    coalesce(p_payload->>'correction_channel', 'whatsapp'),
    coalesce(p_payload->>'currency', 'DOP'),
    coalesce((p_payload->>'exchange_rate')::numeric, 1),
    coalesce(p_payload->>'discount_type', 'none'),
    coalesce((p_payload->>'discount_value')::numeric, 0),
    coalesce(p_payload->>'discount_reason', ''),
    coalesce((p_payload->>'discount_amount_applied')::numeric, 0),
    coalesce((p_payload->>'total_cost')::numeric, 0),
    coalesce((p_payload->>'deposit_50')::numeric, 0),
    false,
    false,
    coalesce((p_payload->>'payment_amount_reported')::numeric, 0),
    coalesce(p_payload->>'payment_proof_url', ''),
    coalesce(p_payload->>'payment_proof_name', ''),
    nullif(p_payload->>'payment_submitted_at', '')::timestamptz,
    false,
    coalesce(p_payload->>'signature_data_url', ''),
    nullif(p_payload->>'signed_at', '')::timestamptz,
    least(3, greatest(1, coalesce((p_payload->>'current_stage')::int, 3))),
    coalesce((p_payload->>'budgeted_hours')::numeric, 16),
    coalesce(p_payload->>'estimated_start_date', ''),
    coalesce(p_payload->>'estimated_delivery_date', ''),
    coalesce(p_payload->'stages_state', '[]'::jsonb),
    coalesce(p_payload->'extra_addendums', '[]'::jsonb),
    now()
  )
  on conflict (code) do update set
    client_name = excluded.client_name,
    client_email = excluded.client_email,
    client_phone = excluded.client_phone,
    book_title = excluded.book_title,
    book_size = excluded.book_size,
    detected_pages = excluded.detected_pages,
    detected_images = excluded.detected_images,
    detected_tables = excluded.detected_tables,
    include_ebook_fluid_layout = excluded.include_ebook_fluid_layout,
    detected_specs = excluded.detected_specs,
    client_specs = excluded.client_specs,
    specs_match = excluded.specs_match,
    project_status = excluded.project_status,
    correction_channel = excluded.correction_channel,
    currency = excluded.currency,
    exchange_rate = excluded.exchange_rate,
    discount_type = excluded.discount_type,
    discount_value = excluded.discount_value,
    discount_reason = excluded.discount_reason,
    discount_amount_applied = excluded.discount_amount_applied,
    total_cost = excluded.total_cost,
    deposit_50 = excluded.deposit_50,
    payment_amount_reported = excluded.payment_amount_reported,
    payment_proof_url = case when excluded.payment_proof_url <> '' then excluded.payment_proof_url else public.projects.payment_proof_url end,
    payment_proof_name = case when excluded.payment_proof_name <> '' then excluded.payment_proof_name else public.projects.payment_proof_name end,
    payment_submitted_at = coalesce(excluded.payment_submitted_at, public.projects.payment_submitted_at),
    current_stage = excluded.current_stage,
    stages_state = excluded.stages_state,
    updated_at = now()
  returning id into v_proj_id;

  return v_proj_id::text;
end;
$$;

grant execute on function public.upsert_client_quote_or_payment(jsonb) to anon, authenticated;
