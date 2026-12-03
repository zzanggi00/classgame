begin;

create table if not exists public.arcade_accounts (
    id uuid primary key default gen_random_uuid(),
    name text not null check (char_length(name) between 1 and 20),
    name_key text not null unique,
    salt text not null,
    hash text not null
);

create table if not exists public.arcade_sessions (
    token_hash text primary key,
    user_id uuid not null references public.arcade_accounts(id) on delete cascade,
    expires_at timestamptz not null
);

create table if not exists public.arcade_attempts (
    ticket uuid primary key,
    user_id uuid not null references public.arcade_accounts(id) on delete cascade,
    game text not null check (game in ('slide', 'blocks', 'sudoku', 'color', 'nono', 'sky', 'memory')),
    started_at timestamptz not null default clock_timestamp(),
    finished_at timestamptz,
    outcome text not null default 'started' check (outcome in ('started', 'finished', 'timeout', 'abandoned')),
    value integer check (value >= 0),
    deck integer[],
    check ((outcome = 'finished') = (value is not null))
);

create table if not exists public.arcade_auth_buckets (
    bucket_key text primary key,
    window_start timestamptz not null,
    attempts integer not null check (attempts > 0)
);

create index if not exists arcade_sessions_user_id on public.arcade_sessions(user_id);
create index if not exists arcade_sessions_expires_at on public.arcade_sessions(expires_at);
create index if not exists arcade_attempts_user_start
    on public.arcade_attempts(user_id, started_at desc);
create index if not exists arcade_attempts_records
    on public.arcade_attempts(game, user_id, value, finished_at)
    where value is not null;
create index if not exists arcade_auth_buckets_window on public.arcade_auth_buckets(window_start);

alter table public.arcade_accounts enable row level security;
alter table public.arcade_sessions enable row level security;
alter table public.arcade_attempts enable row level security;
alter table public.arcade_auth_buckets enable row level security;

revoke all on table public.arcade_accounts, public.arcade_sessions, public.arcade_attempts, public.arcade_auth_buckets
    from public, anon, authenticated, service_role;
grant select, insert, update on table public.arcade_accounts to service_role;
grant select, insert, delete on table public.arcade_sessions to service_role;
grant select, insert, update on table public.arcade_attempts to service_role;
grant select, insert, update, delete on table public.arcade_auth_buckets to service_role;

