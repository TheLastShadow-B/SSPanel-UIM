-- The last report that each node sent and that was booked, for each kind of report that counts. A node that hears no
-- answer sends the same report again, and this is how the panel knows it. The old panel does not use it.
CREATE TABLE IF NOT EXISTS node_report (
  node_id bigint(20) unsigned NOT NULL COMMENT 'The node; it may be gone',
  kind varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'traffic or detectlog, as in the address',
  body_hash char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'SHA-256 of the bytes that the node sent',
  arrived_at int(11) unsigned NOT NULL COMMENT 'Unix time at which it arrived for the first time',
  PRIMARY KEY (node_id, kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
