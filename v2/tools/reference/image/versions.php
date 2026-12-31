<?php

// The versions that decide the reference panel's answers, as JSON. What this container
// cannot know about itself comes in as name=value.

declare(strict_types=1);

ob_start();
(new ReflectionExtension('yaml'))->info();
preg_match('/LibYAML Version => (\S+)/', ob_get_clean(), $libyaml);
preg_match('#nginx/(\S+)#', (string) shell_exec('nginx -v 2>&1'), $nginx);

$versions = [
    'php' => PHP_VERSION,
    'yaml extension' => phpversion('yaml'),
    'libyaml' => $libyaml[1],
    'redis extension' => phpversion('redis'),
    'pcov' => phpversion('pcov'),
    'time zone data' => timezone_version_get(),
    'nginx' => $nginx[1],
    'debian' => trim(file_get_contents('/etc/debian_version')),
    'composer.lock' => json_decode(file_get_contents('/app/composer.lock'), true)['content-hash'],
];
foreach (array_slice($argv, 1) as $given) {
    [$name, $value] = explode('=', $given, 2);
    $versions[$name] = $value;
}

echo json_encode($versions, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR), PHP_EOL;
