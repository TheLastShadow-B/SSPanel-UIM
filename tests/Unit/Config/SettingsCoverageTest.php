<?php

declare(strict_types=1);

/*
 * `php xcat Tool importSetting` (run by update.sh) deletes every config row whose item is
 * not in config/settings.json. A setting that only a migration inserts, or that the code
 * reads without listing it there, is therefore wiped on the next update. That happened to
 * subscription_renewal_days on 2026-12-21: renewal invoices moved to the expiry day.
 */

function settingsItems(): array
{
    return array_column(json_decode(file_get_contents(BASE_PATH . '/config/settings.json'), true), 'item');
}

function phpFiles(string $dir): array
{
    $files = [];

    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator(BASE_PATH . $dir)) as $file) {
        if ($file->isFile() && $file->getExtension() === 'php') {
            $files[] = $file->getPathname();
        }
    }

    return $files;
}

it('lists every setting a migration inserts', function () {
    $missing = [];

    foreach (glob(BASE_PATH . '/db/migrations/*.php') as $file) {
        $source = file_get_contents($file);
        preg_match_all("/insert\\s+(?:ignore\\s+)?into\\s+`?config`?.*?values\\s*\\(\\s*'([a-z0-9_]+)'/is", $source, $sql);
        preg_match_all("/table\\('config'\\)->insert\\(.*?'item'\\s*=>\\s*'([a-z0-9_]+)'/s", $source, $builder);

        foreach ([...$sql[1], ...$builder[1]] as $item) {
            if (! in_array($item, settingsItems(), true)) {
                $missing[] = basename($file) . ': ' . $item;
            }
        }
    }

    expect($missing)->toBe([]);
});

it('lists every setting the code reads or writes by name', function () {
    $missing = [];

    foreach (phpFiles('/src') as $file) {
        preg_match_all("/Config::(?:obtain|set)\\(\\s*'([a-z0-9_]+)'/", file_get_contents($file), $m);
        preg_match_all("/where\\('item',\\s*'([a-z0-9_]+)'\\)/", file_get_contents($file), $w);

        foreach ([...$m[1], ...$w[1]] as $item) {
            if (! in_array($item, settingsItems(), true)) {
                $missing[] = str_replace(BASE_PATH . '/', '', $file) . ': ' . $item;
            }
        }
    }

    expect(array_values(array_unique($missing)))->toBe([]);
});

it('lists every setting an admin settings page shows', function () {
    $missing = [];

    foreach (glob(BASE_PATH . '/resources/views/cafe/admin/setting/*.tpl') as $file) {
        preg_match_all("/\\\$settings\\['([a-z0-9_]+)'\\]/", file_get_contents($file), $m);

        foreach (array_unique($m[1]) as $item) {
            if (! in_array($item, settingsItems(), true)) {
                $missing[] = basename($file) . ': ' . $item;
            }
        }
    }

    expect($missing)->toBe([]);
});
