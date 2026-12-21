<?php

declare(strict_types=1);

use App\Services\Subscribe\Surge;

function buildSurgeTuicLine(array $custom, string $server = 'tuic.example.com'): string
{
    $surge = (new ReflectionClass(Surge::class))->newInstanceWithoutConstructor();
    $method = new ReflectionMethod(Surge::class, 'buildTuicLine');

    $user = new stdClass();
    $user->uuid = 'a1b2c3d4-0000-4000-8000-000000000000';
    $user->passwd = 'pwd123';

    $node_raw = new stdClass();
    $node_raw->server = $server;

    return $method->invoke($surge, $user, $node_raw, $custom);
}

describe('Surge buildTuicLine', function () {
    // Same credentials and SNI as the Clash and Stash TUIC nodes: uuid, passwd, host
    it('builds a TUIC v5 line from the panel config', function () {
        expect(buildSurgeTuicLine(['offset_port_node' => 8443, 'host' => 'cert.example.com']))->toBe(
            'tuic-v5, tuic.example.com, 8443, uuid=a1b2c3d4-0000-4000-8000-000000000000, '
            . 'password=pwd123, sni=cert.example.com, skip-cert-verify=false'
        );
    });

    // A bare `tuic` line is TUIC v4 (token) on Surge before iOS 6.0.0 / Mac 6.12.0
    it('always uses the tuic-v5 type', function () {
        expect(buildSurgeTuicLine([]))->toStartWith('tuic-v5, ');
    });

    it('uses offset_port_user over offset_port_node and defaults to 443', function () {
        expect(buildSurgeTuicLine(['offset_port_user' => 20001, 'offset_port_node' => 8443]))
            ->toContain('tuic.example.com, 20001,')
            ->and(buildSurgeTuicLine([]))->toContain('tuic.example.com, 443,');
    });

    it('leaves sni out without a host, so Surge sends the address', function () {
        expect(buildSurgeTuicLine([]))->not->toContain('sni=')
            ->and(buildSurgeTuicLine(['host' => '']))->not->toContain('sni=')
            ->and(buildSurgeTuicLine(['host' => ['not', 'a', 'name']]))->not->toContain('sni=');
    });

    it('reads only host for the SNI, as Clash and Stash do', function () {
        expect(buildSurgeTuicLine(['sni' => 'other.example.com']))->not->toContain('sni=');
    });

    it('parses allow_insecure as a boolean, including strings', function () {
        expect(buildSurgeTuicLine(['allow_insecure' => true]))->toContain('skip-cert-verify=true')
            ->and(buildSurgeTuicLine(['allow_insecure' => '1']))->toContain('skip-cert-verify=true')
            ->and(buildSurgeTuicLine(['allow_insecure' => 'false']))->toContain('skip-cert-verify=false');
    });

    it('emits no Clash-only settings such as congestion control or alpn', function () {
        expect(buildSurgeTuicLine(['congestion_control' => 'cubic']))
            ->not->toContain('cubic')
            ->not->toContain('congestion')
            ->not->toContain('alpn');
    });
});

describe('Surge buildProxies for TUIC and WireGuard', function () {
    function surgeProxiesFor(int $sort, array $custom): array
    {
        $surge = (new ReflectionClass(Surge::class))->newInstanceWithoutConstructor();

        $user = new stdClass();
        $user->uuid = 'a1b2c3d4-0000-4000-8000-000000000000';
        $user->passwd = 'pwd123';

        $node = new stdClass();
        $node->name = 'JP-01';
        $node->server = 'node.example.com';
        $node->sort = $sort;
        $node->custom_config = json_encode($custom);

        return (new ReflectionMethod(Surge::class, 'buildProxies'))->invoke($surge, $user, [$node]);
    }

    it('lists a TUIC node', function () {
        [$lines, $names] = surgeProxiesFor(2, ['host' => 'cert.example.com']);

        expect($names)->toBe(['JP-01'])
            ->and($lines)->toHaveCount(1)
            ->and($lines[0])->toStartWith('JP-01 = tuic-v5, node.example.com, 443,');
    });

    // Surge needs a [WireGuard] section with per-user keys the panel does not have
    it('still leaves a WireGuard node out', function () {
        expect(surgeProxiesFor(3, ['host' => 'cert.example.com']))->toBe([[], []]);
    });
});
