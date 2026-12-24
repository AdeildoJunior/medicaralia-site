# Entrada e verificação manual de um profissional

Cadastro fechado até existirem: canal oficial da plataforma e política de privacidade com responsável e contato.

1. Coletar só: nome, área, número de registro, cidade, bairro e contato de atendimento.
2. Guardar o aceite (data, texto aceito, finalidade) **fora deste repositório**, que é público.
3. Conferir o registro na consulta pública do conselho; guardar a evidência fora do repositório.
4. Revisar o texto (sem promessa, antes e depois, comparação ou selo de superioridade).
5. Obter aprovação da prévia pelo titular.
6. Acrescentar em `site/data/profissionais.json`, com os campos do exemplo em
   `site/data/demo/profissionais.json` mais `consentimento_em` e `registro_verificado_em` (AAAA-MM-DD).
7. `python3 scripts/validar_dados.py` (o deploy também roda).

Contato e agendamento só aparecem quando `MK.config.contatoLiberado = true` em `site/assets/mk.js`,
o que exige aprovação do canal pelo titular da plataforma.

## Persistência e deploy (sem custo novo)

- Agora: JSON versionado + GitHub Pages; um perfil por commit revisado. Exclusão remove do site,
  mas o histórico público do Git mantém o registro. **Antes do primeiro perfil real**, decidir:
  gerar o JSON no deploy a partir de fonte privada, ou reescrever histórico a cada exclusão.
- Depois, se o volume justificar: formulário e banco com acesso restrito. Custo e fornecedor
  dependem de aprovação.
