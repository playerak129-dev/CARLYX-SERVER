import test from "node:test";
import assert from "node:assert/strict";
import { MissionService } from "./service.js";
import type { ApprovalRepository, MissionRepository } from "./repository.js";
import type { Mission, MissionEvent, MissionStatus, MissionStep } from "./types.js";

function makeHarness(approved: boolean) {
  const mission: Mission = {
    id: 'mission-1', goal: 'Build a test channel', status: 'planned',
    approvalRequired: true, approvalGranted: false, steps: [],
    createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString(), version: 3,
  };
  let changed = false;
  const repository: MissionRepository = {
    async createWithEvent() { return mission; },
    async findById() { return mission; },
    async list() { return { items: [mission] }; },
    async changeStatus(input) {
      changed = true;
      return { ...mission, status: input.toStatus, version: mission.version + 1 };
    },
    async replaceSteps(_id: string, _steps: MissionStep[]) {},
    async appendEvent(_event: MissionEvent) {},
    async listEvents() { return []; },
  };
  const approvals: ApprovalRepository = {
    async recordDecision() {},
    async isApproved() { return approved; },
  };
  return { service: new MissionService(repository, approvals), wasChanged: () => changed };
}

test('refuses protected execution without a matching approval', async () => {
  const h = makeHarness(false);
  await assert.rejects(
    h.service.transition({ missionId: 'mission-1', toStatus: 'running', expectedVersion: 3, actionDigest: 'sha256:action' }),
    /not permitted|approval/i,
  );
  assert.equal(h.wasChanged(), false);
});

test('allows protected execution only after approval lookup succeeds', async () => {
  const h = makeHarness(true);
  const result = await h.service.transition({
    missionId: 'mission-1', toStatus: 'running', expectedVersion: 3,
    actionDigest: 'sha256:action', actorType: 'user', actorId: 'owner',
  });
  assert.equal(result.status, 'running');
  assert.equal(h.wasChanged(), true);
});

test('rejects stale mission versions before attempting a write', async () => {
  const h = makeHarness(true);
  await assert.rejects(
    h.service.transition({ missionId: 'mission-1', toStatus: 'running', expectedVersion: 2, actionDigest: 'sha256:action' }),
    /changed since it was read/i,
  );
  assert.equal(h.wasChanged(), false);
});