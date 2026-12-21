<?php

declare(strict_types=1);

use App\Interfaces\MigrationInterface;
use App\Services\DB;
use Illuminate\Database\Schema\Blueprint;

return new class() implements MigrationInterface {
    public function up(): int
    {
        $schema = DB::getCapsule()->schema();
        if (! $schema->hasColumn('user', 'entry_group')) {
            $schema->table('user', static function (Blueprint $table): void {
                // 0: assigned automatically from the user id
                $table->unsignedTinyInteger('entry_group')->default(0);
            });
        }

        return 2026121601;
    }

    public function down(): int
    {
        $schema = DB::getCapsule()->schema();
        if ($schema->hasColumn('user', 'entry_group')) {
            $schema->table('user', static function (Blueprint $table): void {
                $table->dropColumn('entry_group');
            });
        }

        return 2026092201;
    }
};
