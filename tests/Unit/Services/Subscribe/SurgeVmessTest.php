<?php

declare(strict_types=1);

use App\Services\Subscribe\Surge;

function buildSurgeVmessLine(array $custom, string $server = 'vmess.example.com'): ?string
{
    $surge = (new ReflectionClass(Surge::class))->newInstanceWithoutConstructor();
    $method = new ReflectionMethod(Surge::class, 'buildVmessLine');

    $user = new stdClass();
    $user->uuid = 'u-u-i-d';

    $node_raw = new stdClass();
    $node_raw->server = $server;

    return $method->invoke($surge, $user, $node_raw, $custom);
}

describe('Surge buildVmessLine', function () {
    // Surge defaults to the legacy header, which Xray-core no longer accepts
    it('always asks for the AEAD handshake', function () {
        expect(buildSurgeVmessLine([]))->toBe(
            'vmess, vmess.example.com, 443, username=u-u-i-d, vmess-aead=true, ws=false, tls=false, udp-relay=true'
        );
    });

    it('builds a WebSocket + TLS line', function () {
        expect(buildSurgeVmessLine([
            'offset_port_node' => 8443,
            'network' => 'ws',
            'security' => 'tls',
            'ws-opts' => ['path' => '/ws', 'headers' => ['Host' => 'cdn.example.com']],
        ]))->toBe(
            'vmess, vmess.example.com, 8443, username=u-u-i-d, vmess-aead=true, ws=true, ws-path=/ws, '
            . 'ws-headers=Host:cdn.example.com, tls=true, sni=cdn.example.com, skip-cert-verify=false, udp-relay=true'
        );
    });

    // A plain ws=true line would send WebSocket frames to an HTTPUpgrade server
    it('marks HTTPUpgrade with ws-http-upgrade', function () {
        expect(buildSurgeVmessLine(['network' => 'httpupgrade', 'path' => '/up', 'host' => 'cdn.example.com']))
            ->toContain('ws=true, ws-http-upgrade=true, ws-path=/up, ws-headers=Host:cdn.example.com');
    });

    it('does not mark plain WebSocket as HTTPUpgrade', function () {
        expect(buildSurgeVmessLine(['network' => 'ws']))->not->toContain('ws-http-upgrade');
    });

    it('leaves out a TCP node with the HTTP header obfuscation', function () {
        expect(buildSurgeVmessLine(['header' => ['type' => 'http']]))->toBeNull()
            ->and(buildSurgeVmessLine(['network' => 'tcp', 'header' => ['type' => 'http']]))->toBeNull()
            ->and(buildSurgeVmessLine(['header' => ['type' => 'none']]))->not->toBeNull();
    });

    it('leaves out REALITY and XTLS, which Surge has only for VLESS or not at all', function () {
        expect(buildSurgeVmessLine(['security' => 'reality']))->toBeNull()
            ->and(buildSurgeVmessLine(['security' => 'xtls', 'host' => 'cert.example.com']))->toBeNull();
    });

    it('still skips transports Surge has no VMess support for', function () {
        expect(buildSurgeVmessLine(['network' => 'grpc']))->toBeNull()
            ->and(buildSurgeVmessLine(['network' => 'h2']))->toBeNull()
            ->and(buildSurgeVmessLine(['network' => 'quic']))->toBeNull();
    });
});
