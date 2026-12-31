-- Settings that stood in the configuration file of the old panel, with the values of its example file:
-- who may use the interface for nodes, and how often.
INSERT INTO `config` (`item`, `value`, `class`, `is_public`, `type`, `default`, `mark`) VALUES
  ('check_node_ip', '1', 'node_api', 0, 'bool', '1', '节点接口是否只接受来自节点地址的请求'),
  ('enable_rate_limit', '1', 'rate_limit', 0, 'bool', '1', '是否限制请求次数'),
  ('rate_limit_webapi_ip', '120', 'rate_limit', 0, 'int', '120', '每分钟每个地址的节点接口请求上限'),
  ('rate_limit_webapi', '1200', 'rate_limit', 0, 'int', '1200', '每分钟每个节点密钥的节点接口请求上限'),
  ('app_name', 'SSPanel-UIM', 'site', 0, 'string', 'SSPanel-UIM', '站点名称');
