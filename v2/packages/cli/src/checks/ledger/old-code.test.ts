import { expect, test } from 'vitest';
import { readCommand, readConfig, readJobs, readRoutes, readSettings, readTemplates } from './old-code.ts';

test('reads routes with the prefixes of their groups', () => {
  const source = `<?php
return static function (Slim\\App $app): void {
    // it's the "Home" page {
    $app->get('/', Home::class . ':index');
    $app->group('/user', static function ($group): void {
        $group->get('', User::class . ':index');
        $group->post(
            '/order/{id:[0-9]+}',
            Order::class . ':show'
        );
        $group->group('/deep', function ($group) { $group->delete('/{name}', Deep::class . ':remove'); });
        $group->put('/after', User::class . ':after');
    })->add(new User());
    //$app->group('/old', function ($group): void {
    //    $group->post('/{action}', Old::class . ':run');
    //})->add(new Old());
    $app->get('/last', Home::class . ':last');
};
`;
  expect(readRoutes('r.php', source)).toEqual([
    { key: 'GET /', at: 'r.php:4' },
    { key: 'GET /user', at: 'r.php:6' },
    { key: 'POST /user/order/{id:[0-9]+}', at: 'r.php:7' },
    { key: 'DELETE /user/deep/{name}', at: 'r.php:11' },
    { key: 'PUT /user/after', at: 'r.php:12' },
    { key: 'POST /old/{action}', at: 'r.php:15', commentedOut: true },
    { key: 'GET /last', at: 'r.php:17' },
  ]);
});

test('refuses routes it cannot read instead of leaving them out', () => {
  expect(() => readRoutes('r.php', `$app->map(['GET'], '/x', X::class);`)).toThrow('r.php:1: cannot read ->map()');
  expect(() => readRoutes('r.php', `$app->group('/x', function () {`)).toThrow('the braces do not match');
});

test('reads settings with the line of each', () => {
  const source = '[\n  {\n    "item": "a",\n    "mark": "b"\n  },\n  {\n    "item": "c"\n  }\n]\n';
  expect(readSettings('s.json', source)).toEqual([
    { key: 'a', at: 's.json:3' },
    { key: 'c', at: 's.json:7' },
  ]);
  expect(() => readSettings('s.json', '[{"item": "a"}]')).toThrow('1 settings on 0 lines');
});

test('reads configuration keys that are given a value', () => {
  const source = `<?php\n$_ENV['a'] = $_ENV['b'];\n// $_ENV['c'] = 1;\n$_ENV['d'] = [\n  1,\n];\n`;
  expect(readConfig('c.php', source)).toEqual([
    { key: 'a', at: 'c.php:2' },
    { key: 'd', at: 'c.php:4' },
  ]);
});

test('reads a command, and its sub-commands only if it picks a method by name', () => {
  const body = `final class Tool extends Command
{
    public function boot(): void { $this->$methodName(); }

    public function resetPort(): void {}

    private function helper(): void {}
}`;
  expect(readCommand('Tool.php', body)).toEqual({
    command: { key: 'Tool', at: 'Tool.php' },
    subcommands: [{ key: 'Tool resetPort', at: 'Tool.php:5' }],
  });
  expect(readCommand('Tool.php', body.replace('$this->$methodName()', 'run()')).subcommands).toEqual([]);
  expect(readCommand('Command.php', 'abstract class Command\n{\n}')).toEqual({ subcommands: [] });
});

test('reads the jobs, whichever way they are called', () => {
  const source = `<?php
use App\\Services\\Cron as CronService;
use App\\Services\\Subscriptions;
        $jobs = new CronService();
        $jobs->clean();
        Subscriptions::renew();
        \\App\\Services\\Probe::cleanup();
        (new \\App\\Services\\Source())->sync();
        $hour = (int) date('H');
        (new Config())->where('item', 'x')->update([
            'value' => 1,
        ]);
`;
  expect(readJobs('Cron.php', source)).toEqual([
    { key: 'Cron::clean', at: 'Cron.php:5' },
    { key: 'Subscriptions::renew', at: 'Cron.php:6' },
    { key: 'Probe::cleanup', at: 'Cron.php:7' },
    { key: 'Source::sync', at: 'Cron.php:8' },
  ]);
  expect(() => readJobs('Cron.php', '  $other->run();')).toThrow('Cron.php:1: cannot tell what $other is');
});

test('sorts templates and leaves none out', () => {
  const files = [
    'resources/email/components/button.tpl',
    'resources/email/warn.tpl',
    'resources/views/cafe/user/index.tpl',
    'resources/views/other/index.tpl',
    'resources/locale/en.php',
  ];
  expect(readTemplates(files)).toEqual({
    email: [{ key: 'warn.tpl', at: files[1] }],
    'email-part': [{ key: 'button.tpl', at: files[0] }],
    page: [
      { key: 'user/index.tpl', at: files[2] },
      { key: 'resources/views/other/index.tpl', at: files[3] },
    ],
  });
});
