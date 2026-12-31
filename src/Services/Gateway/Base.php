<?php

declare(strict_types=1);

namespace App\Services\Gateway;

use App\Models\Config;
use App\Models\Invoice;
use App\Models\Paylist;
use App\Models\User;
use App\Models\UserMoneyLog;
use App\Services\DB;
use App\Services\OrderActivation;
use App\Services\Reward;
use App\Utils\Tools;
use Psr\Http\Message\ResponseInterface;
use Slim\Http\Response;
use Slim\Http\ServerRequest;
use voku\helper\AntiXSS;
use function bcadd;
use function bccomp;
use function bcsub;
use function get_called_class;
use function in_array;
use function json_decode;
use function time;

abstract class Base
{
    protected AntiXSS $antiXss;

    abstract public function purchase(ServerRequest $request, Response $response, array $args): ResponseInterface;

    abstract public function notify(ServerRequest $request, Response $response, array $args): ResponseInterface;

    /**
     * 支付网关的 codeName
     */
    abstract public static function _name(): string;

    /**
     * 是否启用支付网关
     */
    abstract public static function _enable(): bool;

    /**
     * 显示给用户的名称
     */
    abstract public static function _readableName(): string;

    public function getReturnHTML(ServerRequest $request, Response $response, array $args): ResponseInterface
    {
        return $response->write('ok');
    }

    abstract public static function getPurchaseHTML(): string;

    public function postPayment(string $trade_no): void
    {
        $attempt = (new Paylist())->where('tradeno', $trade_no)->first();

        if ($attempt === null) {
            return;
        }

        /** @var Invoice|null $invoice */
        $invoice = null;

        $settled = (bool) DB::transaction(static function () use ($attempt, &$invoice): bool {
            // 锁顺序:账单 -> 支付记录 -> 用户,与余额支付一致
            $invoice = (new Invoice())->where('id', $attempt->invoice_id)->lockForUpdate()->first();
            $paylist = (new Paylist())->where('id', $attempt->id)->lockForUpdate()->first();

            // 每笔支付只入账一次,网关重复通知时不再动钱
            if ($paylist === null || (int) $paylist->status !== 0) {
                return false;
            }

            $paylist->datetime = time();
            $paylist->status = 1;
            $paylist->save();

            $total = (string) $paylist->total;

            // 账单已不收款(已付清/已取消/扣卡中),或实付不足以结清:钱已收到,全额转入余额
            if ($invoice === null || ! $invoice->acceptsPayment() || bccomp($total, (string) $invoice->price, 2) < 0) {
                self::creditBalance(
                    (int) $paylist->userid,
                    $total,
                    '账单 #' . $paylist->invoice_id . ' 未能结清，支付金额转入余额'
                );

                return false;
            }

            $invoice->status = 'paid_gateway';
            $invoice->update_time = time();
            $invoice->pay_time = time();
            $invoice->save();

            $excess = bcsub($total, (string) $invoice->price, 2);

            if (bccomp($excess, '0', 2) > 0) {
                self::creditBalance((int) $paylist->userid, $excess, '超额支付账单 #' . $invoice->id);
            }

            return true;
        }, 3);

        if ($settled && Config::obtain('invite_mode') === 'reward') {
            $user = (new User())->find($attempt->userid);

            if ($user !== null && $user->ref_by > 0) {
                Reward::issuePaybackReward($user->id, $user->ref_by, $invoice->price, $invoice->id);
            }
        }

        // 回调即时激活:账单已结清则同步激活订单(幂等,5 分钟 cron 仍兜底)。
        // 网关重复投递安全:tryActivate 行锁 + 状态复查,只成功一次。
        // 任何激活异常都不得让回调 500(账单已结清,网关会无限重试同一笔),
        // 事务已回滚,订单留在 cron 可处理状态 —— 镜像 Stripe::notify 对空 trade_no
        // 的 no-op 防御(TypeError -> 500 -> retry loop)。tryActivateQuietly 内部
        // 吞掉一切异常,静默降级为「交由 cron/人工兜底」。
        if ($invoice !== null && $invoice->order_id !== null) {
            OrderActivation::tryActivateQuietly((int) $invoice->order_id);
        }
    }

    public static function generateGuid(): string
    {
        return Tools::genRandomChar();
    }

    /**
     * 为账单准备一条待支付记录,向网关收取的金额必须取自它的 total。
     *
     * 记录金额与实收金额一旦不同,差额就会被当成超额支付退进余额,所以只有同一用户、
     * 同一网关、同一金额的未支付记录才会复用。复用本身不能省:Stripe 的幂等键锚定
     * tradeno,连点两次若各拿到新 tradeno 就会扣两次卡。
     *
     * @return Paylist|null null = 账单不存在或当前不可收款
     */
    protected static function openPaylist(mixed $invoice_id, int $user_id, string $gateway): ?Paylist
    {
        return DB::transaction(static function () use ($invoice_id, $user_id, $gateway): ?Paylist {
            $invoice = (new Invoice())->where('id', $invoice_id)->lockForUpdate()->first();

            if ($invoice === null || ! $invoice->acceptsPayment()) {
                return null;
            }

            $paylist = (new Paylist())->where('invoice_id', $invoice->id)
                ->where('userid', $user_id)
                ->where('gateway', $gateway)
                ->where('status', 0)
                ->where('total', $invoice->price)
                ->orderBy('id', 'desc')
                ->first();

            if ($paylist === null) {
                $paylist = new Paylist();
                $paylist->userid = $user_id;
                $paylist->total = $invoice->price;
                $paylist->invoice_id = $invoice->id;
                $paylist->tradeno = self::generateGuid();
                $paylist->gateway = $gateway;
                $paylist->save();
            }

            return $paylist;
        }, 3);
    }

    protected static function notPayable(Response $response): ResponseInterface
    {
        return $response->withJson([
            'ret' => 0,
            'msg' => '该账单当前状态不支持支付',
        ]);
    }

    protected static function getCallbackUrl(): string
    {
        return $_ENV['baseUrl'] . '/payment/notify/' . get_called_class()::_name();
    }

    protected static function getUserReturnUrl(): string
    {
        return $_ENV['baseUrl'] . '/user/payment/return/' . get_called_class()::_name();
    }

    protected static function getActiveGateway(string $key): bool
    {
        $payment_gateways = (new Config())->where('item', 'payment_gateway')->first();
        $active_gateways = json_decode($payment_gateways->value);

        if (in_array($key, $active_gateways)) {
            return true;
        }

        return false;
    }

    /**
     * 须在事务内调用:锁住用户行后加余额并记账
     */
    private static function creditBalance(int $user_id, string $amount, string $remark): void
    {
        $user = (new User())->where('id', $user_id)->lockForUpdate()->first();

        if ($user === null) {
            return;
        }

        $money_before = (string) $user->money;
        $user->money = bcadd($money_before, $amount, 2);
        $user->save();

        (new UserMoneyLog())->add(
            (int) $user->id,
            (float) $money_before,
            (float) $user->money,
            (float) $amount,
            $remark
        );
    }
}
