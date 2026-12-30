create extension if not exists pgcrypto;
create table if not exists paper_trades(
 id uuid primary key default gen_random_uuid(),
 user_id uuid references auth.users(id) on delete cascade,
 symbol text not null,
 side text not null check(side in ('BUY','SELL')),
 entry numeric not null check(entry>0),
 stop_loss numeric not null check(stop_loss>0),
 take_profits numeric[] not null check(array_length(take_profits,1)=5),
 status text not null default 'OPEN' check(status in ('OPEN','CLOSED')),
 exit_price numeric,
 pnl_pct numeric,
 created_at timestamptz not null default now(),
 closed_at timestamptz
);
alter table paper_trades enable row level security;
create policy "users manage own paper trades" on paper_trades for all using(auth.uid()=user_id) with check(auth.uid()=user_id);
