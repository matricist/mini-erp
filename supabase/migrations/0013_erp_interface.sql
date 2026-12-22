-- The books come from another ERP: what was read, what accounting must look at, and what goes back.

-- The taxes of a sole proprietor are gone (they were in 0005). Books that use them are left alone.
do $$
begin
  if exists (select 1 from entities where legal_form = 'individual')
     or exists (select 1 from business_events where type in ('vat_sale', 'vat_purchase', 'vat_payment', 'salary_payment', 'daily_wage', 'fee_payment', 'withholding_payment', 'owner_transfer', 'inventory_count')) or exists (select 1 from vat_returns) then
    raise exception '개인사업자 세무 자료가 있는 데이터베이스는 이 버전에서 열 수 없습니다. 자료는 그대로 있습니다. 이전 버전(커밋 8c65b61)으로 열거나 PGLITE_DIR에 새 폴더를 지정해 주세요.';
  end if;
end $$;
drop table income_tax_adjustments, income_tax_inputs, vat_returns, payees, counterparties, tax_profiles;
alter table entities drop column legal_form;
delete from posting_rules where event_type in ('vat_sale', 'vat_purchase', 'vat_payment', 'salary_payment', 'daily_wage', 'fee_payment', 'withholding_payment', 'owner_transfer', 'inventory_count');
delete from entity_modules where module in ('vat', 'withholding', 'income');
-- An account somebody has posted to stays, as an ordinary account.
delete from accounts a where a.code in ('1150', '1160', '2310', '2320', '2330', '2340', '3070', '5131', '5132', '5133', '5134', '5135', '5136', '5137', '5138', '5139', '5140', '5141')
  and not exists (select 1 from journal_lines l where l.account_code = a.code) and not exists (select 1 from historical_equity h where h.account_code = a.code);
update accounts set role = null where code in ('1150', '1160', '2310', '2320', '2330', '2340', '3070', '5131', '5132', '5133', '5134', '5135', '5136', '5137', '5138', '5139', '5140', '5141');

-- How the ERP names a company: company code, company ID as a trading partner, chart of accounts.
alter table entities add column erp_code text unique, add column erp_partner text unique, add column erp_chart text not null default '';

create table erp_accounts (
  chart text not null default '',
  account text not null,
  name text not null default '',
  -- Null: seen in a file and not mapped yet.
  account_code text references accounts (code),
  -- The Pillar Two code of a line that carries none.
  p2_code text,
  primary key (chart, account)
);

create table erp_imports (
  id int generated always as identity primary key,
  file_name text not null,
  created_at timestamptz not null default now(),
  -- Counts of what was done, for the list.
  summary jsonb not null default '{}'
);

-- Documents that do not fit the interface. They wait here, outside the books, until accounting settles them.
create table erp_reviews (
  id int generated always as identity primary key,
  import_id int not null references erp_imports (id) on delete cascade,
  company text not null,
  entity_id int references entities (id),
  fiscal_year int not null,
  doc text not null,
  document jsonb not null,
  hash text not null,
  reasons jsonb not null,
  status text not null default 'open' check (status in ('open', 'excluded')),
  note text not null default '',
  unique (company, fiscal_year, doc)
);

-- The trial balance of the ERP, to check the books against.
create table erp_balances (
  import_id int not null references erp_imports (id) on delete cascade,
  entity_id int not null references entities (id),
  fiscal_year int not null references fiscal_years (year),
  account text not null,
  partner text not null default '',
  opening numeric(20, 2) not null,
  closing numeric(20, 2) not null,
  primary key (entity_id, fiscal_year, account, partner)
);

alter table journal_entries add column import_id int references erp_imports (id);
-- The document number in the ERP. For a Pillar Two entry of this app: the number it was posted under there.
alter table journal_entries add column erp_doc text;
-- Tells a document read again from one that was changed in the ERP.
alter table journal_entries add column erp_hash text;
alter table journal_entries drop constraint journal_entries_source_check;
alter table journal_entries add constraint journal_entries_source_check check (source in ('manual', 'event', 'opening', 'pillar2', 'reversal', 'import'));
create unique index journal_entries_erp_doc on journal_entries (entity_id, fiscal_year, erp_doc) where import_id is not null;
create index on journal_entries (import_id);

alter table journal_lines
  add column erp_account text,
  add column line_text text,
  add column p2_code text,
  -- The amount Pillar Two uses instead, where the code needs one. Signed like the line.
  add column p2_base numeric(20, 2),
  add column p2_rate numeric(7, 4),
  -- Why accounting must look at the Pillar Two treatment. The line is in the books all the same.
  add column p2_issue text;
create index on journal_lines (p2_issue) where p2_issue is not null;

alter table p2_adjustments alter column event_id drop not null;
alter table p2_adjustments add column entry_id int references journal_entries (id) on delete cascade, add column line_no int;
alter table p2_adjustments add constraint p2_adjustments_source check (num_nonnulls(event_id, entry_id) = 1);
create index on p2_adjustments (entry_id);

create or replace function check_entry() returns trigger language plpgsql as $$
declare
  total numeric;
  n int;
begin
  -- The ERP keeps the originals of what was read from it, so a copy may be taken out and read again.
  if tg_op = 'DELETE' and (old.carried or old.import_id is not null) then
    if exists (select 1 from fiscal_years where year = old.fiscal_year and closed) then
      raise exception '%년은 마감되어 이월되거나 가져온 전표를 지울 수 없습니다.', old.fiscal_year;
    end if;
    return old;
  end if;
  -- The document number the ERP gave a Pillar Two entry comes back later.
  if tg_op = 'UPDATE' and old.status = 'posted' and old.source = 'pillar2'
     and to_jsonb(new) - 'erp_doc' = to_jsonb(old) - 'erp_doc' then
    return new;
  end if;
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

create or replace function check_line() returns trigger language plpgsql as $$
begin
  -- The Pillar Two treatment may be decided after posting; the accounting content may not change.
  if tg_op = 'UPDATE' and (new.entry_id, new.line_no, new.account_code, new.amount) = (old.entry_id, old.line_no, old.account_code, old.amount)
     and new.partner_id is not distinct from old.partner_id then
    return new;
  end if;
  -- Which of our accounts an account of the ERP belongs to may be corrected while the year is open.
  if tg_op = 'UPDATE' and new.erp_account is not null and to_jsonb(new) - '{account_code,p2_tag,p2_amount,p2_issue,p2_code}'::text[] = to_jsonb(old) - '{account_code,p2_tag,p2_amount,p2_issue,p2_code}'::text[]
     and exists (select 1 from journal_entries e join fiscal_years y on y.year = e.fiscal_year where e.id = new.entry_id and e.import_id is not null and not y.closed) then
    return new;
  end if;
  if exists (select 1 from journal_entries
             where status = 'posted' and id in (case when tg_op = 'INSERT' then new.entry_id else old.entry_id end,
                                                case when tg_op = 'DELETE' then old.entry_id else new.entry_id end)) then
    raise exception '확정된 전표의 내용은 바꿀 수 없습니다. 역분개로 고쳐 주세요.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

do $$
declare t text;
begin
  foreach t in array array['erp_accounts', 'erp_imports', 'erp_reviews', 'erp_balances'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
