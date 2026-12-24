-- Optional, borst, in Supabase → SQL Editor. The agent saves every close whether or not you run this (tradeLog.mjs): a close
-- reason the table refuses is saved as SL with the real one in `strategy`, and the app shows the real one (app/lib/tradeReason.mjs).
-- Running step 2 lets the real word go in `reason` itself, which the public /agents/ledger file also prints.

-- 1. LOOK (changes nothing). `text` and no rows in the second result = nothing to do, stop here.
select data_type, character_maximum_length from information_schema.columns
 where table_schema = 'public' and table_name = 'agent_trades' and column_name = 'reason';
select conname, pg_get_constraintdef(oid) from pg_constraint
 where conrelid = 'public.agent_trades'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%reason%';

-- 2. FIX (only if step 1 showed a list, an enum or a short column). All or nothing; safe to run twice. Touches no row.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.agent_trades'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%reason%'
  loop execute format('alter table public.agent_trades drop constraint %I', c.conname); end loop;
  alter table public.agent_trades alter column reason drop default;
  alter table public.agent_trades alter column reason type text using reason::text;
end $$;
