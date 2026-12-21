<?php

declare(strict_types=1);

namespace App\Services;

use App\Models\Link;
use App\Models\Node;
use App\Services\Subscribe\Clash;
use App\Services\Subscribe\Cmfa;
use App\Services\Subscribe\EntryGroup;
use App\Services\Subscribe\Hako;
use App\Services\Subscribe\Json;
use App\Services\Subscribe\Stash;
use App\Services\Subscribe\Surge;
use App\Utils\Tools;
use Illuminate\Support\Collection;

final class Subscribe
{
    public static function getUniversalSubLink($user): string
    {
        $userid = $user->id;
        $token = (new Link())->where('userid', $userid)->first();

        if ($token === null) {
            $token = new Link();
            $token->userid = $userid;
            $token->token = Tools::genSubToken();
            $token->save();
        }

        return $_ENV['subUrl'] . '/sub/' . $token->token;
    }

    public static function getUserNodes($user, bool $show_all_nodes = false): Collection
    {
        $query = Node::query();
        $query->where('type', 1);

        if (! $show_all_nodes) {
            $query->where('node_class', '<=', $user->class);
        }

        if (! $user->is_admin) {
            $group = ($user->node_group !== 0 ? [0, $user->node_group] : [0]);
            $query->whereIn('node_group', $group);
        }

        return $query->where(static function ($query): void {
            $query->where('node_bandwidth_limit', '=', 0)->orWhereRaw('node_bandwidth < node_bandwidth_limit');
        })->orderBy('node_class')
            ->orderBy('name')
            ->get();
    }

    /**
     * The user's nodes as written into a subscription: relayed nodes point at the user's entry group.
     */
    public static function getSubscribeNodes($user): Collection
    {
        return EntryGroup::apply(self::getUserNodes($user), $user);
    }

    public static function getContent($user, string $type): string
    {
        return self::getClient($type)->getContent($user);
    }

    public static function getClient(string $type): Json|Clash|Cmfa|Hako|Stash|Surge
    {
        return match ($type) {
            'clash' => new Clash(),
            'cmfa' => new Cmfa(),
            'calsh-hako' => new Hako(),
            'stash' => new Stash(),
            'surge' => new Surge(),
            default => new Json(),
        };
    }
}
