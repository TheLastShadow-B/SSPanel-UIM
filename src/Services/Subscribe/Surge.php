<?php

declare(strict_types=1);

namespace App\Services\Subscribe;

use App\Services\Subscribe;
use App\Utils\Tools;
use function filter_var;
use function implode;
use function in_array;
use function is_array;
use function is_string;
use function json_decode;
use function mb_strpos;

final class Surge extends Base
{
    /**
     * Shadowsocks ciphers Surge accepts that the panel can hand out: every AEAD method of
     * Tools::getSsMethod() and the two AES Shadowsocks 2022 methods (Surge has no
     * 2022-blake3-chacha*). https://manual.nssurge.com/policies/shadowsocks.html
     * Nodes with methods outside this list are skipped to prevent Surge rejecting the whole config.
     */
    private const SS_CIPHER_WHITELIST = [
        'aes-128-gcm',
        'aes-192-gcm',
        'aes-256-gcm',
        'chacha20-ietf-poly1305',
        'xchacha20-ietf-poly1305',
        '2022-blake3-aes-128-gcm',
        '2022-blake3-aes-256-gcm',
    ];

    /**
     * The XTLS Vision flows Surge's VLESS accepts. https://manual.nssurge.com/policies/vless.html
     */
    private const VLESS_FLOWS = ['xtls-rprx-vision', 'xtls-rprx-vision-udp443'];

    /**
     * Region keyword priority order — first match wins when a node name hits multiple regions.
     * Each entry: region code => array of case-sensitive keywords.
     */
    private const REGION_KEYWORDS = [
        'HK' => ['HK', '香港', '🇭🇰'],
        'JP' => ['JP', '日本', '🇯🇵'],
        'US' => ['US', '美国', '🇺🇸'],
        'TW' => ['TW', '台湾', '🇹🇼'],
    ];

    /**
     * Rule-set URLs for the Apple & MS group (Surge pulls these directly).
     */
    private const APPLE_MS_RULE_SETS = [
        'DOMAIN-SET,https://nmslcf2.pages.dev/Rules/Clash/surge_apple_cdn_set,Apple & MS,extended-matching',
        'RULE-SET,https://nmslcf2.pages.dev/Rules/Clash/surge_apple_services,Apple & MS,extended-matching',
        'RULE-SET,https://nmslcf2.pages.dev/Rules/Clash/surge_microsoft_services,Apple & MS,extended-matching',
    ];

    public function getContent($user): string
    {
        $nodes_raw = Subscribe::getSubscribeNodes($user);

        [$proxy_lines, $node_names] = $this->buildProxies($user, $nodes_raw);
        $regions = $this->classifyNodesByRegion($node_names);
        $proxy_group_lines = $this->buildProxyGroups($regions);
        $rule_lines = $this->buildRules();
        $general_lines = $this->buildGeneral();

        $sections = [];
        $sections[] = '#!MANAGED-CONFIG ' . Subscribe::getUniversalSubLink($user) . '/surge interval=43200 strict=true';
        $sections[] = '';
        $sections[] = '[General]';
        $sections[] = implode("\n", $general_lines);
        $sections[] = '';
        $sections[] = '[Proxy]';
        $sections[] = implode("\n", $proxy_lines);
        $sections[] = '';
        $sections[] = '[Proxy Group]';
        $sections[] = implode("\n", $proxy_group_lines);
        $sections[] = '';
        $sections[] = '[Rule]';
        $sections[] = implode("\n", $rule_lines);
        $sections[] = '';

        return implode("\n", $sections);
    }

