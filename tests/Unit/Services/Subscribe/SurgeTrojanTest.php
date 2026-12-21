<?php

declare(strict_types=1);

use App\Services\Subscribe\Surge;

function buildSurgeTrojanLine(array $custom, string $server = 'trojan.example.com'): ?string
{
    $surge = (new ReflectionClass(Surge::class))->newInstanceWithoutConstructor();
    $method = new ReflectionMethod(Surge::class, 'buildTrojanLine');

    $user = new stdClass();
    $user->uuid = 'u-u-i-d';

    $node_raw = new stdClass();
    $node_raw->server = $server;

    return $method->invoke($surge, $user, $node_raw, $custom);
}

describe('Surge buildTrojanLine', function () {
    it('builds a TCP line unchanged', function () {
        expect(buildSurgeTrojanLine(['host' => 'cert.example.com']))->toBe(
            'trojan, trojan.example.com, 443, password=u-u-i-d, sni=cert.example.com, skip-cert-verify=false, udp-relay=true'
        );
    });

    it('builds a WebSocket line without ws-http-upgrade', function () {
        expect(buildSurgeTrojanLine([
            'network' => 'ws',
            'ws-opts' => ['path' => '/ws', 'headers' => ['Host' => 'cdn.example.com']],
        ]))
            ->toContain('ws=true, ws-path=/ws, ws-headers=Host:cdn.example.com')
            ->not->toContain('ws-http-upgrade');
    });

    it('marks HTTPUpgrade with ws-http-upgrade', function () {
        expect(buildSurgeTrojanLine([
            'network' => 'httpupgrade',
            'ws-opts' => ['path' => '/up'],
        ]))->toContain('ws=true, ws-http-upgrade=true, ws-path=/up');
    });

    it('still skips gRPC, which Surge has for VLESS only', function () {
        expect(buildSurgeTrojanLine(['network' => 'grpc']))->toBeNull();
    });
});
