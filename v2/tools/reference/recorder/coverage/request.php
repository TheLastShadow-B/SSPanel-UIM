<?php

// Runs before every request and job of the old panel while coverage is measured, and writes down afterwards which
// lines ran: one line of JSON for each, {file: [line, …]}. It changes nothing that the panel can see.

declare(strict_types=1);

\pcov\start();
register_shutdown_function(static function (): void {
    \pcov\stop();
    $ran = [];
    foreach (\pcov\collect(\pcov\all) as $file => $lines) {
        $ran[substr($file, strlen('/app/'))] = array_keys(array_filter($lines, static fn (int $count): bool => $count > 0));
    }
    file_put_contents('/coverage/' . getmypid() . '.ran', json_encode($ran, JSON_THROW_ON_ERROR) . "\n", FILE_APPEND);
});
