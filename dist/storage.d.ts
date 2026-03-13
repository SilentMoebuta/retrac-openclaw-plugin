import type { ExplorationGroup, ExplorationRound, ManagedTrajectoryStorage, StructuredRoundState, TrajectoryRecord } from './types.js';
export declare class FileTrajectoryStorage implements ManagedTrajectoryStorage {
    private basePath;
    constructor(basePath?: string);
    private sanitizePart;
    private ensureDir;
    private ensureBaseLayout;
    private groupPath;
    private roundPath;
    private trajectoryPath;
    private roundStatePath;
    private writeEntity;
    private readEntity;
    saveGroup(group: ExplorationGroup): Promise<void>;
    loadGroup(groupKey: string): Promise<ExplorationGroup | null>;
    saveRound(round: ExplorationRound): Promise<void>;
    loadRound(groupKey: string, roundIndex: number): Promise<ExplorationRound | null>;
    saveTrajectory(trajectory: TrajectoryRecord): Promise<void>;
    loadTrajectoryBySessionId(sessionId: string): Promise<TrajectoryRecord | null>;
    listTrajectoriesForRound(groupKey: string, roundIndex: number): Promise<TrajectoryRecord[]>;
    saveRoundState(state: StructuredRoundState): Promise<void>;
    loadRoundState(groupKey: string, roundIndex: number): Promise<StructuredRoundState | null>;
    loadLatestRoundStateBefore(groupKey: string, roundIndex: number): Promise<StructuredRoundState | null>;
    cleanup(maxCount: number, groupKey?: string): Promise<void>;
}
//# sourceMappingURL=storage.d.ts.map