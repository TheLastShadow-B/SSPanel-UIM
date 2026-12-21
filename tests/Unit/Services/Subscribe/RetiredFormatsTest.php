<?php

declare(strict_types=1);

use App\Services\Subscribe;
use App\Services\Subscribe\Json;

/*
 * SIP002, SIP008, SS, Trojan and V2Ray were switched off in SubController on 2026-05-18
 * and deleted on 2026-12-21. Only clash, cmfa, calsh-hako, stash and surge are served.
 */

it('no longer has the retired subscription formats', function (string $type, string $class) {
    expect(file_exists(BASE_PATH . "/src/Services/Subscribe/{$class}.php"))->toBeFalse()
        ->and(Subscribe::getClient($type))->toBeInstanceOf(Json::class);
})->with([
    ['sip002', 'SIP002'],
    ['sip008', 'SIP008'],
    ['ss', 'SS'],
    ['trojan', 'Trojan'],
    ['v2ray', 'V2Ray'],
]);

it('leaves no switch or bot button for the retired formats', function () {
    $settings = array_column(json_decode(file_get_contents(BASE_PATH . '/config/settings.json'), true), 'item');
    $bot = file_get_contents(BASE_PATH . '/src/Services/Bot/Telegram/Callback.php');
    $page = file_get_contents(BASE_PATH . '/resources/views/cafe/admin/setting/sub.tpl');

    foreach (['enable_ss_sub', 'enable_v2_sub', 'enable_trojan_sub'] as $item) {
        expect($settings)->not->toContain($item)
            ->and($bot)->not->toContain($item)
            ->and($page)->not->toContain($item);
    }

    // Json is blocked in SubController too, so the bot only hands out the Clash link
    expect($bot)->not->toMatch('/user\.subscribe\|(sip002|sip008|ss|v2|trojan|json)\'/')
        ->and($bot)->toContain("'user.subscribe|clash'");
});
