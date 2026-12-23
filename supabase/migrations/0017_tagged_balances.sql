-- An amount may carry several tags. Whether payroll counts for the substance-based exclusion is one of them now, so I10,
-- I12 and P01 no longer say it. The result of a line stays: W01 is put beside them where they have said it so far.
update journal_lines l set p2_code = l.p2_code || ' W01', p2_tag = case when l.p2_code = 'P01' and l.p2_tag = 'pe_income' then 'pe_payroll' else l.p2_tag end
  from accounts a where a.code = l.account_code and a.role = 'payroll' and l.p2_code in ('I10', 'I12', 'P01');
update erp_accounts m set p2_code = m.p2_code || ' W01' from accounts a where a.code = m.account_code and a.role = 'payroll' and m.p2_code in ('I10', 'I12', 'P01');

-- The engine takes a trial balance split by tag instead of vouchers. Those in the books stay there; those that waited
-- cannot be checked any more, and stay on the list as left out.
update erp_reviews set status = 'excluded', note = '전표 단위 가져오기가 없어져 제외했습니다. 태그별 시산표로 다시 올려 주세요.' where status = 'open' and doc not in ('기초잔액', '시산표 변동액');
delete from erp_columns where sheet = 'journals';
alter table erp_columns drop constraint erp_columns_sheet_check, add constraint erp_columns_sheet_check check (sheet in ('companies', 'rates', 'accounts', 'balances', 'check'));
