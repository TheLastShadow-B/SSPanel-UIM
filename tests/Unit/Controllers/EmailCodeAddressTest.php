<?php

declare(strict_types=1);

use App\Controllers\AuthController;
use App\Controllers\User\InfoController;
use App\Models\Config;
use App\Models\User;
use Tests\TestDatabase;

require_once __DIR__ . '/RedisStandIn.php';

/*
 * 邮箱验证码只对收到它的那个邮箱有效。装了 redis 扩展的环境跳过(见 PasswordResetAddressTest)。
 */

beforeEach(function () {
    if (extension_loaded('redis')) {
        $this->markTestSkipped('needs the in-memory Redis stand-in');
    }

    require BASE_PATH . '/config/.config.test.php';
    $_ENV['enable_change_email'] = true;
    $_SERVER['REMOTE_ADDR'] = '127.0.0.1';
    TestDatabase::init();
    Redis::$data = ['email_verify:abc123' => 'mine@example.com'];
    Config::query()->updateOrInsert(['item' => 'reg_email_verify'], ['value' => '1', 'class' => 'reg', 'type' => 'bool']);

    foreach (['reg_class', 'reg_class_time', 'reg_daily_report', 'reg_ip_limit', 'reg_method', 'reg_speed_limit', 'reg_traffic'] as $item) {
        Config::query()->updateOrInsert(['item' => $item], ['value' => '0', 'class' => 'reg', 'type' => 'int']);
    }

    $user = new User();
    $user->email = 'old@example.com';
    $user->passwd = 'x';
    $user->reg_date = date('Y-m-d H:i:s');
    $user->save();
    $GLOBALS['user'] = $user;
});

afterEach(function () {
    if (! extension_loaded('redis')) {
        $GLOBALS['user'] = null;
        TestDatabase::dropTables();
    }
});

function emailCodeRequest(array $body): \Slim\Http\ServerRequest
{
    return (new \Slim\Http\Factory\DecoratedServerRequestFactory(new \GuzzleHttp\Psr7\HttpFactory()))
        ->createServerRequest('POST', '/')
        ->withParsedBody($body);
}

function emailCodeResponse(): \Slim\Http\Response
{
    return new \Slim\Http\Response(new \GuzzleHttp\Psr7\Response(), new \GuzzleHttp\Psr7\HttpFactory());
}

function emailCodeRegister(string $email): string
{
    $response = (new AuthController())->registerHandle(emailCodeRequest([
        'tos' => 'true',
        'email' => $email,
        'name' => 'n',
        'password' => 'password1',
        'confirm_password' => 'password1',
        'invite_code' => '',
        'emailcode' => 'abc123',
    ]), emailCodeResponse(), []);

    return (string) $response->getBody();
}

it('refuses to change the email with a code sent to another address', function () {
    $response = (new InfoController())->updateEmail(
        emailCodeRequest(['newemail' => 'other@example.com', 'emailcode' => 'abc123']),
        emailCodeResponse(),
        []
    );

    expect(json_decode((string) $response->getBody())->msg)->toBe('你的邮箱验证码不正确');
    expect((new User())->first()->email)->toBe('old@example.com');
    // 填错邮箱不消耗验证码
    expect(Redis::$data)->toHaveKey('email_verify:abc123');
});

it('changes the email with the code sent to it, whatever the letter case', function (string $typed) {
    $response = (new InfoController())->updateEmail(
        emailCodeRequest(['newemail' => $typed, 'emailcode' => 'abc123']),
        emailCodeResponse(),
        []
    );

    expect(json_decode((string) $response->getBody())->ret)->toBe(1);
    expect((new User())->first()->email)->toBe($typed);
    expect(Redis::$data)->not->toHaveKey('email_verify:abc123');
})->with(['mine@example.com', 'Mine@Example.com']);

it('refuses to register with a code sent to another address', function () {
    expect(json_decode(emailCodeRegister('other@example.com'))->msg)->toBe('你的邮箱验证码不正确');
    expect(Redis::$data)->toHaveKey('email_verify:abc123');
});

it('accepts the code when registering the address it was sent to', function () {
    // 测试库的 user 表缺少注册所需的列,之后的保存会抛异常;验证码已被消耗即说明通过了校验
    try {
        emailCodeRegister(' Mine@example.com ');
    } catch (\Illuminate\Database\QueryException) {
    }

    expect(Redis::$data)->not->toHaveKey('email_verify:abc123');
});
