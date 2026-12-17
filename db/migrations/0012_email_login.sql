-- Preserve os IDs, senhas e vínculos das contas existentes.
-- Contas sem endereço recebem um identificador que não aceita entrega de mensagens.
UPDATE users
SET email = CASE
  WHEN email IS NULL OR btrim(email) = '' THEN username || '@legacy.bahtech.invalid'
  ELSE lower(btrim(email))
END;

ALTER TABLE users ALTER COLUMN email SET NOT NULL;
ALTER TABLE users DROP COLUMN username;