    /**
     * Build Surge [Proxy] section lines.
     *
     * @return array{0: list<string>, 1: list<string>} [proxy_lines, node_names_in_order]
     */
    private function buildProxies($user, $nodes_raw): array
    {
        $lines = [];
        $names = [];

        foreach ($nodes_raw as $node_raw) {
            // `?? []` 只挡 null。json_decode('123', true) 返回 int(123),而
            // build*Line() 的形参都是 typed array,strict_types 下会抛 TypeError。
            // DB 的 CHECK (json_valid(...)) 也挡不住:JSON_VALID('123') 为 1。
            $decoded_custom_config = json_decode((string) $node_raw->custom_config, true);
            $node_custom_config = is_array($decoded_custom_config) ? $decoded_custom_config : [];
            $line = null;

            switch ((int) $node_raw->sort) {
                case 0:
                    $line = $this->buildShadowsocksLine($user, $node_raw, $node_custom_config);
                    break;
                case 1:
                    $line = $this->buildShadowsocks2022Line($user, $node_raw, $node_custom_config);
                    break;
                case 2:
                    $line = $this->buildTuicLine($user, $node_raw, $node_custom_config);
                    break;
                case 11:
                    $line = $this->buildVmessLine($user, $node_raw, $node_custom_config);
                    break;
                case 12:
                    $line = $this->buildVlessLine($user, $node_raw, $node_custom_config);
                    break;
                case 14:
                    $line = $this->buildTrojanLine($user, $node_raw, $node_custom_config);
                    break;
                case 15:
                    $line = $this->buildHysteria2Line($user, $node_raw, $node_custom_config);
                    break;
                default:
                    // sort=3 (WireGuard) and any other value. Surge's WireGuard policy needs a
                    // [WireGuard <name>] section with a client private key, a tunnel address and
                    // the peer's public key and endpoint, and the panel stores none of these per
                    // user (Clash and Stash emit nothing for sort=3 either).
                    $line = null;
            }

            if ($line === null) {
                continue;
            }

            $lines[] = $node_raw->name . ' = ' . $line;
            $names[] = $node_raw->name;
        }

        return [$lines, $names];
    }

    private function buildShadowsocksLine($user, $node_raw, array $custom): ?string
    {
        if (! in_array($user->method, self::SS_CIPHER_WHITELIST, true)) {
            return null;
        }

        $parts = [
            'ss',
            $node_raw->server,
            (string) $user->port,
            'encrypt-method=' . $user->method,
            'password=' . $user->passwd,
        ];

        $plugin = $custom['plugin'] ?? '';
        $plugin_option = $custom['plugin_option'] ?? $custom['plugin-opts'] ?? null;

        if ($plugin === 'obfs' || $plugin === 'obfs-local' || $plugin === 'simple-obfs') {
            $obfs_mode = null;
            $obfs_host = null;

            if (is_array($plugin_option)) {
                $obfs_mode = $plugin_option['mode'] ?? null;
                $obfs_host = $plugin_option['host'] ?? null;
            } elseif (is_string($plugin_option) && $plugin_option !== '') {
                // parse "obfs=http;obfs-host=example.com" style string
                foreach (explode(';', $plugin_option) as $pair) {
                    [$k, $v] = array_pad(explode('=', $pair, 2), 2, '');
                    if ($k === 'obfs') {
                        $obfs_mode = $v;
                    } elseif ($k === 'obfs-host') {
                        $obfs_host = $v;
                    }
                }
            }

            if ($obfs_mode !== null && ($obfs_mode === 'http' || $obfs_mode === 'tls')) {
                $parts[] = 'obfs=' . $obfs_mode;
                if ($obfs_host !== null && $obfs_host !== '') {
                    $parts[] = 'obfs-host=' . $obfs_host;
                }
            } else {
                // obfs is required but mode is unsupported — skip to avoid broken node
                return null;
            }
        }

        $udp = (bool) ($custom['udp'] ?? true);
        $parts[] = 'udp-relay=' . ($udp ? 'true' : 'false');

        return implode(', ', $parts);
    }

    private function buildShadowsocks2022Line($user, $node_raw, array $custom): ?string
    {
        $method = $custom['method'] ?? '2022-blake3-aes-128-gcm';

        if (! in_array($method, self::SS_CIPHER_WHITELIST, true)) {
            return null;
        }

        $user_pk = Tools::genSs2022UserPk($user->passwd, $method);
        if (! $user_pk) {
            return null;
        }

        $port = $custom['offset_port_user'] ?? $custom['offset_port_node'] ?? 443;
        $server_key = $custom['server_key'] ?? '';
        $password = $server_key === '' ? $user_pk : $server_key . ':' . $user_pk;
        $udp = (bool) ($custom['udp'] ?? true);

        return implode(', ', [
            'ss',
            $node_raw->server,
            (string) $port,
            'encrypt-method=' . $method,
            'password=' . $password,
            'udp-relay=' . ($udp ? 'true' : 'false'),
        ]);
    }

