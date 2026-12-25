# Lista para abrir de verdade

Nada disto pode ser pulado.

- [ ] Empresa aberta, com atividade compatível
- [ ] Parecer jurídico sobre a matriz, os termos e a tarifa ([perguntas](conformidade.md))
- [ ] Registro no CRM e responsável técnico, se o parecer confirmar
- [ ] Termos de uso, política de privacidade e encarregado de dados
- [ ] Servidor e PostgreSQL 15+ no Brasil, com cópia de segurança testada
- [ ] Provedor de login com segundo fator obrigatório para coordenação e equipe
- [ ] Rotina e responsável pela conferência de CRM, instituições e assinaturas
- [ ] Uma instituição piloto, com norma interna de trocas por escrito
- [ ] Teste de segurança por outra pessoa

## Ligar

1. Rodar `servidor/migracoes/001_base.sql` e depois `002_isolamento.sql`. O usuário da conexão precisa poder assumir o papel `plantoes_app`.
2. Definir `DATABASE_URL`, `AUTH_JWKS`, `AUTH_EMISSOR` e `AUTH_PUBLICO` no ambiente do servidor, nunca no repositório.
3. Iniciar com `node iniciar.js`. Conferir que tudo responde "ainda não está aberto".
4. Definir `OPERACOES_REAIS=sim` e colocar o endereço em `site/plantoes/config.json`.
5. Retirar o `noindex` das páginas públicas.
