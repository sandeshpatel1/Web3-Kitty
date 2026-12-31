IF COL_LENGTH('users','session_version') IS NULL
 ALTER TABLE users ADD session_version INT NOT NULL CONSTRAINT df_users_session_version DEFAULT 0;