create or replace function public.arcade_auth_allowed(p_client text, p_name_key text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
    v_window timestamptz := date_trunc('minute', clock_timestamp());
begin
    if not coalesce(char_length(p_client) between 32 and 128, false) or
       not coalesce(char_length(p_name_key) between 32 and 128, false) then
        return false;
    end if;

    -- Run indexed cleanup once per minute without making other auth calls wait.
    if pg_try_advisory_xact_lock(584207, 1) then
        insert into public.arcade_auth_buckets as b(bucket_key, window_start, attempts)
        values ('cleanup', v_window, 1)
        on conflict (bucket_key) do update set window_start = excluded.window_start
        where b.window_start < excluded.window_start;
        if found then
            delete from public.arcade_auth_buckets
            where window_start < v_window - interval '10 minutes';
            delete from public.arcade_sessions
            where expires_at < v_window;
        end if;
    end if;

    insert into public.arcade_auth_buckets as b(bucket_key, window_start, attempts)
    values ('client:' || p_client, v_window, 1)
    on conflict (bucket_key) do update
    set window_start = greatest(b.window_start, excluded.window_start),
        attempts = case when b.window_start < excluded.window_start then 1 else b.attempts + 1 end
    where b.window_start < excluded.window_start or b.attempts < 60;
    if not found then
        return false;
    end if;

    insert into public.arcade_auth_buckets as b(bucket_key, window_start, attempts)
    values ('name:' || p_name_key, v_window, 1)
    on conflict (bucket_key) do update
    set window_start = greatest(b.window_start, excluded.window_start),
        attempts = case when b.window_start < excluded.window_start then 1 else b.attempts + 1 end
    where b.window_start < excluded.window_start or b.attempts < 8;
    return found;
end;
$$;

create or replace function public.arcade_start(
    p_user uuid,
    p_game text,
    p_ticket uuid,
    p_deck integer[]
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
    v_latest public.arcade_attempts%rowtype;
    v_now timestamptz;
    v_previous_game_at timestamptz;
    v_streak integer;
    v_pair_start timestamptz;
    v_wait_seconds integer;
    v_ticket uuid;
begin
    if p_game is null or p_game not in ('slide', 'blocks', 'sudoku', 'color', 'nono', 'sky', 'memory') then
        return jsonb_build_object('status', 400, 'error', '게임을 다시 골라 줘.');
    end if;

    -- Serialize starts from different tabs for this account.
    perform id from public.arcade_accounts where id = p_user for update;
    if not found then
        return jsonb_build_object('status', 401, 'error', '먼저 로그인해 줘.');
    end if;

    select * into v_latest
    from public.arcade_attempts
    where user_id = p_user
    order by started_at desc
    limit 1;

    v_now := clock_timestamp();
    if v_latest.outcome = 'started' then
        if v_now < v_latest.started_at +
            (case when v_latest.game = 'blocks' then interval '98 seconds' else interval '308 seconds' end) then
            return jsonb_build_object('status', 409, 'error',
                '이미 진행 중인 도전이 있어. 기존 판을 닫거나 제한 시간이 끝날 때까지 기다려 줘.');
        end if;
    end if;

    if v_latest.game = p_game then
        select started_at into v_previous_game_at
        from public.arcade_attempts
        where user_id = p_user and game <> p_game
        order by started_at desc
        limit 1;

        select count(*) into v_streak
        from public.arcade_attempts
        where user_id = p_user and started_at > coalesce(v_previous_game_at, '-infinity'::timestamptz);

        if v_streak >= 2 and v_streak % 2 = 0 then
            select started_at into v_pair_start
            from public.arcade_attempts
            where user_id = p_user
            order by started_at desc
            limit 1 offset 1;

            v_wait_seconds := ceil(extract(epoch from (v_pair_start + interval '10 minutes' - v_now)));
            if v_wait_seconds > 0 then
                return jsonb_build_object('status', 429, 'error', format(
                    '같은 게임은 %s분 %s초 뒤에 다시 도전할 수 있어. 다른 게임도 골라 봐!',
                    v_wait_seconds / 60, v_wait_seconds % 60));
            end if;
        end if;
    end if;

    update public.arcade_attempts
    set outcome = 'timeout', finished_at = v_now
    where ticket = v_latest.ticket and outcome = 'started';

    insert into public.arcade_attempts(ticket, user_id, game, started_at, deck)
    values (p_ticket, p_user, p_game, greatest(v_now, v_latest.started_at + interval '1 microsecond'), p_deck)
    returning ticket into v_ticket;

    return jsonb_build_object('ticket', v_ticket, 'deck', p_deck);
end;
$$;

create or replace function public.arcade_ranks(p_user uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
    with games(game) as (
        values ('slide'), ('blocks'), ('sudoku'), ('color'), ('nono'), ('sky'), ('memory')
    ),
    records as (
        select user_id, game, value, started_at, ticket,
               case when game = 'blocks' then -value else value end as sort_value,
               coalesce(finished_at, started_at) as achieved_at
        from public.arcade_attempts
        where value is not null
    ),
    best_records as (
        select distinct on (game, user_id) *
        from records
        order by game, user_id, sort_value, achieved_at, started_at, ticket
    ),
    ranked as (
        select user_id, game, value,
               row_number() over (
                   partition by game order by sort_value, achieved_at, started_at, ticket
               ) as place
        from best_records
    ),
    totals as (
        select a.name, 77 - coalesce(sum(11 - r.place) filter (where r.place <= 10), 0) as value
        from public.arcade_accounts a
        left join ranked r on r.user_id = a.id
        group by a.id, a.name
    ),
    ranked_totals as (
        select name, value, rank() over (order by value) as place from totals
    ),
    table_rows as (
        select g.game, coalesce(
            jsonb_agg(jsonb_build_object('name', a.name, 'rank', r.place, 'value', r.value) order by r.place)
                filter (where a.id is not null),
            '[]'::jsonb
        ) as players
        from games g
        left join ranked r on r.game = g.game and (r.place <= 10 or r.user_id = p_user)
        left join public.arcade_accounts a on a.id = r.user_id
        group by g.game
        union all
        select 'total', coalesce(
            jsonb_agg(jsonb_build_object('name', name, 'rank', place, 'value', value) order by place, name collate "C"),
            '[]'::jsonb
        ) from ranked_totals
    )
    select jsonb_object_agg(game, players) from table_rows;
$$;

revoke all on function public.arcade_start(uuid, text, uuid, integer[]),
    public.arcade_ranks(uuid), public.arcade_auth_allowed(text, text)
    from public, anon, authenticated, service_role;
grant execute on function public.arcade_start(uuid, text, uuid, integer[]),
    public.arcade_ranks(uuid), public.arcade_auth_allowed(text, text) to service_role;

notify pgrst, 'reload schema';
commit;