    /**
     * TUIC v5 (sort=2) with the same credentials and SNI as Clash and Stash: uuid is the
     * user's UUID, password the user's passwd, sni the node's `host`.
     *
     * The type is `tuic-v5`: plain `tuic` means TUIC v4 (token) on every Surge version
     * before iOS 6.0.0 / Mac 6.12.0, which only then started reading a `tuic` line with
     * a uuid as v5. ALPN is left at Surge's default `h3`, and UDP needs no parameter.
     * https://manual.nssurge.com/policies/tuic.html
     */
    private function buildTuicLine($user, $node_raw, array $custom): string
    {
        $port = $custom['offset_port_user'] ?? $custom['offset_port_node'] ?? 443;
        $sni = is_string($custom['host'] ?? null) ? $custom['host'] : '';
        $allow_insecure = filter_var($custom['allow_insecure'] ?? false, FILTER_VALIDATE_BOOLEAN);

        $parts = [
            'tuic-v5',
            $node_raw->server,
            (string) $port,
            'uuid=' . $user->uuid,
            'password=' . $user->passwd,
        ];

        if ($sni !== '') {
            $parts[] = 'sni=' . $sni;
        }
        $parts[] = 'skip-cert-verify=' . ($allow_insecure ? 'true' : 'false');

        return implode(', ', $parts);
    }

    /**
     * VMess over TCP or WebSocket / HTTPUpgrade, with or without TLS.
     * https://manual.nssurge.com/policies/vmess.html
     */
    private function buildVmessLine($user, $node_raw, array $custom): ?string
    {
        $network = $custom['network'] ?? 'tcp';

        // Surge vmess supports only tcp and ws; grpc/h2 are not native.
        if ($network === 'grpc' || $network === 'h2' || $network === 'http') {
            return null;
        }

        // HTTPUpgrade is not WebSocket: after the 101 the data carries no WebSocket
        // framing, so it needs ws-http-upgrade=true (iOS 6.0.0+ / Mac 6.12.0+). A plain
        // ws=true line would send frames the server does not expect.
        $http_upgrade = $network === 'httpupgrade';

        if ($http_upgrade) {
            $network = 'ws';
        }

        if ($network !== 'tcp' && $network !== 'ws') {
            return null;
        }

        // Xray's TCP HTTP header obfuscation has no Surge counterpart.
        if ($network === 'tcp' && ($custom['header']['type'] ?? 'none') === 'http') {
            return null;
        }

        $port = $custom['offset_port_user'] ?? $custom['offset_port_node'] ?? 443;
        $security = $custom['security'] ?? 'none';

        // Surge has REALITY for VLESS only, and no XTLS. Treated as no TLS, these nodes
        // would go out as plain lines that cannot connect.
        if ($security === 'reality' || $security === 'xtls') {
            return null;
        }

        $tls = $security === 'tls';
        $allow_insecure = (bool) ($custom['allow_insecure'] ?? false);

        // ws-headers Host extraction — prefer nested ws-opts.headers.Host, fall back to root fields
        $ws_headers_host = '';
        $ws_opts = $custom['ws-opts'] ?? $custom['ws_opts'] ?? null;
        if (is_array($ws_opts) && isset($ws_opts['headers']['Host'])) {
            $ws_headers_host = (string) $ws_opts['headers']['Host'];
        } elseif (isset($custom['header']['request']['headers']['Host'][0])) {
            $ws_headers_host = (string) $custom['header']['request']['headers']['Host'][0];
        } elseif (isset($custom['host'])) {
            $ws_headers_host = (string) $custom['host'];
        }

        $ws_path = '';
        if (is_array($ws_opts) && isset($ws_opts['path'])) {
            $ws_path = (string) $ws_opts['path'];
        } elseif (isset($custom['path'])) {
            $ws_path = (string) $custom['path'];
        }

        $sni = $custom['sni'] ?? $ws_headers_host ?? '';

        $parts = [
            'vmess',
            $node_raw->server,
            (string) $port,
            'username=' . $user->uuid,
            // Surge defaults to the legacy (MD5) VMess header, which Xray-core removed in
            // v1.8.3; the backend only accepts the AEAD header. alterId is always 0 here.
            'vmess-aead=true',
        ];

        if ($network === 'ws') {
            $parts[] = 'ws=true';
            if ($http_upgrade) {
                $parts[] = 'ws-http-upgrade=true';
            }
            if ($ws_path !== '') {
                $parts[] = 'ws-path=' . $ws_path;
            }
            if ($ws_headers_host !== '') {
                $parts[] = 'ws-headers=Host:' . $ws_headers_host;
            }
        } else {
            $parts[] = 'ws=false';
        }

        $parts[] = 'tls=' . ($tls ? 'true' : 'false');
        if ($tls) {
            if ($sni !== '') {
                $parts[] = 'sni=' . $sni;
            }
            $parts[] = 'skip-cert-verify=' . ($allow_insecure ? 'true' : 'false');
        }

        $udp = (bool) ($custom['udp'] ?? true);
        $parts[] = 'udp-relay=' . ($udp ? 'true' : 'false');

        return implode(', ', $parts);
    }

