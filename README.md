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
