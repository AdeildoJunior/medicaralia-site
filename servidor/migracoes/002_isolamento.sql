-- Isolamento por pessoa e por instituição. O servidor informa quem é o usuário em cada transação
-- (set local) e usa o papel plantoes_app, que não ignora estas regras.
create function eu() returns uuid language sql stable as $$ select nullif(current_setting('app.usuario', true), '')::uuid $$;
create function papel_atual() returns text language sql stable as $$ select coalesce(current_setting('app.papel', true), '') $$;
-- Lidas direto das tabelas de conferência, nunca do que o cliente envia.
create function sou_admin() returns boolean language sql stable security definer set search_path = public as $$
  select papel_atual() = 'sistema' or (papel_atual() = 'admin' and exists (select from administradores where usuario_id = eu())) $$;
create function coordeno(i uuid) returns boolean language sql stable security definer set search_path = public as $$
  select papel_atual() = 'coordenacao' and exists (select from coordenadores where usuario_id = eu() and instituicao_id = i and (ate is null or ate > now())) $$;
create function meus_vinculos(m uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select from vinculos where medico_id = m and coordeno(instituicao_id)) or exists (select from operacoes where substituto_id = m and coordeno(instituicao_id)) $$;

do $$ declare t text; begin
  foreach t in array array['organizacoes','instituicoes','medicos','coordenadores','administradores','vinculos','escala','operacoes','eventos','mensagens','mensagens_historico','arquivos','avisos','pedidos','disponibilidades'] loop
    execute format('alter table %I enable row level security', t);
  end loop; end $$;

create policy le on instituicoes for select using (true);
create policy adm on instituicoes for all using (sou_admin()) with check (sou_admin());
create policy regras on instituicoes for update using (coordeno(id)) with check (coordeno(id));
create policy adm on organizacoes for all using (sou_admin()) with check (sou_admin());
-- Quem negocia vê a identificação da outra ponta.
create function negocio_com(m uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select from operacoes where (titular_id = eu() and m = any(interessados)) or (titular_id = m and eu() = any(interessados))) $$;
create policy le on medicos for select using (id = eu() or sou_admin() or meus_vinculos(id) or negocio_com(id));
create policy meu on disponibilidades for all using (medico_id = eu()) with check (medico_id = eu());
create policy coord on disponibilidades for select using (meus_vinculos(medico_id));
create policy cria on medicos for insert with check (id = eu() and verificacoes = '{}' and crm_situacao = 'nao_conferido' and not suspenso);
create policy adm on medicos for update using (sou_admin()) with check (sou_admin());
create policy le on coordenadores for select using (usuario_id = eu() or sou_admin());
create policy adm on coordenadores for all using (sou_admin()) with check (sou_admin());
create policy le on administradores for select using (usuario_id = eu());
create policy le on vinculos for select using (medico_id = eu() or coordeno(instituicao_id) or sou_admin());
create policy pede on vinculos for insert with check (medico_id = eu() and not habilitado and habilitado_por is null);
create policy coord on vinculos for update using (coordeno(instituicao_id)) with check (coordeno(instituicao_id));
create policy le on escala for select using (medico_id = eu() or coordeno(instituicao_id) or sou_admin());
create policy coord on escala for all using (coordeno(instituicao_id)) with check (coordeno(instituicao_id));
create policy sis on escala for all using (papel_atual() = 'sistema') with check (papel_atual() = 'sistema');
create policy le on operacoes for select using (titular_id = eu() or substituto_id = eu() or eu() = any(interessados) or coordeno(instituicao_id) or sou_admin());
create policy sis on operacoes for all using (papel_atual() = 'sistema') with check (papel_atual() = 'sistema');
create policy le on eventos for select using (exists (select from operacoes o where o.id = operacao_id));
create policy sis on eventos for insert with check (papel_atual() = 'sistema');
-- Conversa privada: só as duas pontas. Coordenação de repasse entre médicos não lê. Equipe lê apenas mensagem denunciada.
create policy conversa on mensagens for select using (medico_id = eu() or (denunciada and sou_admin())
  or exists (select from operacoes o where o.id = operacao_id and (o.titular_id = eu() or (o.titular_id is null and coordeno(o.instituicao_id)))));
