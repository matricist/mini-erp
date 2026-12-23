-- I01, T01 and W02 changed nothing that N00 does not say as well, so N00 took their place. The result of a line stays.
-- Files of the company that still carry one of them go on being read.
insert into erp_tags (value, code) select distinct coalesce(erp_tag, p2_code), 'N00' from journal_lines
  where erp_account is not null and p2_code in ('I01', 'T01', 'W02') and coalesce(erp_tag, p2_code) in ('I01', 'T01', 'W02') on conflict do nothing;
update erp_tags set code = 'N00' where code in ('I01', 'T01', 'W02');
update erp_accounts set p2_code = 'N00' where p2_code in ('I01', 'T01', 'W02');
update journal_lines set p2_code = 'N00' where p2_code in ('I01', 'T01', 'W02');
