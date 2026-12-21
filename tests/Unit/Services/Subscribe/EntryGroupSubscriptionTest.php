<?php

declare(strict_types=1);

use App\Models\Node;
use App\Models\User;
use App\Services\DB;
use App\Services\Subscribe;
use App\Services\Subscribe\Clash;
use App\Services\Subscribe\Stash;
use App\Services\Subscribe\Surge;
use Tests\TestDatabase;

/*
 * DB-backed: runs the real migration and the real node query, so it also proves
 * that building a subscription never writes a group's domain back to the node.
 */

beforeEach(function () {
    $this->env = $_ENV;
    TestDatabase::init();
    $schema = DB::getCapsule()->schema();
    $conn = DB::getCapsule()->getConnection();

    foreach (['is_admin' => 'TINYINT(1) NOT NULL DEFAULT 0', 'uuid' => "CHAR(36) NOT NULL DEFAULT ''"] as $column => $type) {
        if (! $schema->hasColumn('user', $column)) {
            $conn->statement("ALTER TABLE user ADD COLUMN {$column} {$type}");
        }
    }

    $this->migration = require BASE_PATH . '/db/migrations/2026121601-add_user_entry_group.php';
    $this->migration->up();

    $_ENV['entry_shared_domain'] = 'entry.example.com';
    $_ENV['entry_group_domains'] = [1 => 'a.example.com', 2 => 'b.example.com', 3 => 'c.example.com', 4 => 'd.example.com'];
    $_ENV['Clash_Config'] = [];
    $_ENV['Clash_Group_Indexes'] = [];
    $_ENV['Clash_Group_Config'] = ['proxy-groups' => []];
    $_ENV['Stash_Config'] = [];
    $_ENV['Stash_Group_Indexes'] = [];
    $_ENV['Stash_Group_Config'] = ['proxy-groups' => []];

    foreach (['relayed' => 'entry.example.com', 'direct' => 'direct.example.com'] as $name => $server) {
        DB::table('node')->insert([
            'name' => $name, 'server' => $server, 'type' => 1, 'sort' => 0, 'password' => '',
            'custom_config' => json_encode(['plugin' => '', 'offset_port_user' => 12345]),
        ]);
    }
    // TLS with no host: clients take the TLS name from the address, so this one must stay on the shared domain
    DB::table('node')->insert([
        'name' => 'relayed-hy2', 'server' => 'entry.example.com', 'type' => 1, 'sort' => 15, 'password' => '',
        'custom_config' => json_encode(['offset_port_user' => 20001]),
    ]);
});

afterEach(function () {
    TestDatabase::dropTables();
    $_ENV = $this->env;
});

// Production has ext-yaml; without it locally, Stash's YAML step becomes JSON so its proxy list can still be read
if (! function_exists('yaml_emit')) {
    define('YAML_UTF8_ENCODING', 1);

    function yaml_emit(mixed $data, int $encoding = 0): string
    {
        return json_encode($data);
    }
}

function entryStashServers(User $user): array
{
    $out = (new Stash())->getContent($user);
    $config = extension_loaded('yaml') ? yaml_parse($out) : json_decode($out, true);

    return array_column($config['proxies'], 'server', 'name');
}

function entryDbUser(int $id): User
{
    DB::table('user')->insert([
        'id' => $id, 'email' => "u{$id}@example.com", 'passwd' => 'pw', 'port' => 1000 + $id,
        'reg_date' => '2026-12-16 00:00:00', 'method' => 'aes-256-gcm',
    ]);

    return (new User())->find($id);
}

it('gives existing users the automatic group after the migration, which can be run twice and undone', function () {
    $user = entryDbUser(1);
    expect($user->entry_group)->toBe(0)
        ->and($this->migration->up())->toBe(2026121601)
        ->and($this->migration->down())->toBe(2026092201)
        ->and(DB::getCapsule()->schema()->hasColumn('user', 'entry_group'))->toBeFalse();
});

it('still builds subscriptions when the code is live before the migration', function () {
    $this->migration->down();
    $servers = Subscribe::getSubscribeNodes(entryDbUser(1))->pluck('server', 'name')->all();

    expect($servers)->toEqual(['relayed' => 'b.example.com', 'direct' => 'direct.example.com', 'relayed-hy2' => 'entry.example.com']);
});

it('gives the same Clash output as before for nodes it does not move', function () {
    $user = entryDbUser(1);
    $grouped = (new Clash())->getConfig($user)['proxies'];
    $_ENV['entry_group_domains'] = [];
    $before = (new Clash())->getConfig($user)['proxies'];

    $byName = static fn (array $proxies) => array_column($proxies, null, 'name');
    expect($byName($grouped)['relayed-hy2'])->toBe($byName($before)['relayed-hy2'])
        ->and($byName($grouped)['direct'])->toBe($byName($before)['direct'])
        ->and($byName($before)['relayed']['server'])->toBe('entry.example.com');
});

it('writes the entry of the group into the subscription and leaves the node as stored', function () {
    $seen = [];

    foreach (range(1, 4) as $id) {
        $user = entryDbUser($id);
        $clash = array_column((new Clash())->getConfig($user)['proxies'], 'server', 'name');
        $stash = entryStashServers($user);
        // Surge's full output needs the link table, which the test database lacks
        $surge = [];
        foreach ((new ReflectionMethod(Surge::class, 'buildProxies'))->invoke(new Surge(), $user, Subscribe::getSubscribeNodes($user))[0] as $line) {
            [$name, $proxy] = explode(' = ', $line, 2);
            $surge[$name] = explode(', ', $proxy)[1];
        }

        expect($clash['direct'])->toBe('direct.example.com')
            ->and($clash['relayed-hy2'])->toBe('entry.example.com')
            ->and($stash)->toBe($clash)
            ->and($surge)->toBe($clash);
        $seen[] = $clash['relayed'];
    }

    sort($seen);
    expect($seen)->toBe(['a.example.com', 'b.example.com', 'c.example.com', 'd.example.com'])
        ->and((new Node())->where('name', 'relayed')->value('server'))->toBe('entry.example.com');

    $user = (new User())->find(1);
    $user->entry_group = 4;
    $user->save();
    expect(array_column((new Clash())->getConfig((new User())->find(1))['proxies'], 'server', 'name')['relayed'])
        ->toBe('d.example.com');
});
