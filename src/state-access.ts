import { trajectoryStateManager } from './trajectory-state-manager.js';
import type {
  ExplorationGroup,
  ExplorationRound,
  ManagedTrajectoryStorage,
  StructuredRoundState,
  TrajectoryRecord,
} from './types.js';

function resolveGroupKey(params: {
  sessionId: string;
  sessionKey?: string;
  explorationGroupKey?: string;
}): string {
  return params.explorationGroupKey?.trim() || params.sessionKey?.trim() || `session:${params.sessionId}`;
}

function resolveRoundIndex(roundIndex?: number): number {
  if (typeof roundIndex === 'number' && Number.isFinite(roundIndex) && roundIndex >= 0) {
    return Math.floor(roundIndex);
  }
  return 0;
}

export async function ensureTrajectoryContext(params: {
  sessionId: string;
  sessionKey?: string;
  explorationGroupKey?: string;
  roundIndex?: number;
  agentId?: string;
  query?: string;
  storage: ManagedTrajectoryStorage;
}): Promise<{
  groupKey: string;
  roundIndex: number;
  group?: ExplorationGroup;
  round?: ExplorationRound;
  trajectory: TrajectoryRecord;
}> {
  const existing = trajectoryStateManager.getTrajectory(params.sessionId);
  if (existing) {
    return {
      groupKey: existing.explorationGroupKey,
      roundIndex: existing.roundIndex,
      group: trajectoryStateManager.getGroup(existing.explorationGroupKey),
      round: trajectoryStateManager.getRound(existing.explorationGroupKey, existing.roundIndex),
      trajectory: existing,
    };
  }

  const storedTrajectory = await params.storage.loadTrajectoryBySessionId(params.sessionId);
  if (storedTrajectory) {
    trajectoryStateManager.restoreTrajectory(storedTrajectory);
    const storedGroup = await params.storage.loadGroup(storedTrajectory.explorationGroupKey);
    if (storedGroup) {
      trajectoryStateManager.restoreGroup(storedGroup);
    }
    const storedRound = await params.storage.loadRound(
      storedTrajectory.explorationGroupKey,
      storedTrajectory.roundIndex
    );
    if (storedRound) {
      trajectoryStateManager.restoreRound(storedRound);
    }
    const storedState = await params.storage.loadRoundState(
      storedTrajectory.explorationGroupKey,
      storedTrajectory.roundIndex
    );
    if (storedState) {
      trajectoryStateManager.restoreRoundState(storedState);
    }
    return {
      groupKey: storedTrajectory.explorationGroupKey,
      roundIndex: storedTrajectory.roundIndex,
      group: trajectoryStateManager.getGroup(storedTrajectory.explorationGroupKey),
      round: trajectoryStateManager.getRound(
        storedTrajectory.explorationGroupKey,
        storedTrajectory.roundIndex
      ),
      trajectory: storedTrajectory,
    };
  }

  const groupKey = resolveGroupKey(params);
  const roundIndex = resolveRoundIndex(params.roundIndex);
  const storedGroup = await params.storage.loadGroup(groupKey);
  if (storedGroup) {
    trajectoryStateManager.restoreGroup(storedGroup);
  }
  const storedRound = await params.storage.loadRound(groupKey, roundIndex);
  if (storedRound) {
    trajectoryStateManager.restoreRound(storedRound);
  }
  const trajectory = trajectoryStateManager.ensureTrajectory({
    sessionId: params.sessionId,
    sessionKey: params.sessionKey,
    explorationGroupKey: groupKey,
    roundIndex,
    agentId: params.agentId,
    query: params.query,
  });
  return {
    groupKey,
    roundIndex,
    group: trajectoryStateManager.getGroup(groupKey),
    round: trajectoryStateManager.getRound(groupKey, roundIndex),
    trajectory,
  };
}

export async function loadPreviousRoundState(params: {
  storage: ManagedTrajectoryStorage;
  groupKey: string;
  roundIndex: number;
}): Promise<StructuredRoundState | null> {
  const cached = trajectoryStateManager.getRoundState(params.groupKey, params.roundIndex - 1);
  if (cached) {
    return cached;
  }
  if (params.roundIndex <= 0) {
    return null;
  }
  const stored = await params.storage.loadLatestRoundStateBefore(params.groupKey, params.roundIndex);
  if (stored) {
    trajectoryStateManager.restoreRoundState(stored);
  }
  return stored;
}

export async function loadRoundTrajectories(params: {
  storage: ManagedTrajectoryStorage;
  groupKey: string;
  roundIndex: number;
}): Promise<TrajectoryRecord[]> {
  const stored = await params.storage.listTrajectoriesForRound(params.groupKey, params.roundIndex);
  for (const trajectory of stored) {
    trajectoryStateManager.restoreTrajectory(trajectory);
  }
  return stored;
}
