<?php

declare(strict_types=1);

use App\Models\Node;
use App\Models\User;
use App\Services\Subscribe;
use App\Services\Subscribe\EntryGroup;
use App\Services\Subscribe\Surge;

function entryUser(int $id, int $group = 0): User
{
    $user = new User();
    $user->id = $id;
    $user->entry_group = $group;

    return $user;
}

function entryNode(string $server, int $sort = 0, array $custom = []): Node
{
    $node = new Node();
    $node->name = 'n';
    $node->server = $server;
    $node->sort = $sort;
    $node->custom_config = json_encode($custom);

    return $node;
}

function entryMoves(int $sort, array $custom): bool
{
    $node = entryNode('entry.example.com', $sort, $custom);

    return EntryGroup::apply(collect([$node]), entryUser(1, 1))->first()->server === 'a.example.com';
}

function entryServers(array $servers, User $user): array
{
    return EntryGroup::apply(collect(array_map('entryNode', $servers)), $user)->pluck('server')->all();
}

beforeEach(function () {
    $this->env = $_ENV;
    $_ENV['entry_shared_domain'] = 'entry.example.com';
    $_ENV['entry_group_domains'] = [1 => 'a.example.com', 2 => 'b.example.com'];
});

afterEach(function () {
    $_ENV = $this->env;
});

