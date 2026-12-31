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

-- Settings that stood in the configuration file of the old panel: when a session ends. The days and the browser have the
-- values of its example file. The address does not end a session unless the operator wants that.
INSERT INTO `config` (`item`, `value`, `class`, `is_public`, `type`, `default`, `mark`) VALUES
  ('rememberMeDuration', '7', 'sign_in', 0, 'int', '7', '勾选“记住我”后保持登录的天数'),
  ('enable_login_bind_ip', '0', 'sign_in', 0, 'bool', '0', '登录后地址改变时是否需要重新登录'),
  ('enable_login_bind_device', '1', 'sign_in', 0, 'bool', '1', '登录后浏览器改变时是否需要重新登录');
