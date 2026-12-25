# Gestão 3D

App para gerenciar um negócio de impressão 3D: funciona no navegador, pode ser instalado e abre sem internet.

- `npm run dev`: desenvolvimento
- `npm test`: testes
- `npm run build`: versão final

A cada envio para `main`, o GitHub testa e publica no Pages.

## Banco

Os arquivos em `supabase/` são executados em ordem no SQL Editor. Endereço e chave **publicável** ficam em `src/config.ts`. Nunca coloque no repositório a chave `secret`/`service_role`, senhas ou arquivos de backup.

## Como os dados funcionam

- Tudo é gravado primeiro no aparelho e enviado quando há internet.
- Se dois aparelhos editam o mesmo registro, vale a edição mais recente do registro inteiro.
- Dinheiro é inteiro em centavos; porcentagem, em centésimos de ponto (12,5% = 1250); kWh, em centésimos de centavo.
- Excluir manda para a lixeira. O app não tem permissão de apagar linhas no servidor.
- O saldo do estoque é a soma dos movimentos. O custo do material segue o preço da última compra.
- As fórmulas ficam em `src/calculo.ts`, com exemplos conferidos à mão em `testes/calculo.test.ts`.
- Fotos e arquivos ficam no Storage, em uma pasta privada por usuário, com cópia no aparelho.
- Pedidos guardam uma cópia do custo, das taxas e do imposto do dia. As contas e regras ficam em `src/pedidos.ts`; as gravações, em `src/dados/vendas.ts`.
- A venda conta quando o orçamento é aceito (`aceito_em`). Taxa e imposto incidem sobre os produtos com desconto, sem o frete.
- Apagar dados pessoais de um cliente limpa os registros e remove os arquivos do Storage; os valores dos pedidos ficam.
- Produção: cada impressão registrada baixa o estoque com o gasto real. Perdas e reimpressões entram no lucro real; a porcentagem de falhas serve só para o preço. Regras em `src/dados/producao.ts`.
- Financeiro: a venda conta em `aceito_em`; o caixa, na data do dinheiro. Despesas marcadas `so_caixa` já estão no custo das peças. Contas em `src/financeiro.ts`.
- Histórico: `salvar` grava a alteração e o registro na mesma transação (`src/dados/historico.ts`). Dado pessoal entra só como nome do campo. No servidor, nada é reescrito.
- Backup: `.zip` com `dados.json` e `arquivos/`. Ainda lê os `.json` antigos. O que foi apagado de vez não volta.
- Android: `public/android.json` diz qual é o APK mais novo; o app instalado compara e avisa. O projeto Android e a chave ficam fora deste repositório.
