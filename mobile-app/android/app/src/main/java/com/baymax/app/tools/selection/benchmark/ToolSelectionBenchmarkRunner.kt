package com.baymax.app.tools.selection.benchmark

import android.content.Context
import com.baymax.app.tools.BM25ToolSearch
import com.baymax.app.tools.ToolRegistry
import com.baymax.app.tools.selection.Bm25ToolSelector
import com.baymax.app.tools.selection.HybridBm25RerankerToolSelector
import com.baymax.app.tools.selection.ToolSelectionRequest
import com.baymax.app.tools.selection.ToolSelectionResult
import com.baymax.app.tools.selection.ToolSelector
import com.baymax.app.tools.selection.docs.ToolCatalogSnapshot
import com.baymax.app.tools.selection.reranker.MiniLmReranker
import com.baymax.app.tools.selection.reranker.RerankerToolSelector
import java.io.File

class ToolSelectionBenchmarkRunner(
    private val registry: ToolRegistry,
    private val reportWriter: ToolSelectionReportWriter = ToolSelectionReportWriter(),
) {
    fun run(
        context: Context,
        config: ToolSelectionBenchmarkConfig = ToolSelectionBenchmarkConfig(),
        selectors: List<ToolSelector>? = null,
    ): File {
        val catalog = ToolCatalogSnapshot.fromRegistry(context, registry)
        val corpus = ToolSelectionBenchmarkCorpus.load(context)
        val bm25 = BM25ToolSearch(
            registry = registry,
            syntheticDocuments = catalog.tools
                .filter { it.toolName == com.baymax.app.tools.selection.docs.SyntheticNoToolDocument.TOOL_NAME }
                .map {
                    BM25ToolSearch.SyntheticDocument(
                        toolName = it.toolName,
                        description = it.description,
                        searchKeywords = it.searchKeywords,
                        examplePrompts = it.examplePrompts,
                        schema = it.schema,
                    )
                },
        )
        bm25.buildIndex(context)
        val reranker = MiniLmReranker()
        val rerankerInfo = reranker.ensureReady(context)
        val activeSelectors = selectors ?: buildList {
            add(Bm25ToolSelector(bm25))
            add(RerankerToolSelector(reranker = reranker))
            if (config.includeHybrid) add(HybridBm25RerankerToolSelector(bm25, reranker = reranker))
        }

        val results = linkedMapOf<ToolSelectionBenchmarkCase, List<ToolSelectionResult>>()
        corpus.forEach { benchmarkCase ->
            val request = ToolSelectionRequest(
                prompt = benchmarkCase.prompt,
                topK = config.topK,
                catalog = catalog.tools,
                metadata = mapOf("caseId" to benchmarkCase.id, "category" to benchmarkCase.category),
            )
            results[benchmarkCase] = activeSelectors.map { it.select(request, context) }
        }
        val configWithRuntime = config.copy(
            rerankerModelId = rerankerInfo.modelId,
            rerankerRuntime = rerankerInfo.runtime,
            rerankerModelVersion = rerankerInfo.version,
            rerankerRevision = rerankerInfo.revision,
            rerankerModelFile = File(rerankerInfo.modelFile).name,
            rerankerMaxSeqLength = rerankerInfo.maxSeqLength,
        )
        return reportWriter.write(context, configWithRuntime, catalog, corpus, results)
    }
}
