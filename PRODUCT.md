# Produto

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- Operadores de back-office usam o sistema no dia a dia para cadastrar clientes e gerenciar seu ciclo de vida.
- Administradores contratam o sistema de gestão e gerenciam a carteira de clientes. Cada avaliação pública começa em um ambiente isolado.
- O superadmin acompanha as entradas dos planos Bahtech no painel financeiro.

## Product Purpose

O Bahtech é um desafio técnico que demonstra a gestão de clientes em um back-office. O cadastro e a atualização manual do status dos clientes são o núcleo.

## Operating Context

A operação contrata o Bahtech por meio do administrador. A empresa gestora recebe o pagamento do plano, e o painel financeiro fica disponível exclusivamente para o superadmin.

## Capabilities and Constraints

- O projeto já inclui gestão do ciclo de vida do cliente, API, MCP, mensageria por e-mail e integração com o Mercado Pago. API e MCP usam as mesmas regras de autorização e auditoria do back-office.
- O cadastro aceita um e-mail opcional para contato e exige telefone. Os clientes começam pendentes. Só clientes pendentes podem ser ativados. Ativos podem ser suspensos e o admin pode inativar clientes pendentes, ativos ou suspensos.
- O acesso prioriza o link por e-mail e oferece senha como alternativa. A avaliação pública deve confirmar o e-mail antes de criar o ambiente do administrador. Quando a avaliação expirar, a equipe pode consultar os dados do próprio ambiente. Alterações ficam bloqueadas até a contratação de um plano.
- A migração para ambientes isolados pode manter os registros existentes em um ambiente legado. A avaliação pública deve começar vazia e sem acesso a esses registros.

## Product Principles

- Facilitar o cadastro e a gestão do ciclo de vida no dia a dia da operação.
- Concentrar o financeiro no acompanhamento dos planos do Bahtech pelo superadmin.
