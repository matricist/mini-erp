-- Which modules a company uses. Without a row the module is on: see MODULES in src/lib/events/types.ts.
-- Turning one off hides its input screens only; what was recorded stays in the journal.
create table entity_modules (
  entity_id int not null references entities (id),
  module text not null,
  enabled boolean not null,
  primary key (entity_id, module)
);
alter table entity_modules enable row level security;
