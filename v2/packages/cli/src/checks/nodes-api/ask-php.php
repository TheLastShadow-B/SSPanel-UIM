<?php

// Makes names.txt, rates.txt and histories.txt: in which country the old panel's own code puts each made-up name of a
// node, how each rate moves in a day, and what it says about each made-up day of measurements. The answers do not change
// unless the questions do.
//
//   v2/bin/panel run -- node v2/packages/cli/src/checks/nodes-api/questions.ts
//   v2/bin/panel reference php v2/packages/cli/src/checks/nodes-api/ask-php.php
//   v2/bin/panel run --pull v2/.out/nodes-api-php -- true
//   cp v2/.out/nodes-api-php/*.txt v2/packages/cli/src/checks/nodes-api/

declare(strict_types=1);

require '/app/vendor/autoload.php';

use App\Services\DB;
use App\Services\DynamicRate;
use App\Services\TcpProbe;
use App\Utils\NodeRegion;
use Illuminate\Database\Schema\Blueprint;

$out = '/work/v2/.out';
$questions = json_decode(file_get_contents($out . '/nodes-api-questions.json'), true, 64, JSON_THROW_ON_ERROR);
@mkdir($out . '/nodes-api-php');
$flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR;

/** One line for each, the first about the file. */
$write = static function (string $file, array $about, array $lines) use ($out, $flags): void {
    $all = array_map(static fn ($line) => json_encode($line, $flags), [['php' => PHP_VERSION] + $about, ...$lines]);
    file_put_contents($out . '/nodes-api-php/' . $file, implode("\n", $all) . "\n");
    echo $file . ': ' . count($lines) . " answers\n";
};

$write('names.txt', [], array_map(static fn ($name) => [$name, NodeRegion::detect($name)], $questions['names']));

// as the code that bills the traffic reads them; for settings that are no object it only gives a warning
error_reporting(E_ALL & ~E_WARNING);
$write('rates.txt', [], array_map(static function (array $one): array {
    [$kind, $text] = $one;
    $config = json_decode($text);
    return [$kind . ' ' . $text, array_map(static fn (int $hour) => DynamicRate::getRateByTime(
        (float) $config?->max_rate,
        (int) $config?->max_rate_time,
        (float) $config?->min_rate,
        (int) $config?->min_rate_time,
        $hour,
        $kind === '1' ? 'linear' : 'logistic'
    ), range(0, 23))];
}, $questions['rates']));
error_reporting(E_ALL);

/** What a label says in words: how many attempts worked, and how much was measured. The last cell does not say that. */
$numbers = static function (array $bucket): array {
    preg_match('/连接成功率 (?:([0-9.]+)%|—)(?: · 数据覆盖率 (\d+)%)?$/u', $bucket['label'], $found, PREG_UNMATCHED_AS_NULL);
    return [$bucket['status'], $found[1] === null ? null : (float) $found[1], $found[2] === null ? null : (int) $found[2]];
};
/** Cells that are the same and follow each other are one entry, with their number in front. */
$history = static function (array $history) use ($numbers): array {
    $cells = [];
    foreach (array_map($numbers, $history['buckets']) as $cell) {
        $last = array_key_last($cells);
        if ($last !== null && array_slice($cells[$last], 1) === $cell) {
            $cells[$last][0]++;
        } else {
            $cells[] = [1, ...$cell];
        }
    }
    $uptime = $history['uptime'] === '—' ? null : (float) rtrim($history['uptime'], '%');
    return ['available' => $uptime, 'coverage' => (float) $history['coverage'], 'cells' => $cells];
};

$lines = [];
foreach ($questions['histories'] as $question) {
    $database = new DB();
    $database->addConnection(['driver' => 'sqlite', 'database' => ':memory:']);
    $database->setAsGlobal();
    $schema = $database->schema();
    $schema->create('tcp_probe', static function (Blueprint $table): void {
        $table->integer('node_id'); $table->integer('enabled'); $table->integer('threshold_ms'); $table->integer('group_id');
    });
    $schema->create('tcp_probe_group', static fn (Blueprint $table) => $table->integer('id'));
    $schema->create('tcp_probe_target', static function (Blueprint $table): void {
        $table->integer('id'); $table->string('carrier'); $table->string('label'); $table->string('ip');
        $table->integer('port'); $table->integer('group_id');
    });
    $schema->create('tcp_probe_round', static function (Blueprint $table): void {
        $table->increments('id'); $table->integer('node_id'); $table->integer('minute'); $table->integer('measured_at');
        $table->string('config_hash'); $table->text('results'); $table->text('states');
    });
    DB::table('tcp_probe')->insert($question['probe']);
    foreach ($question['targets'] as $target) {
        DB::table('tcp_probe_target')->insert(
            array_intersect_key($target, array_flip(['id', 'carrier', 'label', 'ip', 'port', 'group_id']))
        );
    }
    foreach (array_chunk($question['rounds'], 100) as $rounds) {
        DB::table('tcp_probe_round')->insert($rounds);
    }

    $node = (int) $question['probe']['node_id'];
    $detail = TcpProbe::detail($node, $question['at']);
    $current = TcpProbe::current([$node], $question['at'])[$node];
    $carriers = [];
    foreach ($detail['carriers'] as $name => $carrier) {
        $carriers[$name] = [
            'now' => [$carrier['status'], $carrier['latency_ms']],
            'history' => $history($carrier['history']),
            'targets' => array_map(static fn ($target) => [
                'label' => $target['label'], 'now' => [$target['status'], $target['latency_ms'], $target['success']],
                'history' => $history($target['history']),
            ], $carrier['targets']),
        ];
    }
    $lines[] = [
        'node' => $node, 'enabled' => $detail['enabled'], 'interval' => $detail['interval_seconds'],
        'current' => $current === null ? null : array_map(static fn ($one) => [$one['status'], $one['latency_ms']], $current),
        'carriers' => $carriers,
    ];
}
$write('histories.txt', ['histories' => $questions['mark']], $lines);
