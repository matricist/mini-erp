-- Pillar Two decisions: every election with the year it was made and the year it was revoked, as the GIR reports them,
-- and what the safe harbours need beyond this year's books. The list of elections is in src/lib/pillar2/elections.ts.
create table p2_election_records (
  id int generated always as identity primary key,
  election text not null,
  -- The jurisdiction or the company it is made for; neither for one that covers the whole group.
  jurisdiction text,
  entity_id int references entities (id),
  election_year int not null check (election_year between 2023 and 2100),
  revocation_year int check (revocation_year > election_year),
  check (jurisdiction is null or entity_id is null)
);
create unique index p2_election_once on p2_election_records (election, coalesce(jurisdiction, ''), coalesce(entity_id, 0), election_year);

insert into p2_election_records (election, jurisdiction, election_year)
select article, jurisdiction, min(fiscal_year) from p2_elections group by 1, 2
union all select 'tcsh', jurisdiction, fiscal_year from jurisdiction_rules where cbcr_safe_harbour;
insert into p2_election_records (election, entity_id, election_year)
select '3.2.1b', entity_id, min(fiscal_year) from p2_portfolio_elections group by 2;
insert into p2_election_records (election, election_year) select 'utprsh', year from fiscal_years where upe_safe_harbour;
drop table p2_elections;
drop table p2_portfolio_elections;
alter table jurisdiction_rules drop column cbcr_safe_harbour;
alter table fiscal_years drop column upe_safe_harbour;

create table p2_year_inputs (
  fiscal_year int primary key references fiscal_years (year),
  -- Group currency for one euro, the average of December before the year.
  eur_rate numeric(18, 8) check (eur_rate > 0),
  -- Nominal corporate income tax rate of the UPE jurisdiction.
  upe_tax_rate numeric(6, 4) check (upe_tax_rate between 0 and 1)
);

-- Amounts in the group currency. Null for a prior year: no company was there.
create table p2_jurisdiction_inputs (
  fiscal_year int not null references fiscal_years (year),
  jurisdiction text not null,
  -- An earlier year in scope went by without the Transitional CbCR Safe Harbour.
  once_out boolean not null default false,
  -- Figures of the Country-by-Country Report where they differ from the books.
  cbcr_revenue numeric(20, 2), cbcr_profit numeric(20, 2), cbcr_tax numeric(20, 2),
  revenue_1 numeric(20, 2), income_1 numeric(20, 2), revenue_2 numeric(20, 2), income_2 numeric(20, 2),
  primary key (fiscal_year, jurisdiction),
  check ((revenue_1 is null) = (income_1 is null)), check ((revenue_2 is null) = (income_2 is null))
);
alter table p2_election_records enable row level security;
alter table p2_year_inputs enable row level security;
alter table p2_jurisdiction_inputs enable row level security;
