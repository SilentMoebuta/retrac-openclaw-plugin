import type { ExplorationGroup, ExplorationRound, ManagedTrajectoryStorage, StructuredRoundState, TrajectoryRecord } from './types.js';
export declare function ensureTrajectoryContext(params: {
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
}>;
export declare function loadPreviousRoundState(params: {
    storage: ManagedTrajectoryStorage;
    groupKey: string;
    roundIndex: number;
}): Promise<StructuredRoundState | null>;
export declare function loadRoundTrajectories(params: {
    storage: ManagedTrajectoryStorage;
    groupKey: string;
    roundIndex: number;
}): Promise<TrajectoryRecord[]>;
//# sourceMappingURL=state-access.d.ts.map