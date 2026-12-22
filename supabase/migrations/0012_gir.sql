-- What the GloBE Information Return asks for beyond the books and the decisions.

-- The number a company is identified by in the return, and the kind of Excluded Entity it is.
alter table entities add column tin text check (tin is null or length(trim(tin)) between 1 and 200);
-- GIR3001: tax identification number, GIR3002: functional equivalent, GIR3003: agreed GIR number.
alter table entities add column tin_type text not null default 'GIR3001' check (tin_type in ('GIR3001', 'GIR3002', 'GIR3003'));
alter table entities add column excluded_type text check (excluded_type ~ '^GIR100[1-8]$');

create table p2_filings (
  fiscal_year int primary key references fiscal_years (year),
  -- Null: the UPE files.
  filer_id int references entities (id),
  role text not null default 'GIR401' check (role ~ '^GIR40[1-5]$'),
  accounting_standard text not null default '',
  -- Paragraph (a) to (d) of the definition of Consolidated Financial Statements.
  statements text not null default 'GIR501' check (statements ~ '^GIR50[1-4]$'),
  contact text not null default '',
  note text not null default '',
  test_data boolean not null default false,
  -- Start of the initial phase of international activity (Article 9.3).
  phase_start date
);
alter table p2_filings enable row level security;

-- The de minimis exclusion is reported with the accounting profit of the earlier years as well.
alter table p2_jurisdiction_inputs add column fanil_1 numeric(20, 2);
alter table p2_jurisdiction_inputs add column fanil_2 numeric(20, 2);