create policy escreve on mensagens for insert with check (autor_id = eu() and exists (select from operacoes o where o.id = operacao_id and mensagens.medico_id = any(o.interessados)
  and (mensagens.medico_id = eu() or o.titular_id = eu() or (o.titular_id is null and coordeno(o.instituicao_id)))));
create policy edita on mensagens for update using (autor_id = eu() or medico_id = eu() or exists (select from operacoes o where o.id = operacao_id and o.titular_id = eu()));
create policy le on mensagens_historico for select using (exists (select from mensagens m where m.id = mensagem_id));
create policy le on arquivos for select using (exists (select from operacoes o where o.id = operacao_id and (o.titular_id = eu() or o.substituto_id = eu() or coordeno(o.instituicao_id) or sou_admin())));
create policy sis on arquivos for insert with check (papel_atual() = 'sistema');
create policy le on avisos for select using (para = eu()::text or (para like 'inst:%' and coordeno(substr(para, 6)::uuid)) or (para = 'admin' and sou_admin()) or papel_atual() = 'sistema');
create policy lido on avisos for update using (para = eu()::text or (para like 'inst:%' and coordeno(substr(para, 6)::uuid)) or (para = 'admin' and sou_admin()));
create policy sis on avisos for insert with check (papel_atual() = 'sistema');
create policy meu on pedidos for all using (usuario_id = eu()) with check (usuario_id = eu());

-- Autor edita só o texto; a outra ponta só denuncia.
create function so_o_autor_edita() returns trigger language plpgsql as $$ begin
  if new.texto is distinct from old.texto and old.autor_id is distinct from eu() then raise exception 'só o autor edita a mensagem'; end if;
  if old.denunciada and not new.denunciada then raise exception 'denúncia não pode ser retirada'; end if; return new; end $$;
create trigger autor before update on mensagens for each row execute function so_o_autor_edita();

grant usage on schema public to plantoes_app;
grant select, insert, update on instituicoes, organizacoes, medicos, coordenadores, vinculos, operacoes to plantoes_app;
grant select, insert, update, delete on escala, disponibilidades to plantoes_app;
grant select on administradores, mensagens_historico to plantoes_app;
grant select, insert on eventos, arquivos, pedidos to plantoes_app;
grant select, insert, update (texto, denunciada) on mensagens to plantoes_app;
grant select, insert, update (lido_em) on avisos to plantoes_app;
revoke update on instituicoes from plantoes_app;
grant update (regras) on instituicoes to plantoes_app;
-- Conferir, suspender e tornar participante passa por função que registra quem fez.
create table decisoes_admin (id bigint generated always as identity primary key, por uuid not null, tipo text not null, alvo uuid not null, dados jsonb not null, em timestamptz not null default now());
create trigger decisoes_imutaveis before update or delete or truncate on decisoes_admin for each statement execute function so_inclui();
create function conferir_instituicao(i uuid, p boolean, evidencia text) returns void language plpgsql security definer set search_path = public as $$ begin
  if not (papel_atual() = 'admin' and sou_admin()) or length(trim(evidencia)) < 5 then raise exception 'sem permissão ou sem evidência'; end if;
  update instituicoes set participante = p, verificada_em = coalesce(verificada_em, now()) where id = i;
  insert into decisoes_admin (por, tipo, alvo, dados) values (eu(), 'instituicao', i, jsonb_build_object('participante', p, 'evidencia', evidencia)); end $$;
revoke all on function conferir_instituicao from public; grant execute on function conferir_instituicao to plantoes_app;
grant execute on function eu, papel_atual, sou_admin, coordeno, meus_vinculos, negocio_com to plantoes_app;
alter table decisoes_admin enable row level security;
create policy le on decisoes_admin for select using (sou_admin());
create policy ins on decisoes_admin for insert with check (por = eu() and sou_admin());
grant select, insert on decisoes_admin to plantoes_app;