describe('EntryGroup', function () {
    it('splits users evenly by id and keeps each user in the same group', function () {
        $groups = array_map(static fn (int $id) => EntryGroup::groupOf(entryUser($id)), range(1, 100));

        expect(array_count_values($groups))->toEqual([1 => 50, 2 => 50])
            ->and(EntryGroup::groupOf(entryUser(7)))->toBe(EntryGroup::groupOf(entryUser(7)));
    });

    it('uses every entry equally when there are four', function () {
        $_ENV['entry_group_domains'] = [
            1 => 'a.example.com', 2 => 'b.example.com', 3 => 'c.example.com', 4 => 'd.example.com',
        ];
        $servers = array_map(static fn (int $id) => entryServers(['entry.example.com'], entryUser($id))[0], range(1, 100));

        expect(array_count_values($servers))->toEqual([
            'a.example.com' => 25, 'b.example.com' => 25, 'c.example.com' => 25, 'd.example.com' => 25,
        ]);
    });

    it('lets the picked group win over the automatic one', function () {
        foreach ([10, 11] as $id) {
            expect(EntryGroup::groupOf(entryUser($id, 1)))->toBe(1)
                ->and(EntryGroup::groupOf(entryUser($id, 2)))->toBe(2);
        }
    });

    it('falls back to the automatic group when the picked one is gone', function () {
        expect(EntryGroup::groupOf(entryUser(10, 9)))->toBe(EntryGroup::groupOf(entryUser(10)));
    });

    it('only replaces the shared domain', function () {
        expect(entryServers(['Entry.Example.com', 'direct.example.com', '192.0.2.1'], entryUser(1, 2)))
            ->toBe(['b.example.com', 'direct.example.com', '192.0.2.1']);
    });

    it('leaves the original node untouched', function () {
        $node = entryNode('entry.example.com');
        $out = EntryGroup::apply(collect([$node]), entryUser(1, 1))->first();

        expect($out->server)->toBe('a.example.com')->and($node->server)->toBe('entry.example.com');
    });

    it('changes nothing while either setting is missing', function (string $key, mixed $value) {
        $_ENV[$key] = $value;

        expect(entryServers(['entry.example.com'], entryUser(1)))->toBe(['entry.example.com']);
    })->with([
        'no shared domain' => ['entry_shared_domain', ''],
        'no groups' => ['entry_group_domains', []],
        'only invalid groups' => ['entry_group_domains', [0 => 'x.example.com', 1 => '', 'a' => 'y.example.com']],
    ]);

    it('numbers a plain list of domains from 1 so the first one is used too', function () {
        $_ENV['entry_group_domains'] = ['a.example.com', 'b.example.com', 'c.example.com', 'd.example.com'];

        expect(EntryGroup::domains())->toBe([
            1 => 'a.example.com', 2 => 'b.example.com', 3 => 'c.example.com', 4 => 'd.example.com',
        ]);
    });

    it('hands out group domains without surrounding spaces', function () {
        $_ENV['entry_group_domains'] = [1 => ' a.example.com '];

        expect(entryServers(['entry.example.com'], entryUser(1)))->toBe(['a.example.com']);
    });

    it('drops groups the user column can not hold and blank domains', function () {
        $_ENV['entry_group_domains'] = [1 => 'a.example.com', 255 => 'b.example.com', 256 => 'c.example.com', 3 => '  '];

        expect(EntryGroup::domains())->toBe([1 => 'a.example.com', 255 => 'b.example.com']);
    });

    it('reports no group while the shared domain is unset, as nothing is swapped then', function () {
        $_ENV['entry_shared_domain'] = '';

        expect(EntryGroup::groupOf(entryUser(1, 1)))->toBeNull();
    });

    it('moves only nodes whose handshake does not depend on the address', function (int $sort, array $custom, bool $moves) {
        expect(entryMoves($sort, $custom))->toBe($moves);
    })->with([
        'SS' => [0, [], true],
        'SS with simple-obfs' => [0, ['plugin' => 'obfs', 'plugin_option' => 'obfs=http'], false],
        'SS2022' => [1, ['offset_port_user' => 20001], true],
        'Hysteria 2 with host' => [15, ['host' => 'cert.example.com'], true],
        'Hysteria 2 without host' => [15, ['offset_port_user' => 20001], false],
        'Hysteria 2 with an empty host' => [15, ['host' => ''], false],
        'Hysteria 2 with host and an empty sni, which no format reads' => [15, ['host' => 'cert.example.com', 'sni' => ''], true],
        'TUIC with host' => [2, ['host' => 'cert.example.com'], true],
        'TUIC without host' => [2, [], false],
        'Trojan over TCP with host' => [14, ['host' => 'cert.example.com'], true],
        'Trojan over TCP without host' => [14, [], false],
        'Trojan over WebSocket' => [14, ['host' => 'cert.example.com', 'network' => 'ws'], false],
        'VMess over TCP without TLS' => [11, [], true],
        'VMess over TCP with TLS and host' => [11, ['security' => 'tls', 'host' => 'cert.example.com'], true],
        'VMess over TCP with TLS, no host' => [11, ['security' => 'tls'], false],
        'VMess over WebSocket' => [11, ['network' => 'ws', 'host' => 'cert.example.com'], false],
        'VMess with an HTTP header' => [11, ['header' => ['type' => 'http']], false],
        'VMess with xtls, which Clash and Stash treat as no TLS and Surge leaves out' => [11, ['security' => 'xtls'], true],
        'VMess over TLS named only by the header Host' => [11, ['security' => 'tls', 'header' => ['request' => ['headers' => ['Host' => ['cert.example.com']]]]], true],
        'VMess over TLS with host but an empty header Host' => [11, ['security' => 'tls', 'host' => 'cert.example.com', 'header' => ['request' => ['headers' => ['Host' => ['']]]]], false],
        'VMess over TLS with host but an empty ws-opts Host left over' => [11, ['security' => 'tls', 'host' => 'cert.example.com', 'ws-opts' => ['headers' => ['Host' => '']]], false],
        'VMess over TLS with host but an empty sni, which Surge reads first' => [11, ['security' => 'tls', 'host' => 'cert.example.com', 'sni' => ''], false],
        'VMess over TLS with a named sni and ws-opts Host' => [11, ['security' => 'tls', 'host' => 'cert.example.com', 'sni' => 'cert.example.com', 'ws-opts' => ['headers' => ['Host' => '']]], true],
        'VLESS over TLS with host but an empty header Host' => [12, ['security' => 'tls', 'host' => 'cert.example.com', 'header' => ['request' => ['headers' => ['Host' => ['']]]]], false],
        'VLESS over xtls with host' => [12, ['security' => 'xtls', 'host' => 'cert.example.com'], true],
        'VLESS over xtls without host' => [12, ['security' => 'xtls'], false],
        'VLESS REALITY with a server name' => [12, ['security' => 'reality', 'reality-opts' => ['server_names' => ['www.example.com']]], true],
        'VLESS REALITY without a server name' => [12, ['security' => 'reality', 'host' => 'cert.example.com'], false],
        'VLESS over TLS with host' => [12, ['security' => 'tls', 'host' => 'cert.example.com'], true],
        'VLESS over gRPC' => [12, ['security' => 'reality', 'network' => 'grpc', 'reality-opts' => ['server_names' => ['www.example.com']]], false],
        'an unknown protocol' => [3, [], false],
    ]);

    it('keeps the old TLS name in every format for a node it leaves on the shared domain', function () {
        $node = entryNode('entry.example.com', 15, ['offset_port_user' => 20001]);
        $node->id = 1;
        $nodes = EntryGroup::apply(collect([$node]), entryUser(1, 1));
        $surge = (new ReflectionMethod(Surge::class, 'buildProxies'))->invoke(new Surge(), entryUser(1, 1), $nodes)[0];

        expect($nodes->first()->server)->toBe('entry.example.com')
            ->and(implode("\n", $surge))->toContain('hysteria2, entry.example.com, 20001,')->not->toContain('a.example.com');
    });

    it('keeps the TLS name of a moved VLESS node in Surge', function (array $custom, string $sni) {
        $custom += ['offset_port_user' => 20001, 'reality-opts' => ['private_key' => str_repeat('A', 43)]];
        $node = entryNode('entry.example.com', 12, $custom);
        $nodes = EntryGroup::apply(collect([$node]), entryUser(1, 1));
        $surge = (new ReflectionMethod(Surge::class, 'buildProxies'))->invoke(new Surge(), entryUser(1, 1), $nodes)[0];

        expect($surge)->toHaveCount(1)
            ->and($surge[0])->toContain('vless, a.example.com, 20001,')->toContain('sni=' . $sni);
    })->with([
        'REALITY' => [['security' => 'reality', 'reality-opts' => ['private_key' => str_repeat('A', 43), 'server_names' => ['www.example.com']]], 'www.example.com'],
        'TLS' => [['security' => 'tls', 'host' => 'cert.example.com'], 'cert.example.com'],
    ]);

    it('moves a TUIC node only when Surge gets its TLS name from host', function () {
        $surge = static function (array $custom): string {
            $node = entryNode('entry.example.com', 2, $custom + ['offset_port_user' => 20001]);
            $nodes = EntryGroup::apply(collect([$node]), entryUser(1, 1));

            return (new ReflectionMethod(Surge::class, 'buildProxies'))->invoke(new Surge(), entryUser(1, 1), $nodes)[0][0];
        };

        // Without an sni parameter Surge sends the address, so that node keeps the shared domain
        expect($surge(['host' => 'cert.example.com']))
            ->toStartWith('n = tuic-v5, a.example.com, 20001,')->toContain('sni=cert.example.com')
            ->and($surge([]))
            ->toStartWith('n = tuic-v5, entry.example.com, 20001,')->not->toContain('sni=');
    });

    it('changes nothing when the settings are absent from the config file', function () {
        unset($_ENV['entry_shared_domain'], $_ENV['entry_group_domains']);

        expect(entryServers(['entry.example.com'], entryUser(1)))->toBe(['entry.example.com']);
    });
});

