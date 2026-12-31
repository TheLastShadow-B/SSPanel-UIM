-- The rows that the old migrations put into an empty database.
-- Written by v2/tools/reference/check-schema.sh from the database that the old migrations build. Do not edit.

INSERT INTO `config` (`id`, `item`, `value`, `class`, `is_public`, `type`, `default`, `mark`) VALUES
  ('1', 'db_version', '2026121601', '', 0, 'int', '2023020100', ''),
  ('2', 'subscription_renewal_days', '7', 'cron', 0, 'int', '7', '订阅到期前X天生成续费账单'),
  ('3', 'stripe_publishable_key', '', 'billing', 1, 'string', '', 'Stripe Publishable Key (前端用)'),
  ('4', 'stripe_auto_billing_enabled', '0', 'billing', 0, 'bool', '0', 'Stripe 存卡自动扣费开关'),
  ('5', 'balance_auto_renew_enabled', '0', 'billing', 0, 'bool', '0', '余额自动续费开关'),
  ('6', 'stripe_grace_days', '3', 'billing', 0, 'int', '3', 'Stripe 扣款失败后的宽限天数');

INSERT INTO `tcp_probe_group` (`id`, `name`, `url`, `interval_minutes`, `last_attempt`, `last_success`, `next_sync_at`, `last_message`, `last_status`, `lock_token`, `lock_until`) VALUES
  (1, '默认', '', 60, 0, 0, 0, '尚未抓取', 'none', NULL, 0);

INSERT INTO `tcp_probe_source` (`id`, `enabled`, `cities`, `interval_hours`, `last_attempt`, `last_success`, `next_sync_at`, `last_message`, `lock_token`, `lock_until`, `last_status`) VALUES
  (1, 0, '[\"北京\",\"上海\",\"广州\"]', 6, 0, 0, 0, '尚未同步', NULL, 0, 'none');
