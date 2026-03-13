import type { AgentTool } from '@mariozechner/pi-agent-core';
import { type Static } from '@sinclair/typebox';
import type { OpenClawPluginToolContext, RetracPluginServices } from '../types.js';
export declare const reflectToolName = "reflect_round";
export declare const legacyReflectToolName = "reflect";
export declare const reflectToolSchema: import("@sinclair/typebox").TObject<{
    summary: import("@sinclair/typebox").TString;
    current_answer: import("@sinclair/typebox").TOptional<import("@sinclair/typebox").TString>;
    evidence_gathered: import("@sinclair/typebox").TArray<import("@sinclair/typebox").TString>;
    analysis_conclusions: import("@sinclair/typebox").TOptional<import("@sinclair/typebox").TArray<import("@sinclair/typebox").TString>>;
    failures_encountered: import("@sinclair/typebox").TArray<import("@sinclair/typebox").TString>;
    remaining_uncertainties: import("@sinclair/typebox").TArray<import("@sinclair/typebox").TString>;
    proposed_next_steps: import("@sinclair/typebox").TArray<import("@sinclair/typebox").TString>;
    failed_attempts: import("@sinclair/typebox").TOptional<import("@sinclair/typebox").TArray<import("@sinclair/typebox").TString>>;
    uncompleted_proposals: import("@sinclair/typebox").TOptional<import("@sinclair/typebox").TArray<import("@sinclair/typebox").TString>>;
    discarded_possibilities: import("@sinclair/typebox").TOptional<import("@sinclair/typebox").TArray<import("@sinclair/typebox").TString>>;
}>;
export type ReflectToolParams = Static<typeof reflectToolSchema>;
export declare function createReflectTool(ctx: OpenClawPluginToolContext, services: RetracPluginServices): AgentTool<typeof reflectToolSchema>;
export declare function createLegacyReflectTool(ctx: OpenClawPluginToolContext, services: RetracPluginServices): AgentTool<typeof reflectToolSchema>;
//# sourceMappingURL=reflect-tool.d.ts.map