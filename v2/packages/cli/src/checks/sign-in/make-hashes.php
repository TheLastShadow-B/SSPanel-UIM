<?php

// Makes hashes.txt: passwords stored by the old panel's own code, and what that code says about each of them and about
// wrong ones that are nearly right. The passwords are made up. The hashes differ every time, the answers must not.
//
//   v2/bin/panel reference php v2/packages/cli/src/checks/sign-in/make-hashes.php
//   v2/bin/panel run --pull v2/.out/hashes.txt -- true
//   cp v2/.out/hashes.txt v2/packages/cli/src/checks/sign-in/hashes.txt

declare(strict_types=1);

require '/app/vendor/autoload.php';

use App\Utils\Hash;

$passwords = [
    'ordinary' => 'correct horse 7',
    'capitals and signs' => 'Tr0ub4dor&3 <"\'\\>%00',
    'Chinese' => '密码是兔子和咖啡',
    'emoji' => '🐰☕👩‍💻 ok',
    'accents in one piece' => "p\u{e4}ssw\u{f6}rd-\u{e9}",
    'accents in two pieces' => "pa\u{308}sswo\u{308}rd-e\u{301}",
    'spaces at the ends' => '  both ends  ',
    'a tab and a new line at the ends' => "\tline\n",
    'empty' => '',
    'one zero' => '0',
    'looks like a number' => '0e1234567',
    '71 bytes' => str_repeat('Abcdefg-', 8) . '7654321',
    '72 bytes' => str_repeat('Abcdefg-', 9),
    '73 bytes' => str_repeat('Abcdefg-', 9) . 'x',
    '72 bytes of Chinese' => str_repeat('兔子咖啡', 6),
    'byte 72 in the middle of a letter' => str_repeat('Abcdefg-', 8) . '7654321' . '兔尾',
    '300 bytes' => str_repeat('Abcdefghi-', 30),
    'a NUL inside' => "before\0after",
];

/** Wrong passwords that are nearly right. Some of them are right for PHP, such as a longer one for bcrypt. */
function nearly(string $password, string $salt, string $hash, bool $all): array
{
    $cut = mb_strcut($password, 0, 72);
    $near = [
        $password . 'x',
        mb_substr($password, 0, -1),
        $password . "\0x",
        mb_strtoupper($password) === $password ? mb_strtolower($password) : mb_strtoupper($password),
        trim($password),
        $cut,
        strlen($password) > 72 ? $cut . 'other end' : $password . ' ',
    ];
    if ($all) {
        // cheap to check, so nothing is left out
        array_push(
            $near,
            ' ' . $password,
            $password . "\0",
            Normalizer::normalize($password, Normalizer::NFC),
            Normalizer::normalize($password, Normalizer::NFD),
            $password . $salt,
            $hash,
            '',
        );
    }
    return array_values(array_filter(array_unique($near, SORT_STRING), static fn ($one): bool => $one !== $password));
}

// the default of PHP 8.4 is cost 12; before that it was 10, and those hashes are still there
$forms = [
    'bcrypt, cost 12' => ['bcrypt', 'not used here'],
    'bcrypt, cost 10' => ['bcrypt', 'not used here'],
    'argon2i' => ['argon2i', 'not used here'],
    'argon2id' => ['argon2id', 'not used here'],
    'SHA-256' => ['sha256', 'made-up salt 盐'],
    'SHA-256 without a salt' => ['sha256', ''],
    'SHA3-256' => ['sha3', 'made-up salt 盐'],
    'SHA3-256 without a salt' => ['sha3', ''],
];
// slow, and the same algorithm as with cost 10
$enough = ['ordinary', 'Chinese', '72 bytes', '73 bytes'];

$lines = [['php' => PHP_VERSION]];
foreach ($forms as $form => [$method, $salt]) {
    $_ENV['pwdMethod'] = $method;
    $_ENV['salt'] = $salt;
    foreach ($passwords as $name => $password) {
        if ($form === 'bcrypt, cost 12' && ! in_array($name, $enough)) {
            continue;
        }
        if ($method === 'bcrypt' && str_contains($password, "\0")) {
            // PHP refuses to store it
            continue;
        }
        $hash = $form === 'bcrypt, cost 10'
            ? password_hash($password, PASSWORD_BCRYPT, ['cost' => 10])
            : Hash::passwordHash($password);
        $right = $wrong = [];
        foreach ([$password, ...nearly($password, $salt, $hash, str_starts_with($method, 'sha'))] as $attempt) {
            if (Hash::checkPassword($hash, $attempt)) {
                $right[] = $attempt;
            } else {
                $wrong[] = $attempt;
            }
        }
        $lines[] = compact('form', 'name', 'salt', 'hash', 'right', 'wrong');
    }
}

$text = '';
foreach ($lines as $line) {
    $text .= json_encode($line, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
}
file_put_contents('/work/v2/.out/hashes.txt', $text);
$count = static fn (string $key): int => array_sum(array_map(static fn (array $line): int => count($line[$key] ?? []), $lines));
echo count($lines) - 1, ' hashes, ', $count('right'), ' right passwords, ', $count('wrong'), " wrong ones\n";
