-- Chetesaí Fitness+ · 2026-11-30
-- An explicit roster controls which client bonuses each professional can see.
-- Empty roster is deny-by-default; administrators may consult all clients.
create table if not exists public.profesional_clientes (
  profesional_id uuid not null references public.profiles(id) on delete cascade,
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (profesional_id, cliente_id)
);
create index if not exists profesional_clientes_cliente_idx
  on public.profesional_clientes (cliente_id) where activo = true;
alter table public.profesional_clientes enable row level security;
-- Only audited backend service credentials may read/manage roster assignments.
revoke all on table public.profesional_clientes from public, anon, authenticated;
-- The browser never has direct access to private accounting or bono mutations.
-- The client-facing Next.js API returns a strict set of operational fields.
revoke all on table public.pagos_cliente, public.catalogo_bonos,
  public.bonos_cliente, public.consumos_bono from anon, authenticated;
