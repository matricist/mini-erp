-- The interface names its columns and tags by what they mean. Each company connects its own names and values to them.
alter table settings add column erp_preset text;
-- What was read so far had the names of SAP.
update settings set erp_preset = 'sap' where exists (select 1 from erp_imports);

create table erp_columns (
  sheet text not null check (sheet in ('companies', 'rates', 'accounts', 'balances', 'journals')),
  key text not null,
  -- The heading in the files of the company.
  name text not null check (name <> ''),
  primary key (sheet, key)
);
create table erp_tags (
  -- The value in the files of the company, in capitals.
  value text primary key check (value <> ''),
  code text not null
);
alter table erp_columns enable row level security;
alter table erp_tags enable row level security;

-- The tag as the ERP sent it. p2_code is what it was read as, or what accounting has chosen since.
alter table journal_lines add column erp_tag text;
update journal_lines set erp_tag = p2_code where erp_account is not null and p2_issue like '규격에 없는 필라2 코드%';