    /**
     * VLESS (Surge iOS 6.0.0+ / Mac 6.12.0+).
     *
     * Supported: RAW(TCP) with none/TLS/REALITY, WebSocket and HTTPUpgrade with
     * none/TLS, gRPC with TLS/REALITY. XTLS Vision only rides RAW with TLS or
     * REALITY here (Surge allows it elsewhere only with VLESS Encryption, which
     * the panel does not configure). UDP goes over XUDP with no parameter.
     *
     * client-fingerprint is left out: Surge's values (auto/apple-26/chromium-155)
     * do not map onto Xray's, and the key needs iOS 6.1.0+ / Mac 6.13.0+.
     */
    private function buildVlessLine($user, $node_raw, array $custom): ?string
    {
        $port = $custom['offset_port_user'] ?? $custom['offset_port_node'] ?? 443;
        $security = $custom['security'] ?? 'none';
        $network = $custom['network'] ?? 'tcp';
        $host = $custom['header']['request']['headers']['Host'][0] ?? $custom['host'] ?? '';
        $flow = (string) ($custom['flow'] ?? '');
        $allow_insecure = filter_var($custom['allow_insecure'] ?? false, FILTER_VALIDATE_BOOLEAN);

        $is_reality = $security === 'reality';
        $is_tls = $security === 'tls' || $security === 'xtls';

        if (! $is_reality && ! $is_tls && $security !== 'none') {
            return null;
        }

        $parts = [
            'vless',
            $node_raw->server,
            (string) $port,
            'username=' . $user->uuid,
        ];

        switch ($network) {
            case 'tcp':
                // Xray's TCP HTTP header obfuscation has no Surge counterpart.
                if (($custom['header']['type'] ?? 'none') === 'http') {
                    return null;
                }
                break;
            case 'ws':
            case 'httpupgrade':
                if ($is_reality) {
                    return null;
                }
                $parts[] = 'ws=true';
                if ($network === 'httpupgrade') {
                    $parts[] = 'ws-http-upgrade=true';
                }
                $ws_opts = $custom['ws-opts'] ?? $custom['ws_opts'] ?? null;
                $ws_path = is_array($ws_opts) && isset($ws_opts['path'])
                    ? (string) $ws_opts['path']
                    : (string) ($custom['path'] ?? '');
                $ws_host = is_array($ws_opts) && isset($ws_opts['headers']['Host'])
                    ? (string) $ws_opts['headers']['Host']
                    : (string) $host;
                if ($ws_path !== '') {
                    $parts[] = 'ws-path=' . $ws_path;
                }
                if ($ws_host !== '') {
                    $parts[] = 'ws-headers=Host:' . $ws_host;
                }
                break;
            case 'grpc':
                if (! $is_reality && ! $is_tls) {
                    return null;
                }
                $parts[] = 'grpc=true';
                $grpc_opts = $custom['grpc-opts'] ?? $custom['grpc_opts'] ?? null;
                $service_name = is_array($grpc_opts)
                    ? (string) ($grpc_opts['grpc-service-name'] ?? $grpc_opts['serviceName'] ?? '')
                    : (string) ($custom['servicename'] ?? '');
                if ($service_name !== '') {
                    $parts[] = 'grpc-service-name=' . $service_name;
                }
                break;
            default:
                // h2 / kcp / quic / xhttp: not generated for Surge.
                return null;
        }

        // Vision needs TLS 1.3 on RAW; on any other transport Surge would need
        // VLESS Encryption, so drop the flow rather than emit a broken line.
        if ($flow !== '' && $network === 'tcp' && ($is_tls || $is_reality)) {
            // Surge knows only the Vision flows; the server would refuse the user
            // without the flow it was configured with, so leave the node out.
            if (! in_array($flow, self::VLESS_FLOWS, true)) {
                return null;
            }
            $parts[] = 'flow=' . $flow;
        }

        if ($is_reality) {
            $reality = $custom['reality-opts'] ?? [];
            $reality = is_array($reality) ? $reality : [];

            $public_key = Tools::genRealityPublicKey((string) ($reality['private_key'] ?? ''));
            if ($public_key === '') {
                $public_key = (string) ($reality['public_key'] ?? '');
            }
            if ($public_key === '') {
                return null;
            }

            $sni = (string) ($reality['server_names'][0] ?? $host);
            if ($sni !== '') {
                $parts[] = 'sni=' . $sni;
            }
            // reality-public-key implies TLS; skip-cert-verify does not apply.
            $parts[] = 'reality-public-key=' . $public_key;
            $short_id = (string) ($reality['short_ids'][0] ?? '');
            if ($short_id !== '') {
                $parts[] = 'reality-short-id=' . $short_id;
            }
        } elseif ($is_tls) {
            $parts[] = 'tls=true';
            if ($host !== '') {
                $parts[] = 'sni=' . $host;
            }
            $parts[] = 'skip-cert-verify=' . ($allow_insecure ? 'true' : 'false');
        }

        return implode(', ', $parts);
    }

