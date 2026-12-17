-- Foto de perfil. "subject" é o id do usuário ou "superadmin". Fica no banco até migrar para um bucket (R2).
CREATE TABLE IF NOT EXISTS user_avatars (
  subject varchar(64) PRIMARY KEY,
  content_type varchar(16) NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp')),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 200000),
  updated_at timestamptz NOT NULL
);
