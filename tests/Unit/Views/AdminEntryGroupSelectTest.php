<?php

declare(strict_types=1);

use Smarty\Smarty;

/*
 * Renders only the entry-group block of the admin user edit page: the select must
 * hold on to a stored pick even when that group is not in the config right now.
 */

function entryGroupSelect(int $stored, array $groups, bool $ready = true, ?int $current = null): string
{
    $tpl = file_get_contents(BASE_PATH . '/resources/views/cafe/admin/user/edit.tpl');
    // The select and the hint below it, up to the hint's closing {/if}
    preg_match('#<select id="entry_group".*?</select>.*?\{/if\}#s', $tpl, $match);

    $smarty = new Smarty();
    $smarty->setCompileDir(BASE_PATH . '/storage/framework/smarty/compile/');
    $smarty->assign('edit_user', (object) ['entry_group' => $stored]);
    $smarty->assign('entry_groups', $groups);
    $smarty->assign('entry_group_ready', $ready);
    $smarty->assign('current_entry_group', $current);

    return $smarty->fetch('string:' . $match[0]);
}

function entryGroupSelected(string $html): array
{
    preg_match_all('#<option value="(\d+)"\s*selected>#', $html, $m);

    return $m[1];
}

it('selects the stored group', function () {
    expect(entryGroupSelected(entryGroupSelect(2, [1 => 'a.example.com', 2 => 'b.example.com'])))->toBe(['2']);
});

it('keeps a stored group that is missing from the config, so saving does not reset it', function (array $groups) {
    $html = entryGroupSelect(3, $groups);

    expect(entryGroupSelected($html))->toBe(['3'])->and($html)->toContain('不在当前配置中');
})->with([
    'group removed' => [[1 => 'a.example.com', 2 => 'b.example.com']],
    'feature off' => [[]],
]);

it('selects automatic for users without a pick', function () {
    expect(entryGroupSelected(entryGroupSelect(0, [1 => 'a.example.com'])))->toBe(['0']);
});

it('shows the current group and that it takes effect on refresh', function () {
    $html = entryGroupSelect(0, [1 => 'a.example.com', 2 => 'b.example.com'], true, 2);

    expect($html)->toContain('当前在 2 组')->not->toContain('disabled');
});

it('locks the select and says why before the migration has run', function () {
    $html = entryGroupSelect(0, [1 => 'a.example.com'], false, 1);

    expect($html)->toContain('disabled')->toContain('数据库迁移尚未运行')->not->toContain('当前在');
});

it('shows no group hint while the feature is off', function () {
    expect(entryGroupSelect(0, [], true, null))->not->toContain('当前在')->not->toContain('数据库迁移');
});
