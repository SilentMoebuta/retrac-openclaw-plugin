import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { safeJsonStringify } from './sanitize.js';
import type {
  ExplorationGroup,
  ExplorationRound,
  ManagedTrajectoryStorage,
  StructuredRoundState,
  TrajectoryRecord,
} from './types.js';

type StoredEntity = ExplorationGroup | ExplorationRound | StructuredRoundState | TrajectoryRecord;

export class FileTrajectoryStorage implements ManagedTrajectoryStorage {
  private basePath: string;

  constructor(basePath?: string) {
    this.basePath = basePath
      ? basePath.replace(/^~/, homedir())
      : join(homedir(), '.openclaw', 'retrac-states');
  }

  private sanitizePart(value: string): string {
    return encodeURIComponent(value);
  }

  private async ensureDir(dirPath: string): Promise<void> {
    if (!existsSync(dirPath)) {
      await mkdir(dirPath, { recursive: true });
    }
  }

  private async ensureBaseLayout(): Promise<void> {
    await Promise.all([
      this.ensureDir(this.basePath),
      this.ensureDir(join(this.basePath, 'groups')),
      this.ensureDir(join(this.basePath, 'rounds')),
      this.ensureDir(join(this.basePath, 'trajectories')),
      this.ensureDir(join(this.basePath, 'states')),
    ]);
  }

  private groupPath(groupKey: string): string {
    return join(this.basePath, 'groups', `${this.sanitizePart(groupKey)}.json`);
  }

  private roundPath(groupKey: string, roundIndex: number): string {
    return join(
      this.basePath,
      'rounds',
      this.sanitizePart(groupKey),
      `${roundIndex}.json`
    );
  }

  private trajectoryPath(trajectoryId: string): string {
    return join(
      this.basePath,
      'trajectories',
      `${this.sanitizePart(trajectoryId)}.json`
    );
  }

  private roundStatePath(groupKey: string, roundIndex: number): string {
    return join(
      this.basePath,
      'states',
      this.sanitizePart(groupKey),
      `${roundIndex}.json`
    );
  }

  private async writeEntity(filePath: string, entity: StoredEntity): Promise<void> {
    await this.ensureBaseLayout();
    await this.ensureDir(dirname(filePath));
    await writeFile(filePath, safeJsonStringify(entity), 'utf-8');
  }

  private async readEntity<T>(filePath: string): Promise<T | null> {
    if (!existsSync(filePath)) {
      return null;
    }
    const raw = await readFile(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  }

  async saveGroup(group: ExplorationGroup): Promise<void> {
    await this.writeEntity(this.groupPath(group.groupKey), group);
  }

  async loadGroup(groupKey: string): Promise<ExplorationGroup | null> {
    return await this.readEntity<ExplorationGroup>(this.groupPath(groupKey));
  }

  async saveRound(round: ExplorationRound): Promise<void> {
    await this.writeEntity(this.roundPath(round.groupKey, round.roundIndex), round);
  }

  async loadRound(groupKey: string, roundIndex: number): Promise<ExplorationRound | null> {
    return await this.readEntity<ExplorationRound>(this.roundPath(groupKey, roundIndex));
  }

  async saveTrajectory(trajectory: TrajectoryRecord): Promise<void> {
    await this.writeEntity(this.trajectoryPath(trajectory.trajectoryId), trajectory);
  }

  async loadTrajectoryBySessionId(sessionId: string): Promise<TrajectoryRecord | null> {
    await this.ensureBaseLayout();
    const dir = join(this.basePath, 'trajectories');
    const files = await readdir(dir);
    for (const file of files) {
      if (!file.endsWith('.json')) {
        continue;
      }
      const trajectory = await this.readEntity<TrajectoryRecord>(join(dir, file));
      if (trajectory?.sessionId === sessionId) {
        return trajectory;
      }
    }
    return null;
  }

  async listTrajectoriesForRound(
    groupKey: string,
    roundIndex: number
  ): Promise<TrajectoryRecord[]> {
    await this.ensureBaseLayout();
    const dir = join(this.basePath, 'trajectories');
    const files = await readdir(dir);
    const results: TrajectoryRecord[] = [];
    for (const file of files) {
      if (!file.endsWith('.json')) {
        continue;
      }
      const trajectory = await this.readEntity<TrajectoryRecord>(join(dir, file));
      if (
        trajectory &&
        trajectory.explorationGroupKey === groupKey &&
        trajectory.roundIndex === roundIndex
      ) {
        results.push(trajectory);
      }
    }
    return results.sort((a, b) => a.startTime - b.startTime);
  }

  async saveRoundState(state: StructuredRoundState): Promise<void> {
    await this.writeEntity(this.roundStatePath(state.groupKey, state.roundIndex), state);
  }

  async loadRoundState(
    groupKey: string,
    roundIndex: number
  ): Promise<StructuredRoundState | null> {
    return await this.readEntity<StructuredRoundState>(
      this.roundStatePath(groupKey, roundIndex)
    );
  }

  async loadLatestRoundStateBefore(
    groupKey: string,
    roundIndex: number
  ): Promise<StructuredRoundState | null> {
    await this.ensureBaseLayout();
    const stateDir = join(this.basePath, 'states', this.sanitizePart(groupKey));
    if (!existsSync(stateDir)) {
      return null;
    }
    const files = (await readdir(stateDir))
      .filter((file) => file.endsWith('.json'))
      .map((file) => Number.parseInt(file.replace('.json', ''), 10))
      .filter((value) => Number.isInteger(value) && value < roundIndex)
      .sort((a, b) => b - a);
    for (const index of files) {
      const state = await this.loadRoundState(groupKey, index);
      if (state) {
        return state;
      }
    }
    return null;
  }

  async cleanup(maxCount: number, groupKey?: string): Promise<void> {
    if (maxCount <= 0) {
      return;
    }
    await this.ensureBaseLayout();
    const dir = join(this.basePath, 'trajectories');
    const files = await readdir(dir);
    const trajectories: TrajectoryRecord[] = [];
    for (const file of files) {
      if (!file.endsWith('.json')) {
        continue;
      }
      const trajectory = await this.readEntity<TrajectoryRecord>(join(dir, file));
      if (!trajectory) {
        continue;
      }
      if (groupKey && trajectory.explorationGroupKey !== groupKey) {
        continue;
      }
      trajectories.push(trajectory);
    }
    const sorted = trajectories.sort((a, b) => {
      const aTime = a.endTime ?? a.startTime;
      const bTime = b.endTime ?? b.startTime;
      return bTime - aTime;
    });
    const stale = sorted.slice(maxCount);
    for (const trajectory of stale) {
      await rm(this.trajectoryPath(trajectory.trajectoryId), { force: true });
    }
  }
}
