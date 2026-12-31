<?php

declare(strict_types=1);

// 无 redis 扩展时的内存替身,只实现测试用到的方法
if (! class_exists('Redis', false) && ! extension_loaded('redis')) {
    // phpcs:ignore
    class Redis
    {
        public static array $data = [];

        public function connect(mixed ...$args): bool
        {
            return true;
        }

        public function select(int $db): bool
        {
            return true;
        }

        public function get(string $key): mixed
        {
            return self::$data[$key] ?? false;
        }

        public function setex(string $key, mixed $ttl, mixed $value): bool
        {
            self::$data[$key] = $value;

            return true;
        }

        public function incr(string $key): int
        {
            return self::$data[$key] = (int) (self::$data[$key] ?? 0) + 1;
        }

        public function expire(string $key, int $ttl): bool
        {
            return true;
        }

        public function del(string $key): int
        {
            unset(self::$data[$key]);

            return 1;
        }
    }
}
