# Graph Report - apka seznam vybavenosti  (2026-11-27)

## Corpus Check
- 2 files · ~203,182 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 1, .bat 1, .css 1)

## Summary
- 415 nodes · 1691 edges · 13 communities (11 shown, 2 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 20 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `a893dedb`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Finální formát zdrojových poznámek

- Popis parametru je bez source-prefixu uprostřed.
- Zdrojová závorka je vždy na konci: MMR, UUR, RTS, zákon, ČSÚ, provozovatel nebo projekt.
- `Zdroj:` a generické formulace „pracovní odhad aplikace; ověřte“ nejsou použity jako parametrická poznámka.
- Kompletní revizní tabulka obsahuje 195 unikátních parametrů: [`parameter_source_audit_final.csv`](../parameter_source_audit_final.csv).
- Finální browserová kontrola našla 0 zakázaných formulací, 0 opakování názvu parametru a 0 poznámek bez závěrečné zdrojové závorky.
- Školské hodnoty jsou citovány podle UUR C.4; lékařské poměry podle MMR; ceny podle RTS/JKSO.

## Community Hubs (Navigation)
- app.js
- renderItemCard
- Ra
- createElement
- numericOrNull
- collectFeedbackNotes
- getRealizationPlan
- loadFile
- displayItemName
- calculateSpatialEstimate
- getStandardMetricValue
- B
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
- `addSocialAvailabilityCatalogItems()` --calls--> `displayCatalogItemName()`  [EXTRACTED]
  app.js → app.js  _Bridges community 6 → community 3_
- `handleInputChange()` --calls--> `renderIntegrityWarning()`  [EXTRACTED]
  app.js → app.js  _Bridges community 7 → community 4_
- `readClusterMetric()` --calls--> `numericOrNull()`  [EXTRACTED]
  app.js → app.js  _Bridges community 0 → community 1_
- `readRtsPricing()` --calls--> `numericOrNull()`  [EXTRACTED]
  app.js → app.js  _Bridges community 6 → community 1_

## Import Cycles
- None detected.

## Communities (13 total, 2 thin omitted)

### Community 0 - "app.js"
Cohesion: 0.02
Nodes (90): ALTERNATIVE_ESTIMATE_INPUTS, BRNO_BIKE_USE_RATES, BRNO_CAR_USE_RATES, BRNO_HPP_ITEM_IDS, BRNO_REQUIREMENT_KEYS, BRNO_REQUIREMENTS, CAPACITY_DEMAND_UNITS, CAPACITY_QUANTITY_IDS (+82 more)

### Community 1 - "renderItemCard"
Cohesion: 0.12
Nodes (59): addTargetedCoverageMetrics(), derivedValues(), estimateComparableUnitRate(), evaluateConditionClause(), getAggregateProjectEnergyMetrics(), getAggregateProjectSurfaceMetrics(), getBrnoBikeEstimate(), getBrnoCarEstimate() (+51 more)

### Community 2 - "Ra"
Cohesion: 0.08
Nodes (62): addDisclosureSummary(), addField(), appendCalculationLine(), appendCalculationParameterText(), appendCalculationText(), appendSourceLink(), capacitySearchGuide(), cleanDisplayName() (+54 more)

### Community 3 - "createElement"
Cohesion: 0.11
Nodes (69): adjustedResult(), czechCountUnit(), displayCatalogItemName(), displayRequirementItemName(), formatCost(), formatNumber(), formatRequirementSummaryAmount(), formatRequirementSummaryQuantity() (+61 more)

### Community 4 - "numericOrNull"
Cohesion: 0.10
Nodes (50): addHealthcareCheck(), applyExportCompletionSelection(), applyRealizationSelectionState(), captureRequirementDisclosureState(), captureRequirementViewport(), categoryIndex(), categoryShape(), createHealthField() (+42 more)

### Community 5 - "collectFeedbackNotes"
Cohesion: 0.22
Nodes (10): clearPreparedFeedbackReport(), collectFeedbackNotes(), createReviewInput(), exportFeedbackReport(), formatFeedbackReport(), getCurrentFeedbackLocation(), openFeedbackReport(), renderManualReview() (+2 more)

### Community 6 - "getRealizationPlan"
Cohesion: 0.15
Nodes (16): addSocialAvailabilityCatalogItems(), addVolunteerFireStationItem(), buildSimpleFormulaCalculation(), cellValue(), isLegalRule(), isRecommendedRule(), readCellFormula(), readClusterMetricDetails() (+8 more)

### Community 7 - "loadFile"
Cohesion: 0.15
Nodes (14): applyProjectScenarioData(), applyTheme(), clearNotice(), createInfrastructureReserveVariants(), createProjectExportSheet(), createResidentParkingVariants(), exportProjectWorkbook(), getProjectScenarioData() (+6 more)

### Community 8 - "displayItemName"
Cohesion: 0.23
Nodes (16): availabilitySearchUrl(), createRealizationExportSheet(), displayItemName(), exportRealizedItemsWorkbook(), getInfrastructureReserveSource(), getRealizationCompletionGroups(), getRealizationExportKind(), getRealizationExportRows() (+8 more)

### Community 9 - "calculateSpatialEstimate"
Cohesion: 0.27
Nodes (14): calculateSpatialEstimate(), displayShapeName(), getNetworkFacilityCount(), getPlannedQuantity(), getSpatialCapacityPerPoint(), getSpatialEstimateConfig(), getSpatialPointRequirement(), handleRequirementClick() (+6 more)

### Community 11 - "B"
Cohesion: 0.33
Nodes (9): finishChangesGuide(), finishUserGuide(), getUserGuideDisclosureKey(), handleUserGuideKeydown(), positionUserGuideWindow(), showChangesGuideStep(), showUserGuideStep(), startChangesGuide() (+1 more)

## Knowledge Gaps
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `numericOrNull()` connect `renderItemCard` to `app.js`, `Ra`, `createElement`, `numericOrNull`, `getRealizationPlan`, `loadFile`, `displayItemName`, `calculateSpatialEstimate`?**
  _High betweenness centrality (0.016) - this node is a cross-community bridge._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.021739130434782608 - nodes in this community are weakly interconnected._
- **Why does `createElement()` connect `Ra` to `app.js`, `renderItemCard`, `createElement`, `numericOrNull`, `collectFeedbackNotes`, `displayItemName`, `calculateSpatialEstimate`?**
  _High betweenness centrality (0.011) - this node is a cross-community bridge._
- **Should `renderItemCard` be split into smaller, more focused modules?**
  _Cohesion score 0.11864406779661017 - nodes in this community are weakly interconnected._
- **Why does `renderItemCard()` connect `createElement` to `app.js`, `renderItemCard`, `Ra`, `numericOrNull`, `displayItemName`, `calculateSpatialEstimate`?**
  _High betweenness centrality (0.006) - this node is a cross-community bridge._
- **Should `Ra` be split into smaller, more focused modules?**
  _Cohesion score 0.08249603384452671 - nodes in this community are weakly interconnected._
- **Should `createElement` be split into smaller, more focused modules?**
  _Cohesion score 0.10912190963341858 - nodes in this community are weakly interconnected._