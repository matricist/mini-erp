-- What a person decides about dividends of shares and gains on them. The system works out a suggestion from the
-- holding and shows it; it no longer decides.

-- Events judged by the system so far wait for a person now. A closed year keeps what it was closed with.
create temporary table reopened on commit drop as
  select distinct b.id, b.entity_id, a.role = 'investment_gain' as gain
  from business_events b join journal_entries e on e.event_id = b.id and e.source = 'event' join journal_lines l on l.entry_id = e.id
    join accounts a on a.code = l.account_code join fiscal_years y on y.year = b.fiscal_year
  where l.p2_tag = 'by_holding' and b.status in ('posted', 'awaiting_approval') and not y.closed;
update journal_lines set p2_tag = null where p2_tag = 'by_holding' and entry_id in (select e.id from journal_entries e join reopened r on r.id = e.event_id);
update business_events set pillar2_open = true where id in (select id from reopened);
insert into p2_adjustments (event_id, entity_id, item, amount, assumed) select id, entity_id, 'GIR2003', 0, '제외지분손익인지 정하지 않아 소득에 포함' from reopened where gain;
drop table reopened;
