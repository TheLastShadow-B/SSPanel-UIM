<?php

// The reference side of compare.sh: answers questions about PHP values, one JSON line for each line
// on standard input. A value travels as described in v2/packages/legacy/src/testing/wire.ts.
// "got" describes the value that PHP really has, so that the other side can tell whether it arrived.

declare(strict_types=1);

require '/app/vendor/autoload.php';
require '/app/app/predefine.php';

use App\Services\Subscribe\Cmfa;
use App\Services\Subscribe\Hako;
use App\Utils\ResponseHelper;
use GuzzleHttp\Psr7\HttpFactory;
use GuzzleHttp\Psr7\ServerRequest;
use Slim\Http\Factory\DecoratedResponseFactory;

function fromWire(mixed $wire): mixed
{
    if (is_array($wire)) {
        return array_map(fromWire(...), $wire);
    }
    if (! is_object($wire)) {
        return $wire;
    }
    if (isset($wire->i)) {
        return (int) $wire->i;
    }
    if (isset($wire->f)) {
        return unpack('E', hex2bin($wire->f))[1];
    }
    if (isset($wire->b)) {
        return hex2bin($wire->b);
    }
    $array = [];
    foreach ($wire->m as [$key, $value]) {
        $array[fromWire($key)] = fromWire($value);
    }
    return $array;
}

function toWire(mixed $value): mixed
{
    return match (true) {
        is_int($value) => ['i' => (string) $value],
        is_float($value) => ['f' => bin2hex(pack('E', $value))],
        is_string($value) => mb_check_encoding($value, 'UTF-8') ? $value : ['b' => bin2hex($value)],
        ! is_array($value) => $value,
        array_is_list($value) => array_map(toWire(...), $value),
        default => ['m' => array_map(
            static fn (int|string $key): array => [toWire($key), toWire($value[$key])],
            array_keys($value)
        )],
    };
}

function describe(mixed $value): string
{
    if (is_array($value)) {
        $text = 'a' . count($value) . '(';
        foreach ($value as $key => $item) {
            $text .= describe($key) . '=' . describe($item) . ',';
        }
        return $text . ')';
    }
    return match (true) {
        $value === null => 'n',
        is_bool($value) => $value ? 't' : 'f',
        is_int($value) => 'i' . $value,
        is_float($value) => 'd' . bin2hex(pack('E', $value)),
        is_string($value) => 's' . bin2hex($value),
    };
}

// Status, ETag and body of the old panel's own answer to a node. "{etag}" in the header stands for
// the ETag that a first request without the header got.
function answerOfNodeInterface(array $data, string $header): string
{
    static $responses = new DecoratedResponseFactory(new HttpFactory(), new HttpFactory());
    $ask = static fn (array $headers) => ResponseHelper::successWithDataEtag(
        new ServerRequest('GET', 'https://panel.example.com/', $headers),
        $responses->createResponse(),
        $data
    );
    $etag = $ask([])->getHeaderLine('ETag');
    $response = $ask(['If-None-Match' => str_replace('{etag}', $etag, $header)]);

    return implode("\n", [$response->getStatusCode(), $response->getHeaderLine('ETag'), $response->getBody()]);
}

// What the old panel starts a subscription from, with these nodes in it. The names "env …" and
// "json …" are the single parts and the files of settings next to them.
function profiles(array $nodes): iterable
{
    require '/app/config/appprofile.php';
    // SubscribeController of each format: src/Services/Subscribe/{Clash,Stash,Cmfa,Hako}.php
    yield 'clash' => array_merge($_ENV['Clash_Config'], ['proxies' => $nodes], $_ENV['Clash_Group_Config']);
    yield 'stash' => array_merge($_ENV['Stash_Config'], ['proxies' => $nodes], $_ENV['Stash_Group_Config']);
    yield 'cmfa' => (new Cmfa())->buildConfig($nodes);
    yield 'hako' => (new Hako())->buildConfig($nodes);
    foreach (['Clash', 'Stash', 'Surge'] as $format) {
        foreach ($_ENV as $name => $value) {
            if (is_array($value) && str_starts_with($name, $format . '_')) {
                yield 'env ' . $name => $value;
            }
        }
    }
    foreach (glob('/app/config/*.json') as $file) {
        yield 'json ' . basename($file) => json_decode(file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
    }
    require '/app/config/appprofile.example.php';
    yield 'example stash' => array_merge($_ENV['Stash_Config'], ['proxies' => $nodes], $_ENV['Stash_Group_Config']);
}

function answer(object $question): array
{
    $value = fromWire($question->value ?? null);
    if (isset($question->zone)) {
        date_default_timezone_set($question->zone);
    }
    try {
        $output = match ($question->function) {
            'json' => json_encode($value),
            'etag' => answerOfNodeInterface($value, $question->header),
            'yaml' => @yaml_emit($value, YAML_UTF8_ENCODING),
            'datetime' => date('Y-m-d H:i:s', $value),
            'hour' => date('H', $value),
            'strtotime' => var_export(strtotime($value), true),
        };
    } catch (RuntimeException | TypeError) {
        // withJson throws when json_encode fails, and strtotime when it gets null
        $output = false;
    }
    return ['got' => md5(describe($value)), 'output' => $output === false ? null : base64_encode($output)];
}

while (($line = fgets(STDIN)) !== false) {
    $question = json_decode($line, false, 100000, JSON_THROW_ON_ERROR);
    if ($question->function === 'profiles') {
        $answer = [];
        foreach (profiles(fromWire($question->value)) as $name => $value) {
            $answer[] = [
                'name' => $name,
                'value' => toWire($value),
                'json' => ['got' => md5(describe($value)), 'output' => base64_encode(json_encode($value))],
                'yaml' => ['got' => md5(describe($value)), 'output' => base64_encode(yaml_emit($value, YAML_UTF8_ENCODING))],
            ];
        }
    } else {
        $answer = answer($question);
    }
    // one write for each answer: the other side may wait for it
    fwrite(STDOUT, json_encode($answer, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE, 100000) . "\n");
}