describe('EntryGroup::pickToStore', function () {
    function entryStoredUser(?int $stored): User
    {
        $user = new User();
        $attributes = ['id' => 1];

        if ($stored !== null) {
            $attributes['entry_group'] = $stored;
        }

        // As loaded from the database: before the migration the column is not there at all
        $user->setRawAttributes($attributes, true);

        return $user;
    }

    it('writes nothing before the migration has added the column', function () {
        expect(EntryGroup::pickToStore('1', entryStoredUser(null)))->toBeNull();
    });

    it('stores automatic or a configured group', function () {
        expect(EntryGroup::pickToStore('0', entryStoredUser(2)))->toBe(0)
            ->and(EntryGroup::pickToStore('2', entryStoredUser(0)))->toBe(2);
    });

    it('keeps a pick for a group that is missing from the config right now', function () {
        expect(EntryGroup::pickToStore('7', entryStoredUser(7)))->toBe(7);
    });

    it('sets the pick on the user only when it is accepted', function () {
        $user = entryStoredUser(1);
        EntryGroup::applyPick($user, '2');
        EntryGroup::applyPick($user, '9');
        expect($user->entry_group)->toBe(2);

        $old = entryStoredUser(null);
        EntryGroup::applyPick($old, '1');
        expect(array_key_exists('entry_group', $old->getAttributes()))->toBeFalse()
            ->and(EntryGroup::columnReady($old))->toBeFalse()
            ->and(EntryGroup::columnReady($user))->toBeTrue();
    });

    it('ignores anything else', function (mixed $param) {
        expect(EntryGroup::pickToStore($param, entryStoredUser(1)))->toBeNull();
    })->with([['9'], ['-1'], ['300'], ['abc'], [null], ['']]);
});

it('builds every format users can still fetch from the grouped nodes', function () {
    // SubController only serves clash, cmfa, calsh-hako, stash and surge; Cmfa and Hako reuse Clash
    foreach (['Clash', 'Stash', 'Surge'] as $client) {
        $source = file_get_contents(BASE_PATH . "/src/Services/Subscribe/{$client}.php");

        expect($source)->toContain('Subscribe::getSubscribeNodes(')->not->toContain('getUserNodes(');
    }

    foreach (['Cmfa', 'Hako'] as $client) {
        expect(file_get_contents(BASE_PATH . "/src/Services/Subscribe/{$client}.php"))
            ->toContain('(new Clash())->getConfig($user)');
    }

    expect(method_exists(Subscribe::class, 'getSubscribeNodes'))->toBeTrue();
});
