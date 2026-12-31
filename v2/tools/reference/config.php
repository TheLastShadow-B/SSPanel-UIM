<?php

// The settings of the reference panel: the old panel's own example file, and what has to differ.

require __DIR__ . '/.config.example.php';

$_ENV['key'] = 'reference-cookie-key';
$_ENV['muKey'] = 'reference-node-key';
$_ENV['baseUrl'] = 'https://panel.example.com';
$_ENV['webAPIUrl'] = $_ENV['baseUrl'];
$_ENV['subUrl'] = $_ENV['baseUrl'];

// the panel's containers share one network address, so everything is on the local machine
$_ENV['db_host'] = '127.0.0.1';
$_ENV['db_database'] = 'sspanel';
$_ENV['db_username'] = 'sspanel';
$_ENV['db_password'] = 'reference';

// The profiles of the customers' apps. The panel reads this file right after the settings; that it is read here
// already changes nothing, but lets a recording put a small profile in the place of a large one.
require_once __DIR__ . '/appprofile.php';

// what a recording changes: the recorder writes it next to the clock, for each recording
if (is_file('/clock/config.json')) {
    $_ENV = [...$_ENV, ...json_decode(file_get_contents('/clock/config.json'), true, 16, JSON_THROW_ON_ERROR)];
}
