<?php

declare(strict_types=1);

use App\Controllers\PasswordController;
use App\Models\Config;
use App\Models\User;
use Tests\TestDatabase;

/*
 * 重置链接只能发往账户登记的邮箱。数据库按 utf8mb4_unicode_ci 比较,'í' = 'i',
 * 所以形近地址能查到同一账户。
 *
 * 无 redis 扩展的环境用 RedisStandIn.php 的内存替身;装了扩展的环境跳过(Cache 直接 new Redis,无法替换)。
 */

require_once __DIR__ . '/RedisStandIn.php';

beforeEach(function () {
    if (extension_loaded('redis')) {
        $this->markTestSkipped('needs the in-memory Redis stand-in');
    }

    require BASE_PATH . '/config/.config.test.php';
    TestDatabase::init();
    Redis::$data = [];

    foreach (['email_request_ip_limit', 'email_request_address_limit', 'email_password_reset_ttl'] as $item) {
        Config::query()->updateOrInsert(['item' => $item], ['value' => '100', 'class' => 'email', 'type' => 'int']);
    }
});

afterEach(function () {
    if (! extension_loaded('redis')) {
        TestDatabase::dropTables();
    }
});

it('sends the reset link to the address of the account, not to a look-alike', function (string $typed) {
    $user = new User();
    $user->email = 'victim@gmail.com';
    $user->passwd = 'x';
    $user->reg_date = date('Y-m-d H:i:s');
    $user->save();

    $request = (new \Slim\Http\Factory\DecoratedServerRequestFactory(new \GuzzleHttp\Psr7\HttpFactory()))
        ->createServerRequest('POST', '/password/reset', ['REMOTE_ADDR' => '127.0.0.1'])
        ->withParsedBody(['email' => $typed]);

    (new PasswordController())->handleReset(
        $request,
        new \Slim\Http\Response(new \GuzzleHttp\Psr7\Response(), new \GuzzleHttp\Psr7\HttpFactory()),
        []
    );

    $sent = array_filter(Redis::$data, static fn (string $key): bool => str_starts_with($key, 'password_reset:'), ARRAY_FILTER_USE_KEY);

    expect(array_values($sent))->toBe(['victim@gmail.com']);
})->with(['victim@gmail.com', 'víctim@gmail.com', 'victim@gmaíl.com']);
