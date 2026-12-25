// Source-reading checks for the telemetry account trigger removal (2026-12-25).
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const migration = fs.readFileSync(
  path.join(root, 'supabase/migrations/20261225150000_remove_telemetry_account_trigger.sql'), 'utf8');
const rollbackFile = fs.readFileSync(
  path.join(root, 'docs/plans/chore-backend-security-followups_ROLLBACK.sql'), 'utf8');

const strip = (sql) => sql.replace(/\r\n/g, '\n').replace(/--[^\n]*/g, '');
const body = strip(migration);
const section = rollbackFile.slice(
  rollbackFile.indexOf('-- Telemetry account trigger removal'),
  rollbackFile.indexOf('-- Batch 3 of 6'));

describe('telemetry account trigger removal', () => {
  it('is one transaction', () => {
    expect(body.match(/^BEGIN;/gm)).toHaveLength(1);
    expect(body.match(/^COMMIT;/gm)).toHaveLength(1);
    expect(body.trim().endsWith('COMMIT;')).toBe(true);
  });

  it('only drops the trigger and its helper', () => {
    const statements = body.match(/^(DROP|CREATE|ALTER|GRANT|REVOKE|INSERT|UPDATE|DELETE|TRUNCATE)\b[^\n]*/gm);
    expect(statements).toEqual([
      'DROP TRIGGER IF EXISTS telemetry_snapshots_set_user ON public.telemetry_snapshots;',
      'DROP FUNCTION IF EXISTS public.set_telemetry_snapshot_user();'
    ]);
  });

  it('checks itself before committing', () => {
    const check = body.indexOf('$remove_check$');
    expect(check).toBeGreaterThan(body.indexOf('DROP FUNCTION'));
    expect(body.slice(check)).toMatch(/RAISE EXCEPTION 'self-check: trigger still present'/);
    expect(body.slice(check)).toMatch(/RAISE EXCEPTION 'self-check: rule count changed'/);
  });

  it('has a rollback section that recreates both objects in one transaction', () => {
    expect(section).toMatch(/^BEGIN;/m);
    expect(section).toMatch(/^COMMIT;/m);
    expect(section).toMatch(/CREATE FUNCTION public\.set_telemetry_snapshot_user\(\)/);
    expect(section).toMatch(/CREATE TRIGGER telemetry_snapshots_set_user BEFORE INSERT ON public\.telemetry_snapshots/);
    expect(section).toMatch(/REVOKE EXECUTE ON FUNCTION public\.set_telemetry_snapshot_user\(\) FROM PUBLIC, anon, authenticated, service_role;/);
  });
});
