-- supabase/migrations/0028_calendario_owner_range.sql
alter table calendar_plans
  add column owner text not null default 'comun'
    check (owner in ('olaia', 'alberto', 'comun')),
  add column end_date date;

update calendar_plans set end_date = date where end_date is null;

alter table calendar_plans
  alter column end_date set not null,
  add constraint calendar_plans_end_date_check check (end_date >= date);
