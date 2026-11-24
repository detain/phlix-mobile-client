/**
 * Phlix Mobile client.
 *
 * @copyright 2026 Joe Huss <detain@interserver.net>
 * @license   MIT
 */

// src/types/__tests__/parental.test.ts
//
// S-contracts-23 retired the `parental.ts` hand-copies: the module is now a
// verbatim re-export of the @phlix/contracts wire shapes. These assertions
// are no longer self-referential — the same file imports BOTH the shim path
// and the package path and pins them to one type, so a re-divergence (a
// local re-declaration creeping back in) reddens the typecheck.
import type {
  DayOfWeek,
  AccessSchedule,
  ProfileTag,
  ProfileStreamLimit,
} from '../parental';
import type {
  DayOfWeek as ContractsDayOfWeek,
  AccessSchedule as ContractsAccessSchedule,
  ProfileTag as ContractsProfileTag,
  ProfileStreamLimit as ContractsProfileStreamLimit,
} from '@phlix/contracts';

// Shim and package must name the SAME type, in both directions.
const shimToPkg: ProfileStreamLimit = {} as ContractsProfileStreamLimit;
const pkgToShim: ContractsProfileStreamLimit = {} as ProfileStreamLimit;
const scheduleIdentity: ContractsAccessSchedule = {} as AccessSchedule;
const tagIdentity: ContractsProfileTag = {} as ProfileTag;
const dayIdentity: ContractsDayOfWeek = 'mon' as DayOfWeek;

it('re-exports the contracts types unchanged (S-contracts-23 identity pins)', () => {
  expect([shimToPkg, pkgToShim, scheduleIdentity, tagIdentity, dayIdentity])
    .toHaveLength(5);
});

// CHAR(36) UUID, as the server stores/emits it (S234).
const PROFILE = 'a1a1a1a1-1111-4111-8111-a1a1a1a1a1a1';

describe('parental types', () => {
  describe('DayOfWeek', () => {
    it('accepts all seven day literals', () => {
      const days: DayOfWeek[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
      expect(days).toHaveLength(7);
    });
  });

  describe('AccessSchedule', () => {
    it('matches the server shape', () => {
      const schedule: AccessSchedule = {
        id: 1,
        profileId: PROFILE,
        name: 'Weekday Evenings',
        start_time: '18:00:00',
        end_time: '22:00:00',
        days_of_week: ['mon', 'tue', 'wed', 'thu', 'fri'],
        is_active: true,
      };
      expect(schedule.name).toBe('Weekday Evenings');
      expect(schedule.days_of_week).toHaveLength(5);
    });

    it('allows empty days_of_week', () => {
      const schedule: AccessSchedule = {
        id: 2,
        profileId: PROFILE,
        name: 'Never active',
        start_time: '00:00:00',
        end_time: '00:00:00',
        days_of_week: [],
        is_active: false,
      };
      expect(schedule.days_of_week).toHaveLength(0);
    });

    it('allows weekends only', () => {
      const schedule: AccessSchedule = {
        id: 3,
        profileId: PROFILE,
        name: 'Weekend All Day',
        start_time: '00:00:00',
        end_time: '23:59:59',
        days_of_week: ['sat', 'sun'],
        is_active: true,
      };
      expect(schedule.days_of_week).toContain('sat');
      expect(schedule.days_of_week).toContain('sun');
    });

    it('allows id 0 for new schedules', () => {
      // id is number but allow 0 as valid
      const schedule: AccessSchedule = {
        id: 0,
        profileId: PROFILE,
        name: 'New',
        start_time: '08:00:00',
        end_time: '20:00:00',
        days_of_week: ['mon'],
        is_active: true,
      };
      expect(schedule.id).toBe(0);
    });
  });

  describe('ProfileTag', () => {
    it('matches the blocked tag shape', () => {
      const tag: ProfileTag = {
        id: 1,
        profileId: PROFILE,
        tag: 'kids',
        tag_type: 'blocked',
      };
      expect(tag.tag).toBe('kids');
      expect(tag.tag_type).toBe('blocked');
    });

    it('matches the allowed tag shape', () => {
      const tag: ProfileTag = {
        id: 2,
        profileId: PROFILE,
        tag: 'family',
        tag_type: 'allowed',
      };
      expect(tag.tag_type).toBe('allowed');
    });
  });

  describe('ProfileStreamLimit', () => {
    it('matches the server shape with null bandwidth', () => {
      // S-contracts-23: the wire keys are snake_case — `profile_id`,
      // `max_concurrent_streams`, `max_total_bandwidth_kbps` (server
      // ProfileStreamLimit::toArray(); StreamLimitController reads them).
      const limit: ProfileStreamLimit = {
        profile_id: PROFILE,
        max_concurrent_streams: 3,
        max_total_bandwidth_kbps: null,
      };
      expect(limit.max_concurrent_streams).toBe(3);
      expect(limit.max_total_bandwidth_kbps).toBeNull();
    });

    it('matches the server shape with bandwidth cap', () => {
      const limit: ProfileStreamLimit = {
        profile_id: PROFILE,
        max_concurrent_streams: 1,
        max_total_bandwidth_kbps: 10000,
      };
      expect(limit.max_total_bandwidth_kbps).toBe(10000);
    });

    it('allows zero streams (rare but valid)', () => {
      const limit: ProfileStreamLimit = {
        profile_id: PROFILE,
        max_concurrent_streams: 0,
        max_total_bandwidth_kbps: null,
      };
      expect(limit.max_concurrent_streams).toBe(0);
    });
  });
});
