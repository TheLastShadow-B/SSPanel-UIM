<?php

declare(strict_types=1);

use App\Models\Config;
use App\Models\Invoice;
use App\Models\Paylist;
use App\Models\User;
use App\Services\Exchange;
use App\Services\Gateway\Stripe;
use App\Services\Stripe\StripeService;
use Stripe\StripeClient;
use Tests\TestDatabase;

require_once BASE_PATH . '/tests/Unit/Services/AutoRenew/AutoRenewHelpers.php';

beforeEach(function () {
    require BASE_PATH . '/config/.config.test.php';
    TestDatabase::init();
    ensureUserMoneyLogTable();

    foreach (['stripe_min_recharge' => '1', 'stripe_max_recharge' => '10000'] as $item => $value) {
        Config::query()->updateOrInsert(['item' => $item], ['value' => $value, 'class' => 'billing', 'type' => 'int']);
    }

    Config::query()->updateOrInsert(['item' => 'stripe_currency'], ['value' => 'USD', 'class' => 'billing', 'type' => 'string']);
    Exchange::setInstance(fakeExchange(1.0));
});

afterEach(function () {
    $GLOBALS['user'] = null;
    dropUserMoneyLogTable();
    TestDatabase::dropTables();
    Exchange::setInstance(new Exchange());
    StripeService::setInstance(new StripeService(new StripeClient(['api_key' => 'sk_test_x'])));
});

/*
 * 完整走一遍被利用的路径:先按 100 元打开支付,再用余额付掉 99,最后刷卡付剩下的 1 元。
 */
it('gives nothing back when the rest of a partly paid invoice is paid by card', function () {
    $user = makeUserWithMoney(0.0);
    $GLOBALS['user'] = $user;

    $invoice = new Invoice();
    $invoice->type = 'product';
    $invoice->user_id = $user->id;
    $invoice->order_id = 0;
    $invoice->content = '[]';
    $invoice->price = 1.0;
    $invoice->status = 'partially_paid';
    $invoice->create_time = time();
    $invoice->update_time = time();
    $invoice->save();

    $stale = new Paylist();
    $stale->userid = $user->id;
    $stale->total = 100.0;
    $stale->invoice_id = $invoice->id;
    $stale->tradeno = 'stale_trade';
    $stale->status = 0;
    $stale->gateway = 'Stripe';
    $stale->save();

    $stripe = fakeCardStripe('pm_x', 'succeeded');
    StripeService::setInstance($stripe);

    $request = (new \Slim\Http\Factory\DecoratedServerRequestFactory(new \GuzzleHttp\Psr7\HttpFactory()))
        ->createServerRequest('POST', '/user/payment/purchase/stripe')
        ->withParsedBody(['invoice_id' => (string) $invoice->id, 'use_saved_card' => '1']);

    (new Stripe())->purchase(
        $request,
        new \Slim\Http\Response(new \GuzzleHttp\Psr7\Response(), new \GuzzleHttp\Psr7\HttpFactory()),
        []
    );

    expect($stripe->chargeCalls[0]['amountMinor'])->toBe(100);
    expect((new Invoice())->find($invoice->id)->status)->toBe('paid_gateway');
    expect((float) (new User())->find($user->id)->money)->toBe(0.0);
});
