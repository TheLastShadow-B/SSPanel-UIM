<?php

declare(strict_types=1);

use App\Services\Subscribe\Surge;

function buildSurgeVlessLine(array $custom, string $uuid = 'u-u-i-d', string $server = 'vless.example.com'): ?string
{
    $surge = (new ReflectionClass(Surge::class))->newInstanceWithoutConstructor();
    $method = new ReflectionMethod(Surge::class, 'buildVlessLine');

    $user = new stdClass();
    $user->uuid = $uuid;

    $node_raw = new stdClass();
    $node_raw->server = $server;

    return $method->invoke($surge, $user, $node_raw, $custom);
}

describe('Surge buildVlessLine', function () {
    it('builds a REALITY + Vision line from the panel config', function () {
        $line = buildSurgeVlessLine([
            'offset_port_node' => 443,
            'security' => 'reality',
            'network' => 'tcp',
            'flow' => 'xtls-rprx-vision',
            'fingerprint' => 'chrome',
            'reality-opts' => [
                'public_key' => 'PUBKEY',
                'server_names' => ['static-assets.tesla.com'],
                'short_ids' => ['abcd'],
            ],
        ]);

        expect($line)->toBe(
            'vless, vless.example.com, 443, username=u-u-i-d, flow=xtls-rprx-vision, '
            . 'sni=static-assets.tesla.com, reality-public-key=PUBKEY, reality-short-id=abcd'
        );
    });

    it('derives the REALITY public key from the private key', function () {
        $private = rtrim(strtr(base64_encode(str_repeat("\x01", 32)), '+/', '-_'), '=');
        $line = buildSurgeVlessLine([
            'security' => 'reality',
            'reality-opts' => ['private_key' => $private, 'public_key' => 'IGNORED'],
        ]);

        expect($line)
            ->toContain('reality-public-key=')
            ->not->toContain('IGNORED');
    });

    it('skips a REALITY node with no usable key', function () {
        expect(buildSurgeVlessLine(['security' => 'reality', 'reality-opts' => []]))->toBeNull();
    });

    it('omits empty short id and never emits tls/skip-cert-verify/fingerprint for REALITY', function () {
        $line = buildSurgeVlessLine([
            'security' => 'reality',
            'reality-opts' => ['public_key' => 'PK', 'short_ids' => ['']],
        ]);

        expect($line)
            ->not->toContain('reality-short-id')
            ->not->toContain('tls=')
            ->not->toContain('skip-cert-verify')
            ->not->toContain('client-fingerprint');
    });

    it('builds a TLS line and parses string allow_insecure correctly', function () {
        $line = buildSurgeVlessLine([
            'security' => 'tls',
            'host' => 'tls.example.com',
            'flow' => 'xtls-rprx-vision',
            'allow_insecure' => 'false',
        ]);

        expect($line)->toBe(
            'vless, vless.example.com, 443, username=u-u-i-d, flow=xtls-rprx-vision, '
            . 'tls=true, sni=tls.example.com, skip-cert-verify=false'
        );
    });

    it('builds a WebSocket line and drops Vision', function () {
        $line = buildSurgeVlessLine([
            'security' => 'tls',
            'network' => 'ws',
            'flow' => 'xtls-rprx-vision',
            'ws-opts' => ['path' => '/ws', 'headers' => ['Host' => 'cdn.example.com']],
        ]);

        expect($line)
            ->toContain('ws=true, ws-path=/ws, ws-headers=Host:cdn.example.com')
            ->not->toContain('flow=');
    });

    it('maps httpupgrade to ws-http-upgrade', function () {
        $line = buildSurgeVlessLine(['network' => 'httpupgrade', 'path' => '/up']);

        expect($line)->toContain('ws=true, ws-http-upgrade=true, ws-path=/up');
    });

    it('builds a gRPC line with service name and no flow', function () {
        $line = buildSurgeVlessLine([
            'security' => 'tls',
            'network' => 'grpc',
            'flow' => 'xtls-rprx-vision',
            'grpc-opts' => ['grpc-service-name' => 'svc'],
        ]);

        expect($line)
            ->toContain('grpc=true, grpc-service-name=svc')
            ->not->toContain('flow=');
    });

    it('accepts both Vision flows and leaves out a node with any other flow', function () {
        $line = static fn (string $flow): ?string => buildSurgeVlessLine([
            'security' => 'tls',
            'host' => 'tls.example.com',
            'flow' => $flow,
        ]);

        expect($line('xtls-rprx-vision-udp443'))->toContain('flow=xtls-rprx-vision-udp443')
            ->and($line('xtls-rprx-direct'))->toBeNull()
            ->and($line('xtls-rprx-vison'))->toBeNull();
    });

    it('drops an unknown flow on transports that never carry one', function () {
        expect(buildSurgeVlessLine(['security' => 'tls', 'network' => 'ws', 'flow' => 'xtls-rprx-direct']))
            ->not->toBeNull()
            ->not->toContain('flow=');
    });

    it('leaves out a RAW node with the HTTP header obfuscation', function () {
        expect(buildSurgeVlessLine(['header' => ['type' => 'http']]))->toBeNull()
            ->and(buildSurgeVlessLine(['header' => ['type' => 'none']]))->not->toBeNull();
    });

    it('skips unsupported combinations', function () {
        expect(buildSurgeVlessLine(['network' => 'grpc']))->toBeNull()
            ->and(buildSurgeVlessLine(['network' => 'h2', 'security' => 'tls']))->toBeNull()
            ->and(buildSurgeVlessLine([
                'network' => 'ws',
                'security' => 'reality',
                'reality-opts' => ['public_key' => 'PK'],
            ]))->toBeNull();
    });
});
