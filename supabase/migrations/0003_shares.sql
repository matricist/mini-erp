-- Shares outside the group. The module records facts; the carrying amount sold and the Pillar Two holding period
-- are worked out from them in src/lib/shares.ts.
alter table settings add column share_cost_method text not null default 'average' check (share_cost_method in ('average', 'fifo'));

-- One row per class: shares are interchangeable only with others of the same rights.
create table securities (
  id int generated always as identity primary key,
  name text not null unique,
  issued_shares numeric(20, 4) not null check (issued_shares > 0)
);

create table share_movements (
  id int generated always as identity primary key,
  entity_id int not null references entities (id),
  security_id int not null references securities (id),
  -- Null: held before the first year in this ledger, with its cost inside the opening balance.
  event_id int unique references business_events (id) on delete cascade,
  kind text not null check (kind in ('acquire', 'dispose', 'value', 'return')),
  moved_on date not null,
  shares numeric(20, 4) not null default 0 check (shares >= 0),
  amount numeric(20, 2) not null default 0 check (amount >= 0),
  check (event_id is not null or kind = 'acquire'),
  check ((kind in ('acquire', 'dispose')) = (shares > 0))
);
create index on share_movements (entity_id, security_id);

-- How the company measures a holding: fair value through profit or loss, or through other comprehensive income.
create table share_measures (
  entity_id int not null references entities (id),
  security_id int not null references securities (id),
  measure text not null check (measure in ('pl', 'oci')),
  primary key (entity_id, security_id)
);

-- Five-year election of a company to keep all dividends of Portfolio Shareholdings in GloBE Income.
create table p2_portfolio_elections (
  fiscal_year int not null references fiscal_years (year),
  entity_id int not null references entities (id),
  primary key (fiscal_year, entity_id)
);
alter table securities enable row level security;
alter table share_movements enable row level security;
alter table share_measures enable row level security;
alter table p2_portfolio_elections enable row level security;
