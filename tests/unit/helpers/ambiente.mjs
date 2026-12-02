/**
 * Importe antes de tudo nos testes que usam as funções do servidor: o administrador principal vem do segredo
 * ADMIN_PRINCIPAL_EMAIL (o e-mail real não fica no repositório). Aqui vale um e-mail de exemplo.
 */
process.env.ADMIN_PRINCIPAL_EMAIL ||= "vinicius.morais@example.com";
export const ADMIN_TESTE = process.env.ADMIN_PRINCIPAL_EMAIL;
