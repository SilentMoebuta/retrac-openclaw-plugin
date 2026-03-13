import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { safeJsonStringify } from './sanitize.js';
export class FileTrajectoryStorage {
    basePath;
    constructor(basePath) {
        this.basePath = basePath
            ? basePath.replace(/^~/, homedir())
            : join(homedir(), '.openclaw', 'retrac-states');
    }
    sanitizePart(value) {
        return encodeURIComponent(value);
    }
    async ensureDir(dirPath) {
        if (!existsSync(dirPath)) {
            await mkdir(dirPath, { recursive: true });
        }
    }
    async ensureBaseLayout() {
        await Promise.all([
            this.ensureDir(this.basePath),
            this.ensureDir(join(this.basePath, 'groups')),
            this.ensureDir(join(this.basePath, 'rounds')),
            this.ensureDir(join(this.basePath, 'trajectories')),
            this.ensureDir(join(this.basePath, 'states')),
        ]);
    }
    groupPath(groupKey) {
        return join(this.basePath, 'groups', `${this.sanitizePart(groupKey)}.json`);
    }
    roundPath(groupKey, roundIndex) {
        return join(this.basePath, 'rounds', this.sanitizePart(groupKey), `${roundIndex}.json`);
    }
    trajectoryPath(trajectoryId) {
        return join(this.basePath, 'trajectories', `${this.sanitizePart(trajectoryId)}.json`);
    }
    roundStatePath(groupKey, roundIndex) {
        return join(this.basePath, 'states', this.sanitizePart(groupKey), `${roundIndex}.json`);
    }
    async writeEntity(filePath, entity) {
        await this.ensureBaseLayout();
        await this.ensureDir(dirname(filePath));
        await writeFile(filePath, safeJsonStringify(entity), 'utf-8');
    }
    async readEntity(filePath) {
        if (!existsSync(filePath)) {
            return null;
        }
        const raw = await readFile(filePath, 'utf-8');
        return JSON.parse(raw);
    }
    async saveGroup(group) {
        await this.writeEntity(this.groupPath(group.groupKey), group);
    }
    async loadGroup(groupKey) {
        return await this.readEntity(this.groupPath(groupKey));
    }
    async saveRound(round) {
        await this.writeEntity(this.roundPath(round.groupKey, round.roundIndex), round);
    }
    async loadRound(groupKey, roundIndex) {
        return await this.readEntity(this.roundPath(groupKey, roundIndex));
    }
    async saveTrajectory(trajectory) {
        await this.writeEntity(this.trajectoryPath(trajectory.trajectoryId), trajectory);
    }
    async loadTrajectoryBySessionId(sessionId) {
        await this.ensureBaseLayout();
        const dir = join(this.basePath, 'trajectories');
        const files = await readdir(dir);
        for (const file of files) {
            if (!file.endsWith('.json')) {
                continue;
            }
            const trajectory = await this.readEntity(join(dir, file));
            if (trajectory?.sessionId === sessionId) {
                return trajectory;
            }
        }
        return null;
    }
    async listTrajectoriesForRound(groupKey, roundIndex) {
        await this.ensureBaseLayout();
        const dir = join(this.basePath, 'trajectories');
        const files = await readdir(dir);
        const results = [];
        for (const file of files) {
            if (!file.endsWith('.json')) {
                continue;
            }
            const trajectory = await this.readEntity(join(dir, file));
            if (trajectory &&
                trajectory.explorationGroupKey === groupKey &&
                trajectory.roundIndex === roundIndex) {
                results.push(trajectory);
            }
        }
        return results.sort((a, b) => a.startTime - b.startTime);
    }
    async saveRoundState(state) {
        await this.writeEntity(this.roundStatePath(state.groupKey, state.roundIndex), state);
    }
    async loadRoundState(groupKey, roundIndex) {
        return await this.readEntity(this.roundStatePath(groupKey, roundIndex));
    }
    async loadLatestRoundStateBefore(groupKey, roundIndex) {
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
    async cleanup(maxCount, groupKey) {
        if (maxCount <= 0) {
            return;
        }
        await this.ensureBaseLayout();
        const dir = join(this.basePath, 'trajectories');
        const files = await readdir(dir);
        const trajectories = [];
        for (const file of files) {
            if (!file.endsWith('.json')) {
                continue;
            }
            const trajectory = await this.readEntity(join(dir, file));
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
//# sourceMappingURL=storage.js.map