    /**
     * Trojan over TCP or WebSocket / HTTPUpgrade. https://manual.nssurge.com/policies/trojan.html
     */
    private function buildTrojanLine($user, $node_raw, array $custom): ?string
    {
        $network = $custom['header']['type'] ?? $custom['network'] ?? 'tcp';

        if ($network === 'grpc' || $network === 'h2') {
            return null;
        }
        // HTTPUpgrade needs ws-http-upgrade=true, as for VMess.
        $http_upgrade = $network === 'httpupgrade';
        if ($http_upgrade) {
            $network = 'ws';
        }
        if ($network !== 'tcp' && $network !== 'ws') {
            return null;
        }

        $port = $custom['offset_port_user'] ?? $custom['offset_port_node'] ?? 443;
        $sni = $custom['host'] ?? $custom['sni'] ?? '';
        $allow_insecure = (bool) ($custom['allow_insecure'] ?? false);

        $parts = [
            'trojan',
            $node_raw->server,
            (string) $port,
            'password=' . $user->uuid,
        ];

        if ($sni !== '') {
            $parts[] = 'sni=' . $sni;
        }
        $parts[] = 'skip-cert-verify=' . ($allow_insecure ? 'true' : 'false');

        if ($network === 'ws') {
            $parts[] = 'ws=true';
            if ($http_upgrade) {
                $parts[] = 'ws-http-upgrade=true';
            }
            $ws_opts = $custom['ws-opts'] ?? $custom['ws_opts'] ?? null;
            if (is_array($ws_opts) && isset($ws_opts['path'])) {
                $parts[] = 'ws-path=' . $ws_opts['path'];
            }
            if (is_array($ws_opts) && isset($ws_opts['headers']['Host'])) {
                $parts[] = 'ws-headers=Host:' . $ws_opts['headers']['Host'];
            }
        }

        $udp = (bool) ($custom['udp'] ?? true);
        $parts[] = 'udp-relay=' . ($udp ? 'true' : 'false');

        return implode(', ', $parts);
    }

