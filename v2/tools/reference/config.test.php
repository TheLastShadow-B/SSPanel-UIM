<?php

// The settings of the old test suite: the old panel's own example file, and what has to differ.
// Mounted over config/.config.test.php. Database and Redis numbers are those of tests/README.md.

require __DIR__ . '/.config.example.php';

$_ENV['key'] = 'reference-cookie-key';
$_ENV['muKey'] = 'reference-node-key';

$_ENV['db_host'] = '127.0.0.1';
$_ENV['db_database'] = 'sspanel_test';
$_ENV['db_username'] = 'sspanel_test';
$_ENV['db_password'] = 'reference';
$_ENV['redis_db'] = 15;
