<?php

declare(strict_types=1);

namespace App\Services\Subscribe;

use Illuminate\Support\Collection;
use function array_combine;
use function array_filter;
use function array_is_list;
use function array_key_exists;
use function array_keys;
use function array_map;
use function count;
use function in_array;
use function is_array;
use function is_int;
use function is_numeric;
use function is_string;
use function json_decode;
use function range;
use function strcasecmp;
use function trim;
use const ARRAY_FILTER_USE_BOTH;

/**
 * Spreads users over relay entries: a node whose address is the shared entry domain
 * is handed out with the domain of the user's entry group instead.
 */
final class EntryGroup
{
    // user.entry_group is an unsigned TINYINT; 0 means "assign automatically"
    private const MAX_GROUP = 255;

    /**
     * @return array<int, string> group number => entry domain
     */
    public static function domains(): array
    {
        $domains = $_ENV['entry_group_domains'] ?? [];

        if (! is_array($domains) || $domains === []) {
            return [];
        }

        // A plain list ['a', 'b'] would put its first domain in group 0, which is not a group: number it from 1
        if (array_is_list($domains)) {
            $domains = array_combine(range(1, count($domains)), $domains);
        }

        $domains = array_filter(
            $domains,
            static fn ($domain, $group): bool => is_int($group) && $group > 0 && $group <= self::MAX_GROUP
                && self::named($domain),
            ARRAY_FILTER_USE_BOTH
        );

        return array_map(trim(...), $domains);
    }

    /**
     * The group picked by an admin, or one derived from the user id. Null when the feature is off.
     */
    public static function groupOf($user): ?int
    {
        $domains = self::domains();

        if (self::sharedDomain() === '' || $domains === []) {
            return null;
        }

        $picked = (int) ($user->entry_group ?? 0);

        // A picked group that was removed from the config falls back to the automatic one
        if (isset($domains[$picked])) {
            return $picked;
        }

        $groups = array_keys($domains);

        return $groups[(int) $user->id % count($groups)];
    }

    /**
     * What the admin user form should store: null leaves the stored value alone.
     *
     * The column does not exist until the migration has run, so nothing is written before that.
     * Only 0, a configured group or the value already stored are accepted, which keeps a pick
     * for a group that is missing from the config right now.
     */
    public static function pickToStore(mixed $param, $user): ?int
    {
        if (! self::columnReady($user) || ! is_numeric($param)) {
            return null;
        }

        $pick = (int) $param;

        if ($pick === 0 || $pick === (int) $user->entry_group || isset(self::domains()[$pick])) {
            return $pick;
        }

        return null;
    }

    /**
     * Sets the admin's pick on the user when pickToStore() accepts it, and leaves it alone otherwise.
     */
    public static function applyPick($user, mixed $param): void
    {
        $pick = self::pickToStore($param, $user);

        if ($pick !== null) {
            $user->entry_group = $pick;
        }
    }

    /**
     * False until the migration has added user.entry_group.
     */
    public static function columnReady($user): bool
    {
        return array_key_exists('entry_group', $user->getAttributes());
    }

    /**
     * Works on copies: the stored node keeps the shared domain, which older subscriptions still use.
     */
    public static function apply(Collection $nodes, $user): Collection
    {
        $shared = self::sharedDomain();
        $group = self::groupOf($user);

        if ($group === null) {
            return $nodes;
        }

        $domain = self::domains()[$group];

        return $nodes->map(static function ($node) use ($shared, $domain) {
            if (strcasecmp((string) $node->server, $shared) !== 0 || ! self::onlyAddressChanges($node)) {
                return $node;
            }

            $copy = clone $node;
            $copy->server = $domain;

            return $copy;
        });
    }

    /**
     * True when swapping the address changes nothing but the IP the client dials.
     *
     * Clients fall back to the address for the TLS name (SNI, certificate check) and for the
     * WebSocket / HTTP Host when the node leaves those empty, and Clash, Stash and Surge each
     * read them from different fields. Moving such a node would make its handshake depend on
     * the group domain being on the backend's certificate, so it keeps the shared domain,
     * which still reaches every entry. The checks below mirror how each generator picks the name.
     */
    private static function onlyAddressChanges($node): bool
    {
        $custom = json_decode((string) $node->custom_config, true);
        $custom = is_array($custom) ? $custom : [];

        switch ((int) $node->sort) {
            case 0:
                // simple-obfs sends the address as its Host when obfs-host is empty
                return ($custom['plugin'] ?? '') === '';
            case 1:
                return true;
            case 2:
            case 15:
                // TUIC and Hysteria 2 (TLS over QUIC): every generator uses `host` as the SNI
                return self::named($custom['host'] ?? null);
            case 14:
                // Trojan: `host` in Clash and Stash, `host ?? sni` in Surge
                $network = $custom['header']['type'] ?? $custom['network'] ?? 'tcp';

                return in_array($network, ['', 'tcp', 'none'], true) && self::named($custom['host'] ?? null);
            case 11:
            case 12:
                return self::vmessOrVlessOverTcpIsSafe((int) $node->sort, $custom);
            default:
                return false;
        }
    }

    private static function vmessOrVlessOverTcpIsSafe(int $sort, array $custom): bool
    {
        $network = $custom['network'] ?? 'tcp';
        $header = $custom['header']['type'] ?? 'none';

        // WebSocket, HTTP/2, gRPC and HTTP headers carry a Host or authority taken from the address
        if (! in_array($network, ['', 'tcp'], true) || $header !== 'none') {
            return false;
        }

        $security = $custom['security'] ?? 'none';

        // All three formats send server_names[0] as the REALITY server name
        if ($sort === 12 && $security === 'reality') {
            return self::named($custom['reality-opts']['server_names'][0] ?? null);
        }

        // Clash, Stash and Surge turn on TLS for VMess only with `tls`, for VLESS also with `xtls`
        // (Surge leaves VMess with `xtls` or `reality` out instead of sending it without TLS)
        $tls = $sort === 11 ? $security === 'tls' : in_array($security, ['tls', 'xtls'], true);

        if (! $tls) {
            return true;
        }

        // Clash, Stash and Surge VLESS: servername / sni = header Host, else host (`??` keeps an empty string)
        $clash_name = $custom['header']['request']['headers']['Host'][0] ?? $custom['host'] ?? null;

        if (! self::named($clash_name)) {
            return false;
        }

        if ($sort === 12) {
            return true;
        }

        // Surge VMess: sni, else the ws-opts Host, header Host or host, whichever is set first (even if empty)
        $ws_opts = $custom['ws-opts'] ?? $custom['ws_opts'] ?? null;

        if (is_array($ws_opts) && isset($ws_opts['headers']['Host'])) {
            $surge_host = $ws_opts['headers']['Host'];
        } elseif (isset($custom['header']['request']['headers']['Host'][0])) {
            $surge_host = $custom['header']['request']['headers']['Host'][0];
        } else {
            $surge_host = $custom['host'] ?? null;
        }

        return self::named($custom['sni'] ?? $surge_host);
    }

    private static function named(mixed $value): bool
    {
        return is_string($value) && trim($value) !== '';
    }

    private static function sharedDomain(): string
    {
        $shared = $_ENV['entry_shared_domain'] ?? '';

        return is_string($shared) ? trim($shared) : '';
    }
}
