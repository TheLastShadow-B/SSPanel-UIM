<?php

declare(strict_types=1);

use App\Services\Subscribe\Surge;
use App\Utils\Tools;

function buildSurgeSsLine(string $method, array $custom = []): ?string
{
    $surge = (new ReflectionClass(Surge::class))->newInstanceWithoutConstructor();
    $reflected = new ReflectionMethod(Surge::class, 'buildShadowsocksLine');

    $user = new stdClass();
    $user->method = $method;
    $user->port = 8388;
    $user->passwd = 'pwd123';

    $node_raw = new stdClass();
    $node_raw->server = 'ss.example.com';

    return $reflected->invoke($surge, $user, $node_raw, $custom);
}

describe('Surge buildShadowsocksLine', function () {
    it('lists every method a user can be given', function (string $method) {
        expect(buildSurgeSsLine($method))->toBe(
            'ss, ss.example.com, 8388, encrypt-method=' . $method . ', password=pwd123, udp-relay=true'
        );
    })->with(Tools::getSsMethod());

    it('still skips methods Surge does not have', function () {
        expect(buildSurgeSsLine('2022-blake3-chacha20-poly1305'))->toBeNull()
            ->and(buildSurgeSsLine('aes-256-cfb-typo'))->toBeNull();
    });
});
