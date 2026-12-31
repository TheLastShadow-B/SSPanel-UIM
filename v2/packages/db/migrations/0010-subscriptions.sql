-- Settings that stood in the configuration file of the old panel, with the values of its example file:
-- who gets a subscription, how often, and which entry of a relay is in it.
INSERT INTO `config` (`item`, `value`, `class`, `is_public`, `type`, `default`, `mark`) VALUES
  ('subscribe_enabled', '1', 'subscription', 0, 'bool', '1', '是否提供订阅'),
  ('rate_limit_sub_ip', '10', 'rate_limit', 0, 'int', '10', '每分钟每个地址的订阅请求上限'),
  ('rate_limit_sub', '10', 'rate_limit', 0, 'int', '10', '每分钟每个订阅链接的请求上限'),
  ('entry_shared_domain', '', 'subscription', 0, 'string', '', '中转节点共用的入口域名,留空则不按分组替换'),
  ('entry_group_domains', '[]', 'subscription', 0, 'array', '[]', '各入口分组的域名,分组编号从 1 到 255');

-- What the operator writes around the nodes of a subscription, a row for each format. Without a row, the profile that
-- comes with the program counts. The parts are JSON as PHP writes it, and the order of the keys is kept.
CREATE TABLE IF NOT EXISTS `app_profile` (
  `format` varchar(16) NOT NULL COMMENT '订阅格式:clash 或 stash',
  `config` mediumtext NOT NULL COMMENT '节点之前的配置' CHECK (json_valid(`config`)),
  `group_indexes` mediumtext NOT NULL COMMENT '加入全部节点的分组' CHECK (json_valid(`group_indexes`)),
  `group_config` mediumtext NOT NULL COMMENT '分组与规则' CHECK (json_valid(`group_config`)),
  PRIMARY KEY (`format`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
