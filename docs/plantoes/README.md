# Medicaralia Plantões

Troca, repasse e cobertura de plantões médicos, com autorização da instituição, documento e histórico.

| Parte | Onde | Situação |
| --- | --- | --- |
| Páginas públicas | `site/plantoes/`, `site/plantoes/regras/`, `site/verificar/` | No ar |
| Demonstração | `site/plantoes/app/?demo=1` | No ar, com dados fictícios guardados só no navegador |
| Motor (regras, estados, documento, QR, prova) | `site/plantoes/nucleo/` | Pronto e testado; site e servidor usam os mesmos arquivos |
| Banco | `servidor/migracoes/` | Pronto e testado em PostgreSQL; não instalado em lugar nenhum |
| Servidor e API | `servidor/` | Pronto e testado localmente; não hospedado |
| Operações reais | `OPERACOES_REAIS` e `site/plantoes/config.json` | Desligadas. Ver [abertura.md](abertura.md) |

## Como testar

```sh
cd servidor && npm install
npm run teste                                              # motor
PG_TESTE=postgres://usuario@localhost/banco_vazio npm run teste   # motor, banco e API
```

Use sempre um banco vazio e descartável em `PG_TESTE`.

## Decisões que não devem ser desfeitas sem pensar

- A escala só muda na formalização: aceite dos dois, autorização e todas as assinaturas conferidas na mesma versão.
- Silêncio nunca autoriza. Passou a hora do plantão, o pedido expira.
- Quem foi substituído nunca registra presença.
- Mudou um termo, sobe a versão e caem autorização e assinaturas.
- A coordenação não lê a conversa privada entre médicos.
- Permissões são conferidas no banco (RLS), não só na tela.
- Hash prova integridade, não autoria. A página de verificação mostra as duas coisas separadas.
- Integração não contratada recusa com erro claro. Nenhuma simula sucesso.

## Limites conhecidos

- Login: o servidor aceita token de um provedor de identidade, mas nenhum foi escolhido e não há tela de entrada.
- Cadastro de instituição e de coordenador é feito direto no banco pela equipe; a tela só ativa ou retira a unidade.
- Avisos aparecem só dentro do sistema. Não há e-mail, WhatsApp nem notificação no celular.
- Horários usam o fuso de Brasília. Estados em outro fuso precisam de ajuste antes de abrir.
- A conferência da assinatura é manual, no validador do ITI.
- O envio ao gov.br e a API do CNES não foram testados contra os serviços reais.
