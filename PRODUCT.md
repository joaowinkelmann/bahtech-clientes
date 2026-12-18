# Produto

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- Operadores de back-office usam o sistema no dia a dia para cadastrar clientes e gerenciar seu ciclo de vida.
- Administradores contratam o sistema de gestão e gerenciam a carteira de clientes. Cada avaliação pública começa em um ambiente isolado.
- O superadmin acompanha as entradas dos planos Bahtech no painel financeiro.

## Product Purpose

O desafio técnico pede cadastrar, editar, filtrar por nome ou CPF e inativar clientes na mesma tela. O modal de cadastro e a tabela com nome, CPF, telefone e endereço completo compõem a carteira. A versão responsiva e o preenchimento de cidade e estado pelo CEP são diferenciais previstos no desafio.

O ciclo de vida, o controle de acesso, a API, o MCP, a avaliação pública e o financeiro dos planos ampliam a carteira de clientes.

## Operating Context

A operação contrata o Bahtech por meio do administrador. A empresa gestora recebe o pagamento do plano, e o painel financeiro fica disponível exclusivamente para o superadmin.

## Capabilities and Constraints

- O projeto já inclui gestão do ciclo de vida do cliente, API, MCP, mensageria por e-mail e integração com o Mercado Pago. API e MCP usam as mesmas regras de autorização e auditoria do back-office.
- O cadastro aceita um e-mail opcional para contato e exige telefone. Os clientes começam pendentes. Só clientes pendentes podem ser ativados. Ativos podem ser suspensos e o admin pode inativar clientes pendentes, ativos ou suspensos.
- O acesso prioriza o link mágico quando a mensageria está habilitada. A senha é a alternativa e é obrigatória ao concluir a avaliação. A confirmação do e-mail precede a criação da conta. Quando a avaliação expirar, a equipe pode consultar os dados do próprio ambiente. Alterações ficam bloqueadas até a contratação de um plano.
- Cada avaliação pública começa com uma carteira vazia, isolada para o administrador e sua equipe. As contas legadas continuam na carteira compartilhada, fora dos ambientes de avaliação.

## Product Principles

- Facilitar o cadastro e a gestão do ciclo de vida no dia a dia da operação.
- Concentrar o financeiro no acompanhamento dos planos do Bahtech pelo superadmin.
