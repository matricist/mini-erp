-- Korean taxes of a sole proprietor: value added tax, withholding, and individual income tax.
-- The transactions stay business events. These tables hold what the rules need to know beside them.
alter table entities add column legal_form text not null default 'corporation' check (legal_form in ('corporation', 'individual'));

create table tax_profiles (
  entity_id int not null references entities (id),
  fiscal_year int not null references fiscal_years (year),
  regime text not null check (regime in ('general', 'simplified', 'exempt')),
  industry text not null,
  -- Sells mainly to consumers, so that card sales earn a credit against value added tax.
  consumer boolean not null default false,
  prior_sales numeric(20, 2) not null default 0 check (prior_sales >= 0),
  efile boolean not null default true,
  -- A licensed profession keeps double-entry books whatever its size.
  licensed boolean not null default false,
  half_yearly_withholding boolean not null default false,
  primary key (entity_id, fiscal_year)
);

create table counterparties (
  id int generated always as identity primary key,
  entity_id int not null references entities (id),
  name text not null,
  business_no text check (business_no ~ '^[0-9]{10}$'),
  unique (entity_id, name)
);

-- People paid with tax withheld. Resident registration numbers are deliberately not kept here.
create table payees (
  id int generated always as identity primary key,
  entity_id int not null references entities (id),
  name text not null,
  kind text not null check (kind in ('employee', 'daily', 'service')),
  family int not null default 1 check (family between 1 and 50),
  children int not null default 0 check (children >= 0),
  withholding_ratio int not null default 100 check (withholding_ratio in (80, 100, 120)),
  pension boolean not null default false,
  health boolean not null default false,
  employment boolean not null default false,
  -- Services that keep the 3% rate after 2026: medical care, insurance sales, door-to-door sales, drink delivery.
  keeps_rate boolean not null default false,
  unique (entity_id, name),
  check (children < family)
);

-- A filed return. It stands while its entry is not reversed. Period 0 is the whole year of a simplified taxpayer.
create table vat_returns (
  entity_id int not null references entities (id),
  fiscal_year int not null references fiscal_years (year),
  period int not null check (period in (0, 1, 2)),
  bad_debt numeric(20, 2) not null default 0 check (bad_debt >= 0),
  other_credit numeric(20, 2) not null default 0 check (other_credit >= 0),
  penalty numeric(20, 2) not null default 0 check (penalty >= 0),
  card_credit numeric(20, 2) not null default 0,
  due numeric(20, 2) not null,
  entry_id int references journal_entries (id),
  primary key (entity_id, fiscal_year, period)
);

create table income_tax_inputs (
  entity_id int not null references entities (id),
  fiscal_year int not null references fiscal_years (year),
  answers jsonb not null,
  primary key (entity_id, fiscal_year)
);
create table income_tax_adjustments (
  id int generated always as identity primary key,
  entity_id int not null references entities (id),
  fiscal_year int not null references fiscal_years (year),
  label text not null,
  -- Positive raises business income.
  amount numeric(20, 2) not null check (amount <> 0)
);

do $$
declare t text;
begin
  foreach t in array array['tax_profiles', 'counterparties', 'payees', 'vat_returns', 'income_tax_inputs', 'income_tax_adjustments'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

alter table journal_entries drop constraint journal_entries_source_check;
alter table journal_entries add constraint journal_entries_source_check check (source in ('manual', 'event', 'opening', 'pillar2', 'reversal', 'tax'));

insert into accounts (code, name, category, translation, role)
select * from (values
  ('1150', '부가세대급금', 'asset', 'closing', 'vat_in'),
  ('1160', '선납세금', 'asset', 'closing', 'prepaid_tax'),
  ('2310', '부가세예수금', 'liability', 'closing', 'vat_out'),
  ('2320', '미지급부가세', 'liability', 'closing', 'vat_payable'),
  ('2330', '예수금 (원천세)', 'liability', 'closing', 'withheld_tax'),
  ('2340', '예수금 (4대보험)', 'liability', 'closing', 'insurance_payable'),
  ('3070', '사업주 인출·출자', 'equity', 'average', 'owner'),
  ('5131', '임차료', 'expense', 'average', 'rent'),
  ('5132', '소모품비', 'expense', 'average', 'supplies'),
  ('5133', '수도광열·통신비', 'expense', 'average', 'utilities'),
  ('5134', '차량유지비', 'expense', 'average', 'vehicle'),
  ('5135', '기업업무추진비', 'expense', 'average', 'entertainment'),
  ('5136', '복리후생비', 'expense', 'average', 'welfare'),
  ('5137', '광고선전비', 'expense', 'average', 'advertising'),
  ('5138', '지급수수료', 'expense', 'average', 'fees'),
  ('5139', '보험료', 'expense', 'average', 'premium'),
  ('5140', '세금과공과', 'expense', 'average', 'dues'),
  ('5141', '4대보험 사업주부담금', 'expense', 'average', 'employer_insurance')) as new
where exists (select 1 from accounts)
on conflict do nothing;