    private function buildHysteria2Line($user, $node_raw, array $custom): ?string
    {
        $port = $custom['offset_port_user'] ?? $custom['offset_port_node'] ?? 443;
        $sni = $custom['host'] ?? '';
        $allow_insecure = (bool) ($custom['allow_insecure'] ?? false);

        $hy2_opts = $custom['Hy2Opts'] ?? [];
        $down_mbps = (int) ($hy2_opts['down_mbps'] ?? 0);
        $obfs = $hy2_opts['obfs'] ?? '';
        $obfs_password = $hy2_opts['obfs_password'] ?? '';

        $parts = [
            'hysteria2',
            $node_raw->server,
            (string) $port,
            'password=' . $user->passwd,
        ];

        if ($obfs !== '' && $obfs_password !== '') {
            // Surge names each obfuscation with its own parameter rather than an
            // `obfs` type field, and the two are mutually exclusive.
            //
            // Availability differs by version: gecko-password is iOS 5.20.0+ /
            // Mac 6.7.0+, and the manual tags salamander-password Mac 6.4.3+ with no
            // iOS version. Surge iOS 6 takes Salamander too (its share-link import
            // maps obfs=salamander to it); the first iOS 5 release that does is not
            // documented. https://manual.nssurge.com/policies/hysteria2.html
            //
            // Surge takes no fragment bounds; it follows whatever the server sends.
            $obfs_param = match ($obfs) {
                'salamander' => 'salamander-password',
                'gecko' => 'gecko-password',
                // Anything else would leave the node unable to connect. Emitting a
                // line Surge cannot honour is worse than omitting the node.
                default => null,
            };
            if ($obfs_param === null) {
                return null;
            }
            $parts[] = $obfs_param . '=' . $obfs_password;
        }

        if ($down_mbps > 0) {
            $parts[] = 'download-bandwidth=' . $down_mbps;
        }

        $hop_ports = str_replace(' ', '', (string) ($hy2_opts['hop_ports'] ?? ''));
        if ($hop_ports !== '') {
            // Surge 的 port-hopping 用分号分隔多段；设置后主端口不再参与连接
            $parts[] = 'port-hopping="' . str_replace(',', ';', $hop_ports) . '"';
            $parts[] = 'port-hopping-interval=' . max(5, (int) ($hy2_opts['hop_interval'] ?? 30));
        }

        if ($sni !== '') {
            $parts[] = 'sni=' . $sni;
        }
        $parts[] = 'skip-cert-verify=' . ($allow_insecure ? 'true' : 'false');

        return implode(', ', $parts);
    }

    /**
     * Classify node names into regional buckets. Priority: HK > JP > US > TW, first-match-wins.
     *
     * @param list<string> $names
     * @return array<string, list<string>>
     */
    private function classifyNodesByRegion(array $names): array
    {
        $regions = ['HK' => [], 'JP' => [], 'US' => [], 'TW' => []];

        foreach ($names as $name) {
            foreach (self::REGION_KEYWORDS as $region => $keywords) {
                foreach ($keywords as $keyword) {
                    if (mb_strpos($name, $keyword, 0, 'UTF-8') !== false) {
                        $regions[$region][] = $name;
                        continue 3;
                    }
                }
            }
        }

        return $regions;
    }

