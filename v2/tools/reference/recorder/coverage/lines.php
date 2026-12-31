<?php

// Prints which lines of the code named in scope.txt can run at all, as JSON: {file: [line, …]}.

declare(strict_types=1);

require '/app/vendor/autoload.php';

$wanted = [];
foreach (file('/recorder/scope.txt', FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
    if ($line[0] === '#') {
        continue;
    }
    $functions = explode(' ', $line);
    $path = array_shift($functions);
    $files = is_dir("/app/$path")
        ? new RegexIterator(new RecursiveIteratorIterator(new RecursiveDirectoryIterator("/app/$path")), '/\.php$/')
        : ["/app/$path"];
    foreach ($files as $file) {
        $wanted[(string) $file] = $functions;
    }
}
ksort($wanted);

$lines = [];
foreach ($wanted as $file => $functions) {
    require_once $file;
    $can = array_keys(\pcov\collect(\pcov\inclusive, [$file])[$file] ?? []);
    if ($functions !== []) {
        $class = 'App\\' . strtr(substr($file, strlen('/app/src/'), -strlen('.php')), '/', '\\');
        $inside = [];
        foreach ($functions as $function) {
            $method = new ReflectionMethod($class, $function);
            $inside = [...$inside, ...range($method->getStartLine(), $method->getEndLine())];
        }
        $can = array_intersect($can, $inside);
    }
    sort($can);
    $lines[substr($file, strlen('/app/'))] = array_values($can);
}
echo json_encode($lines, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES), "\n";
