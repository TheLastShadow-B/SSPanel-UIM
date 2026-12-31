<?php

declare(strict_types=1);

use App\Models\Invoice;
use App\Models\Paylist;
use App\Models\User;
use App\Models\UserMoneyLog;
use App\Services\Gateway\Base;
use Psr\Http\Message\ResponseInterface;
use Slim\Http\Response;
use Slim\Http\ServerRequest;
use Tests\TestDatabase;

require_once __DIR__ . '/AutoRenew/AutoRenewHelpers.php';

/*
 * 入账金额必须等于网关实收金额,且每笔支付只动一次钱。
 */

beforeEach(function () {
    require BASE_PATH . '/config/.config.test.php';
    TestDatabase::init();
    ensureUserMoneyLogTable();
});

afterEach(function () {
    dropUserMoneyLogTable();
    TestDatabase::dropTables();
});

function amountGateway(): Base
{
    return new class extends Base {
        public function open(int $invoiceId, int $userId, string $gateway = 'Test'): ?Paylist
        {
            return self::openPaylist($invoiceId, $userId, $gateway);
        }

        public function purchase(ServerRequest $request, Response $response, array $args): ResponseInterface
        {
            throw new RuntimeException('unused in test');
        }

        public function notify(ServerRequest $request, Response $response, array $args): ResponseInterface
        {
            throw new RuntimeException('unused in test');
        }

        public static function _name(): string
        {
            return 'test';
        }

        public static function _enable(): bool
        {
            return false;
        }

        public static function _readableName(): string
        {
            return 'Test';
        }

        public static function getPurchaseHTML(): string
        {
            return '';
        }
    };
}

function amountInvoice(User $user, float $price, string $status = 'unpaid'): Invoice
{
    $invoice = new Invoice();
    $invoice->type = 'product';
    $invoice->user_id = $user->id;
    $invoice->order_id = 0;
    $invoice->content = '[]';
    $invoice->price = $price;
    $invoice->status = $status;
    $invoice->create_time = time();
    $invoice->update_time = time();
    $invoice->save();

    return $invoice;
}

function amountPaylist(User $user, Invoice $invoice, float $total): Paylist
{
    $paylist = new Paylist();
    $paylist->userid = $user->id;
    $paylist->total = $total;
    $paylist->invoice_id = $invoice->id;
    $paylist->tradeno = bin2hex(random_bytes(8));
    $paylist->status = 0;
    $paylist->gateway = 'Test';
    $paylist->save();

    return $paylist;
}

function amountMoney(User $user): float
{
    return (float) (new User())->find($user->id)->money;
}

it('credits an overpayment once however often the gateway notifies', function () {
    $user = makeUserWithMoney(0.0);
    $invoice = amountInvoice($user, 1.0, 'partially_paid');
    $paylist = amountPaylist($user, $invoice, 100.0);

    $gateway = amountGateway();
    $gateway->postPayment($paylist->tradeno);
    $gateway->postPayment($paylist->tradeno);
    $gateway->postPayment($paylist->tradeno);

    expect(amountMoney($user))->toBe(99.0);
    expect((new UserMoneyLog())->where('user_id', $user->id)->count())->toBe(1);
    expect((new Invoice())->find($invoice->id)->status)->toBe('paid_gateway');
});

it('does not settle an invoice that is underpaid by less than one yuan', function () {
    $user = makeUserWithMoney(0.0);
    $invoice = amountInvoice($user, 10.99);
    $paylist = amountPaylist($user, $invoice, 10.0);

    amountGateway()->postPayment($paylist->tradeno);

    expect((new Invoice())->find($invoice->id)->status)->toBe('unpaid');
    expect(amountMoney($user))->toBe(10.0);
});

it('moves a payment for an invoice that takes no money any more to the balance', function (string $status) {
    $user = makeUserWithMoney(0.0);
    $invoice = amountInvoice($user, 10.0, $status);
    $paylist = amountPaylist($user, $invoice, 10.0);

    amountGateway()->postPayment($paylist->tradeno);

    expect((new Invoice())->find($invoice->id)->status)->toBe($status);
    expect(amountMoney($user))->toBe(10.0);
})->with(['paid_balance', 'cancelled', 'processing']);

it('ignores an unknown trade number', function () {
    $user = makeUserWithMoney(5.0);

    amountGateway()->postPayment('no-such-trade');

    expect(amountMoney($user))->toBe(5.0);
});

it('opens a new payment record once part of the invoice was paid from the balance', function () {
    $user = makeUserWithMoney(0.0);
    $invoice = amountInvoice($user, 100.0);
    $gateway = amountGateway();
    $before = $gateway->open($invoice->id, $user->id);

    // InvoiceController::payBalance 部分支付后的状态
    $invoice->price = 1.0;
    $invoice->status = 'partially_paid';
    $invoice->save();

    $after = $gateway->open($invoice->id, $user->id);

    expect($after->tradeno)->not->toBe($before->tradeno);
    expect((float) $after->total)->toBe(1.0);

    $gateway->postPayment($after->tradeno);

    expect((new Invoice())->find($invoice->id)->status)->toBe('paid_gateway');
    expect(amountMoney($user))->toBe(0.0);
});

it('reuses the record for the same amount so that a double click cannot charge twice', function () {
    $user = makeUserWithMoney(0.0);
    $invoice = amountInvoice($user, 10.0);
    $gateway = amountGateway();
    $first = $gateway->open($invoice->id, $user->id);

    expect($gateway->open($invoice->id, $user->id)->tradeno)->toBe($first->tradeno);
    expect($gateway->open($invoice->id, $user->id, 'Other')->tradeno)->not->toBe($first->tradeno);

    $gateway->postPayment($first->tradeno);

    // 已付清后再点:拒绝,而不是新开一笔再扣一次
    expect($gateway->open($invoice->id, $user->id))->toBeNull();
});
