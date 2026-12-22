-- One corporate group per database. Standard PostgreSQL only: runs on Supabase, any Postgres server, and PGlite.

create table settings (
  id int primary key default 1 check (id = 1),
  group_name text not null,
  group_currency text not null
);

create table fiscal_years (
  year int primary key,
  closed boolean not null default false,
  upe_safe_harbour boolean not null default false,
  initial_phase boolean not null default false
);

create table accounts (
  code text primary key,
  name text not null,
  category text not null check (category in ('asset', 'liability', 'equity', 'revenue', 'expense')),
  translation text not null check (translation in ('closing', 'average', 'historical')),
  role text unique
);

create table entities (
  id int generated always as identity primary key,
  code text not null unique,
  name text not null,
  jurisdiction text not null check (jurisdiction ~ '^[A-Z]{2}$'),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  controller_id int references entities (id),
  is_upe boolean not null default false,
  equity_method boolean not null default false,
  is_excluded boolean not null default false,
  is_investment boolean not null default false,
  is_flow_through boolean not null default false,
  is_pe boolean not null default false,
  employees numeric(12, 1) not null default 0 check (employees >= 0),
  check (controller_id is distinct from id),
  check (not (is_upe and (controller_id is not null or equity_method))),
  check (not (equity_method and controller_id is not null))
);
create unique index entities_one_upe on entities (is_upe) where is_upe;

create table holdings (
  id int generated always as identity primary key,
  holder_id int not null references entities (id),
  investee_id int not null references entities (id),
  ratio numeric(9, 8) not null check (ratio > 0 and ratio <= 1),
  net_assets_acquired numeric(20, 2) not null default 0,
  investee_rate numeric(18, 8) not null default 1 check (investee_rate > 0),
  holder_rate numeric(18, 8) not null default 1 check (holder_rate > 0),
  unique (holder_id, investee_id)
);

create table fx_rates (
  fiscal_year int not null references fiscal_years (year),
  currency text not null,
  average numeric(18, 8) not null check (average > 0),
  closing numeric(18, 8) not null check (closing > 0),
  primary key (fiscal_year, currency)
);

-- Group-currency amount (debit positive) of the equity of a foreign company, carried at historical rates.
create table historical_equity (
  fiscal_year int not null references fiscal_years (year),
  entity_id int not null references entities (id),
  account_code text not null references accounts (code),
  amount numeric(20, 2) not null,
  primary key (fiscal_year, entity_id, account_code)
);

create table jurisdiction_rules (
  fiscal_year int not null references fiscal_years (year),
  jurisdiction text not null,
  name text not null,
  iir boolean not null default false,
  qiir boolean not null default false,
  domestic_iir boolean not null default false,
  self_iir boolean not null default false,
  qutpr boolean not null default false,
  qdmtt boolean not null default false,
  cbcr_safe_harbour boolean not null default false,
  primary key (fiscal_year, jurisdiction),
  check (not qiir or iir), check (not domestic_iir or iir), check (not self_iir or domestic_iir)
);

-- What the modules record. An event becomes a journal entry by the rules in src/lib/events.
create table business_events (
  id int generated always as identity primary key,
  type text not null,
  entity_id int not null references entities (id),
  fiscal_year int not null references fiscal_years (year),
  event_date date not null,
  description text not null default '',
  payload jsonb not null,
  status text not null check (status in ('needs_judgement', 'awaiting_approval', 'posted', 'no_entry', 'void')),
  pillar2_open boolean not null default false,
  created_at timestamptz not null default now()
);

create table posting_rules (
  event_type text primary key,
  auto_post boolean not null default true
);

create table journal_entries (
  id int generated always as identity primary key,
  entity_id int not null references entities (id),
  fiscal_year int not null references fiscal_years (year),
  entry_date date not null,
  description text not null,
  status text not null default 'draft' check (status in ('draft', 'posted')),
  source text not null default 'manual' check (source in ('manual', 'event', 'opening', 'pillar2', 'reversal')),
  event_id int references business_events (id),
  reverses_id int unique references journal_entries (id),
  created_at timestamptz not null default now()
);
create index on journal_entries (fiscal_year, entity_id);
create index on journal_entries (event_id);

create table journal_lines (
  entry_id int not null references journal_entries (id) on delete cascade,
  line_no int not null,
  account_code text not null references accounts (code),
  amount numeric(20, 2) not null check (amount <> 0), -- debit positive
  partner_id int references entities (id),
  p2_tag text,
  p2_amount numeric(20, 2),
  primary key (entry_id, line_no)
);
create index on journal_lines (account_code);

create table inventory_profits (
  fiscal_year int not null references fiscal_years (year),
  seller_id int not null references entities (id),
  buyer_id int not null references entities (id),
  opening numeric(20, 2) not null default 0,
  closing numeric(20, 2) not null default 0,
  tax_rate numeric(6, 5) not null default 0 check (tax_rate between 0 and 1),
  primary key (fiscal_year, seller_id, buyer_id),
  check (seller_id <> buyer_id)
);

-- A posted entry balances, is never changed, and never falls in a closed year. It is corrected by a reversal.
create function check_entry() returns trigger language plpgsql as $$
declare
  total numeric;
  n int;
begin
  if tg_op <> 'INSERT' and old.status = 'posted' then
    raise exception '확정된 전표는 바꾸거나 지울 수 없습니다. 역분개로 고쳐 주세요.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if exists (select 1 from fiscal_years where year = new.fiscal_year and closed) then
    raise exception '%년은 마감되어 전표를 입력할 수 없습니다.', new.fiscal_year;
  end if;
  if extract(year from new.entry_date) <> new.fiscal_year then
    raise exception '전표일이 회계연도 %년에 속하지 않습니다.', new.fiscal_year;
  end if;
  if new.status = 'posted' then
    select coalesce(sum(amount), 0), count(*) into total, n from journal_lines where entry_id = new.id;
    if n < 2 then
      raise exception '전표에는 두 줄 이상이 필요합니다.';
    end if;
    if total <> 0 then
      raise exception '차변과 대변이 % 만큼 맞지 않습니다.', total;
    end if;
  end if;
  return new;
end $$;
create trigger check_entry before insert or update or delete on journal_entries for each row execute function check_entry();

create function check_line() returns trigger language plpgsql as $$
begin
  -- The Pillar Two treatment may be decided after posting; the accounting content may not change.
  if tg_op = 'UPDATE' and (new.entry_id, new.line_no, new.account_code, new.amount) = (old.entry_id, old.line_no, old.account_code, old.amount)
     and new.partner_id is not distinct from old.partner_id then
    return new;
  end if;
  if exists (select 1 from journal_entries
             where status = 'posted' and id in (case when tg_op = 'INSERT' then new.entry_id else old.entry_id end,
                                                case when tg_op = 'DELETE' then old.entry_id else new.entry_id end)) then
    raise exception '확정된 전표의 내용은 바꿀 수 없습니다. 역분개로 고쳐 주세요.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger check_line before insert or update or delete on journal_lines for each row execute function check_line();

-- The app connects as the owner of the tables. With row level security on and no policy, the public
-- API that Supabase puts in front of the database can read and write nothing.
do $$
declare t text;
begin
  foreach t in array array['settings', 'fiscal_years', 'accounts', 'entities', 'holdings', 'fx_rates', 'historical_equity',
    'jurisdiction_rules', 'business_events', 'posting_rules', 'journal_entries', 'journal_lines', 'inventory_profits'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