    /**
     * Build [Proxy Group] lines with region grouping, priority fallbacks, and empty-group handling.
     *
     * @param array<string, list<string>> $regions
     * @return list<string>
     */
    private function buildProxyGroups(array $regions): array
    {
        // Regional groups — empty region falls back to DIRECT so Surge never references an empty group.
        $region_lines = [];
        foreach (['HK', 'JP', 'US', 'TW'] as $region) {
            $members = $regions[$region] === [] ? ['DIRECT'] : $regions[$region];
            $region_lines[] = $region . ' = select, ' . implode(', ', $members);
        }

        // Global — dynamic membership, only includes regions with at least one real node.
        $global_members = [];
        foreach (['HK', 'US', 'JP', 'TW'] as $region) {
            if ($regions[$region] !== []) {
                $global_members[] = $region;
            }
        }
        if ($global_members === []) {
            $global_members = ['DIRECT'];
        }

        // AI Services — US + JP only. Without either, keep the default route:
        // DIRECT would send AI traffic out unproxied.
        $ai_members = [];
        if ($regions['US'] !== []) {
            $ai_members[] = 'US';
        }
        if ($regions['JP'] !== []) {
            $ai_members[] = 'JP';
        }
        if ($ai_members === []) {
            $ai_members = ['Default Routing'];
        }

        // Emit order: Default Routing first, Global second, then regional groups,
        // Apple & MS, and AI Services. Surge resolves references across the whole
        // section, so citing Global / regions defined further down is fine.
        $lines = [];
        $lines[] = 'Default Routing = select, Global, DIRECT, REJECT';
        $lines[] = 'Global = select, ' . implode(', ', $global_members);
        foreach ($region_lines as $region_line) {
            $lines[] = $region_line;
        }
        $lines[] = 'Apple & MS = select, Default Routing, Global, DIRECT';
        $lines[] = 'AI Services = select, ' . implode(', ', $ai_members);

        return $lines;
    }

    /**
     * Build [Rule] lines. Uses Surge-native RULE-SET / DOMAIN-SET remote subscriptions.
     *
     * @return list<string>
     */
    private function buildRules(): array
    {
        // AI rules come from config/appprofile.php and go first: the Apple sets
        // below also cover gateway.icloud.com and other Apple Intelligence hosts.
        $ai_rules = array_filter(
            $_ENV['Surge_Rules'] ?? [],
            static fn (string $rule): bool => str_ends_with($rule, ',AI Services')
        );
        $lines = [...array_values($ai_rules), ...self::APPLE_MS_RULE_SETS];

        $lines[] = 'GEOIP,CN,DIRECT,no-resolve';
        $lines[] = 'FINAL,Default Routing,dns-failed';

        return $lines;
    }

    /**
     * Minimal [General] defaults. Extracted into its own method so admin-side customization
     * (e.g., reading $_ENV['Surge_Config']) can be added later without touching other sections.
     *
     * @return list<string>
     */
    private function buildGeneral(): array
    {
        return [
            // DNS
            'dns-server = system, 223.5.5.5, 119.29.29.29',
            'encrypted-dns-server = https://doh.pub/dns-query',
            'hijack-dns = 8.8.8.8:53, 8.8.4.4:53',

            // Domains that must resolve to real IPs (gaming / STUN / captive portal).
            'always-real-ip = *.lan, *.local, *.msftncsi.com, *.msftconnecttest.com, *.srv.nintendo.net, *.stun.playstation.net, *.xboxlive.com, *.battle.net, *.battlenet.com, *.battlenet.com.cn, *.blzstatic.cn, stun.cloudflare.com, stun.miwifi.com, turn.cloudflare.com, xbox.*.microsoft.com',

            // System-level bypass (Surge does not see this traffic).
            'skip-proxy = 127.0.0.1, 192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, 100.64.0.0/10, 169.254.0.0/16, 224.0.0.0/4, localhost, *.local',
            'exclude-simple-hostnames = true',

            // Connectivity tests.
            'internet-test-url = http://www.apple.com/library/test/success.html',
            'proxy-test-url = http://cp.cloudflare.com/generate_204',
            'proxy-test-udp = apple.com@172.64.36.1',
            'test-timeout = 5',

            // Network features.
            'udp-priority = true',
            'ipv6 = true',
            'ipv6-vif = auto',
            'auto-suspend = false',

            // iOS Surge 5 specific.
            'compatibility-mode = 5',
            'hybrid = true',

            // Misc.
            'allow-wifi-access = false',
            'loglevel = notify',
        ];
    }
}
