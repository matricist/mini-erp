-- More than one year: what a year hands to the next, and structures that change with the year.

-- Balances carried over by closing a year. They stand or fall with the closing, so reopening the year removes them.
alter table journal_entries add column carried boolean not null default false;
alter table journal_entries add constraint carried_is_opening check (not carried or source = 'opening');

-- Interests belong to a year: a later purchase must not change the calculation of an earlier one.
alter table holdings add column fiscal_year int references fiscal_years (year);
update holdings set fiscal_year = (select min(year) from fiscal_years);
alter table holdings drop constraint holdings_holder_id_investee_id_key;
insert into holdings (fiscal_year, holder_id, investee_id, ratio, net_assets_acquired, investee_rate, holder_rate)
select y.year, h.holder_id, h.investee_id, h.ratio, h.net_assets_acquired, h.investee_rate, h.holder_rate
from holdings h join fiscal_years y on y.year > h.fiscal_year;
alter table holdings alter column fiscal_year set not null;
alter table holdings add unique (fiscal_year, holder_id, investee_id);

-- The first year a company is in the group. Null: since before this ledger.
alter table entities add column first_year int;

create or replace function check_entry() returns trigger language plpgsql as $$
declare
  total numeric;
  n int;
begin
  if tg_op = 'DELETE' and old.carried then
    if exists (select 1 from fiscal_years where year = old.fiscal_year and closed) then
      raise exception '%년은 마감되어 이월된 잔액을 지울 수 없습니다.', old.fiscal_year;
    end if;
    return old;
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

-- Article 1.1: the rules reach a group with revenue of EUR 750 million in two of the four years before.
alter table p2_year_inputs add column in_scope boolean not null default true;
