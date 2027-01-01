<?php

declare(strict_types=1);

use App\Services\Subscribe\Surge;

// The AI rules are inlined in every template so they work without any rule download.
// These tests keep the copies identical and ahead of the broader region rules.
$aiRuleSets = static function (): array {
    $before = $_ENV;
    try {
        require BASE_PATH . '/config/appprofile.example.php';
        $sets = ['example' => $_ENV['Clash_Group_Config']['rules']];
        require BASE_PATH . '/config/clash-verge.php';
        $sets['clash-verge'] = $_ENV['Clash_Group_Config']['rules'];
        require BASE_PATH . '/config/appprofile.php';
        $sets['stash'] = $_ENV['Stash_Group_Config']['rules'];
        $sets['surge'] = $_ENV['Surge_Rules'];
        $sets['cmfa'] = (require BASE_PATH . '/config/cmfa.php')['rules'];
        $sets['hako'] = (require BASE_PATH . '/config/hako.php')['rules'];

        return $sets;
    } finally {
        $_ENV = $before;
    }
};

$isAiRule = static fn (string $rule): bool => str_ends_with($rule, ',AI Services');

// First domain rule that matches, as the clients evaluate it. Remote sets are ignored.
$matchDomain = static function (array $rules, string $host): ?string {
    foreach ($rules as $rule) {
        [$type, $value, $target] = [...explode(',', $rule), '', ''];
        $hit = match ($type) {
            'DOMAIN' => $host === $value,
            'DOMAIN-SUFFIX' => $host === $value || str_ends_with($host, '.' . $value),
            'DOMAIN-KEYWORD' => str_contains($host, $value),
            default => false,
        };
        if ($hit) {
            return $target;
        }
    }

    return null;
};

it('keeps the AI rules identical and free of duplicates in every template', function () use ($aiRuleSets, $isAiRule) {
    $sets = array_map(static fn (array $rules): array => array_values(array_filter($rules, $isAiRule)), $aiRuleSets());

    expect($sets['cmfa'])->not->toBeEmpty()
        ->and(array_unique($sets['cmfa']))->toBe($sets['cmfa']);
    foreach ($sets as $rules) {
        expect($rules)->toBe($sets['cmfa']);
    }
});

it('places the AI rules before the Google, Apple, Microsoft and mainland rules', function () use ($aiRuleSets, $isAiRule) {
    foreach ($aiRuleSets() as $rules) {
        $lastAi = max(array_keys(array_filter($rules, $isAiRule)));
        $broad = array_keys(array_filter(
            $rules,
            static fn (string $rule): bool => preg_match('/^(GEOSITE|GEOIP|RULE-SET|DOMAIN-SET),.*(google|apple|microsoft|cn)/i', $rule) === 1
        ));

        expect($broad)->not->toBeEmpty()
            ->and(min($broad))->toBeGreaterThan($lastAi);
    }
});

it('routes AI hosts to AI Services and leaves ordinary hosts alone', function () use ($aiRuleSets, $matchDomain) {
    $aiHosts = [
        'chatgpt.com', 'ws.chatgpt.com', 'android.chat.openai.com', 'ios.chat.openai.com', 'auth.openai.com',
        'persistent.oaistatic.com', 'files.oaiusercontent.com', 'ab.oaistatsig.com', 'chatgpt.livekit.cloud',
        'claude.ai', 'api.anthropic.com', 'www.claudeusercontent.com', 'gemini.google.com', 'aistudio.google.com',
        'generativelanguage.googleapis.com', 'notebooklm.google.com', 'copilot.microsoft.com',
        'api.githubcopilot.com', 'api2.cursor.sh', 'grok.com', 'www.perplexity.ai', 'openrouter.ai',
        'x.com', 'grok.x.com', 'api.x.com', 'twitter.com', 'pbs.twimg.com', 'video.twimg.com', 't.co', 'abs.twimg.com',
    ];
    $otherHosts = [
        'www.google.com', 'accounts.google.com', 'play.googleapis.com', 'www.gstatic.com', 'github.com',
        'www.microsoft.com', 'www.apple.com', 'www.netflix.com', 'www.fedex.com', 'other.livekit.cloud', 'www.baidu.com',
    ];
    foreach ($aiRuleSets() as $rules) {
        foreach ($aiHosts as $host) {
            expect($matchDomain($rules, $host))->toBe('AI Services', $host);
        }
        foreach ($otherHosts as $host) {
            expect($matchDomain($rules, $host))->not->toBe('AI Services', $host);
        }
    }
});

it('emits the AI rules first in the generated Surge rules', function () use ($aiRuleSets, $isAiRule) {
    $before = $_ENV;
    try {
        $expected = array_values(array_filter($aiRuleSets()['surge'], $isAiRule));
        $_ENV['Surge_Rules'] = $aiRuleSets()['surge'];
        $lines = (new ReflectionMethod(Surge::class, 'buildRules'))->invoke(new Surge());

        expect(array_slice($lines, 0, count($expected)))->toBe($expected)
            ->and(array_filter(array_slice($lines, count($expected)), $isAiRule))->toBe([])
            ->and($lines[array_key_last($lines)])->toBe('FINAL,Default Routing,dns-failed');
    } finally {
        $_ENV = $before;
    }
});

it('never sends Surge AI traffic direct when US and JP nodes are missing', function () {
    $groups = (new ReflectionMethod(Surge::class, 'buildProxyGroups'))
        ->invoke(new Surge(), ['HK' => ['HK-1'], 'US' => [], 'JP' => [], 'TW' => []]);

    expect($groups)->toContain('AI Services = select, Default Routing');
});
