import { describe, expect, test } from 'vitest';
import { baselineTables } from '../baseline/baseline.ts';
import { readMigration } from './files.ts';
import { faultsOf } from './only-adds.ts';
import { splitStatements } from './statements.ts';

const faults = (...sql: readonly string[]): string[] =>
  faultsOf(
    sql.map((text, i) => readMigration(`000${i + 1}-a.sql`, text)),
    baselineTables(),
  );
const table = 'CREATE TABLE IF NOT EXISTS passkey (id int PRIMARY KEY, user_id bigint unsigned)';

test('a file is taken apart into statements, whatever stands in its texts and comments', () => {
  const text = `-- first; not a statement
INSERT INTO a VALUES ('it''s; \\'x', "b;", \`c;\`); # end;
/* a; comment */
CREATE TABLE b (x int DEFAULT (1));`;
  expect(splitStatements(text).map(({ line, text }) => [line, text])).toEqual([
    [2, `INSERT INTO a VALUES ('it''s; \\'x', "b;", \`c;\`)`],
    [4, 'CREATE TABLE b (x int DEFAULT (1))'],
  ]);
});

test.each([
  "INSERT INTO a VALUES ('x)",
  '/*! DROP TABLE user */',
  '/*M!100000 DROP TABLE user */',
  '/* open',
  'CREATE ((x)',
])('what cannot be read for certain is refused: %s', (text) => {
  expect(() => splitStatements(text)).toThrow(/^line 1: /);
});

test.each([
  table,
  'ALTER TABLE user ADD COLUMN IF NOT EXISTS note varchar(20)',
  "ALTER TABLE `user` ADD IF NOT EXISTS note varchar(20) NOT NULL DEFAULT 'UNIQUE' COMMENT 'CHECK, KEY' AFTER email",
  'ALTER TABLE user ADD INDEX IF NOT EXISTS theme (theme, locale)',
  'CREATE INDEX IF NOT EXISTS theme ON user (theme)',
  `${table}; ALTER TABLE passkey ADD UNIQUE KEY IF NOT EXISTS u (user_id); INSERT INTO passkey SELECT id, id FROM user`,
  `${table}; CREATE TABLE IF NOT EXISTS used (p int, FOREIGN KEY (p) REFERENCES passkey (id) ON DELETE CASCADE)`,
  "INSERT INTO config (item, value) VALUES ('new_setting', '1')",
])('this only adds: %s', (text) => {
  expect(faults(text)).toEqual([]);
});

describe('this does more than add', () => {
  test.each([
    ['ALTER TABLE user DROP COLUMN theme', 'in another way than by adding'],
    ['ALTER TABLE user MODIFY theme text', 'in another way than by adding'],
    ['ALTER TABLE user RENAME TO people', 'in another way than by adding'],
    ['ALTER TABLE user ADD COLUMN IF NOT EXISTS a int, DROP COLUMN theme', 'several things'],
    ['ALTER TABLE user ADD COLUMN IF NOT EXISTS a int NOT NULL', 'be null or have a default'],
    ["ALTER TABLE user ADD COLUMN IF NOT EXISTS a int NOT NULL COMMENT 'DEFAULT'", 'be null or have a default'],
    ['ALTER TABLE user ADD COLUMN IF NOT EXISTS a int UNIQUE', 'more than a type and a default'],
    ['ALTER TABLE user ADD COLUMN IF NOT EXISTS a datetime DEFAULT NOW() ON UPDATE NOW()', 'changes by itself'],
    ['ALTER TABLE user ADD COLUMN a int', 'must say IF NOT EXISTS'],
    ['ALTER TABLE user ADD UNIQUE IF NOT EXISTS theme (theme)', 'unique key to user'],
    ['CREATE UNIQUE INDEX IF NOT EXISTS theme ON user (theme)', 'unique key to user'],
    ['ALTER TABLE user ADD CONSTRAINT c CHECK (port > 0)', 'other than a column or an index'],
    ['CREATE TABLE IF NOT EXISTS user (id int)', 'exists already'],
    ['CREATE TABLE passkey (id int)', 'must say IF NOT EXISTS'],
    ['CREATE OR REPLACE TABLE passkey (id int)', 'does more than add'],
    ['CREATE TABLE IF NOT EXISTS a (u bigint unsigned REFERENCES user (id))', 'foreign key to user'],
    ['CREATE TABLE IF NOT EXISTS other.a (id int)', 'names a database'],
    ['CREATE TRIGGER t BEFORE INSERT ON user FOR EACH ROW SET NEW.port = 1', 'does more than add'],
    ["INSERT INTO config (id) VALUES (1) ON DUPLICATE KEY UPDATE value = ''", 'changes rows'],
    ['INSERT INTO panel_migration (number) VALUES (9)', 'touches panel_migration'],
    ['UPDATE user SET port = 1', 'does more than add'],
    ['DELETE FROM user', 'does more than add'],
    ['DROP TABLE user', 'does more than add'],
    ['TRUNCATE user', 'does more than add'],
    ['REPLACE INTO config (id) VALUES (1)', 'does more than add'],
    ["SET GLOBAL sql_mode = ''", 'does more than add'],
  ])('%s', (text, reason) => {
    const found = faults(text);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(`0001-a.sql:1`);
    expect(found[0]).toContain(reason);
  });
});
