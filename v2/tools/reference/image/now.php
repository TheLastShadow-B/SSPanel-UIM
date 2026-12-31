<?php

// What time is it for the old panel's code? Starts it the way public/index.php and xcat do,
// asks every clock that code uses, and prints one line: one moment if they agree, all if not.

declare(strict_types=1);

require '/app/vendor/autoload.php';
require '/app/config/.config.php';
require '/app/app/predefine.php';

App\Services\Boot::setTime();
App\Services\Boot::bootDb();

$format = 'Y-m-d H:i:s';
$seen = [
    'date' => date($format),
    'time' => date($format, time()),
    'microtime' => date($format, (int) microtime(true)),
    'request' => date($format, (int) $_SERVER['REQUEST_TIME']),
    'DateTime' => (new DateTime())->format($format),
    'Carbon' => Carbon\Carbon::now()->format($format),
    'NOW()' => App\Services\DB::select('SELECT NOW() AS t')[0]->t,
];

echo count(array_unique($seen)) === 1 ? $seen['date'] : json_encode($seen), PHP_EOL;
