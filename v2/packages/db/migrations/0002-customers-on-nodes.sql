-- Settings that stood in the configuration file of the old panel, with the values of its example file:
-- which customers a node lets in.
INSERT INTO `config` (`item`, `value`, `class`, `is_public`, `type`, `default`, `mark`) VALUES
  ('keep_connect', '0', 'node_api', 0, 'bool', '0', '流量耗尽的用户是否限速至 1Mbps 而不断开'),
  ('iplimit_ignore_ips', '[]', 'node_api', 0, 'array', '[]', '统计同时在线设备数时忽略的地址');
