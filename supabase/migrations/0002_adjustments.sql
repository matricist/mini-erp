-- Pillar Two adjustments that are not simply the amount of a journal line, by GIR item code. They belong to the
-- event that produced them and count while that event stands. The Pillar Two return is prepared after the books
-- are closed, so a closed year does not lock them.
create table p2_adjustments (
  id int generated always as identity primary key,
  event_id int not null references business_events (id) on delete cascade,
  entity_id int not null references entities (id),
  item text not null check (item ~ '^GIR2[045][0-9]{2}$'),
  -- Positive raises GloBE Income or Covered Taxes; in the currency of the company that recorded the event.
  amount numeric(20, 2) not null,
  election text,
  assumed text
);
create index on p2_adjustments (event_id);

-- Elections in force for the companies of a jurisdiction.
create table p2_elections (
  fiscal_year int not null references fiscal_years (year),
  jurisdiction text not null,
  article text not null check (article in ('3.2.2', '3.2.5', '3.2.8')),
  primary key (fiscal_year, jurisdiction, article)
);
alter table p2_adjustments enable row level security;
alter table p2_elections enable row level security;

-- Accounts the new transaction types post to, for a database that already has its chart of accounts.
update accounts set role = 'borrowings' where code = '2100' and role is null;
update accounts set role = 'other_income' where code = '4040' and role is null;
update accounts set role = 'interest' where code = '5210' and role is null;
insert into accounts (code, name, category, translation, role)
select * from (values
  ('3050', '기타포괄손익누계액', 'equity', 'average', 'oci'),
  ('3060', '주식기준보상 자본', 'equity', 'average', 'other_equity'),
  ('4050', '금융자산손익', 'revenue', 'average', 'investment_gain'),
  ('4060', '자산평가·처분손익', 'revenue', 'average', 'asset_gain'),
  ('4070', '외환손익', 'revenue', 'average', 'fx_gain')) as new
where exists (select 1 from accounts)
on conflict do nothing;
