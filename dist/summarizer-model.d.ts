export interface PreferredSummarizerModel {
    provider: string;
    model: string;
    source: 'openclaw_plugin_sdk' | 'retrac_fallback';
}
export declare function resolvePreferredSummarizerModel(params: {
    config?: unknown;
    agentId?: string;
    modelSource?: 'openclaw_default' | 'disabled';
}): Promise<PreferredSummarizerModel | undefined>;
//# sourceMappingURL=summarizer-model.d.ts.map