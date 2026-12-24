# Medicaralia

Plataforma acessível de visibilidade e agendamento para profissionais de saúde em início de carreira.

**No ar:** https://adeildojunior.github.io/medicaralia-site/
**Domínio final:** medicaralia.com.br (DNS ainda não apontado)
**Deploy:** GitHub Pages via Actions, publica apenas `site/` a cada push na `main`

O site funciona tanto na raiz de um domínio quanto em subdiretório: `mk.js` deriva a
raiz do próprio caminho do script e as páginas usam caminhos relativos.

### Para ligar o domínio próprio

1. No Registro.br, criar os registros DNS de `medicaralia.com.br`:
   - `A` → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - `CNAME` de `www` → `adeildojunior.github.io`
2. Esperar a propagação (`dig +short A medicaralia.com.br` deve responder).
3. Só então configurar o domínio no Pages:
   `gh api -X PUT repos/AdeildoJunior/medicaralia-site/pages -f cname=medicaralia.com.br`

Configurar o passo 3 antes do DNS derruba o acesso pelo endereço `github.io`.

## Estrutura

```
site/                  Site público (é o que vai ao ar)
  assets/mk.css        Design system único — todas as páginas importam
  assets/mk.js         Núcleo JS (MK.*): dados, filtros, WhatsApp, mapa
  data/                profissionais.json · especialidades.json · demo/
  index.html           Home: busca, especialidades, destaques, mapa, FAQ
  profissionais/       Diretório: filtros + lista + mapa interativo
  profissional/        Perfil individual (/profissional/?p=slug)
  cadastro/            Programa de fundadores (sem formulário)
  sobre/               Como funciona, planos, LGPD, publicidade médica
  sitemap.xml          Páginas públicas
painel/                Painel interno (não publicado) — leitura dos mesmos JSON
docs/                  Visão, identidade, roadmap, LGPD
```

## Rodar localmente

```bash
# Site público
cd site && python3 -m http.server 8899      # http://localhost:8899

# Painel interno (servir da raiz do repositório)
python3 -m http.server 8898                 # http://localhost:8898/painel/
```

Os caminhos são relativos; sirva a pasta por HTTP (`file://` não funciona).

## Estado atual (pré-lançamento)

- Produção (`site/data/profissionais.json`): vazia. Cadastro e contatos desligados.
- Demonstração: `?demo=1` em qualquer página, com `site/data/demo/` (16 perfis fictícios, sem telefone).
- Busca por especialidade, cidade e bairro; perfil; mapa (Leaflet + OpenStreetMap).
- Totais e cidades são calculados a partir dos perfis.
- Entrada de profissionais: `docs/onboarding-verificacao.md`; validação: `scripts/validar_dados.py`.
