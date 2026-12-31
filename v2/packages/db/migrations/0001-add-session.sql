-- Who is signed in to the new panel, one row for each browser. The old panel has no such list and does not use it.
CREATE TABLE IF NOT EXISTS session (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  token_hash char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'SHA-256 of the token in the cookie; the token itself is stored nowhere',
  user_id bigint(20) unsigned NOT NULL COMMENT 'The account; it may be gone, and the session is then none',
  account_fingerprint char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'Keyed hash of the password hash and the email address at the sign-in; it fits no longer when one of them changes',
  began_at int(11) unsigned NOT NULL COMMENT 'Unix time of the sign-in',
  used_at int(11) unsigned NOT NULL COMMENT 'Unix time of the last use, written once a minute at most',
  ends_at int(11) unsigned NOT NULL COMMENT 'Unix time at which it ends unless it is used before',
  remembered tinyint(1) unsigned NOT NULL COMMENT 'Whether it outlives the browser: it then ends some days after the sign-in, used or not',
  address varchar(45) NOT NULL COMMENT 'Network address at the sign-in',
  browser text NOT NULL COMMENT 'The name that the browser gave itself at the sign-in (User-Agent)',
  PRIMARY KEY (id),
  UNIQUE KEY token_hash (token_hash),
  KEY user_id (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
