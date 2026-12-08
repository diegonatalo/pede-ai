-- A confirmação de e-mail passou a ser obrigatória para entrar. As contas criadas antes
-- dela nunca receberam o link: ficam confirmadas, senão ninguém que já usa o app entraria.
UPDATE "auth_users" SET "email_verified" = true WHERE "email_verified" = false;
