-- The faults of the nodes: who tests them, what came out, what is broken, and what the operator was told about it.
-- The old panel has nothing like it and uses none of these tables. All times are Unix times by the panel's clock.

-- The programs that use the nodes as a customer does, each from a place of its own.
CREATE TABLE IF NOT EXISTS health_watcher (
  id int(10) unsigned NOT NULL AUTO_INCREMENT,
  name varchar(64) NOT NULL COMMENT 'What the operator calls the place where it runs',
  in_china tinyint(1) unsigned NOT NULL COMMENT 'Whether it tests the way from China',
  off_from int(10) unsigned DEFAULT NULL COMMENT 'Since when it is switched off: it is not expected to say anything then, and what it says does not count. NULL when it never was',
  off_until int(10) unsigned DEFAULT NULL COMMENT 'Until when, at most 30 days after that. To switch it on again earlier, set it to the present, and not to NULL',
  key_hash char(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'SHA-256 of its key; the key itself is stored nowhere',
  heard_at int(10) unsigned NOT NULL DEFAULT 0 COMMENT 'When it last said anything; 0 when it never did',
  awake_since int(10) unsigned NOT NULL DEFAULT 0 COMMENT 'Since when it speaks without falling silent; 0 while it is silent or switched off. Only the worker writes it',
  PRIMARY KEY (id),
  UNIQUE KEY key_hash (key_hash),
  CONSTRAINT health_watcher_off CHECK ((off_from IS NULL) = (off_until IS NULL) AND (off_from IS NULL OR (off_until >= off_from AND off_until <= off_from + 2592000)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The newest result of each watcher for each node and each entry. A new one takes the place of the one before it.
CREATE TABLE IF NOT EXISTS health_result (
  watcher_id int(10) unsigned NOT NULL,
  node_id bigint(20) unsigned NOT NULL COMMENT 'The node; it may be gone',
  entry varchar(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'The address through which the node was tried, or its name when the name led to no address',
  round int(10) unsigned NOT NULL COMMENT 'When the round of the watchers began that it belongs to',
  tested_at int(10) unsigned NOT NULL COMMENT 'The last attempt',
  reached enum('nothing','name','connection','sign_in','page') CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'How far the last attempt got: the name was found, the connection was open, the node let the customer in, a page came',
  page_1 tinyint(1) unsigned DEFAULT NULL COMMENT 'Whether the first of the two pages came; NULL when it was not tried',
  page_2 tinyint(1) unsigned DEFAULT NULL COMMENT 'The same for the second one',
  took_ms int(10) unsigned DEFAULT NULL COMMENT 'How long the last attempt took, when it worked',
  failures int(10) unsigned NOT NULL COMMENT 'How many attempts in a row have failed; 0 when the last one worked',
  since int(10) unsigned NOT NULL COMMENT 'The first of the attempts in a row that failed, or that worked',
  PRIMARY KEY (watcher_id, node_id, entry),
  KEY tested_at (tested_at),
  CONSTRAINT health_result_works CHECK ((reached = 'page') = (failures = 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Nodes that failed somewhere, and about which it could not be decided yet where the fault is. Only the worker needs it.
CREATE TABLE IF NOT EXISTS health_held (
  node_id bigint(20) unsigned NOT NULL COMMENT 'The node; it may be gone',
  seconds int(10) unsigned NOT NULL COMMENT 'For how long that was so, altogether. After a round of the watchers nobody waits any more',
  began_at int(10) unsigned NOT NULL COMMENT 'When it failed first in this trouble. That is when its fault began, if it becomes one',
  held_at int(10) unsigned NOT NULL COMMENT 'When it was so last. The row goes when the trouble is over, or is a fault that is open',
  PRIMARY KEY (node_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Everything that was broken, and is. These rows stay.
CREATE TABLE IF NOT EXISTS health_fault (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  place enum('node','entry','china','watcher','page','panel') CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'Where it is; docs/health.md says what each one means',
  subject varchar(270) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'What it is about, such as node:7, entry:192.0.2.1, watcher:2, watchers:china, page:1 or panel',
  subject_name varchar(255) NOT NULL DEFAULT '' COMMENT 'The name of the node or watcher when it began, because it may be gone; empty for the others',
  open_name varchar(290) CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL COMMENT 'Place and subject while it is open, and NULL afterwards: so there is never more than one open fault of the same name',
  unstable tinyint(1) unsigned NOT NULL DEFAULT 0 COMMENT 'It comes and goes, and is over only after a quiet hour',
  detail text NOT NULL COMMENT 'More about where it is, as JSON' CHECK (json_valid(detail)),
  began_at int(10) unsigned NOT NULL COMMENT 'The first thing that failed',
  opened_at int(10) unsigned NOT NULL COMMENT 'When it was certain',
  good_news bigint(20) unsigned DEFAULT NULL COMMENT 'The first good round after the last bad one, and NULL while there is none',
  good_at int(10) unsigned DEFAULT NULL COMMENT 'Since when it has been good',
  ended_at int(10) unsigned DEFAULT NULL COMMENT 'NULL while it is open',
  end_reason enum('over','hidden','deleted','not_tested','not_watched','taken_in') CHARACTER SET ascii COLLATE ascii_bin DEFAULT NULL COMMENT 'over: it works again. hidden and deleted: what it was about is not there any more. not_tested: nobody uses this entry any more. not_watched: nobody who saw it tests it any more. taken_in: another fault explains it',
  taken_in_by bigint(20) unsigned DEFAULT NULL COMMENT 'The fault that explains it',
  message_id bigint(20) unsigned DEFAULT NULL COMMENT 'The message by which the operator heard of it first; NULL when nobody was told. The message is removed after some weeks',
  reminded_at int(10) unsigned DEFAULT NULL COMMENT 'The last reminder',
  end_told tinyint(1) unsigned DEFAULT NULL COMMENT 'Whether the operator has heard of the end; NULL when there is none, or nobody is to hear of it',
  PRIMARY KEY (id),
  UNIQUE KEY open_name (open_name),
  KEY subject (subject, opened_at),
  KEY ended_at (ended_at, id),
  KEY end_told (end_told),
  CONSTRAINT health_fault_open CHECK ((open_name IS NULL) = (ended_at IS NOT NULL)),
  CONSTRAINT health_fault_end CHECK (ended_at IS NULL OR ended_at >= began_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The nodes that a fault takes away from customers, or cuts off from the panel.
CREATE TABLE IF NOT EXISTS health_fault_node (
  fault_id bigint(20) unsigned NOT NULL,
  node_id bigint(20) unsigned NOT NULL COMMENT 'The node; it may be gone',
  node_name varchar(255) NOT NULL COMMENT 'Its name at that time',
  PRIMARY KEY (fault_id, node_id),
  KEY node_id (node_id),
  CONSTRAINT health_fault_node_fault FOREIGN KEY (fault_id) REFERENCES health_fault (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- What the operator is to hear. A message is stored together with the change that it is about, and sent afterwards.
CREATE TABLE IF NOT EXISTS health_message (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  kind enum('begin','end','reminder') CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  body text NOT NULL COMMENT 'Plain text, never markup: the names in it are data',
  reply_to bigint(20) unsigned DEFAULT NULL COMMENT 'The message that this one answers',
  created_at int(10) unsigned NOT NULL,
  failures int(10) unsigned NOT NULL DEFAULT 0 COMMENT 'How often it was refused for a reason of its own, or its answer was lost',
  tried_at int(10) unsigned DEFAULT NULL COMMENT 'When that was last',
  wait_s int(10) unsigned NOT NULL DEFAULT 0 COMMENT 'It is not tried again for so many seconds after that',
  doubt_since int(10) unsigned DEFAULT NULL COMMENT 'Since when its answer has been lost each time, so that nobody knows whether Telegram has it. NULL when that is not so',
  hurried_at varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '' COMMENT 'When it was last due sooner because Telegram answered again: three times at most, with commas between them',
  sent_at int(10) unsigned DEFAULT NULL COMMENT 'NULL while it waits. Also set when its end was sent first, because then nobody needs it any more',
  telegram_id bigint(20) DEFAULT NULL COMMENT 'The number that Telegram gave it; NULL when it is not known to have arrived',
  PRIMARY KEY (id),
  KEY sent_at (sent_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- What the operator does not want to hear about for a while. Faults are kept meanwhile. A mute always ends.
CREATE TABLE IF NOT EXISTS health_mute (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  subject varchar(270) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'As in health_fault',
  begins_at int(10) unsigned NOT NULL,
  ends_at int(10) unsigned NOT NULL COMMENT 'At most 30 days after it begins',
  PRIMARY KEY (id),
  KEY ends_at (ends_at),
  CONSTRAINT health_mute_ends CHECK (ends_at > begins_at AND ends_at <= begins_at + 2592000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row, which the worker makes: how far it is. Whoever works on the faults locks it, so that two workers do it one after the other.
CREATE TABLE IF NOT EXISTS health_round (
  id tinyint(3) unsigned NOT NULL,
  round_at int(10) unsigned NOT NULL DEFAULT 0 COMMENT 'The last round of the worker; 0 when there was none',
  since int(10) unsigned NOT NULL DEFAULT 0 COMMENT 'Since when its rounds follow each other without a gap',
  nodes_since int(10) unsigned NOT NULL DEFAULT 0 COMMENT 'Since when nodes check in again after all were silent; 0 while they are',
  deaf_since int(10) unsigned NOT NULL DEFAULT 0 COMMENT 'Since when nobody who falls silent would be noticed, because the rounds are too far apart; 0 when they are not',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- How each way to the operator does, one row each, which the worker makes. Whoever sends locks the row, so that no message goes out twice.
CREATE TABLE IF NOT EXISTS health_sender (
  way varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'telegram; others may follow',
  failures int(10) unsigned NOT NULL DEFAULT 0 COMMENT 'How often in a row it has failed',
  failing_since int(10) unsigned DEFAULT NULL COMMENT 'The first of these failures',
  tried_at int(10) unsigned DEFAULT NULL COMMENT 'The last of them',
  wait_s int(10) unsigned NOT NULL DEFAULT 0 COMMENT 'Nothing is sent this way for so many seconds after that',
  PRIMARY KEY (way)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Who hears of faults. The bot is the one of the old panel, whose token stands in telegram_token. Its telegram_chatid is
-- the group of the customers, so the operators need a chat of their own, given by its number.
INSERT INTO `config` (`item`, `value`, `class`, `is_public`, `type`, `default`, `mark`) VALUES
  ('telegram_operator_chat', '', 'im', 0, 'string', '', '接收节点故障通知的 Telegram 聊天编号(数字),不能是客户群,留空则不通知');
