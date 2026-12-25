-- Medicaralia Plantões: esquema. Requer PostgreSQL 15 ou mais novo.
create extension if not exists btree_gist;
do $$ begin
  if not exists (select from pg_roles where rolname = 'plantoes_app') then create role plantoes_app nologin nosuperuser nobypassrls; end if;
end $$;

create table organizacoes (id uuid primary key default gen_random_uuid(), nome text not null, criado_em timestamptz not null default now());
create table instituicoes (
  id uuid primary key default gen_random_uuid(), organizacao_id uuid references organizacoes,
  nome text not null, cnes text unique check (cnes ~ '^\d{7}$'), uf char(2) not null, cidade text not null,
  tipo text not null, natureza text not null check (natureza in ('publica','privada','filantropica','militar')),
  participante boolean not null default false, verificada_em timestamptz, regras jsonb not null default '{}',
  check (not participante or verificada_em is not null)
);
create table medicos (
  id uuid primary key, nome text not null, crm text not null, uf_crm char(2) not null,
  crm_situacao text not null default 'nao_conferido', especialidades text[] not null default '{}', ufs char(2)[] not null default '{}',
  verificacoes jsonb not null default '{}', suspenso boolean not null default false, criado_em timestamptz not null default now(),
  unique (uf_crm, crm)
);
-- Papel de coordenação nasce só da conferência feita pela equipe; ninguém se declara coordenador.
create table coordenadores (
  usuario_id uuid not null, instituicao_id uuid not null references instituicoes, nome text not null, cargo text not null,
  verificado_em timestamptz not null, verificado_por uuid not null, ate timestamptz, primary key (usuario_id, instituicao_id)
);
create table administradores (usuario_id uuid primary key, criado_em timestamptz not null default now());
create table vinculos (
  medico_id uuid not null references medicos, instituicao_id uuid not null references instituicoes,
  regime text not null, habilitado boolean not null default false, habilitado_ate timestamptz, habilitado_por uuid,
  primary key (medico_id, instituicao_id)
);
create table escala (
  id uuid primary key default gen_random_uuid(), medico_id uuid not null references medicos, instituicao_id uuid not null references instituicoes,
  inicio timestamptz not null, fim timestamptz not null, setor text not null default '', especialidade text not null, tipo text not null default 'presencial',
  origem uuid, veio_de uuid, parte_de uuid, base_inicio timestamptz, base_fim timestamptz,
  check (fim > inicio),
  -- O banco recusa dois plantões do mesmo médico no mesmo horário, em qualquer instituição.
  constraint sem_plantao_simultaneo exclude using gist (medico_id with =, tstzrange(inicio, fim) with &&) deferrable initially deferred
);
create index on escala (instituicao_id, inicio);

create table operacoes (
  id uuid primary key, protocolo text not null unique, codigo text not null unique check (codigo ~ '^[2-9A-HJ-NP-Z]{16}$'),
  estado text not null, modalidade text not null, instituicao_id uuid not null references instituicoes,
  titular_id uuid references medicos, substituto_id uuid references medicos, interessados uuid[] not null default '{}',
  escala_id uuid, contrapartida_id uuid, rev int not null, corpo jsonb not null, fim_previsto timestamptz, criado_em timestamptz not null default now()
);
create index on operacoes (estado, instituicao_id);
-- Um plantão só pode estar em uma negociação viva por vez.
create unique index um_plantao_uma_negociacao on operacoes (escala_id)
  where escala_id is not null and estado not in ('arquivado','rejeitado','cancelado','expirado','revogado','concluido');

create table eventos (
  seq bigint generated always as identity primary key, operacao_id uuid not null references operacoes,
  ordem int not null, corpo jsonb not null, anterior char(64) not null, hash char(64) not null, unique (operacao_id, ordem)
);
create table mensagens (
  id uuid primary key default gen_random_uuid(), operacao_id uuid not null references operacoes, medico_id uuid not null references medicos,
  autor_id uuid not null, texto text not null check (length(texto) between 1 and 1000), em timestamptz not null default now(), editada_em timestamptz, denunciada boolean not null default false
);
create table mensagens_historico (id bigint generated always as identity primary key, mensagem_id uuid not null references mensagens, texto_anterior text not null, em timestamptz not null default now());
create table arquivos (sha256 char(64) not null, operacao_id uuid not null references operacoes, papel text not null, bytes bytea not null, em timestamptz not null default now(), primary key (operacao_id, sha256));
create table avisos (id bigint generated always as identity primary key, para text not null, operacao_id uuid, texto text not null, em timestamptz not null default now(), lido_em timestamptz);
create index on avisos (para, em desc);
create table disponibilidades (id uuid primary key default gen_random_uuid(), medico_id uuid not null references medicos, inicio timestamptz not null, fim timestamptz not null, check (fim > inicio and fim - inicio <= interval '24 hours'));
create table pedidos (usuario_id uuid not null, chave text not null, resposta jsonb not null, em timestamptz not null default now(), primary key (usuario_id, chave));

-- Auditoria só aceita inclusão.
create function so_inclui() returns trigger language plpgsql as $$ begin raise exception 'registro de auditoria não pode ser alterado'; end $$;
create trigger eventos_imutaveis before update or delete or truncate on eventos for each statement execute function so_inclui();
create trigger historico_imutavel before update or delete or truncate on mensagens_historico for each statement execute function so_inclui();
create function guarda_edicao() returns trigger language plpgsql security definer set search_path = public as $$ begin
  if new.texto is distinct from old.texto then
    insert into mensagens_historico (mensagem_id, texto_anterior) values (old.id, old.texto); new.editada_em := now();
  end if;
  if (new.operacao_id, new.medico_id, new.autor_id, new.em) is distinct from (old.operacao_id, old.medico_id, old.autor_id, old.em) then raise exception 'mensagem não muda de dono'; end if;
  return new; end $$;
create trigger mensagem_editada before update on mensagens for each row execute function guarda_edicao();
