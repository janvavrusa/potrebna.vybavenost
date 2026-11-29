# Graph Report - apka seznam vybavenosti  (2026-11-27)

## Corpus Check
- 2 files · ~203,085 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 1, .bat 1, .css 1)

## Summary
- 414 nodes · 1689 edges · 14 communities (13 shown, 1 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 20 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `a893dedb`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Kompletní parametrický audit

- Zobrazené poznámky parametrů jsou vytvořeny centrálně podle kódu položky a parametru.
- Každý popis končí zdrojovou závorkou MMR/UUR/RTS/ČSÚ/zákona/provozovatele/projektu.
- Generické formulace o „pracovním odhadu aplikace“, „přečteno ze sešitu“ a „výchozí hodnota je odhad“ nejsou ve formulářových poznámkách použity.
- Školy: UUR C.4, str. 53, 55–56.
- Lékaři: MMR, str. 27.
- Technika: RTS 2026 nebo označený provozní/cenový proxy.
- POSLEDNÍ ZMĚNY: pouze pět kroků aktuálního auditu a závěrečná shrnutí; staré kroky se neopakují.

## Community Hubs (Navigation)
- app.js
- renderItemCard
- Ra
- createElement
- numericOrNull
- collectFeedbackNotes
- getRealizationPlan
- displayCatalogItemName
- displayItemName
- o
- applyProjectScenarioData
- B
- renderAlgorithm
- calculationSource

## God Nodes (most connected - your core abstractions)
1. `numericOrNull()` - 83 edges
2. `createElement()` - 69 edges
3. `renderItemCard()` - 57 edges
4. `getProjectPlanningEstimate()` - 46 edges
5. `formatNumber()` - 44 edges
6. `updateCapacityEdit()` - 43 edges
7. `renderItemCalculation()` - 40 edges
8. `getPrimary()` - 35 edges
9. `renderItemMetrics()` - 35 edges
10. `derivedValues()` - 32 edges

## Surprising Connections (you probably didn't know these)
- `getRealizationExportRows()` --indirect_call--> `isResidentParkingBaseItem()`  [INFERRED]
  app.js → app.js  _Bridges community 4 → community 8_
- `readWorkbook()` --calls--> `addSocialAvailabilityCatalogItems()`  [EXTRACTED]
  app.js → app.js  _Bridges community 7 → community 6_
- `readClusterMetric()` --calls--> `numericOrNull()`  [EXTRACTED]
  app.js → app.js  _Bridges community 0 → community 1_
- `readRtsPricing()` --calls--> `numericOrNull()`  [EXTRACTED]
  app.js → app.js  _Bridges community 6 → community 1_
- `loadFile()` --calls--> `readWorkbook()`  [EXTRACTED]
  app.js → app.js  _Bridges community 6 → community 4_

## Import Cycles
- None detected.

## Communities (14 total, 1 thin omitted)

### Community 0 - "app.js"
Cohesion: 0.02
Nodes (91): ALTERNATIVE_ESTIMATE_INPUTS, BRNO_BIKE_USE_RATES, BRNO_CAR_USE_RATES, BRNO_HPP_ITEM_IDS, BRNO_REQUIREMENT_KEYS, BRNO_REQUIREMENTS, CAPACITY_DEMAND_UNITS, CAPACITY_QUANTITY_IDS (+83 more)

### Community 1 - "renderItemCard"
Cohesion: 0.11
Nodes (65): addTargetedCoverageMetrics(), calculateSpatialEstimate(), derivedValues(), estimateComparableUnitRate(), evaluateConditionClause(), getAggregateProjectEnergyMetrics(), getAggregateProjectSurfaceMetrics(), getBrnoBikeEstimate() (+57 more)

### Community 2 - "Ra"
Cohesion: 0.08
Nodes (65): addDisclosureSummary(), addField(), appendCalculationLine(), appendCalculationParameterText(), appendCalculationText(), appendSourceLink(), categoryIndex(), categoryShape() (+57 more)

### Community 3 - "createElement"
Cohesion: 0.11
Nodes (62): adjustedResult(), createStandardComparisonInput(), czechCountUnit(), formatCost(), formatNumber(), formatRequirementSummaryAmount(), formatRequirementSummaryQuantity(), formatStandardComparisonAmount() (+54 more)

### Community 4 - "numericOrNull"
Cohesion: 0.10
Nodes (52): addHealthcareCheck(), applyExportCompletionSelection(), applyRealizationSelectionState(), captureRequirementDisclosureState(), captureRequirementViewport(), clearNotice(), createInfrastructureReserveVariants(), createResidentParkingVariants() (+44 more)

### Community 5 - "collectFeedbackNotes"
Cohesion: 0.22
Nodes (10): clearPreparedFeedbackReport(), collectFeedbackNotes(), createReviewInput(), exportFeedbackReport(), formatFeedbackReport(), getCurrentFeedbackLocation(), openFeedbackReport(), renderManualReview() (+2 more)

### Community 6 - "getRealizationPlan"
Cohesion: 0.16
Nodes (15): addVolunteerFireStationItem(), buildSimpleFormulaCalculation(), cellValue(), isLegalRule(), isRecommendedRule(), readCellFormula(), readClusterMetricDetails(), readEmbeddedProjectScenario() (+7 more)

### Community 7 - "displayCatalogItemName"
Cohesion: 0.33
Nodes (6): addSocialAvailabilityCatalogItems(), createProjectExportSheet(), displayCatalogItemName(), exportProjectWorkbook(), getProjectScenarioData(), getProjectViewState()

### Community 8 - "displayItemName"
Cohesion: 0.15
Nodes (23): availabilitySearchUrl(), capacitySearchGuide(), createRealizationExportSheet(), displayItemName(), exportRealizedItemsWorkbook(), getInfrastructureReserveSource(), getItemBriefRule(), getRealizationCompletionGroups() (+15 more)

### Community 9 - "o"
Cohesion: 0.47
Nodes (6): createHealthField(), getHealthChecks(), healthCapacitySummary(), healthSearchUrl(), renderHealthCheckRecord(), updateHealthcareCheck()

### Community 10 - "applyProjectScenarioData"
Cohesion: 0.67
Nodes (3): applyProjectScenarioData(), applyTheme(), readScenario()

### Community 11 - "B"
Cohesion: 0.33
Nodes (9): finishChangesGuide(), finishUserGuide(), getUserGuideDisclosureKey(), handleUserGuideKeydown(), positionUserGuideWindow(), showChangesGuideStep(), showUserGuideStep(), startChangesGuide() (+1 more)

### Community 12 - "renderAlgorithm"
Cohesion: 0.67
Nodes (3): evaluateAlgorithmBranches(), renderAlgorithm(), splitAlgorithmBranches()

## Knowledge Gaps
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `numericOrNull()` connect `renderItemCard` to `app.js`, `Ra`, `createElement`, `numericOrNull`, `getRealizationPlan`, `displayItemName`, `o`, `applyProjectScenarioData`?**
  _High betweenness centrality (0.016) - this node is a cross-community bridge._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.021505376344086023 - nodes in this community are weakly interconnected._
- **Why does `createElement()` connect `Ra` to `app.js`, `renderItemCard`, `createElement`, `numericOrNull`, `collectFeedbackNotes`, `displayItemName`, `o`, `renderAlgorithm`?**
  _High betweenness centrality (0.011) - this node is a cross-community bridge._
- **Should `renderItemCard` be split into smaller, more focused modules?**
  _Cohesion score 0.11153846153846154 - nodes in this community are weakly interconnected._
- **Why does `renderItemCard()` connect `Ra` to `app.js`, `renderItemCard`, `createElement`, `numericOrNull`, `displayCatalogItemName`, `displayItemName`?**
  _High betweenness centrality (0.007) - this node is a cross-community bridge._
- **Should `Ra` be split into smaller, more focused modules?**
  _Cohesion score 0.08413461538461539 - nodes in this community are weakly interconnected._
- **Should `createElement` be split into smaller, more focused modules?**
  _Cohesion score 0.11263881544156532 - nodes in this community are weakly interconnected._