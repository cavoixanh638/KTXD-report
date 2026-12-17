import {
   Decimal,
  formatVnNumber,
  formatVnPercent,
  m2ToHa,
  millionToBillion,
  vndToBillion,
  vndToMillion,
} from './decimal';
import {
  CalculationQuality,
  CalculationTrace,
  CoverageDetail,
  Dataset,
  formatDisbDatasetRange,
  getDisbDatasetProfile,
  Locality,
  MetricCellValue,
  QualityIssue,
  ReportSession,
  SourceCellRef,
  SourceRecord,
  TemplateRowCustomConfig,
  ValueState,
  ZeroDenominatorContributor,
} from './types';
import {
  DEFAULT_INDICATORS,
  formatRevBenchmarkRowLabel,
  formatBenchmarkReportLabel,
  formatVnDateText,
  normalizeLocalityReportLabel,
  formatRevRealizedRowLabel,
  IndicatorDefinition,
} from './indicators';
import { isRevAnnualField, compareRevAnnualBudgets, annualBudgetValue, revBudgetComparisonRequired, revBudgetReportLabel, REV_COMPARE_SHA, REV_COMPARE_DATE } from './revAnnualBudget';
import { directRevRate, auditRevRate, collectRevSourceRateIssues, RevDirectRate, REV_RATE_AUDIT_TOLERANCE } from './revSourceRates';
import { getUncompletedProjectsForSession } from './uncompletedProjects';
import { requiresInitialPlan24, initialPlan24Problem, initialPlan24Value } from './latestSources';
import { isDisbLimitedSource } from './types';
import { benchmarkCoverageIssue, reportBenchmarkCoverage, REPORT_BENCHMARK_COVERAGE_RULE } from './benchmarkCoverage';

export function makeSourceCellRef(
  dataset: Dataset,
  cell: MetricCellValue
): SourceCellRef {
  return {
    datasetId: dataset.id,
    fileName: dataset.sourceFilename,
    fileSha256: dataset.workbookSha256,
    sheetName: cell.provenance.sheet,
    sheetIndex: cell.provenance.sheetIndex,
    sheetVisibility: cell.provenance.sheetVisibility,
    address: cell.provenance.cell,
    sourceFormula: cell.provenance.formula,
    sourceFormulaVerification: cell.provenance.formula
      ? 'VERIFIED'
      : 'NOT_APPLICABLE',
    cachedValue: cell.provenance.cachedValue,
    asOfDate: dataset.asOfDate || 'UNCONFIRMED',
    mappingVersion: dataset.mappingVersion,
  };
}

export function buildSourceValueTrace(
  dataset: Dataset,
  record: SourceRecord,
  fieldId: string
): CalculationTrace {
  const cell = record.metrics[fieldId];
  const ref = makeSourceCellRef(dataset, cell);
  const traceId = `TRACE_SRC_${dataset.id}_${record.id}_${fieldId}`;

  return {
    traceId,
    indicatorId: fieldId,
    localityId: record.localityId,
    localityName: record.localityName,
    resultKind: 'SOURCE_VALUE',
    result: {
      exactDecimal: cell.normalizedDecimal,
      displayedText:
        cell.state === 'MISSING'
          ? 'Chưa có số liệu (MISSING)'
          : cell.state === 'FORMULA_ERROR'
          ? `Lỗi công thức nguồn (${cell.raw})`
          : cell.normalizedDecimal ?? String(cell.raw ?? ''),
      canonicalUnit: cell.unit,
      displayUnit: cell.unit,
      state: cell.state,
    },
    formula: {
      formulaId: 'DIRECT_SOURCE_CELL',
      formulaVersion: '2.2',
      readableExpression: cell.provenance.formula
        ? `Giá trị nhập trực tiếp từ nguồn (ô ${ref.address} có công thức nguồn Excel: =${cell.provenance.formula})`
        : `Giá trị nhập trực tiếp từ nguồn, không phải kết quả tính (${ref.sheetName}!${ref.address})`,
      expressionTree: { type: 'SOURCE_CELL', address: ref.address, sourceFormula: cell.provenance.formula },
      method: 'DIRECT_READ',
      roundingPolicy: 'NONE_RAW_SOURCE',
      tolerancePolicy: 'EXACT',
    },
    scope: {
      type: 'SOURCE_CELL',
      sourceDatasetIds: [dataset.id],
      selectedLocalityIds: [record.localityId],
      matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
      asOfDates: [dataset.asOfDate || 'UNCONFIRMED'],
    },
    operands: [
      {
        role: 'source',
        fieldId,
        exactValue: cell.normalizedDecimal,
        unit: cell.unit,
        state: cell.state,
        sources: [ref],
      },
    ],
    population: {
      eligibleCount: 1,
      includedCount: cell.state === 'VALUE' || cell.state === 'ZERO' ? 1 : 0,
      excludedCount: cell.state === 'VALUE' || cell.state === 'ZERO' ? 0 : 1,
      missingCount: cell.state === 'MISSING' ? 1 : 0,
      includedRecordIds:
        cell.state === 'VALUE' || cell.state === 'ZERO' ? [record.id] : [],
      excludedRecordIds:
        cell.state === 'VALUE' || cell.state === 'ZERO' ? [] : [record.id],
    },
    coverageDetails: [],
    exclusions: [],
    steps: [
      {
        operation: 'READ_SOURCE_CELL',
        inputs: [`${ref.sheetName}!${ref.address}`],
        output: cell.normalizedDecimal,
        inputUnit: cell.unit,
        outputUnit: cell.unit,
        reason: 'Giá trị nhập trực tiếp từ nguồn, không phải kết quả tính của ứng dụng.',
      },
    ],
    quality: {
      status:
        cell.state === 'FORMULA_ERROR'
          ? 'SOURCE_ERROR'
          : cell.state === 'MISSING'
          ? 'INSUFFICIENT_COMPONENTS'
          : 'COMPLETE',
      warningIds: [],
    },
    sourceRefs: [ref],
    createdAt: new Date().toISOString(),
    engineVersion: '2.2.0',
    datasetHashes: [dataset.workbookSha256],
  };
}

/**
 * Computes a benchmark ratio `SUM(numerator) / SUM(denominator) * 100`
 * strictly following Master V2.2 §3, §6A.3, and §6A.3a (R04 zero-denominator rule).
 */
export function computeBenchmarkRatio(params: {
  indicatorId: string;
  dataset: Dataset;
  baselineLocalities: Locality[];
  numeratorField: string;
  denominatorField: string;
  scopeType:
    | 'LOCALITIES_FULL_114'
    | 'LOCALITIES_AVAILABLE_N'
    | 'PROJECT_PORTFOLIO_CITY'
    | 'CITY_TOTAL_OFFICIAL'
    | 'SELECTED_UNITS';
  selectedLocalityIds?: string[];
  decimals?: number;
  excludeUnplanned251163?: boolean;
  /** Used in T55/T56 regression tests to verify the engine rejects naive B_i > 0 filtering */
  naiveExcludeZeroDenominatorForTestOnly?: boolean;
  annualBudgetDataset?: Dataset;
  /** Official report comparisons require verified population and all operands. */
  requireCompleteCoverage?: boolean;
}): {
  exactPercent: Decimal | null;
  exactRatio: Decimal | null;
  numeratorSum: Decimal;
  denominatorSum: Decimal;
  displayedText: string;
  scopeLabel: string;
  trace: CalculationTrace;
} {
  const {
    indicatorId,
    dataset,
    baselineLocalities,
    numeratorField,
    denominatorField,
    scopeType,
    selectedLocalityIds,
    decimals = 2,
    excludeUnplanned251163 = false,
    naiveExcludeZeroDenominatorForTestOnly = false,
  } = params;

  const budget = dataset.sourceType==='REV' && isRevAnnualField(denominatorField) ? params.annualBudgetDataset : undefined;
  const denDataset=budget??dataset;
  const budgetRecords=budget?new Map(budget.records.map(r=>[r.localityId,r])):undefined;
  const limitedDisb=isDisbLimitedSource(dataset);
  const strict = params.requireCompleteCoverage && scopeType !== 'SELECTED_UNITS' && scopeType !== 'CITY_TOTAL_OFFICIAL';
  const gate = strict ? reportBenchmarkCoverage(dataset, budget ? [numeratorField] : [numeratorField,denominatorField]) : undefined;
  const budgetGate = strict && budget ? reportBenchmarkCoverage(budget,[denominatorField]) : undefined;
  const invalidCoverage = gate && (!gate.ok || (budgetGate && (!budgetGate.ok || dataset.records.some(r=>!budgetRecords?.has(r.localityId)))));
  const expectedCount = gate?.expectedCount ?? (limitedDisb?114:baselineLocalities.length || 114);
  const blockedMessage = gate && invalidCoverage ? (!gate.ok ? gate.message : (budgetGate?.message || 'Nguồn dự toán không khớp danh mục')+' Không dùng mẫu số không cùng phạm vi.') : undefined;

  // Handle DISB CITY_TOTAL_OFFICIAL (Row 7, optionally minus Row 145)
  if (
    dataset.sourceType === 'DISB' &&
    scopeType === 'CITY_TOTAL_OFFICIAL' &&
    dataset.citySummaryRecord
  ) {
    const cityRec = dataset.citySummaryRecord;
    const fCell = cityRec.metrics['adjusted_total_plan'];
    const iCell = cityRec.metrics['disbursed_total'];
    const fDec = new Decimal(fCell.normalizedDecimal || '0');
    let iDec = new Decimal(iCell.normalizedDecimal || '0');
    const sourceRefs: SourceCellRef[] = [
      makeSourceCellRef(dataset, iCell),
      makeSourceCellRef(dataset, fCell),
    ];
    const exclusions: CalculationTrace['exclusions'] = [];

    if (excludeUnplanned251163 && dataset.unplannedDisbursementRecord) {
      const unpCell =
        dataset.unplannedDisbursementRecord.metrics['disbursed_total'];
      if (unpCell?.normalizedDecimal) {
        iDec = iDec.minus(new Decimal(unpCell.normalizedDecimal));
        sourceRefs.push(makeSourceCellRef(dataset, unpCell));
        exclusions.push({
          recordId: 'DISB_R145',
          affectedOperand: 'numerator',
          reasonCode: 'SCENARIO_EXCLUSION',
          explanation:
            'Loại khoản giải ngân 251.163 triệu đồng ngoài kế hoạch vốn thành phố giao tại dòng 145.',
          sourceCell: 'I145',
          sourceValue: unpCell.normalizedDecimal,
        });
      }
    }

    const ratio = iDec.div(fDec);
    const pct = ratio.mul(100);
    const displayedText = formatVnPercent(pct, decimals);
    const scopeLabel = excludeUnplanned251163
      ? 'Toàn thành phố (đã loại 251,163 tỷ giải ngân ngoài kế hoạch tại I145)'
      : 'Toàn thành phố (theo hiển thị nguồn I7/F7, gồm cả đơn vị ngoài khối xã/phường)';

    const trace: CalculationTrace = {
      traceId: `TRACE_BM_${indicatorId}_CITY_${excludeUnplanned251163 ? 'ADJ' : 'RAW'}`,
      indicatorId,
      resultKind: 'CALCULATED',
      result: {
        exactDecimal: pct.toString(),
        displayedText,
        canonicalUnit: 'percent',
        displayUnit: '%',
        state: 'VALUE',
      },
      formula: {
        formulaId: excludeUnplanned251163
          ? 'CITY_TOTAL_EXCL_ROW145'
          : 'CITY_TOTAL_RAW_ROW7',
        formulaVersion: '2.2',
        readableExpression: excludeUnplanned251163
          ? '(I7 - I145) / F7 * 100'
          : 'I7 / F7 * 100',
        expressionTree: {
          op: 'MUL',
          lhs: {
            op: 'DIV',
            num: excludeUnplanned251163 ? 'I7 - I145' : 'I7',
            den: 'F7',
          },
          rhs: 100,
        },
        method: excludeUnplanned251163
          ? 'CITY_ADJUSTED_SCENARIO'
          : 'RATIO_OF_SUMS',
        roundingPolicy: `ROUND_HALF_UP_${decimals}`,
        tolerancePolicy: 'EXACT_DECIMAL',
      },
      scope: {
        type: 'CITY_TOTAL_OFFICIAL',
        sourceDatasetIds: [dataset.id],
        selectedLocalityIds: [],
        matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
        asOfDates: [dataset.asOfDate],
      },
      operands: [
        {
          role: 'numerator',
          fieldId: 'disbursed_total',
          exactValue: iDec.toString(),
          unit: 'million_vnd',
          state: 'VALUE',
          sources: [makeSourceCellRef(dataset, iCell)],
        },
        {
          role: 'denominator',
          fieldId: 'adjusted_total_plan',
          exactValue: fDec.toString(),
          unit: 'million_vnd',
          state: 'VALUE',
          sources: [makeSourceCellRef(dataset, fCell)],
        },
      ],
      population: {
        eligibleCount: 1,
        includedCount: 1,
        excludedCount: exclusions.length,
        missingCount: 0,
        includedRecordIds: ['DISB_R7'],
        excludedRecordIds: exclusions.map((e) => e.recordId),
      },
      coverageDetails: [],
      exclusions,
      steps: [
        {
          operation: 'DIVIDE_AND_PERCENT',
          inputs: [iDec.toString(), fDec.toString()],
          output: pct.toString(),
          inputUnit: 'million_vnd',
          outputUnit: 'percent',
          reason: scopeLabel,
        },
        {
          operation: 'ROUND',
          inputs: [pct.toString()],
          output: displayedText,
          inputUnit: 'percent',
          outputUnit: '%',
          reason: `Làm tròn ROUND_HALF_UP ${decimals} chữ số thập phân`,
        },
      ],
      quality: {
        status: 'COMPLETE',
        warningIds: [],
      },
      sourceRefs,
      createdAt: new Date().toISOString(),
      engineVersion: '2.2.0',
      datasetHashes: [dataset.workbookSha256],
    };

    return {
      exactPercent: pct,
      exactRatio: ratio,
      numeratorSum: iDec,
      denominatorSum: fDec,
      displayedText,
      scopeLabel,
      trace,
    };
  }

  // Filter candidate records by scope
  const selectedSet =
    scopeType === 'SELECTED_UNITS' && selectedLocalityIds
      ? new Set(selectedLocalityIds)
      : null;

  const candidateRecords = dataset.records.filter((r) =>
    selectedSet ? selectedSet.has(r.localityId) : true
  );

  let numSum = new Decimal(0);
  let denSum = new Decimal(0);
  let missingDeclaredAreaSum = new Decimal(0);

  const includedRecordIds: string[] = [];
  const excludedRecordIds: string[] = [];
  const exclusions: CalculationTrace['exclusions'] = [];
  const coverageDetails: CoverageDetail[] = [];
  const zeroDenominatorContributors: ZeroDenominatorContributor[] = [];
  const sourceRefs: SourceCellRef[] = [];

  // Coverage check for missing localities in dataset vs baseline
  if (scopeType !== 'SELECTED_UNITS') {
    const presentLocIds = new Set(
      dataset.sourceType === 'GPMB' && dataset.localityGroupSummaries
        ? Object.keys(dataset.localityGroupSummaries)
        : dataset.records.map((r) => r.localityId)
    );
    for (const loc of baselineLocalities) {
      if (!presentLocIds.has(loc.id)) {
        coverageDetails.push({
          localityId: loc.id,
          localityName: loc.canonicalNameNFC,
          sourceDatasetId: dataset.id,
          sourceType: dataset.sourceType as 'REV' | 'DISB' | 'GPMB',
          status: 'NO_LOCALITY_RECORD',
          reason: `Không có bản ghi của "${loc.canonicalNameNFC}" trong ${dataset.sourceSheet} (không tự bù 0).`,
          sourceSheet: dataset.sourceSheet,
          asOfDate: dataset.asOfDate || 'UNCONFIRMED',
          impactOnComputation: 'Không tính vào tập N địa phương có dữ liệu.',
        });
        exclusions.push({
          recordId: loc.id,
          affectedOperand: 'both',
          reasonCode: 'SOURCE_NOT_PRESENT',
          explanation: `Địa phương "${loc.canonicalNameNFC}" không có bản ghi trong nguồn ${dataset.sourceSheet}.`,
        });
        excludedRecordIds.push(loc.id);
      }
    }
  } else if (selectedLocalityIds) {
    const presentLocIds = new Set(
      dataset.sourceType === 'GPMB' && dataset.localityGroupSummaries
        ? Object.keys(dataset.localityGroupSummaries)
        : dataset.records.map((r) => r.localityId)
    );
    for (const locId of selectedLocalityIds) {
      if (!presentLocIds.has(locId)) {
        const locObj = baselineLocalities.find((l) => l.id === locId);
        const locName = locObj ? locObj.canonicalNameNFC : locId;
        coverageDetails.push({
          localityId: locId,
          localityName: locName,
          sourceDatasetId: dataset.id,
          sourceType: dataset.sourceType as 'REV' | 'DISB' | 'GPMB',
          status: 'NO_LOCALITY_RECORD',
          reason: `Địa phương được chọn "${locName}" không có bản ghi trong ${dataset.sourceSheet}.`,
          sourceSheet: dataset.sourceSheet,
          asOfDate: dataset.asOfDate || 'UNCONFIRMED',
          impactOnComputation: 'Bỏ qua khỏi tổng nhóm, gắn cảnh báo thiếu nguồn.',
        });
        exclusions.push({
          recordId: locId,
          affectedOperand: 'both',
          reasonCode: 'SOURCE_NOT_PRESENT',
          explanation: `Địa phương "${locName}" không có bản ghi trong ${dataset.sourceSheet}.`,
        });
        excludedRecordIds.push(locId);
      }
    }
  }

  // Iterate over candidate records
  for (const rec of candidateRecords) {
    const numCell = rec.metrics[numeratorField];
    const denCell = budgetRecords ? budgetRecords.get(rec.localityId)?.metrics[denominatorField] : rec.metrics[denominatorField];
    if (!numCell || !denCell) {
      excludedRecordIds.push(rec.id);
      exclusions.push({recordId:rec.id,affectedOperand:!numCell?'numerator':'denominator',reasonCode:'MISSING_INPUT',explanation:'Thiếu toán hạng nguồn; không tính tỷ lệ, không thay dự toán mốc bằng số nguồn mới.'});
      if(budget&&!denCell)coverageDetails.push({localityId:rec.localityId,localityName:rec.localityName,sourceDatasetId:budget.id,sourceType:'REV',fieldId:denominatorField,status:'FIELD_MISSING',reason:'Thiếu dự toán năm ở nguồn mốc.'});
      continue;
    }

    // Special case: GPMB recorded area ratio (D present, I may be MISSING on rows 107, 173, 365)
    if (dataset.sourceType === 'GPMB' && numeratorField === 'gpmb_recorded_area') {
      const dValid = denCell.state === 'VALUE' || denCell.state === 'ZERO';
      const iValid = numCell.state === 'VALUE' || numCell.state === 'ZERO';

      if (dValid && denCell.normalizedDecimal) {
        const dVal = new Decimal(denCell.normalizedDecimal);
        denSum = denSum.plus(dVal);
        sourceRefs.push(makeSourceCellRef(dataset, denCell));

        if (iValid && numCell.normalizedDecimal) {
          const iVal = new Decimal(numCell.normalizedDecimal);
          numSum = numSum.plus(iVal);
          includedRecordIds.push(rec.id);
          sourceRefs.push(makeSourceCellRef(dataset, numCell));
        } else {
          // I is MISSING (e.g., rows 107, 173, 365)
          missingDeclaredAreaSum = missingDeclaredAreaSum.plus(dVal);
          includedRecordIds.push(rec.id); // Included in denominator per Excel SUM policy
          coverageDetails.push({
            localityId: rec.localityId,
            localityName: rec.localityName,
            sourceDatasetId: dataset.id,
            sourceType: 'GPMB',
            fieldId: numeratorField,
            status: 'FIELD_MISSING',
            reason: `Dự án STT ${rec.projectStt} (dòng ${rec.sourceRow}, ${rec.localityName}) có D${rec.sourceRow}=${dVal.toString()} m² nhưng I${rec.sourceRow} trống (MISSING).`,
            sourceSheet: dataset.sourceSheet,
            sourceCell: `I${rec.sourceRow}`,
            asOfDate: dataset.asOfDate,
            impactOnComputation: `Giữ D=${dVal.toString()} m² trong mẫu số, I chưa có dữ liệu không đóng góp vào tử số đã ghi nhận; gắn cờ PARTIAL_AGGREGATE.`,
          });
          exclusions.push({
            recordId: rec.id,
            affectedOperand: 'numerator',
            reasonCode: 'MISSING_INPUT',
            explanation: `Ô I${rec.sourceRow} trống (MISSING); diện tích phải GPMB D${rec.sourceRow}=${dVal.toString()} m² vẫn nằm trong mẫu số tổng.`,
            sourceCell: `I${rec.sourceRow}`,
            sourceValue: null,
          });
        }
      } else {
        excludedRecordIds.push(rec.id);
        exclusions.push({
          recordId: rec.id,
          affectedOperand: 'denominator',
          reasonCode: 'MISSING_INPUT',
          explanation: `Ô D${rec.sourceRow} thiếu hoặc không hợp lệ.`,
          sourceCell: `D${rec.sourceRow}`,
        });
      }
      continue;
    }

    // Standard RATIO(SUM(A), SUM(B)) with Rule P0 / R04
    const numValid = numCell.state === 'VALUE' || numCell.state === 'ZERO';
    const denValid = denCell.state === 'VALUE' || denCell.state === 'ZERO';

    if (!numValid || !denValid || !numCell.normalizedDecimal || !denCell.normalizedDecimal) {
      excludedRecordIds.push(rec.id);
      exclusions.push({
        recordId: rec.id,
        affectedOperand: !numValid ? 'numerator' : 'denominator',
        reasonCode:
          numCell.state === 'FORMULA_ERROR' || denCell.state === 'FORMULA_ERROR'
            ? 'FORMULA_ERROR'
            : 'MISSING_INPUT',
        explanation: `Bản ghi ${rec.id} (${rec.localityName}) có toán hạng thiếu hoặc lỗi công thức.`,
        sourceCell: !numValid ? numCell.provenance.cell : denCell.provenance.cell,
      });
      continue;
    }

    const numDec = new Decimal(numCell.normalizedDecimal);
    const denDec = new Decimal(denCell.normalizedDecimal);

    if (denDec.isZero()) {
      if (naiveExcludeZeroDenominatorForTestOnly) {
        // Anti-regression test mode (T55, T56): records the wrong exclusion so tests can assert it FAILS policy
        excludedRecordIds.push(rec.id);
        exclusions.push({
          recordId: rec.id,
          affectedOperand: 'both',
          reasonCode: 'NO_VALID_DENOMINATOR',
          explanation: `[SAI QUY TẮC R04] Loại bỏ dòng ${rec.sourceRow} (${rec.localityName}) vì mẫu số bằng 0 làm mất ${numDec.toString()} ở tử số.`,
          sourceCell: denCell.provenance.cell,
          sourceValue: numDec.toString(),
        });
        continue;
      }

      // Rule P0 / R04: B_i = 0 is a VALID ZERO and MUST be included in both sums!
      zeroDenominatorContributors.push({
        recordId: rec.id,
        localityId: rec.localityId,
        localityName: rec.localityName,
        numeratorFieldId: numeratorField,
        denominatorFieldId: denominatorField,
        numeratorExactDecimal: numDec.toString(),
        denominatorExactDecimal: '0',
        numeratorSource: makeSourceCellRef(dataset, numCell),
        denominatorSource: makeSourceCellRef(denDataset, denCell),
      });
    }

    numSum = numSum.plus(numDec);
    denSum = denSum.plus(denDec);
    includedRecordIds.push(rec.id);
    sourceRefs.push(
      makeSourceCellRef(dataset, numCell),
      makeSourceCellRef(denDataset, denCell)
    );
  }

  let exactRatio: Decimal | null = null;
  let exactPercent: Decimal | null = null;
  let displayedText = 'Không có cơ sở tính tỷ lệ';
  let qualityStatus: CalculationQuality = 'COMPLETE';
  let resultState: ValueState = 'VALUE';

  if (invalidCoverage) {
    qualityStatus = 'INCOMPARABLE_SCOPE';
    resultState = 'NOT_APPLICABLE';
    displayedText = blockedMessage!;
  } else if (denSum.isZero()) {
    qualityStatus = 'DENOMINATOR_ZERO';
    resultState = 'NOT_APPLICABLE';
    displayedText = numSum.gt(0)
      ? 'Phát sinh ngoài dự toán/kế hoạch (Tổng mẫu số = 0)'
      : 'Không có cơ sở tính tỷ lệ';
  } else {
    exactRatio = numSum.div(denSum);
    exactPercent = exactRatio.mul(100);
    displayedText = formatVnPercent(exactPercent, decimals);

    if (limitedDisb || missingDeclaredAreaSum.gt(0)) {
      qualityStatus = 'PARTIAL_AGGREGATE';
    } else if (naiveExcludeZeroDenominatorForTestOnly) {
      qualityStatus = 'SOURCE_ERROR';
    }
  }

  const presentUnitsCount = gate?.presentCount ?? (
    dataset.sourceType === 'GPMB' ? dataset.unitCount : includedRecordIds.length);
  const scopeLabel = gate ? (blockedMessage || gate.message) :
    limitedDisb ? `${presentUnitsCount}/114 địa phương có số liệu trong phụ lục; không đại diện toàn thành phố` :
    scopeType === 'LOCALITIES_FULL_114'
      ? `114/${expectedCount} địa phương`
      : scopeType === 'LOCALITIES_AVAILABLE_N' || scopeType === 'PROJECT_PORTFOLIO_CITY'
      ? dataset.sourceType === 'GPMB'
        ? `Danh mục dự án tại ${presentUnitsCount}/${expectedCount} địa bàn có dữ liệu (${includedRecordIds.length} dự án, PARTIAL_AGGREGATE)`
        : `${presentUnitsCount}/${expectedCount} địa phương có dữ liệu (tham khảo, thiếu ${expectedCount - presentUnitsCount} địa phương)`
      : `Nhóm ${selectedLocalityIds?.length ?? 0} địa phương đang chọn`;

  const trace: CalculationTrace = {
    traceId: `TRACE_BM_${indicatorId}_${scopeType}_${dataset.id}`,
    indicatorId,
    resultKind: 'CALCULATED',
    result: {
      exactDecimal: exactPercent ? exactPercent.toString() : null,
      displayedText,
      canonicalUnit: 'percent',
      displayUnit: '%',
      state: resultState,
    },
    formula: {
      formulaId:
        dataset.sourceType === 'GPMB'
          ? 'GPMB_RECORDED_AREA_RATIO_BENCHMARK'
          : 'BENCHMARK_RATIO_OF_SUMS_R04',
      formulaVersion: '2.2',
      readableExpression: `SUM(${numeratorField}) / SUM(${denominatorField}) * 100 (${scopeLabel})${budget&&budget.id!==dataset.id?' — thu kỳ hiện hành / dự toán năm từ nguồn mốc '+budget.sourceFilename:''}`,
      expressionTree: {
        op: 'MUL',
        lhs: {
          op: 'DIV',
          num: { op: 'SUM', field: numeratorField },
          den: { op: 'SUM', field: denominatorField },
        },
        rhs: 100,
      },
      method:
        dataset.sourceType === 'GPMB'
          ? 'GPMB_RECORDED_AREA_RATIO'
          : 'RATIO(SUM(A),SUM(B))',
      roundingPolicy: `ROUND_HALF_UP_${decimals}`,
      tolerancePolicy: 'EXACT_DECIMAL',
    },
    scope: {
      type: scopeType,
      sourceDatasetIds: [...new Set([dataset.id,denDataset.id])],
      selectedLocalityIds: selectedLocalityIds ?? [],
      expectedCount,
      matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
      asOfDates: [...new Set([dataset.asOfDate || 'UNCONFIRMED',denDataset.asOfDate || 'UNCONFIRMED'])],
    },
    operands: [
      {
        role: 'numerator_sum',
        fieldId: numeratorField,
        exactValue: numSum.toString(),
        unit: dataset.sourceType === 'GPMB' ? 'm2' : 'million_vnd',
        state: numSum.isZero() ? 'ZERO' : 'VALUE',
        sources: sourceRefs.slice(0, 20),
      },
      {
        role: 'denominator_sum',
        fieldId: denominatorField,
        exactValue: denSum.toString(),
        unit: dataset.sourceType === 'GPMB' ? 'm2' : 'million_vnd',
        state: denSum.isZero() ? 'ZERO' : 'VALUE',
        sources: sourceRefs.slice(0, 20),
      },
    ],
    population: {
      eligibleCount:
        dataset.sourceType === 'GPMB' ? candidateRecords.length : expectedCount,
      includedCount: includedRecordIds.length,
      excludedCount: excludedRecordIds.length,
      missingCount: gate?.missingCount ?? (limitedDisb?Math.max(coverageDetails.length,114-presentUnitsCount):coverageDetails.length),
      includedRecordIds,
      excludedRecordIds,
    },
    coverageDetails,
    exclusions,
    zeroDenominatorContributors:
      zeroDenominatorContributors.length > 0
        ? zeroDenominatorContributors
        : undefined,
    steps: [
      {
        operation: 'SUM_NUMERATOR',
        inputs: [`${includedRecordIds.length} bản ghi hợp lệ`],
        output: numSum.toString(),
        inputUnit: dataset.sourceType === 'GPMB' ? 'm2' : 'million_vnd',
        outputUnit: dataset.sourceType === 'GPMB' ? 'm2' : 'million_vnd',
        reason:
          zeroDenominatorContributors.length > 0
            ? `Cộng tử số bao gồm cả ${zeroDenominatorContributors.length} dòng có mẫu số = 0 (đóng góp ${zeroDenominatorContributors
                .reduce((a, b) => a.plus(new Decimal(b.numeratorExactDecimal)), new Decimal(0))
                .toString()} triệu đồng theo R04)`
            : 'Cộng toàn bộ tử số hợp lệ trong phạm vi',
      },
      {
        operation: 'SUM_DENOMINATOR',
        inputs: [`${includedRecordIds.length} bản ghi hợp lệ`],
        output: denSum.toString(),
        inputUnit: dataset.sourceType === 'GPMB' ? 'm2' : 'million_vnd',
        outputUnit: dataset.sourceType === 'GPMB' ? 'm2' : 'million_vnd',
        reason: 'Cộng toàn bộ mẫu số hợp lệ trong phạm vi',
      },
      {
        operation: 'RATIO_PERCENT',
        inputs: [numSum.toString(), denSum.toString()],
        output: exactPercent ? exactPercent.toString() : null,
        inputUnit: 'ratio',
        outputUnit: 'percent',
        reason: blockedMessage || 'Chia tổng tử số cho tổng mẫu số và nhân 100 (không lấy AVERAGE tỷ lệ)',
      },
      {
        operation: 'ROUND',
        inputs: [exactPercent ? exactPercent.toString() : 'null'],
        output: displayedText,
        inputUnit: 'percent',
        outputUnit: '%',
        reason: `Làm tròn trình bày ROUND_HALF_UP (${decimals} chữ số thập phân)`,
      },
    ],
    quality: {
      status: budget && excludedRecordIds.length && qualityStatus==='COMPLETE' ? 'PARTIAL_AGGREGATE' : qualityStatus,
      warningIds: invalidCoverage ? [REPORT_BENCHMARK_COVERAGE_RULE] : [],
      missingDeclaredAmount: missingDeclaredAreaSum.gt(0)
        ? missingDeclaredAreaSum.toString()
        : undefined,
      coverageRatio: `${presentUnitsCount}/${expectedCount}`,
    },
    sourceRefs,
    createdAt: new Date().toISOString(),
    engineVersion: '2.2.0',
    datasetHashes: [...new Set([dataset.workbookSha256,denDataset.workbookSha256])],
  };

  return {
    exactPercent,
    exactRatio,
    numeratorSum: numSum,
    denominatorSum: denSum,
    displayedText,
    scopeLabel,
    trace,
  };
}

/**
 * Computes average capital plan per locality: SUM(F13:F126) / 114 (T02)
 */
export function computeDisbPlanPerUnitBenchmark(
  disbDataset: Dataset,
  moneyUnit: 'billion' | 'million' = 'billion',
  decimals = 2
): {
  exactMillion: Decimal;
  exactDisplayUnit: Decimal;
  displayedText: string;
  trace: CalculationTrace;
} {
  let sumF = new Decimal(0);
  const includedIds: string[] = [];
  const sourceRefs: SourceCellRef[] = [];

  for (const rec of disbDataset.records) {
    const fCell = rec.metrics['adjusted_total_plan'];
    if (fCell && (fCell.state === 'VALUE' || fCell.state === 'ZERO') && fCell.normalizedDecimal) {
      sumF = sumF.plus(new Decimal(fCell.normalizedDecimal));
      includedIds.push(rec.id);
      sourceRefs.push(makeSourceCellRef(disbDataset, fCell));
    }
  }

  const count = includedIds.length;
  const limited=isDisbLimitedSource(disbDataset);
  const avgMillion = count > 0 ? sumF.div(count) : new Decimal(0);
  const avgDisplay =
    moneyUnit === 'billion' ? millionToBillion(avgMillion) : avgMillion;
  const unitText = moneyUnit === 'billion' ? 'tỷ đồng' : 'triệu đồng';
  const displayedText = `${formatVnNumber(avgDisplay, decimals)} ${unitText}`;
  const disbProfile = getDisbDatasetProfile(disbDataset);
  const planCol = disbProfile.planCol;
  const planRange = formatDisbDatasetRange(disbDataset,'adjusted_total_plan');

  const trace: CalculationTrace = {
    traceId: `TRACE_BM_DISB_PLAN_PER_UNIT_${disbDataset.id}`,
    indicatorId: 'DISB_PLAN_PER_UNIT',
    resultKind: 'CALCULATED',
    result: {
      exactDecimal: avgDisplay.toString(),
      displayedText,
      canonicalUnit: moneyUnit === 'billion' ? 'billion_vnd' : 'million_vnd',
      displayUnit: unitText,
      state: 'VALUE',
    },
    formula: {
      formulaId: 'DISB_MEAN_PLAN_PER_LOCALITY',
      formulaVersion: '2.2',
      readableExpression: `SUM(${planRange}) / ${count}${moneyUnit === 'billion' ? ' / 1000' : ''}`,
      expressionTree: { op: 'DIV', lhs: `SUM(${planCol})`, rhs: count },
      method: 'MEAN_ABSOLUTE_PER_UNIT',
      roundingPolicy: `ROUND_HALF_UP_${decimals}`,
      tolerancePolicy: 'EXACT_DECIMAL',
    },
    scope: {
      type: limited?'LOCALITIES_AVAILABLE_N':'LOCALITIES_FULL_114',
      sourceDatasetIds: [disbDataset.id],
      selectedLocalityIds: [],
      expectedCount: 114,
      matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
      asOfDates: [disbDataset.asOfDate],
    },
    operands: [
      {
        role: 'sum_plan_million',
        fieldId: 'adjusted_total_plan',
        exactValue: sumF.toString(),
        unit: 'million_vnd',
        state: 'VALUE',
        sources: sourceRefs.slice(0, 15),
      },
    ],
    population: {
      eligibleCount: 114,
      includedCount: count,
      excludedCount: limited?114-count:0,
      missingCount: limited?114-count:0,
      includedRecordIds: includedIds,
      excludedRecordIds: [],
    },
    coverageDetails: [],
    exclusions: [],
    steps: [
      {
        operation: 'SUM',
        inputs: [`${count} dòng ${planRange}`],
        output: sumF.toString(),
        inputUnit: 'million_vnd',
        outputUnit: 'million_vnd',
        reason: 'Cộng tổng kế hoạch vốn hiện hành của '+count+' địa phương có dữ liệu',
      },
      {
        operation: 'DIVIDE_BY_UNIT_COUNT',
        inputs: [sumF.toString(), String(count)],
        output: avgMillion.toString(),
        inputUnit: 'million_vnd',
        outputUnit: 'million_vnd',
        reason: 'Chia tổng kế hoạch vốn cho '+count+' địa phương có dữ liệu (mức vốn bình quân tuyệt đối)',
      },
      {
        operation: 'UNIT_CONVERSION',
        inputs: [avgMillion.toString()],
        output: avgDisplay.toString(),
        inputUnit: 'million_vnd',
        outputUnit: unitText,
        reason:
          moneyUnit === 'billion'
            ? 'Quy đổi triệu đồng sang tỷ đồng (÷ 1.000)'
            : 'Giữ nguyên triệu đồng',
      },
    ],
    quality: {
      status: limited?'PARTIAL_AGGREGATE':'COMPLETE',
      warningIds: [],
      coverageRatio: `${count}/114`,
    },
    sourceRefs,
    createdAt: new Date().toISOString(),
    engineVersion: '2.2.0',
    datasetHashes: [disbDataset.workbookSha256],
  };

  return {
    exactMillion: avgMillion,
    exactDisplayUnit: avgDisplay,
    displayedText,
    trace,
  };
}

/** Whole-locality annual revenue budget, independent of selected localities.
 * The recognized official subtotal is authoritative; reconcile it to distinct
 * locality rows. Never replace a missing record by zero or change /114. */
function budgetAdjustment(diff:Decimal,unit:'billion'|'million',decimals:number):string{
  if(diff.isZero())return 'giữ nguyên';
  const abs=diff.abs(),display=unit==='billion'?abs.div(1000):abs;
  const direction=diff.gt(0)?'tăng ':'giảm ';
  // Do not display a nonzero difference as zero in the chosen report unit.
  if(display.toDecimalPlaces(decimals).isZero())return direction+formatVnNumber(abs.mul(1000000),Math.max(0,abs.mul(1000000).decimalPlaces()))+' đồng';
  return direction+formatVnNumber(display,decimals)+(unit==='billion'?' tỷ':' triệu đồng');
}
function appendRevComparison(trace:CalculationTrace,current:Dataset,comparison:Dataset|undefined,currentValue:Decimal,oldCell:MetricCellValue|undefined,moneyUnit:'billion'|'million',decimals:number):string|undefined{
  if(!revBudgetComparisonRequired(current))return undefined;
  const old=annualBudgetValue(oldCell);
  if(!comparison||comparison.workbookSha256!==REV_COMPARE_SHA||comparison.asOfDate!==REV_COMPARE_DATE||old===undefined){
    trace.quality.warningIds.push('REV_COMPARE_30_NOV_MISSING');
    trace.steps.push({operation:'COMPARE_30_NOV',inputs:[currentValue.toString()],output:null,reason:'Thiếu mốc 30/11 hợp lệ; không tự suy diễn chênh lệch.'});
    return 'chưa có số liệu so sánh';
  }
  const diff=currentValue.minus(old),ref=makeSourceCellRef(comparison,oldCell!);
  trace.scope.sourceDatasetIds=[...new Set([...trace.scope.sourceDatasetIds,comparison.id])];
  trace.scope.asOfDates=[...new Set([...trace.scope.asOfDates,comparison.asOfDate])];
  trace.datasetHashes=[...new Set([...trace.datasetHashes,comparison.workbookSha256])];
  trace.sourceRefs.push(ref);
  trace.operands.push({role:'budget_30_nov',fieldId:'annual_total_budget',exactValue:old.toString(),unit:'million_vnd',state:oldCell!.state,sources:[ref]});
  trace.steps.push({operation:'COMPARE_30_NOV',inputs:[currentValue.toString(),old.toString()],output:diff.toString(),inputUnit:'million_vnd',outputUnit:'million_vnd',reason:'Dự toán hiện hành trừ dự toán ngày 30/11; không dùng mốc làm dự toán hiện hành.'});
  trace.formula.readableExpression+='; chênh lệch so 30/11 = '+diff.toString()+' triệu đồng ('+ref.sheetName+'!'+ref.address+')';
  return budgetAdjustment(diff,moneyUnit,decimals);
}
export function computeRevBudgetSummary(rev: Dataset | undefined, baseline: Locality[], moneyUnit: 'billion' | 'million'): CalculationTrace {
  // Round only the displayed total and mean to the nearest selected monetary unit.
  // Keep original precision for reconciliation, calculations and trace operands.
  const decimals = 0;
  // The citywide budget summary reflects only the current source. Prior-period
  // adjustments belong to individual locality budget rows, not this total.
  const expected = 114;
  const field = 'annual_total_budget';
  const records = rev?.records ?? [];
  const refs: SourceCellRef[] = [];
  const ids: string[] = [];
  const coverage: CoverageDetail[] = [];
  const exclusions: CalculationTrace['exclusions'] = [];
  let sum = new Decimal(0);
  const valid = (m: MetricCellValue | undefined): m is MetricCellValue =>
    !!m && (m.state === 'VALUE' || m.state === 'ZERO') && m.unit === 'million_vnd' &&
    m.normalizedDecimal !== null && m.normalizedDecimal !== undefined &&
    Number.isFinite(Number(m.normalizedDecimal)) && Number(m.normalizedDecimal) >= 0;
  // REV parser supplies canonical unique locality records (not the summary).
  const grouped = new Map<string, SourceRecord[]>();
  for (const rec of records) {
    const group = grouped.get(rec.localityId) || [];
    group.push(rec); grouped.set(rec.localityId, group);
  }
  for (const [id, group] of grouped) {
    const rec = group[0], cell = rec.metrics[field];
    if (group.length === 1 && valid(cell) && rev) {
      sum = sum.plus(cell.normalizedDecimal!); ids.push(rec.id); refs.push(makeSourceCellRef(rev, cell));
    } else {
      const reason = group.length !== 1 ? 'Trùng địa phương; không cộng hai lần.' : 'Dự toán thiếu hoặc không hợp lệ; không gán 0.';
      coverage.push({localityId:id,localityName:rec.localityName,sourceDatasetId:rev?.id || '',sourceType:'REV',fieldId:field,status:group.length!==1?'ERROR':'FIELD_MISSING',reason});
      exclusions.push({recordId:rec.id,affectedOperand:field,reasonCode:group.length!==1?'DUPLICATE_IDENTIFIER':'MISSING_INPUT',explanation:reason});
    }
  }
  for (const loc of baseline) if (!grouped.has(loc.id)) {
    coverage.push({localityId:loc.id,localityName:loc.canonicalNameNFC,sourceDatasetId:rev?.id || '',sourceType:'REV',fieldId:field,status:'NO_LOCALITY_RECORD',reason:'Không có bản ghi dự toán trong nguồn REV; không tự gán 0.'});
    exclusions.push({recordId:loc.id,affectedOperand:field,reasonCode:'SOURCE_NOT_PRESENT',explanation:'Thiếu bản ghi địa phương.'});
  }
  const official = rev?.summaryRecord?.metrics[field];
  const officialValue = valid(official) ? new Decimal(official.normalizedDecimal!) : null;
  const officialRef = officialValue !== null && rev && official ? makeSourceCellRef(rev, official) : undefined;
  const gate = rev ? reportBenchmarkCoverage(rev,[field]) : undefined;
  const total = gate?.ok ? (officialValue ?? (ids.length ? sum : null)) : null;
  const mismatch = officialValue !== null && ids.length > 0 && !officialValue.minus(sum).abs().lte('0.000001');
  const incomplete = ids.length !== expected || coverage.length > 0 || mismatch;
  // Keep the previously approved administrative divisor 114 only for a verified source.
  const avg = total!==null && !mismatch ? total.div(expected) : null;
  const convert = (x: Decimal) => moneyUnit === 'billion' ? millionToBillion(x) : x;
  const unit = moneyUnit === 'billion' ? 'tỷ đồng' : 'triệu đồng';
  const displayUnit = moneyUnit === 'billion' ? 'billion_vnd' : 'million_vnd';
  const avgDisplay = avg === null ? null : convert(avg);
  const displayedText = total !== null && avgDisplay !== null
    ? formatVnNumber(convert(total), decimals) + ' ' + unit + '; bình quân ' + formatVnNumber(avgDisplay, decimals) + ' ' + unit + '/địa phương'
    : gate && !gate.ok ? gate.message : total!==null && mismatch ? formatVnNumber(convert(total),decimals)+' '+unit+'; tổng nguồn khác tổng chi tiết, không tính bình quân' : 'Chưa có số liệu dự toán';
  const warningIds = [...(mismatch ? ['REV_BUDGET_TOTAL_MISMATCH'] : []),...(gate&&!gate.ok?[REPORT_BENCHMARK_COVERAGE_RULE]:[])];
  const state: ValueState = avgDisplay === null ? 'MISSING' : avgDisplay.isZero() ? 'ZERO' : 'VALUE';
  const quality: CalculationQuality = total === null ? 'INSUFFICIENT_COMPONENTS' : incomplete ? 'PARTIAL_AGGREGATE' : 'COMPLETE';
  const totalBasis = gate&&!gate.ok ? gate.message : officialRef ? 'Tổng số theo ' + officialRef.sheetName + '!' + officialRef.address : 'SUM(dự toán các địa phương có số hợp lệ)';
  const trace:CalculationTrace = {
    traceId:'TRACE_REV_BUDGET_SUMMARY_'+(rev?.id || 'NO_SOURCE'),indicatorId:'REV_BUDGET_SUMMARY',resultKind:'CALCULATED',
    result:{exactDecimal:avgDisplay?.toString() ?? null,displayedText,canonicalUnit:displayUnit,displayUnit:unit,state},
    formula:{formulaId:'REV_BUDGET_SUMMARY',formulaVersion:'2.2',readableExpression:totalBasis+'; bình quân = tổng / 114'+(moneyUnit==='billion'?' / 1000':'')+(mismatch?'; Cảnh báo: tổng nguồn khác tổng các dòng địa phương.':''),expressionTree:{op:'DIV',lhs:totalBasis,rhs:114},method:'MEAN_ABSOLUTE_PER_UNIT',roundingPolicy:'ROUND_HALF_UP_'+decimals,tolerancePolicy:'EXACT_DECIMAL'},
    scope:{type:'LOCALITIES_FULL_114',sourceDatasetIds:rev?[rev.id]:[],selectedLocalityIds:[],expectedCount:expected,matchingPolicyId:'STRICT_NFC_DIACRITICS_V2_2',asOfDates:rev?[rev.asOfDate]:[]},
    operands:[
      {role:'total_budget_million',fieldId:field,exactValue:total?.toString()??null,unit:'million_vnd',state:total===null?'MISSING':total.isZero()?'ZERO':'VALUE',sources:officialRef?[officialRef]:refs},
      {role:'locality_count_fixed',fieldId:'LOCALITY_COUNT_114',exactValue:'114',unit:'localities',state:'VALUE',sources:[]},
      {role:'sum_available_rows',fieldId:field,exactValue:ids.length?sum.toString():null,unit:'million_vnd',state:ids.length?(sum.isZero()?'ZERO':'VALUE'):'MISSING',sources:refs},
    ],
    population:{eligibleCount:expected,includedCount:ids.length,excludedCount:Math.max(0,expected-ids.length),missingCount:Math.max(0,expected-ids.length),includedRecordIds:ids,excludedRecordIds:exclusions.map(e=>e.recordId)},
    coverageDetails:coverage,exclusions,
    steps:[
      {operation:'SUM',inputs:refs.map(r=>r.address),output:ids.length?sum.toString():null,inputUnit:'million_vnd',outputUnit:'million_vnd',reason:'Cộng mỗi địa phương hợp lệ đúng một lần, không cộng dòng tổng vào các dòng chi tiết.'},
      {operation:'RECONCILE_TOTAL',inputs:[officialValue?.toString()??'MISSING',sum.toString()],output:total?.toString()??null,inputUnit:'million_vnd',outputUnit:'million_vnd',reason:officialRef?(mismatch?'Tổng số chính thức được giữ nguyên, khác tổng chi tiết; cần kiểm tra nguồn.':'Dùng dòng tổng số đã nhận diện của khối địa phương; đối chiếu các dòng chi tiết.'):'Không có dòng tổng hợp hợp lệ; chỉ cộng các dòng hiện có, ghi rõ độ phủ.'},
      {operation:'DIVIDE_BY_UNIT_COUNT',inputs:[total?.toString()??'MISSING','114'],output:avg?.toString()??null,inputUnit:'million_vnd',outputUnit:'million_vnd',reason:'Chia cho đúng 114, không chia theo số đang chọn hay số bản ghi nguồn.'},
      {operation:'UNIT_CONVERSION',inputs:[total?.toString()??'MISSING',avg?.toString()??'MISSING'],output:avgDisplay?.toString()??null,inputUnit:'million_vnd',outputUnit:displayUnit,reason:'Quy đổi cả tổng và bình quân theo đơn vị hiển thị; làm tròn chỉ khi trình bày.'},
    ],
    quality:{status:quality,warningIds,coverageRatio:ids.length+'/114'},
    sourceRefs:officialRef?[officialRef,...refs]:refs,createdAt:new Date().toISOString(),engineVersion:'2.2.0',datasetHashes:rev?[rev.workbookSha256]:[],
  };
  return trace;
}

/** Display the official cached ratio, never the audit's calculated ratio. */
function evaluateOfficialRevRate(indicator:IndicatorDefinition,locality:Locality,current:Dataset,record:SourceRecord,fields:RevDirectRate,decimals:number,budget?:Dataset):EvaluatedReportCell {
  const fixedRecord=budget?.records.find(r=>r.localityId===locality.id);
  const a=auditRevRate(current,record,fields,budget,fixedRecord);
  const {source,numCell,denCell,fixedCell,ratio,num,den,expected,fixedExpected,issue}=a;
  const primary=source?makeSourceCellRef(current,source):undefined;
  const sourceRefs:SourceCellRef[]=primary?[primary]:[];
  const operands:CalculationTrace['operands']=[{role:'source_rate',fieldId:fields.rate,exactValue:ratio?.toString()??null,unit:'ratio',state:source?.state??'MISSING',sources:primary?[primary]:[]}];
  const add=(role:string,fieldId:string,ds:Dataset,m?:MetricCellValue)=>{
    const refs=m?[makeSourceCellRef(ds,m)]:[];
    operands.push({role,fieldId,exactValue:m?.normalizedDecimal??null,unit:m?.unit??'million_vnd',state:m?.state??'MISSING',sources:refs});
    sourceRefs.push(...refs);
  };
  add('audit_numerator',fields.numerator,current,numCell);
  add('audit_current_denominator',fields.denominator,current,denCell);
  if(budget&&budget.id!==current.id)add('audit_fixed_denominator',fields.denominator,budget,fixedCell);
  const percent=ratio?.mul(100);
  // Existing R04 annotation is retained only where no numeric source rate exists.
  const zeroDen=ratio===undefined&&den?.isZero()===true&&num!==undefined;
  const state:ValueState=ratio!==undefined?(ratio.isZero()?'ZERO':'VALUE'):zeroDen?'NOT_APPLICABLE':source?.state==='FORMULA_ERROR'?'FORMULA_ERROR':source?.state==='INVALID'?'INVALID':'MISSING';
  const displayedText=percent!==undefined?formatVnPercent(percent,decimals):zeroDen?(num!.gt(0)?'Phát sinh ngoài dự toán':'Không có cơ sở tính tỷ lệ'):state==='FORMULA_ERROR'?'Lỗi công thức nguồn':state==='INVALID'?'Tỷ lệ nguồn không hợp lệ':'Chưa có tỷ lệ nguồn';
  const qualityStatus:CalculationQuality=ratio!==undefined?'COMPLETE':zeroDen?'DENOMINATOR_ZERO':state==='FORMULA_ERROR'||state==='INVALID'?'SOURCE_ERROR':'INSUFFICIENT_COMPONENTS';
  const traceId='TRACE_REV_SOURCE_RATE_'+indicator.id+'_'+locality.id+'_'+current.id+'_'+(budget?.id??current.id);
  const evidence=primary?primary.fileName+' / '+primary.sheetName+'!'+primary.address:'chưa xác định ô tỷ lệ nguồn';
  const steps:CalculationTrace['steps']=[
    {operation:'READ_SOURCE_RATE',inputs:primary?[evidence]:[],output:ratio?.toString()??null,inputUnit:'ratio',outputUnit:'ratio',reason:'Đọc tỷ lệ chính thức đã lưu trong file REV kỳ hiện hành theo ánh xạ tiêu đề; không dùng phép chia làm giá trị hiển thị.'},
    {operation:'FORMAT_SOURCE_PERCENT',inputs:[ratio?.toString()??'MISSING'],output:percent?.toString()??null,inputUnit:'ratio',outputUnit:'percent',reason:'Đổi tỷ số Excel sang phần trăm; chỉ làm tròn khi hiển thị.'},
    {operation:'AUDIT_CURRENT_RATIO_ONLY',inputs:[num?.toString()??'MISSING',den?.toString()??'MISSING'],output:expected?.mul(100).toString()??null,inputUnit:'million_vnd',outputUnit:'percent',reason:'Kiểm tra tử/mẫu của cùng file; không thay tỷ lệ nguồn.'},
  ];
  if(budget&&budget.id!==current.id)steps.push({operation:'AUDIT_FIXED_BUDGET_RATIO_ONLY',inputs:[num?.toString()??'MISSING',a.fixedDen?.toString()??'MISSING'],output:fixedExpected?.mul(100).toString()??null,inputUnit:'million_vnd',outputUnit:'percent',reason:'Kiểm tra với dự toán năm nguồn mốc; không thay tỷ lệ nguồn.'});
  if(issue)steps.push({operation:'WARNING_SOURCE_RATE',inputs:[],output:null,reason:issue.explanation});
  const trace:CalculationTrace={
    traceId,indicatorId:indicator.id,localityId:locality.id,localityName:locality.canonicalNameNFC,resultKind:'SOURCE_VALUE',
    result:{exactDecimal:percent?.toString()??null,displayedText,canonicalUnit:'percent',displayUnit:'%',state},
    formula:{formulaId:'REV_OFFICIAL_SOURCE_RATE',formulaVersion:'2.2',readableExpression:'Lấy trực tiếp tỷ lệ từ '+evidence+'; phép chia chỉ đối chiếu, không thay giá trị.'+(expected!==undefined?' Kiểm tra cùng file: '+expected.mul(100).toSignificantDigits(12).toString()+'%.':'')+(fixedExpected!==undefined&&budget?.id!==current.id?' Kiểm tra dự toán mốc ('+budget?.sourceFilename+'): '+fixedExpected.mul(100).toSignificantDigits(12).toString()+'%.':''),expressionTree:{op:'SOURCE_RATE',field:fields.rate,address:primary?.address??null},method:'DIRECT_SOURCE_RATE',roundingPolicy:'ROUND_HALF_UP_'+decimals,tolerancePolicy:'AUDIT_RATIO_TOLERANCE_'+REV_RATE_AUDIT_TOLERANCE},
    scope:{type:'SINGLE_LOCALITY',sourceDatasetIds:[...new Set([current.id,...(budget?[budget.id]:[])])],selectedLocalityIds:[locality.id],matchingPolicyId:'STRICT_NFC_DIACRITICS_V2_2',asOfDates:[...new Set([current.asOfDate,...(budget?[budget.asOfDate]:[])])]},
    operands,population:{eligibleCount:1,includedCount:ratio!==undefined?1:0,excludedCount:ratio===undefined?1:0,missingCount:state==='MISSING'?1:0,includedRecordIds:ratio!==undefined?[record.id]:[],excludedRecordIds:ratio===undefined?[record.id]:[]},
    coverageDetails:ratio===undefined?[{localityId:locality.id,localityName:locality.canonicalNameNFC,sourceDatasetId:current.id,sourceType:'REV',fieldId:fields.rate,status:zeroDen?'ZERO_VALID':state==='FORMULA_ERROR'||state==='INVALID'?'ERROR':'FIELD_MISSING',reason:displayedText+'; không tự điền tỷ lệ.',sourceSheet:current.sourceSheet,sourceCell:primary?.address,asOfDate:current.asOfDate}]:[],
    exclusions:[],steps,quality:{status:qualityStatus,warningIds:issue?[issue.id]:[]},sourceRefs,createdAt:new Date().toISOString(),engineVersion:'2.2.0',datasetHashes:[...new Set([current.workbookSha256,...(budget?[budget.workbookSha256]:[])])],
  };
  return {traceId,indicatorId:indicator.id,localityId:locality.id,localityName:locality.canonicalNameNFC,exactDecimal:percent?.toString()??null,numericValueForExcel:ratio?.toNumber()??null,excelFormatType:ratio!==undefined?'PERCENT_RATIO':'TEXT',displayedText,unitLabel:ratio!==undefined?'%':'',state,qualityStatus,hasWarning:!!issue||ratio===undefined,warningCount:issue||ratio===undefined?1:0,trace};
}

export interface EvaluatedReportCell {
  traceId: string;
  indicatorId: string;
  localityId: string;
  localityName: string;
  exactDecimal: string | null;
  numericValueForExcel: number | null;
  excelFormatType: 'MONEY' | 'PERCENT_RATIO' | 'AREA' | 'TEXT';
  displayedText: string;
  unitLabel: string;
  state: ValueState;
  qualityStatus: CalculationQuality;
  hasWarning: boolean;
  warningCount: number;
  officialNote?: string | null;
  inspectionMarker?: string | null;
  adjustmentNote?: string | null;
  trace: CalculationTrace;
}

function buildBenchmarkReportCell(params: {
  bm: ReturnType<typeof computeBenchmarkRatio>;
  indicatorId: string;
  locality: Locality;
  qualityStatus?: CalculationQuality;
}): EvaluatedReportCell {
  const { bm, indicatorId, locality, qualityStatus } = params;
  return {
    traceId: bm.trace.traceId,
    indicatorId,
    localityId: locality.id,
    localityName: locality.canonicalNameNFC,
    exactDecimal: bm.exactPercent ? bm.exactPercent.toString() : null,
    numericValueForExcel: bm.exactRatio ? bm.exactRatio.toNumber() : null,
    excelFormatType: 'PERCENT_RATIO',
    displayedText: bm.displayedText,
    unitLabel: '%',
    state: bm.trace.result.state,
    qualityStatus: qualityStatus ?? bm.trace.quality.status,
    hasWarning: bm.trace.quality.status!=='COMPLETE',
    warningCount: bm.trace.quality.status!=='COMPLETE'?1:0,
    trace: bm.trace,
  };
}

function unavailableDisbCell(ind:IndicatorDefinition,loc:Locality,ds:Dataset,rec:SourceRecord|undefined,fields:string[],state:ValueState,quality:CalculationQuality,message:string):EvaluatedReportCell{
  const refs:SourceCellRef[]=[];
  const operands:CalculationTrace['operands']=fields.map(field=>{
    const cell=rec?.metrics[field],sources=cell?[makeSourceCellRef(ds,cell)]:[];
    refs.push(...sources);
    return {role:'source_input',fieldId:field,exactValue:cell?.normalizedDecimal??null,unit:'million_vnd',state:cell?.state??'MISSING',sources};
  });
  const traceId='TRACE_'+ind.id+'_'+loc.id+'_'+ds.id+'_UNAVAILABLE';
  const trace:CalculationTrace={traceId,indicatorId:ind.id,localityId:loc.id,localityName:loc.canonicalNameNFC,resultKind:'CALCULATED',
    result:{exactDecimal:null,displayedText:message,canonicalUnit:ind.displayUnit,displayUnit:'',state},
    formula:{formulaId:ind.id,formulaVersion:'2.2',readableExpression:message+'; không tự gán 0.',expressionTree:{op:'UNAVAILABLE'},method:'INVALID_OR_MISSING_INPUT',roundingPolicy:'NOT_APPLICABLE',tolerancePolicy:'EXACT'},
    scope:{type:'SINGLE_LOCALITY',sourceDatasetIds:[ds.id],selectedLocalityIds:[loc.id],matchingPolicyId:'STRICT_NFC_DIACRITICS_V2_2',asOfDates:[ds.asOfDate]},
    operands,population:{eligibleCount:1,includedCount:0,excludedCount:1,missingCount:state==='MISSING'||state==='OUT_OF_SCOPE'?1:0,includedRecordIds:[],excludedRecordIds:[rec?.id??loc.id]},
    coverageDetails:[{localityId:loc.id,localityName:loc.canonicalNameNFC,sourceDatasetId:ds.id,sourceType:'DISB',fieldId:fields.join('/'),status:!rec?'NO_LOCALITY_RECORD':state==='NOT_APPLICABLE'?'ZERO_VALID':state==='INVALID'||state==='FORMULA_ERROR'?'ERROR':'FIELD_MISSING',reason:message,sourceSheet:ds.sourceSheet,sourceCell:refs[0]?.address,asOfDate:ds.asOfDate}],
    exclusions:[{recordId:rec?.id??loc.id,affectedOperand:fields.join('/'),reasonCode:!rec?'SOURCE_NOT_PRESENT':state==='NOT_APPLICABLE'?'NO_VALID_DENOMINATOR':state==='FORMULA_ERROR'?'FORMULA_ERROR':state==='INVALID'?'INVALID_INPUT':'MISSING_INPUT',explanation:message}],
    steps:[],quality:{status:quality,warningIds:[]},sourceRefs:refs,createdAt:new Date().toISOString(),engineVersion:'2.2.0',datasetHashes:[ds.workbookSha256]};
  return {traceId,indicatorId:ind.id,localityId:loc.id,localityName:loc.canonicalNameNFC,exactDecimal:null,numericValueForExcel:null,excelFormatType:'TEXT',displayedText:message,unitLabel:'',state,qualityStatus:quality,hasWarning:true,warningCount:1,trace};
}
export function evaluateLocalityIndicator(params: {
  indicator: IndicatorDefinition;
  locality: Locality;
  datasets: { REV?: Dataset; DISB?: Dataset; GPMB?: Dataset; DISB_INITIAL_PLAN_24?: Dataset; REV_ANNUAL_BUDGET?: Dataset };
  baselineLocalities: Locality[];
  session: ReportSession;
  precomputedBenchmarks?: {
    revBudgetSummary?: CalculationTrace;
    disbPlanAvg?: ReturnType<typeof computeDisbPlanPerUnitBenchmark>;
    disbRateBenchmark?: ReturnType<typeof computeBenchmarkRatio>;
    revRateBenchmark?: ReturnType<typeof computeBenchmarkRatio>;
    gpmbRateBenchmark?: ReturnType<typeof computeBenchmarkRatio>;
  };
}): EvaluatedReportCell {
  const {
    indicator,
    locality,
    datasets,
    baselineLocalities,
    session,
    precomputedBenchmarks,
  } = params;

  const moneyUnit = session.settings.moneyUnit;
  const areaUnit = session.settings.areaUnit;
  const decMoney = session.settings.decimalsMoney ?? session.settings.decimals ?? 2;
  const decPct = session.settings.decimalsPercent ?? session.settings.decimals ?? 2;
  const decArea =
    areaUnit === 'ha'
      ? 3
      : session.settings.decimalsArea ?? 0;

  // Check manual override first
  const manualOverride = session.overrides.find(
    (o) => o.indicatorId === indicator.id && o.localityId === locality.id
  );
  void manualOverride;

  if (indicator.id === 'REV_BUDGET_SUMMARY') {
    const trace = precomputedBenchmarks?.revBudgetSummary ?? computeRevBudgetSummary(datasets.REV, baselineLocalities, moneyUnit);
    return {traceId:trace.traceId,indicatorId:indicator.id,localityId:locality.id,localityName:locality.canonicalNameNFC,exactDecimal:trace.result.exactDecimal,numericValueForExcel:null,excelFormatType:'TEXT',displayedText:trace.result.displayedText,unitLabel:trace.result.displayUnit,state:trace.result.state,qualityStatus:trace.quality.status,hasWarning:trace.quality.status!=='COMPLETE',warningCount:trace.quality.status==='COMPLETE'?0:1,trace};
  }

  // 1. Benchmark rows (DISB_BENCHMARK_RATE, GPMB_BENCHMARK_AREA_RATE, optional REV_BENCHMARK_RATE)
  if (indicator.id === 'DISB_BENCHMARK_RATE') {
    const disb = datasets.DISB!;
    const bm =
      precomputedBenchmarks?.disbRateBenchmark ??
      computeBenchmarkRatio({
        requireCompleteCoverage: true,
        indicatorId: 'DISB_BENCHMARK_RATE',
        dataset: disb,
        baselineLocalities,
        numeratorField: 'disbursed_total',
        denominatorField: 'adjusted_total_plan',
        scopeType: isDisbLimitedSource(disb)?'LOCALITIES_AVAILABLE_N':'LOCALITIES_FULL_114',
        decimals: decPct,
      });

    return buildBenchmarkReportCell({ bm, indicatorId: indicator.id, locality });
  }

  if (indicator.id === 'REV_BENCHMARK_RATE') {
    const rev = datasets.REV!;
    const isFullCoverage =
      baselineLocalities.length > 0 && rev.unitCount >= baselineLocalities.length;
    const bm =
      precomputedBenchmarks?.revRateBenchmark ??
      computeBenchmarkRatio({
        requireCompleteCoverage: true,
        indicatorId: 'REV_RATE_Y',
        dataset: rev,
        baselineLocalities,
        numeratorField: 'actual_total_revenue',
        denominatorField: 'annual_total_budget',
                scopeType: isFullCoverage ? 'LOCALITIES_FULL_114' : 'LOCALITIES_AVAILABLE_N',
        decimals: decPct,
      });

    return buildBenchmarkReportCell({
      bm,
      indicatorId: indicator.id,
      locality,
      qualityStatus: bm.trace.quality.status,
    });
  }

  if (indicator.id === 'GPMB_BENCHMARK_AREA_RATE') {
    const gpmb = datasets.GPMB!;
    const bm =
      precomputedBenchmarks?.gpmbRateBenchmark ??
      computeBenchmarkRatio({
        requireCompleteCoverage: true,
        indicatorId: 'GPMB_BENCHMARK_AREA_RATE',
        dataset: gpmb,
        baselineLocalities,
        numeratorField: 'gpmb_recorded_area',
        denominatorField: 'gpmb_declared_area',
        scopeType: 'LOCALITIES_AVAILABLE_N',
        decimals: decPct,
      });

    return buildBenchmarkReportCell({
      bm,
      indicatorId: indicator.id,
      locality,
      qualityStatus: bm.trace.quality.status,
    });
  }

  if (indicator.id === 'DISB_PLAN_PER_UNIT') {
    const disb = datasets.DISB!;
    const gate=reportBenchmarkCoverage(disb,['adjusted_total_plan']);
    if(!gate.ok)return unavailableDisbCell(indicator,locality,disb,undefined,['adjusted_total_plan'],'NOT_APPLICABLE','INCOMPARABLE_SCOPE',gate.message);
    const avg =
      precomputedBenchmarks?.disbPlanAvg ??
      computeDisbPlanPerUnitBenchmark(disb, moneyUnit, decMoney);
    return {
      traceId: avg.trace.traceId,
      indicatorId: indicator.id,
      localityId: locality.id,
      localityName: locality.canonicalNameNFC,
      exactDecimal: avg.exactDisplayUnit.toString(),
      numericValueForExcel: avg.exactDisplayUnit.toNumber(),
      excelFormatType: 'MONEY',
      displayedText: formatVnNumber(avg.exactDisplayUnit, decMoney),
      unitLabel: moneyUnit === 'billion' ? 'tỷ đồng' : 'triệu đồng',
      state: 'VALUE',
      qualityStatus: 'COMPLETE',
      hasWarning: false,
      warningCount: 0,
      trace: avg.trace,
    };
  }

  // 2. REV Indicators
  if (indicator.sourceType === 'REV') {
    const revCurrent = datasets.REV!;
    const revBudget = revCurrent; // comparison source never supplies current values
    const rev = isRevAnnualField(indicator.numeratorField) ? revBudget : revCurrent;
    const rec = rev.records.find((r) => r.localityId === locality.id);
    const denDataset=isRevAnnualField(indicator.denominatorField)?revBudget:rev;
    const denRecord=denDataset.records.find(r=>r.localityId===locality.id);
    const metric=(field:string)=>isRevAnnualField(field)?revBudget.records.find(r=>r.localityId===locality.id)?.metrics[field]:rec?.metrics[field];

    if (!rec) {
      const covDetail: CoverageDetail = {
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        sourceDatasetId: rev.id,
        sourceType: 'REV',
        fieldId: indicator.id,
        status: 'NO_LOCALITY_RECORD',
        reason: `Địa phương "${locality.canonicalNameNFC}" không có bản ghi trong nguồn Thu NSNN (${rev.sourceSheet}). Không tự gán 0.`,
        sourceSheet: rev.sourceSheet,
        asOfDate: rev.asOfDate || 'UNCONFIRMED',
        impactOnComputation: 'Hiển thị trạng thái thiếu bản ghi nguồn (NO_LOCALITY_RECORD).',
      };
      const traceId = `TRACE_${indicator.id}_${locality.id}_MISSING_RECORD`;
      const trace: CalculationTrace = {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        resultKind: 'CALCULATED',
        result: {
          exactDecimal: null,
          displayedText: 'Chưa có bản ghi nguồn (NO_LOCALITY_RECORD)',
          canonicalUnit: indicator.displayUnit,
          displayUnit: indicator.displayUnit,
          state: 'OUT_OF_SCOPE',
        },
        formula: {
          formulaId: indicator.id,
          formulaVersion: '2.2',
          readableExpression: indicator.fieldOrFormula,
          expressionTree: { op: 'LOOKUP', locality: locality.canonicalNameNFC },
          method: indicator.aggregationPolicy,
          roundingPolicy: `ROUND_HALF_UP_${decPct}`,
          tolerancePolicy: 'EXACT',
        },
        scope: {
          type: 'SINGLE_LOCALITY',
          sourceDatasetIds: [rev.id],
          selectedLocalityIds: [locality.id],
          matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
          asOfDates: [rev.asOfDate || 'UNCONFIRMED'],
        },
        operands: [],
        population: {
          eligibleCount: 1,
          includedCount: 0,
          excludedCount: 1,
          missingCount: 1,
          includedRecordIds: [],
          excludedRecordIds: [locality.id],
        },
        coverageDetails: [covDetail],
        exclusions: [
          {
            recordId: locality.id,
            affectedOperand: 'record',
            reasonCode: 'SOURCE_NOT_PRESENT',
            explanation: covDetail.reason,
          },
        ],
        steps: [],
        quality: {
          status: 'INSUFFICIENT_COMPONENTS',
          warningIds: [],
        },
        sourceRefs: [],
        createdAt: new Date().toISOString(),
        engineVersion: '2.2.0',
        datasetHashes: [rev.workbookSha256],
      };

      return {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        exactDecimal: null,
        numericValueForExcel: null,
        excelFormatType: 'TEXT',
        displayedText: 'Chưa có bản ghi nguồn',
        unitLabel: '',
        state: 'OUT_OF_SCOPE',
        qualityStatus: 'INSUFFICIENT_COMPONENTS',
        hasWarning: true,
        warningCount: 1,
        trace,
      };
    }

    const officialRate=directRevRate(indicator.id);
    if(officialRate)return evaluateOfficialRevRate(indicator,locality,revCurrent,rec,officialRate,decPct);

    // Do not turn a blank/error numerator or denominator into numeric zero.
    const requiredFields = [indicator.numeratorField,indicator.denominatorField].filter((x):x is string=>Boolean(x));
    const invalidField = requiredFields.find(field=>{
      const m=metric(field);
      return !m || (m.state!=='VALUE'&&m.state!=='ZERO') || m.normalizedDecimal===null;
    });
    if (invalidField && !metric(invalidField)) {
      const trace=buildSourceValueTrace(rev,rec,Object.keys(rec.metrics)[0]);
      const traceId='TRACE_'+indicator.id+'_'+locality.id+'_MISSING_ANNUAL';
      const text='Chưa có số liệu';
      const source= isRevAnnualField(invalidField)?revBudget:rev;
      const missing:CalculationTrace={...trace,traceId,indicatorId:indicator.id,resultKind:'CALCULATED',result:{exactDecimal:null,displayedText:text,canonicalUnit:indicator.displayUnit,displayUnit:indicator.displayUnit,state:'MISSING'},formula:{...trace.formula,formulaId:indicator.id,readableExpression:'Thiếu trường '+invalidField+' trong nguồn '+source.sourceFilename,method:'INVALID_OR_MISSING_INPUT'},scope:{...trace.scope,sourceDatasetIds:[source.id],asOfDates:[source.asOfDate]},operands:[],population:{eligibleCount:1,includedCount:0,excludedCount:1,missingCount:1,includedRecordIds:[],excludedRecordIds:[rec.id]},coverageDetails:[{localityId:locality.id,localityName:locality.canonicalNameNFC,sourceDatasetId:source.id,sourceType:'REV',fieldId:invalidField,status:'FIELD_MISSING',reason:'Thiếu số liệu nguồn; không thay bằng 0.'}],exclusions:[{recordId:rec.id,affectedOperand:invalidField,reasonCode:'MISSING_INPUT',explanation:'Không thay dự toán mốc bằng dự toán mới.'}],steps:[],quality:{status:'INSUFFICIENT_COMPONENTS',warningIds:[]},sourceRefs:[],datasetHashes:[source.workbookSha256]};
      return {traceId,indicatorId:indicator.id,localityId:locality.id,localityName:locality.canonicalNameNFC,exactDecimal:null,numericValueForExcel:null,excelFormatType:'TEXT',displayedText:text,unitLabel:'',state:'MISSING',qualityStatus:'INSUFFICIENT_COMPONENTS',hasWarning:true,warningCount:1,trace:missing};
    }
    if (invalidField && metric(invalidField)) {
      const bad=metric(invalidField)!;
      const badDataset=isRevAnnualField(invalidField)?revBudget:rev;
      const badRecord=badDataset.records.find(r=>r.localityId===locality.id)!;
      const sourceTrace=buildSourceValueTrace(badDataset,badRecord,invalidField);
      const qualityStatus:CalculationQuality=bad.state==='FORMULA_ERROR'||bad.state==='INVALID'?'SOURCE_ERROR':'INSUFFICIENT_COMPONENTS';
      const displayedText=bad.state==='FORMULA_ERROR'?'Lỗi công thức nguồn':'Chưa có số liệu';
      const traceId='TRACE_'+indicator.id+'_'+locality.id+'_'+rev.id+'_INVALID_INPUT';
      const trace:CalculationTrace={
        ...sourceTrace, traceId,indicatorId:indicator.id,
        resultKind:'CALCULATED',
        result:{...sourceTrace.result,exactDecimal:null,displayedText,state:bad.state},
        formula:{...sourceTrace.formula,formulaId:indicator.id,readableExpression:'Không tính: trường '+invalidField+' chưa có giá trị hợp lệ',method:'INVALID_OR_MISSING_INPUT'},
        population:{...sourceTrace.population,includedCount:0,excludedCount:1,includedRecordIds:[],excludedRecordIds:[rec.id]},
        exclusions:[{recordId:rec.id,affectedOperand:invalidField,reasonCode:bad.state==='FORMULA_ERROR'?'FORMULA_ERROR':'MISSING_INPUT',explanation:'Không chuyển giá trị thiếu/lỗi thành 0.',sourceCell:bad.provenance.cell,sourceValue:bad.raw==null?null:String(bad.raw)}],
        quality:{status:qualityStatus,warningIds:[]},
      };
      return {traceId,indicatorId:indicator.id,localityId:locality.id,localityName:locality.canonicalNameNFC,exactDecimal:null,numericValueForExcel:null,excelFormatType:'TEXT',displayedText,unitLabel:'',state:bad.state,qualityStatus,hasWarning:true,warningCount:1,trace};
    }
    // Direct money indicator (REV_BUDGET_Y, REV_REALIZED)
    if (indicator.aggregationPolicy === 'DIRECT_UNIT_CONVERSION' && indicator.numeratorField) {
      const mCell = rec.metrics[indicator.numeratorField];
      const ref = makeSourceCellRef(rev, mCell);
      const rawMillion = new Decimal(mCell.normalizedDecimal || '0');
      const converted =
        moneyUnit === 'billion' ? millionToBillion(rawMillion) : rawMillion;
      const unitLabel = moneyUnit === 'billion' ? 'tỷ đồng' : 'triệu đồng';
      const displayedText = formatVnNumber(converted, decMoney);
      const traceId = `TRACE_${indicator.id}_${locality.id}_${rev.id}`;

      const trace: CalculationTrace = {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        resultKind: 'CALCULATED',
        result: {
          exactDecimal: converted.toString(),
          displayedText,
          canonicalUnit: moneyUnit === 'billion' ? 'billion_vnd' : 'million_vnd',
          displayUnit: unitLabel,
          state: mCell.state,
        },
        formula: {
          formulaId: `${indicator.id}_UNIT_CONV`,
          formulaVersion: '2.2',
          readableExpression:
            moneyUnit === 'billion'
              ? `${ref.address} (triệu đồng) / 1000 = ${converted.toString()} tỷ đồng`
              : `${ref.address} = ${converted.toString()} triệu đồng`,
          expressionTree: { op: 'DIV', lhs: ref.address, rhs: moneyUnit === 'billion' ? 1000 : 1 },
          method: 'UNIT_CONVERSION',
          roundingPolicy: `ROUND_HALF_UP_${decMoney}`,
          tolerancePolicy: 'EXACT_DECIMAL',
        },
        scope: {
          type: 'SINGLE_LOCALITY',
          sourceDatasetIds: [rev.id],
          selectedLocalityIds: [locality.id],
          matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
          asOfDates: [rev.asOfDate || 'UNCONFIRMED'],
        },
        operands: [
          {
            role: 'source_million',
            fieldId: indicator.numeratorField,
            exactValue: mCell.normalizedDecimal,
            unit: 'million_vnd',
            state: mCell.state,
            sources: [ref],
          },
        ],
        population: {
          eligibleCount: 1,
          includedCount: 1,
          excludedCount: 0,
          missingCount: 0,
          includedRecordIds: [rec.id],
          excludedRecordIds: [],
        },
        coverageDetails: [],
        exclusions: [],
        steps: [
          {
            operation: 'READ_SOURCE',
            inputs: [`${ref.sheetName}!${ref.address}`],
            output: rawMillion.toString(),
            inputUnit: 'million_vnd',
            outputUnit: 'million_vnd',
            reason: 'Đọc giá trị gốc triệu đồng từ nguồn Thu NSNN',
          },
          {
            operation: 'UNIT_CONVERSION',
            inputs: [rawMillion.toString()],
            output: converted.toString(),
            inputUnit: 'million_vnd',
            outputUnit: unitLabel,
            reason:
              moneyUnit === 'billion'
                ? `${rawMillion.toString()} triệu / 1000 = ${converted.toString()} tỷ`
                : 'Giữ nguyên triệu đồng',
          },
          {
            operation: 'ROUND',
            inputs: [converted.toString()],
            output: displayedText,
            inputUnit: unitLabel,
            outputUnit: unitLabel,
            reason: `Làm tròn trình bày ${decMoney} chữ số thập phân`,
          },
        ],
        quality: {
          status: 'COMPLETE',
          warningIds: [],
        },
        sourceRefs: [ref],
        createdAt: new Date().toISOString(),
        engineVersion: '2.2.0',
        datasetHashes: [rev.workbookSha256],
      };

      const adjustmentNote=indicator.id==='REV_BUDGET_Y'?appendRevComparison(trace,rev,datasets.REV_ANNUAL_BUDGET,rawMillion,datasets.REV_ANNUAL_BUDGET?.records.find(r=>r.localityId===locality.id)?.metrics.annual_total_budget,moneyUnit,decMoney):undefined;
      if(adjustmentNote)trace.result.displayedText=displayedText+(moneyUnit==='billion'?' tỷ':' triệu đồng')+' ('+adjustmentNote+')';
      return {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        exactDecimal: converted.toString(),
        numericValueForExcel: converted.toNumber(),
        excelFormatType: 'MONEY',
        displayedText:indicator.id==='REV_BUDGET_Y'&&adjustmentNote?displayedText+(moneyUnit==='billion'?' tỷ':' triệu đồng'):displayedText,
        adjustmentNote,
        unitLabel,
        state: mCell.state,
        qualityStatus: 'COMPLETE',
        hasWarning:adjustmentNote==='chưa có số liệu so sánh',
        warningCount:adjustmentNote==='chưa có số liệu so sánh'?1:0,
        trace,
      };
    }

    // REV Ratio indicator (REV_RATE_Y, REV_LAND_RATE_Y, REV_NONLAND_RATE_Y, REV_RATE_P, REV_LAND_RATE_P, REV_NONLAND_RATE_P)
    const numCell = rec.metrics[indicator.numeratorField!];
    const denCell = denRecord!.metrics[indicator.denominatorField!];
    const numRef = makeSourceCellRef(rev, numCell);
    const denRef = makeSourceCellRef(denDataset, denCell);
    const numDec = new Decimal(numCell.normalizedDecimal || '0');
    const denDec = new Decimal(denCell.normalizedDecimal || '0');
    const traceId = `TRACE_${indicator.id}_${locality.id}_${rev.id}`;

    const isPeriodPlan = indicator.id.endsWith('_P');
    let exactPct: Decimal | null = null;
    let exactRatio: Decimal | null = null;
    let displayedText = '';
    let state: ValueState = 'VALUE';
    let qualityStatus: CalculationQuality = 'COMPLETE';
    const coverageDetails: CoverageDetail[] = [];

    if (denDec.isZero()) {
      qualityStatus = 'DENOMINATOR_ZERO';
      state = 'NOT_APPLICABLE';
      if (numDec.gt(0)) {
        displayedText = isPeriodPlan
          ? 'Phát sinh ngoài kế hoạch'
          : 'Phát sinh ngoài dự toán';
      } else {
        displayedText = 'Không có cơ sở tính tỷ lệ';
      }
      coverageDetails.push({
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        sourceDatasetId: denDataset.id,
        sourceType: 'REV',
        fieldId: indicator.denominatorField,
        status: 'ZERO_VALID',
        reason: `Mẫu số ${denRef.address}=0 hợp lệ, tử số ${numRef.address}=${numDec.toString()} triệu đồng. Cấp địa phương hiển thị "${displayedText}", nhưng khi tính benchmark tổng/tổng vẫn đóng góp ${numDec.toString()} triệu vào tử số (R04).`,
        sourceSheet: denDataset.sourceSheet,
        sourceCell: denRef.address,
        asOfDate: denDataset.asOfDate || 'UNCONFIRMED',
        impactOnComputation: 'Không chia cho 0 ở cấp xã; vẫn cộng vào tổng tử số của mốc chung.',
      });
    } else {
      exactRatio = numDec.div(denDec);
      exactPct = exactRatio.mul(100);
      displayedText = formatVnPercent(exactPct, decPct);
    }

    const trace: CalculationTrace = {
      traceId,
      indicatorId: indicator.id,
      localityId: locality.id,
      localityName: locality.canonicalNameNFC,
      resultKind: 'CALCULATED',
      result: {
        exactDecimal: exactPct ? exactPct.toString() : null,
        displayedText,
        canonicalUnit: 'percent',
        displayUnit: '%',
        state,
      },
      formula: {
        formulaId: indicator.id,
        formulaVersion: '2.2',
        readableExpression: `${numRef.address} / ${denRef.address} * 100${denDataset.id!==rev.id?' — thu kỳ hiện hành / dự toán năm nguồn mốc '+denDataset.sourceFilename:''}`,
        expressionTree: { op: 'MUL', lhs: { op: 'DIV', num: numRef.address, den: denRef.address }, rhs: 100 },
        method: 'LOCALITY_RATIO',
        roundingPolicy: `ROUND_HALF_UP_${decPct}`,
        tolerancePolicy: 'EXACT_DECIMAL',
      },
      scope: {
        type: 'SINGLE_LOCALITY',
        sourceDatasetIds: [...new Set([rev.id,denDataset.id])],
        selectedLocalityIds: [locality.id],
        matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
        asOfDates: [...new Set([rev.asOfDate || 'UNCONFIRMED',denDataset.asOfDate || 'UNCONFIRMED'])],
      },
      operands: [
        {
          role: 'numerator',
          fieldId: indicator.numeratorField!,
          exactValue: numDec.toString(),
          unit: 'million_vnd',
          state: numCell.state,
          sources: [numRef],
        },
        {
          role: 'denominator',
          fieldId: indicator.denominatorField!,
          exactValue: denDec.toString(),
          unit: 'million_vnd',
          state: denCell.state,
          sources: [denRef],
        },
      ],
      population: {
        eligibleCount: 1,
        includedCount: 1,
        excludedCount: 0,
        missingCount: 0,
        includedRecordIds: [rec.id],
        excludedRecordIds: [],
      },
      coverageDetails,
      exclusions: [],
      steps: [
        {
          operation: 'DIVIDE_LOCALITY_RATIO',
          inputs: [numDec.toString(), denDec.toString()],
          output: exactPct ? exactPct.toString() : null,
          inputUnit: 'million_vnd',
          outputUnit: 'percent',
          reason: denDec.isZero()
            ? `Mẫu số ${denRef.address}=0 nên không thực hiện phép chia cấp địa phương (${displayedText})`
            : `Chia ${numRef.address} (${numDec.toString()}) cho ${denRef.address} (${denDec.toString()}) × 100`,
        },
      ],
      quality: {
        status: qualityStatus,
        warningIds: [],
      },
      sourceRefs: [numRef, denRef],
      createdAt: new Date().toISOString(),
      engineVersion: '2.2.0',
      datasetHashes: [...new Set([rev.workbookSha256,denDataset.workbookSha256])],
    };

    return {
      traceId,
      indicatorId: indicator.id,
      localityId: locality.id,
      localityName: locality.canonicalNameNFC,
      exactDecimal: exactPct ? exactPct.toString() : null,
      numericValueForExcel: exactRatio ? exactRatio.toNumber() : null,
      excelFormatType: exactRatio ? 'PERCENT_RATIO' : 'TEXT',
      displayedText,
      unitLabel: exactRatio ? '%' : '',
      state,
      qualityStatus,
      hasWarning: denDec.isZero(),
      warningCount: denDec.isZero() ? 1 : 0,
      trace,
    };
  }

  // 3. DISB Indicators
  if (indicator.sourceType === 'DISB') {
    const disb = datasets.DISB!;
    const rec = disb.records.find((r) => r.localityId === locality.id);
    if (!rec) return unavailableDisbCell(indicator,locality,disb,undefined,[],'OUT_OF_SCOPE','INSUFFICIENT_COMPONENTS','Chưa có bản ghi giải ngân nguồn');
    const requiredFields=indicator.aggregationPolicy==='DIRECT_UNIT_CONVERSION'&&indicator.numeratorField?[indicator.numeratorField]:indicator.id==='DISB_PLAN_VS_AVG_COMMENT'?['adjusted_total_plan']:['disbursed_total','adjusted_total_plan'];
    const bad=requiredFields.find(field=>{const m=rec.metrics[field];return !m||!['VALUE','ZERO'].includes(m.state)||m.normalizedDecimal==null||!Number.isFinite(Number(m.normalizedDecimal));});
    if(bad){const state=rec.metrics[bad]?.state??'MISSING';return unavailableDisbCell(indicator,locality,disb,rec,requiredFields,state==='FORMULA_ERROR'||state==='INVALID'?state:'MISSING',state==='FORMULA_ERROR'||state==='INVALID'?'SOURCE_ERROR':'INSUFFICIENT_COMPONENTS',state==='FORMULA_ERROR'?'Lỗi công thức nguồn':state==='INVALID'?'Số liệu giải ngân không hợp lệ':'Chưa có số liệu');}

    if (indicator.aggregationPolicy === 'DIRECT_UNIT_CONVERSION' && indicator.numeratorField) {
      const mCell = rec.metrics[indicator.numeratorField];
      const ref = makeSourceCellRef(disb, mCell);
      const traceId = `TRACE_${indicator.id}_${locality.id}_${disb.id}`;

      if (mCell.state === 'MISSING') {
        const trace: CalculationTrace = {
          traceId,
          indicatorId: indicator.id,
          localityId: locality.id,
          localityName: locality.canonicalNameNFC,
          resultKind: 'CALCULATED',
          result: {
            exactDecimal: null,
            displayedText: 'Chưa có số liệu',
            canonicalUnit: moneyUnit === 'billion' ? 'billion_vnd' : 'million_vnd',
            displayUnit: moneyUnit === 'billion' ? 'tỷ đồng' : 'triệu đồng',
            state: 'MISSING',
          },
          formula: {
            formulaId: `${indicator.id}_UNIT_CONV`,
            formulaVersion: '2.2',
            readableExpression: `${ref.address} (trống -> giữ nguyên MISSING, không gán 0)`,
            expressionTree: { op: 'DIRECT', cell: ref.address },
            method: 'UNIT_CONVERSION',
            roundingPolicy: `ROUND_HALF_UP_${decMoney}`,
            tolerancePolicy: 'EXACT',
          },
          scope: {
            type: 'SINGLE_LOCALITY',
            sourceDatasetIds: [disb.id],
            selectedLocalityIds: [locality.id],
            matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
            asOfDates: [disb.asOfDate],
          },
          operands: [
            {
              role: 'source_million',
              fieldId: indicator.numeratorField,
              exactValue: null,
              unit: 'million_vnd',
              state: 'MISSING',
              sources: [ref],
            },
          ],
          population: {
            eligibleCount: 1,
            includedCount: 0,
            excludedCount: 1,
            missingCount: 1,
            includedRecordIds: [],
            excludedRecordIds: [rec.id],
          },
          coverageDetails: [
            {
              localityId: locality.id,
              localityName: locality.canonicalNameNFC,
              sourceDatasetId: disb.id,
              sourceType: 'DISB',
              fieldId: indicator.numeratorField,
              status: 'FIELD_MISSING',
              reason: `Ô ${ref.address} để trống trong nguồn Giải ngân; giữ trạng thái MISSING khi xem độc lập (T38).`,
              sourceSheet: disb.sourceSheet,
              sourceCell: ref.address,
              asOfDate: disb.asOfDate,
            },
          ],
          exclusions: [
            {
              recordId: rec.id,
              affectedOperand: indicator.numeratorField,
              reasonCode: 'MISSING_INPUT',
              explanation: `Ô ${ref.address} để trống (MISSING).`,
              sourceCell: ref.address,
            },
          ],
          steps: [],
          quality: { status: 'INSUFFICIENT_COMPONENTS', warningIds: [] },
          sourceRefs: [ref],
          createdAt: new Date().toISOString(),
          engineVersion: '2.2.0',
          datasetHashes: [disb.workbookSha256],
        };

        return {
          traceId,
          indicatorId: indicator.id,
          localityId: locality.id,
          localityName: locality.canonicalNameNFC,
          exactDecimal: null,
          numericValueForExcel: null,
          excelFormatType: 'TEXT',
          displayedText: 'Chưa có số liệu',
          unitLabel: '',
          state: 'MISSING',
          qualityStatus: 'INSUFFICIENT_COMPONENTS',
          hasWarning: true,
          warningCount: 1,
          trace,
        };
      }

      const rawMillion = new Decimal(mCell.normalizedDecimal || '0');
      const converted =
        moneyUnit === 'billion' ? millionToBillion(rawMillion) : rawMillion;
      const unitLabel = moneyUnit === 'billion' ? 'tỷ đồng' : 'triệu đồng';
      const displayedText = formatVnNumber(converted, decMoney);

      const trace: CalculationTrace = {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        resultKind: 'CALCULATED',
        result: {
          exactDecimal: converted.toString(),
          displayedText,
          canonicalUnit: moneyUnit === 'billion' ? 'billion_vnd' : 'million_vnd',
          displayUnit: unitLabel,
          state: mCell.state,
        },
        formula: {
          formulaId: `${indicator.id}_UNIT_CONV`,
          formulaVersion: '2.2',
          readableExpression:
            moneyUnit === 'billion'
              ? `${ref.address} (${rawMillion.toString()} triệu) / 1000 = ${converted.toString()} tỷ`
              : `${ref.address} = ${rawMillion.toString()} triệu`,
          expressionTree: { op: 'DIV', lhs: ref.address, rhs: moneyUnit === 'billion' ? 1000 : 1 },
          method: 'UNIT_CONVERSION',
          roundingPolicy: `ROUND_HALF_UP_${decMoney}`,
          tolerancePolicy: 'EXACT_DECIMAL',
        },
        scope: {
          type: 'SINGLE_LOCALITY',
          sourceDatasetIds: [disb.id],
          selectedLocalityIds: [locality.id],
          matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
          asOfDates: [disb.asOfDate],
        },
        operands: [
          {
            role: 'source_million',
            fieldId: indicator.numeratorField,
            exactValue: rawMillion.toString(),
            unit: 'million_vnd',
            state: mCell.state,
            sources: [ref],
          },
        ],
        population: {
          eligibleCount: 1,
          includedCount: 1,
          excludedCount: 0,
          missingCount: 0,
          includedRecordIds: [rec.id],
          excludedRecordIds: [],
        },
        coverageDetails: [],
        exclusions: [],
        steps: [
          {
            operation: 'UNIT_CONVERSION',
            inputs: [rawMillion.toString()],
            output: converted.toString(),
            inputUnit: 'million_vnd',
            outputUnit: unitLabel,
            reason:
              moneyUnit === 'billion'
                ? `${rawMillion.toString()} triệu / 1000 = ${converted.toString()} tỷ`
                : 'Giữ nguyên triệu đồng',
          },
          {
            operation: 'ROUND',
            inputs: [converted.toString()],
            output: displayedText,
            inputUnit: unitLabel,
            outputUnit: unitLabel,
            reason: `Làm tròn ROUND_HALF_UP ${decMoney} chữ số thập phân`,
          },
        ],
        quality: { status: 'COMPLETE', warningIds: [] },
        sourceRefs: [ref],
        createdAt: new Date().toISOString(),
        engineVersion: '2.2.0',
        datasetHashes: [disb.workbookSha256],
      };

      let adjustmentNote: string | null = null;
      if (
        indicator.id === 'DISB_PLAN' &&
        session.settings.showDisbPlanAdjustmentComparison !== false
      ) {
        const fixed=requiresInitialPlan24(disb);
        const candidate=datasets.DISB_INITIAL_PLAN_24;
        const initialSource=fixed?(candidate&&!initialPlan24Problem(candidate,disb)?candidate:undefined):disb;
        const initCell=initialSource?initialPlan24Value(initialSource,locality.id):undefined;
        if (initialSource && initCell && initCell.normalizedDecimal !== null) {
          const initMillion = new Decimal(initCell.normalizedDecimal);
          const diffMillion = rawMillion.minus(initMillion);
          const initRef=makeSourceCellRef(initialSource,initCell);
          trace.sourceRefs.push(initRef);
          trace.operands.push({role:'initial_plan_comparison',fieldId:'initial_total_plan',exactValue:initMillion.toString(),unit:'million_vnd',state:initCell.state,sources:[initRef]});
          if(initialSource.id!==disb.id){
            trace.scope.sourceDatasetIds.push(initialSource.id);trace.scope.asOfDates.push(initialSource.asOfDate);trace.datasetHashes.push(initialSource.workbookSha256);
          }
          trace.steps.push({operation:'SUBTRACT',inputs:[rawMillion.toString(),initMillion.toString()],output:diffMillion.toString(),inputUnit:'million_vnd',outputUnit:'million_vnd',reason:fixed?'Vốn hiện hành trừ vốn giao đầu năm cố định từ file 22/11/2026 (không dùng cột trước kỳ điều chỉnh tháng 9).':'Vốn sau điều chỉnh trừ vốn đầu năm cùng nguồn.'});
          if(fixed)trace.formula.readableExpression+='; chênh lệch so đầu năm: '+ref.fileName+'!'+ref.sheetName+'!'+ref.address+' ('+rawMillion.toString()+' triệu) - '+initRef.fileName+'!'+initRef.sheetName+'!'+initRef.address+' ('+initMillion.toString()+' triệu, chốt 22/11/2026) = '+diffMillion.toString()+' triệu.';
          const diffDisplay =
            moneyUnit === 'billion' ? millionToBillion(diffMillion) : diffMillion;
          const unitText = moneyUnit === 'billion' ? ' tỷ' : ' triệu';
          if (diffDisplay.toDecimalPlaces(decMoney, Decimal.ROUND_HALF_UP).isZero()) {
            adjustmentNote = 'giữ nguyên';
          } else if (diffDisplay.gt(0)) {
            adjustmentNote = `tăng ${formatVnNumber(diffDisplay, decMoney)}${unitText}`;
          } else {
            adjustmentNote = `giảm ${formatVnNumber(diffDisplay.abs(), decMoney)}${unitText}`;
          }
        } else if(fixed){
          trace.formula.readableExpression+='; chưa có số vốn giao đầu năm hợp lệ từ mốc 22/11/2026 cho địa phương này, không tính tăng/giảm.';
        }
      }

      return {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        exactDecimal: converted.toString(),
        numericValueForExcel: converted.toNumber(),
        excelFormatType: 'MONEY',
        displayedText,
        unitLabel,
        state: mCell.state,
        qualityStatus: 'COMPLETE',
        hasWarning: false,
        warningCount: 0,
        officialNote: rec.officialNote,
        inspectionMarker: rec.inspectionMarker,
        adjustmentNote,
        trace,
      };
    }

    if (indicator.id === 'DISB_PLAN_VS_AVG_COMMENT') {
      const gate=reportBenchmarkCoverage(disb,['adjusted_total_plan']);
      if(!gate.ok)return unavailableDisbCell(indicator,locality,disb,rec,['adjusted_total_plan'],'NOT_APPLICABLE','INCOMPARABLE_SCOPE',gate.message);
      const fCell = rec.metrics['adjusted_total_plan'];
      const fRef = makeSourceCellRef(disb, fCell);
      const fMillion = new Decimal(fCell.normalizedDecimal || '0');
      const avg =
        precomputedBenchmarks?.disbPlanAvg ??
        computeDisbPlanPerUnitBenchmark(disb, moneyUnit, decMoney);
      const diffMillion = fMillion.minus(avg.exactMillion);
      const label = diffMillion.gt(0)
        ? session.comparisonRules.higherLabel
        : diffMillion.lt(0)
        ? session.comparisonRules.lowerLabel
        : session.comparisonRules.equalLabel;
      const traceId = `TRACE_DISB_PLAN_VS_AVG_${locality.id}_${disb.id}`;

      const trace: CalculationTrace = {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        resultKind: 'CALCULATED',
        result: {
          exactDecimal: diffMillion.toString(),
          displayedText: label,
          canonicalUnit: 'million_vnd',
          displayUnit: 'text',
          state: 'VALUE',
        },
        formula: {
          formulaId: 'COMPARE_DISB_PLAN_VS_MEAN_114',
          formulaVersion: '2.2',
          readableExpression: `So sánh ${fRef.address} (${formatVnNumber(
            millionToBillion(fMillion),
            2
          )} tỷ) với mức vốn bình quân ${avg.trace.population.includedCount} địa phương (${formatVnNumber(
            millionToBillion(avg.exactMillion),
            2
          )} tỷ) => "${label}"`,
          expressionTree: {
            op: 'COMPARE',
            lhs: fRef.address,
            rhs: `SUM(${formatDisbDatasetRange(disb,'adjusted_total_plan')})/${avg.trace.population.includedCount}`,
          },
          method: 'COMPARISON_RULE',
          roundingPolicy: 'EXACT_DECIMAL_BEFORE_COMPARE',
          tolerancePolicy: '0',
        },
        scope: {
          type: isDisbLimitedSource(disb)?'LOCALITY_VS_LOCALITIES_AVAILABLE_N':'LOCALITY_VS_LOCALITIES_FULL_114',
          sourceDatasetIds: [disb.id],
          selectedLocalityIds: [locality.id],
          expectedCount: 114,
          matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
          asOfDates: [disb.asOfDate],
        },
        operands: [
          {
            role: 'locality_plan_million',
            fieldId: 'adjusted_total_plan',
            exactValue: fMillion.toString(),
            unit: 'million_vnd',
            state: fCell.state,
            sources: [fRef],
          },
          {
            role: 'benchmark_mean_plan_million',
            fieldId: 'DISB_PLAN_PER_UNIT',
            exactValue: avg.exactMillion.toString(),
            unit: 'million_vnd',
            state: 'VALUE',
            sources: avg.trace.sourceRefs.slice(0, 10),
          },
        ],
        population: {
          eligibleCount: 114,
          includedCount: avg.trace.population.includedCount,
          excludedCount: avg.trace.population.excludedCount,
          missingCount: avg.trace.population.missingCount,
          includedRecordIds: avg.trace.population.includedRecordIds,
          excludedRecordIds: [],
        },
        coverageDetails: [],
        exclusions: [],
        steps: [
          {
            operation: 'SUBTRACT',
            inputs: [fMillion.toString(), avg.exactMillion.toString()],
            output: diffMillion.toString(),
            inputUnit: 'million_vnd',
            outputUnit: 'million_vnd',
            reason: 'Chênh lệch vốn giao của địa phương so với vốn bình quân '+avg.trace.population.includedCount+' địa phương có dữ liệu',
          },
          {
            operation: 'CLASSIFY_LABEL',
            inputs: [diffMillion.toString()],
            output: label,
            reason: `Áp dụng ngưỡng so sánh => "${label}"`,
          },
        ],
        quality: { status: 'COMPLETE', warningIds: [] },
        sourceRefs: [fRef],
        createdAt: new Date().toISOString(),
        engineVersion: '2.2.0',
        datasetHashes: [disb.workbookSha256],
      };

      return {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        exactDecimal: diffMillion.toString(),
        numericValueForExcel: null,
        excelFormatType: 'TEXT',
        displayedText: label,
        unitLabel: '',
        state: 'VALUE',
        qualityStatus: 'COMPLETE',
        hasWarning: false,
        warningCount: 0,
        trace,
      };
    }

    if (indicator.id === 'DISB_RATE') {
      const iCell = rec.metrics['disbursed_total'];
      const fCell = rec.metrics['adjusted_total_plan'];
      const iRef = makeSourceCellRef(disb, iCell);
      const fRef = makeSourceCellRef(disb, fCell);
      const iDec = new Decimal(iCell.normalizedDecimal || '0');
      const fDec = new Decimal(fCell.normalizedDecimal || '0');
      if(fDec.isZero())return unavailableDisbCell(indicator,locality,disb,rec,['disbursed_total','adjusted_total_plan'],'NOT_APPLICABLE','DENOMINATOR_ZERO',iDec.gt(0)?'Phát sinh ngoài kế hoạch':'Không có cơ sở tính tỷ lệ');
      const ratio = iDec.div(fDec);
      const pct = ratio.mul(100);
      const displayedText = formatVnPercent(pct, decPct);
      const traceId = `TRACE_DISB_RATE_${locality.id}_${disb.id}`;
      const disbProfile = getDisbDatasetProfile(disb);
      const ratioSymbol = `${disbProfile.disbCol}/${disbProfile.planCol}`;

      const trace: CalculationTrace = {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        resultKind: 'CALCULATED',
        result: {
          exactDecimal: pct.toString(),
          displayedText,
          canonicalUnit: 'percent',
          displayUnit: '%',
          state: 'VALUE',
        },
        formula: {
          formulaId: 'DISB_RATE_LOCALITY',
          formulaVersion: '2.2',
          readableExpression: `${iRef.address} / ${fRef.address} * 100${
            rec.officialNote
              ? ` (Có ghi chú ${disbProfile.noteCol}${rec.sourceRow} nguyên văn, kịch bản điều chỉnh chưa xác minh tử/mẫu nên không tự thay tỷ lệ ${ratioSymbol})`
              : ''
          }`,
          expressionTree: { op: 'MUL', lhs: { op: 'DIV', num: iRef.address, den: fRef.address }, rhs: 100 },
          method: 'RATIO_OF_SUMS',
          roundingPolicy: `ROUND_HALF_UP_${decPct}`,
          tolerancePolicy: 'EXACT_DECIMAL',
        },
        scope: {
          type: 'SINGLE_LOCALITY',
          sourceDatasetIds: [disb.id],
          selectedLocalityIds: [locality.id],
          matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
          asOfDates: [disb.asOfDate],
        },
        operands: [
          {
            role: 'numerator',
            fieldId: 'disbursed_total',
            exactValue: iDec.toString(),
            unit: 'million_vnd',
            state: iCell.state,
            sources: [iRef],
          },
          {
            role: 'denominator',
            fieldId: 'adjusted_total_plan',
            exactValue: fDec.toString(),
            unit: 'million_vnd',
            state: fCell.state,
            sources: [fRef],
          },
        ],
        population: {
          eligibleCount: 1,
          includedCount: 1,
          excludedCount: 0,
          missingCount: 0,
          includedRecordIds: [rec.id],
          excludedRecordIds: [],
        },
        coverageDetails: [],
        exclusions: [],
        steps: [
          {
            operation: 'DIVIDE_RATIO',
            inputs: [iDec.toString(), fDec.toString()],
            output: pct.toString(),
            inputUnit: 'million_vnd',
            outputUnit: 'percent',
            reason: `Tính lại tỷ lệ giải ngân từ ${iRef.address}/${fRef.address} × 100`,
          },
          {
            operation: 'ROUND',
            inputs: [pct.toString()],
            output: displayedText,
            inputUnit: 'percent',
            outputUnit: '%',
            reason: `Làm tròn ROUND_HALF_UP ${decPct} chữ số thập phân`,
          },
        ],
        quality: {
          status: 'COMPLETE',
          warningIds: rec.officialNote
            ? [`NOTE_${getDisbDatasetProfile(disb).noteCol}${rec.sourceRow}`]
            : [],
        },
        sourceRefs: [iRef, fRef],
        createdAt: new Date().toISOString(),
        engineVersion: '2.2.0',
        datasetHashes: [disb.workbookSha256],
      };

      return {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        exactDecimal: pct.toString(),
        numericValueForExcel: ratio.toNumber(),
        excelFormatType: 'PERCENT_RATIO',
        displayedText,
        unitLabel: '%',
        state: 'VALUE',
        qualityStatus: 'COMPLETE',
        hasWarning: Boolean(rec.officialNote),
        warningCount: rec.officialNote ? 1 : 0,
        officialNote: rec.officialNote,
        inspectionMarker: rec.inspectionMarker,
        trace,
      };
    }

    if (indicator.id === 'DISB_COMPARISON_LABEL') {
      const rateCell = evaluateLocalityIndicator({
        indicator: DEFAULT_INDICATORS['DISB_RATE'],
        locality,
        datasets,
        baselineLocalities,
        session,
        precomputedBenchmarks,
      });
      const bm =
        precomputedBenchmarks?.disbRateBenchmark ??
        computeBenchmarkRatio({
          requireCompleteCoverage: true,
          indicatorId: 'DISB_BENCHMARK_RATE',
          dataset: disb,
          baselineLocalities,
          numeratorField: 'disbursed_total',
          denominatorField: 'adjusted_total_plan',
          scopeType: isDisbLimitedSource(disb)?'LOCALITIES_AVAILABLE_N':'LOCALITIES_FULL_114',
          decimals: decPct,
        });

      if(rateCell.exactDecimal===null||bm.exactPercent===null)return unavailableDisbCell(indicator,locality,disb,rec,['disbursed_total','adjusted_total_plan'],'NOT_APPLICABLE','INSUFFICIENT_COMPONENTS','Chưa có cơ sở so sánh tỷ lệ giải ngân');
      const locPct = new Decimal(rateCell.exactDecimal);
      const bmPct = bm.exactPercent;
      const diffPp = locPct.minus(bmPct);
      const diffFormatted = formatVnNumber(diffPp.abs(), decPct);
      const label = diffPp.gt(session.comparisonRules.higherThresholdPp)
        ? `${session.comparisonRules.higherLabel} (>${diffFormatted}%)`
        : diffPp.lt(-session.comparisonRules.lowerThresholdPp)
        ? `${session.comparisonRules.lowerLabel} (<${diffFormatted}%)`
        : `${session.comparisonRules.equalLabel} (0,00%)`;

      const traceId = `TRACE_DISB_COMPARISON_${locality.id}_${disb.id}`;
      const trace: CalculationTrace = {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        resultKind: 'CALCULATED',
        result: {
          exactDecimal: diffPp.toString(),
          displayedText: label,
          canonicalUnit: 'percentage_points',
          displayUnit: 'text',
          state: 'VALUE',
        },
        formula: {
          formulaId: 'DISB_RATE_VS_BENCHMARK_114',
          formulaVersion: '2.2',
          readableExpression: `Chênh lệch điểm % = ${formatVnPercent(locPct, 2)} - ${formatVnPercent(
            bmPct,
            2
          )} = ${formatVnNumber(diffPp, 2)} điểm % => "${label}"`,
          expressionTree: { op: 'SUB', lhs: 'DISB_RATE_i', rhs: 'DISB_BENCHMARK_RATE' },
          method: 'PERCENT_POINT_DIFF',
          roundingPolicy: 'EXACT_DECIMAL_BEFORE_COMPARE',
          tolerancePolicy: '0',
        },
        scope: {
          type: isDisbLimitedSource(disb)?'LOCALITY_VS_LOCALITIES_AVAILABLE_N':'LOCALITY_VS_LOCALITIES_FULL_114',
          sourceDatasetIds: [disb.id],
          selectedLocalityIds: [locality.id],
          expectedCount: 114,
          matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
          asOfDates: [disb.asOfDate],
        },
        operands: [
          {
            role: 'locality_rate_pct',
            fieldId: 'DISB_RATE',
            exactValue: locPct.toString(),
            unit: 'percent',
            state: 'VALUE',
            sources: rateCell.trace.sourceRefs,
          },
          {
            role: 'benchmark_rate_pct',
            fieldId: 'DISB_BENCHMARK_RATE',
            exactValue: bmPct.toString(),
            unit: 'percent',
            state: 'VALUE',
            sources: bm.trace.sourceRefs.slice(0, 10),
          },
        ],
        population: {
          eligibleCount: 114,
          includedCount: bm.trace.population.includedCount,
          excludedCount: bm.trace.population.excludedCount,
          missingCount: bm.trace.population.missingCount,
          includedRecordIds: bm.trace.population.includedRecordIds,
          excludedRecordIds: [],
        },
        coverageDetails: [],
        exclusions: [],
        steps: [
          {
            operation: 'PERCENT_POINT_DIFF',
            inputs: [locPct.toString(), bmPct.toString()],
            output: diffPp.toString(),
            inputUnit: 'percent',
            outputUnit: 'percentage_points',
            reason: `Tính chênh lệch điểm phần trăm giữa tỷ lệ địa phương và mốc ${bm.trace.population.includedCount} địa phương có dữ liệu (${formatVnPercent(
              bmPct,
              decPct
            )})`,
          },
          {
            operation: 'CLASSIFY_LABEL',
            inputs: [diffPp.toString()],
            output: label,
            reason: `Áp dụng quy tắc nhận xét => "${label}"`,
          },
        ],
        quality: { status: 'COMPLETE', warningIds: [] },
        sourceRefs: rateCell.trace.sourceRefs,
        createdAt: new Date().toISOString(),
        engineVersion: '2.2.0',
        datasetHashes: [disb.workbookSha256],
      };

      return {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        exactDecimal: diffPp.toString(),
        numericValueForExcel: null,
        excelFormatType: 'TEXT',
        displayedText: label,
        unitLabel: '',
        state: 'VALUE',
        qualityStatus: 'COMPLETE',
        hasWarning: false,
        warningCount: 0,
        trace,
      };
    }
  }

  // 4. GPMB Indicators
  if (indicator.sourceType === 'GPMB') {
    const gpmb = datasets.GPMB!;
    const projRecords = gpmb.records.filter((r) => r.localityId === locality.id);
    const hasLocalityInGpmb =
      Boolean(gpmb.localityGroupSummaries?.[locality.id]) || projRecords.length > 0;

    if (!hasLocalityInGpmb) {
      const noRecordText='Không có nhiệm vụ GPMB';
      const covDetail: CoverageDetail = {
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        sourceDatasetId: gpmb.id,
        sourceType: 'GPMB',
        fieldId: indicator.id,
        status: 'NO_LOCALITY_RECORD',
        reason: `Địa bàn "${locality.canonicalNameNFC}" không có bản ghi trong file GPMB của phiên; hiển thị theo quy ước báo cáo, không gán tỷ lệ 0%.`,
        sourceSheet: gpmb.sourceSheet,
        asOfDate: gpmb.asOfDate,
        impactOnComputation: 'Hiển thị '+noRecordText+' trong Bảng tổng hợp.',
      };
      const traceId = `TRACE_${indicator.id}_${locality.id}_NO_RECORD`;
      const trace: CalculationTrace = {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        resultKind: 'CALCULATED',
        result: {
          exactDecimal: null,
          displayedText: noRecordText,
          canonicalUnit: indicator.displayUnit,
          displayUnit: indicator.displayUnit,
          state: 'OUT_OF_SCOPE',
        },
        formula: {
          formulaId: indicator.id,
          formulaVersion: '2.2',
          readableExpression: indicator.fieldOrFormula,
          expressionTree: { op: 'LOOKUP_GPMB', locality: locality.canonicalNameNFC },
          method: indicator.aggregationPolicy,
          roundingPolicy: 'NONE',
          tolerancePolicy: 'EXACT',
        },
        scope: {
          type: 'SINGLE_LOCALITY_PROJECTS',
          sourceDatasetIds: [gpmb.id],
          selectedLocalityIds: [locality.id],
          matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
          asOfDates: [gpmb.asOfDate],
        },
        operands: [],
        population: {
          eligibleCount: 0,
          includedCount: 0,
          excludedCount: 1,
          missingCount: 1,
          includedRecordIds: [],
          excludedRecordIds: [locality.id],
        },
        coverageDetails: [covDetail],
        exclusions: [
          {
            recordId: locality.id,
            affectedOperand: 'locality_group',
            reasonCode: 'SOURCE_NOT_PRESENT',
            explanation: covDetail.reason,
          },
        ],
        steps: [],
        quality: { status: 'INSUFFICIENT_COMPONENTS', warningIds: [] },
        sourceRefs: [],
        createdAt: new Date().toISOString(),
        engineVersion: '2.2.0',
        datasetHashes: [gpmb.workbookSha256],
      };

      return {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        exactDecimal: null,
        numericValueForExcel: null,
        excelFormatType: 'TEXT',
        displayedText: noRecordText,
        unitLabel: '',
        state: 'OUT_OF_SCOPE',
        qualityStatus: 'INSUFFICIENT_COMPONENTS',
        hasWarning: false,
        warningCount: 0,
        trace,
      };
    }

    // GPMB_BUDGET (Row 12), GPMB_PAID, GPMB_AREA_PLAN (Row 13), GPMB_AREA_DONE
    if (indicator.aggregationPolicy === 'SUM_PROJECTS' && indicator.numeratorField) {
      let sumRaw = new Decimal(0);
      const includedIds: string[] = [];
      const excludedIds: string[] = [];
      const exclusions: CalculationTrace['exclusions'] = [];
      const coverageDetails: CoverageDetail[] = [];
      const sourceRefs: SourceCellRef[] = [];

      for (const pRec of projRecords) {
        const cell = pRec.metrics[indicator.numeratorField];
        if (cell && (cell.state === 'VALUE' || cell.state === 'ZERO') && cell.normalizedDecimal) {
          sumRaw = sumRaw.plus(new Decimal(cell.normalizedDecimal));
          includedIds.push(pRec.id);
          sourceRefs.push(makeSourceCellRef(gpmb, cell));
        } else {
          excludedIds.push(pRec.id);
          const cellAddr = cell?.provenance.cell ?? `R${pRec.sourceRow}`;
          exclusions.push({
            recordId: pRec.id,
            affectedOperand: indicator.numeratorField,
            reasonCode: 'MISSING_INPUT',
            explanation: `Dự án STT ${pRec.projectStt} (dòng ${pRec.sourceRow}) thiếu giá trị tại ô ${cellAddr}.`,
            sourceCell: cellAddr,
          });
          coverageDetails.push({
            localityId: locality.id,
            localityName: locality.canonicalNameNFC,
            sourceDatasetId: gpmb.id,
            sourceType: 'GPMB',
            fieldId: indicator.numeratorField,
            status: 'FIELD_MISSING',
            reason: `Ô ${cellAddr} trống (MISSING) tại dự án STT ${pRec.projectStt} (dòng ${pRec.sourceRow}).`,
            sourceSheet: gpmb.sourceSheet,
            sourceCell: cellAddr,
            asOfDate: gpmb.asOfDate,
          });
        }
      }

      const isMoney = indicator.originalUnit === 'vnd';
      const converted = isMoney
        ? moneyUnit === 'billion'
          ? vndToBillion(sumRaw)
          : vndToMillion(sumRaw)
        : areaUnit === 'ha'
        ? m2ToHa(sumRaw)
        : sumRaw;

      const unitLabel = isMoney
        ? moneyUnit === 'billion'
          ? 'tỷ đồng'
          : 'triệu đồng'
        : areaUnit === 'ha'
        ? 'ha'
        : 'm²';
      const decimalsToUse = isMoney ? decMoney : decArea;
      const displayedText = formatVnNumber(converted, decimalsToUse);
      const qualityStatus: CalculationQuality =
        excludedIds.length > 0 ? 'PARTIAL_AGGREGATE' : 'COMPLETE';
      const traceId = `TRACE_${indicator.id}_${locality.id}_${gpmb.id}`;

      const trace: CalculationTrace = {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        resultKind: 'CALCULATED',
        result: {
          exactDecimal: converted.toString(),
          displayedText,
          canonicalUnit: isMoney
            ? moneyUnit === 'billion'
              ? 'billion_vnd'
              : 'million_vnd'
            : areaUnit,
          displayUnit: unitLabel,
          state: 'VALUE',
        },
        formula: {
          formulaId: `${indicator.id}_SUM_PROJECTS`,
          formulaVersion: '2.2',
          readableExpression: isMoney
            ? `SUM(dự án thuộc ${locality.canonicalNameNFC}) / ${
                moneyUnit === 'billion' ? '1.000.000.000' : '1.000.000'
              }`
            : `SUM(dự án thuộc ${locality.canonicalNameNFC})${
                areaUnit === 'ha' ? ' / 10.000' : ''
              }`,
          expressionTree: { op: 'SUM', field: indicator.numeratorField, projects: includedIds.length },
          method: 'SUM(field)',
          roundingPolicy: `ROUND_HALF_UP_${decimalsToUse}`,
          tolerancePolicy: 'EXACT_DECIMAL',
        },
        scope: {
          type: 'SINGLE_LOCALITY_PROJECTS',
          sourceDatasetIds: [gpmb.id],
          selectedLocalityIds: [locality.id],
          matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
          asOfDates: [gpmb.asOfDate],
        },
        operands: [
          {
            role: 'sum_raw',
            fieldId: indicator.numeratorField,
            exactValue: sumRaw.toString(),
            unit: indicator.originalUnit,
            state: 'VALUE',
            sources: sourceRefs,
          },
        ],
        population: {
          eligibleCount: projRecords.length,
          includedCount: includedIds.length,
          excludedCount: excludedIds.length,
          missingCount: excludedIds.length,
          includedRecordIds: includedIds,
          excludedRecordIds: excludedIds,
        },
        coverageDetails,
        exclusions,
        steps: [
          {
            operation: 'SUM_PROJECTS',
            inputs: sourceRefs.map((s) => s.address),
            output: sumRaw.toString(),
            inputUnit: indicator.originalUnit,
            outputUnit: indicator.originalUnit,
            reason: `Cộng ${includedIds.length}/${projRecords.length} dòng dự án của ${locality.canonicalNameNFC}`,
          },
          {
            operation: 'UNIT_CONVERSION',
            inputs: [sumRaw.toString()],
            output: converted.toString(),
            inputUnit: indicator.originalUnit,
            outputUnit: unitLabel,
            reason: `Quy đổi sang ${unitLabel}`,
          },
          {
            operation: 'ROUND',
            inputs: [converted.toString()],
            output: displayedText,
            inputUnit: unitLabel,
            outputUnit: unitLabel,
            reason: `Làm tròn ROUND_HALF_UP ${decimalsToUse} chữ số thập phân`,
          },
        ],
        quality: {
          status: qualityStatus,
          warningIds: [],
        },
        sourceRefs,
        createdAt: new Date().toISOString(),
        engineVersion: '2.2.0',
        datasetHashes: [gpmb.workbookSha256],
      };

      return {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        exactDecimal: converted.toString(),
        numericValueForExcel: converted.toNumber(),
        excelFormatType: isMoney ? 'MONEY' : 'AREA',
        displayedText,
        unitLabel,
        state: 'VALUE',
        qualityStatus,
        hasWarning: excludedIds.length > 0,
        warningCount: excludedIds.length,
        trace,
      };
    }

    // GPMB_AREA_RATE (Row 15) and GPMB_BUDGET_RATE
    if (
      indicator.id === 'GPMB_AREA_RATE' ||
      indicator.id === 'GPMB_BUDGET_RATE'
    ) {
      let sumNum = new Decimal(0);
      let sumDen = new Decimal(0);
      let missingAreaD = new Decimal(0);
      const includedIds: string[] = [];
      const excludedIds: string[] = [];
      const exclusions: CalculationTrace['exclusions'] = [];
      const coverageDetails: CoverageDetail[] = [];
      const sourceRefs: SourceCellRef[] = [];

      const flatArea = gpmb.schemaFingerprint === 'GPMB_FLAT' && indicator.id === 'GPMB_AREA_RATE';
      let validFlatPairs = 0;
      const localityMismatches = gpmb.issues.filter(
        (iss) =>
          iss.localityId === locality.id &&
          (iss.ruleId === 'WARNING_M_RATIO_MISMATCH' || (flatArea && iss.ruleId === 'GPMB_I_GT_D'))
      );

      for (const pRec of projRecords) {
        const numCell = pRec.metrics[indicator.numeratorField!];
        const denCell = pRec.metrics[indicator.denominatorField!];
        const dValid = denCell && (denCell.state === 'VALUE' || denCell.state === 'ZERO') && denCell.normalizedDecimal;
        const iValid = numCell && (numCell.state === 'VALUE' || numCell.state === 'ZERO') && numCell.normalizedDecimal;

        if (flatArea && (!dValid || new Decimal(denCell.normalizedDecimal!).lt(0) ||
            (iValid && (new Decimal(numCell.normalizedDecimal!).lt(0) ||
              (new Decimal(denCell.normalizedDecimal!).isZero() && new Decimal(numCell.normalizedDecimal!).gt(0)))))) {
          excludedIds.push(pRec.id);
          exclusions.push({recordId:pRec.id, affectedOperand:'both', reasonCode:'NO_VALID_DENOMINATOR',
            explanation:'Thiếu mẫu số, có diện tích âm hoặc có diện tích đã thu hồi khi tổng diện tích thu hồi bằng 0.',
            sourceCell:denCell?.provenance.cell, sourceValue:denCell?.normalizedValue ?? null});
          continue;
        }
        if (dValid) {
          const dVal = new Decimal(denCell.normalizedDecimal!);
          sumDen = sumDen.plus(dVal);
          sourceRefs.push(makeSourceCellRef(gpmb, denCell));

          if (iValid) {
            const iVal = new Decimal(numCell.normalizedDecimal!);
            if (flatArea && dVal.gt(0)) validFlatPairs++;
            sumNum = sumNum.plus(iVal);
            includedIds.push(pRec.id);
            sourceRefs.push(makeSourceCellRef(gpmb, numCell));
          } else {
            missingAreaD = missingAreaD.plus(dVal);
            includedIds.push(pRec.id);
            const cellAddr = numCell?.provenance.cell ?? `I${pRec.sourceRow}`;
            exclusions.push({
              recordId: pRec.id,
              affectedOperand: 'numerator',
              reasonCode: 'MISSING_INPUT',
              explanation: `Dự án STT ${pRec.projectStt} (dòng ${pRec.sourceRow}) có ${denCell.provenance.cell}=${dVal.toString()} m² nhưng thiếu ${cellAddr} (MISSING). Giữ D trong mẫu số và gắn cờ PARTIAL_AGGREGATE.`,
              sourceCell: cellAddr,
              sourceValue: null,
            });
            coverageDetails.push({
              localityId: locality.id,
              localityName: locality.canonicalNameNFC,
              sourceDatasetId: gpmb.id,
              sourceType: 'GPMB',
              fieldId: indicator.numeratorField,
              status: 'FIELD_MISSING',
              reason: `Dự án STT ${pRec.projectStt} (dòng ${pRec.sourceRow}) thiếu ô ${cellAddr}, diện tích mẫu số ${denCell.provenance.cell}=${dVal.toString()} m².`,
              sourceSheet: gpmb.sourceSheet,
              sourceCell: cellAddr,
              asOfDate: gpmb.asOfDate,
              impactOnComputation: 'Tỷ lệ GPMB của địa bàn mang trạng thái PARTIAL_AGGREGATE.',
            });
          }
        } else {
          excludedIds.push(pRec.id);
        }
      }

      const ratio = sumDen.gt(0) && (!flatArea || validFlatPairs > 0) ? sumNum.div(sumDen) : null;
      const pct = ratio ? ratio.mul(100) : null;
      const qualityStatus: CalculationQuality = flatArea && (excludedIds.length > 0 || missingAreaD.gt(0)) && !ratio
        ? 'INSUFFICIENT_COMPONENTS'
        : (flatArea && excludedIds.length > 0) || missingAreaD.gt(0)
        ? 'PARTIAL_AGGREGATE'
        : sumDen.isZero()
        ? 'DENOMINATOR_ZERO'
        : 'COMPLETE';
      const displayedText = pct
        ? formatVnPercent(pct, decPct)
        : qualityStatus === 'INSUFFICIENT_COMPONENTS'
        ? 'Thiếu số liệu tính tỷ lệ'
        : sumDen.isZero()
        ? 'Không có nhiệm vụ GPMB'
        : 'Không có cơ sở tính tỷ lệ';

      const groupSummaryProvenance = gpmb.localityGroupSummaries?.[locality.id];
      const provenanceNote = groupSummaryProvenance
        ? ` (Lưu ý provenance nguồn: dòng tổng địa bàn ${groupSummaryProvenance.columnM||'M'}${groupSummaryProvenance.row} trong Excel gốc ghi ${groupSummaryProvenance.rawM}% theo công thức ${groupSummaryProvenance.formulaM || 'cũ'}, KHÔNG dùng để tính hay hiển thị báo cáo theo R06)`
        : '';

      const numExpr = flatArea ? `SUM(${projRecords[0]?.metrics.gpmb_recorded_area?.sourceColumn || 'diện tích đã thu hồi'})` : 'SUM(I dự án đã ghi nhận)';
      const denExpr = flatArea ? `SUM(${projRecords[0]?.metrics.gpmb_declared_area?.sourceColumn || 'diện tích mẫu số'})` : 'SUM(D dự án)';
      const traceId = `TRACE_${indicator.id}_${locality.id}_${gpmb.id}`;
      const trace: CalculationTrace = {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        resultKind: 'CALCULATED',
        result: {
          exactDecimal: pct ? pct.toString() : null,
          displayedText,
          canonicalUnit: 'percent',
          displayUnit: '%',
          state: pct ? 'VALUE' : 'NOT_APPLICABLE',
        },
        formula: {
          formulaId: `${indicator.id}_AREA_WEIGHTED_ONLY`,
          formulaVersion: '2.2',
          readableExpression: `${numExpr} / ${denExpr} * 100 = ${sumNum.toString()} / ${sumDen.toString()} * 100${provenanceNote}`,
          expressionTree: {
            op: 'MUL',
            lhs: { op: 'DIV', num: numExpr, den: denExpr },
            rhs: 100,
          },
          method: 'GPMB_RECORDED_AREA_RATIO',
          roundingPolicy: `ROUND_HALF_UP_${decPct}`,
          tolerancePolicy: 'EXACT_DECIMAL',
        },
        scope: {
          type: 'SINGLE_LOCALITY_PROJECTS',
          sourceDatasetIds: [gpmb.id],
          selectedLocalityIds: [locality.id],
          matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
          asOfDates: [gpmb.asOfDate],
        },
        operands: [
          {
            role: 'recorded_done_sum',
            fieldId: indicator.numeratorField!,
            exactValue: sumNum.toString(),
            unit: indicator.originalUnit === 'vnd' ? 'vnd' : 'm2',
            state: 'VALUE',
            sources: sourceRefs,
          },
          {
            role: 'declared_plan_sum',
            fieldId: indicator.denominatorField!,
            exactValue: sumDen.toString(),
            unit: indicator.originalUnit === 'vnd' ? 'vnd' : 'm2',
            state: 'VALUE',
            sources: sourceRefs,
          },
        ],
        population: {
          eligibleCount: projRecords.length,
          includedCount: includedIds.length,
          excludedCount: excludedIds.length,
          missingCount: exclusions.length,
          includedRecordIds: includedIds,
          excludedRecordIds: excludedIds,
        },
        coverageDetails,
        exclusions,
        steps: [
          {
            operation: 'SUM_RECORDED_NUMERATOR',
            inputs: [`${projRecords.length - exclusions.length}/${projRecords.length} dự án có I`],
            output: sumNum.toString(),
            inputUnit: 'm2',
            outputUnit: 'm2',
            reason: 'Cộng diện tích đã GPMB đã ghi nhận của các dự án thuộc địa bàn',
          },
          {
            operation: 'SUM_DECLARED_DENOMINATOR',
            inputs: [`${projRecords.length} dự án có D`],
            output: sumDen.toString(),
            inputUnit: 'm2',
            outputUnit: 'm2',
            reason: 'Cộng diện tích phải GPMB của tất cả dự án thuộc địa bàn',
          },
          {
            operation: 'GPMB_RECORDED_AREA_RATIO',
            inputs: [sumNum.toString(), sumDen.toString()],
            output: pct ? pct.toString() : null,
            inputUnit: 'm2',
            outputUnit: 'percent',
            reason: `Tính tỷ lệ theo diện tích ${numExpr}/${denExpr} × 100 (không bình quân tỷ lệ nguồn)`,
          },
        ],
        quality: {
          status: qualityStatus,
          warningIds: localityMismatches.map((m) => m.id),
          missingDeclaredAmount: missingAreaD.gt(0)
            ? missingAreaD.toString()
            : undefined,
        },
        sourceRefs,
        createdAt: new Date().toISOString(),
        engineVersion: '2.2.0',
        datasetHashes: [gpmb.workbookSha256],
      };

      return {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        exactDecimal: pct ? pct.toString() : null,
        numericValueForExcel: ratio ? ratio.toNumber() : null,
        excelFormatType: 'PERCENT_RATIO',
        displayedText,
        unitLabel: '%',
        state: pct ? 'VALUE' : 'NOT_APPLICABLE',
        qualityStatus,
        hasWarning:
          qualityStatus === 'PARTIAL_AGGREGATE' || qualityStatus === 'INSUFFICIENT_COMPONENTS' || localityMismatches.length > 0,
        warningCount:
          (qualityStatus === 'PARTIAL_AGGREGATE' || qualityStatus === 'INSUFFICIENT_COMPONENTS' ? 1 : 0) +
          localityMismatches.length,
        trace,
      };
    }

    // GPMB_COMPARISON_LABEL (Row 16)
    if (indicator.id === 'GPMB_COMPARISON_LABEL') {
      const locAreaRate = evaluateLocalityIndicator({
        indicator: DEFAULT_INDICATORS['GPMB_AREA_RATE'],
        locality,
        datasets,
        baselineLocalities,
        session,
        precomputedBenchmarks,
      });
      const bm =
        precomputedBenchmarks?.gpmbRateBenchmark ??
        computeBenchmarkRatio({
          requireCompleteCoverage: true,
          indicatorId: 'GPMB_BENCHMARK_AREA_RATE',
          dataset: gpmb,
          baselineLocalities,
          numeratorField: 'gpmb_recorded_area',
          denominatorField: 'gpmb_declared_area',
          scopeType: 'LOCALITIES_AVAILABLE_N',
          decimals: decPct,
        });

      if (
        locAreaRate.state === 'MISSING' ||
        locAreaRate.state === 'OUT_OF_SCOPE' ||
        locAreaRate.exactDecimal === null ||
        locAreaRate.exactDecimal === undefined
      ) {
        const isNoTask =
          !hasLocalityInGpmb ||
          locAreaRate.displayedText === 'Không có nhiệm vụ GPMB';
        const displayedText = isNoTask ? 'Không có nhiệm vụ GPMB' : 'Chưa có số liệu';
        return {
          traceId: `TRACE_GPMB_COMPARISON_${locality.id}_${gpmb.id}`,
          indicatorId: indicator.id,
          localityId: locality.id,
          localityName: locality.canonicalNameNFC,
          exactDecimal: null,
          numericValueForExcel: null,
          excelFormatType: 'TEXT',
          displayedText,
          unitLabel: '',
          state: isNoTask ? 'OUT_OF_SCOPE' : 'MISSING',
          qualityStatus: 'INSUFFICIENT_COMPONENTS',
          hasWarning: false,
          warningCount: 0,
          trace: locAreaRate.trace,
        };
      }

      const locPct = new Decimal(locAreaRate.exactDecimal || '0');
      if(bm.exactPercent===null)return {...buildBenchmarkReportCell({bm,indicatorId:indicator.id,locality}),excelFormatType:'TEXT'};
      const bmPct = bm.exactPercent;
      const diffPp = locPct.minus(bmPct);
      const diffFormatted = formatVnNumber(diffPp.abs(), decPct);

      const label = diffPp.gt(session.comparisonRules.higherThresholdPp)
        ? `${session.comparisonRules.higherLabel} (>${diffFormatted}%)`
        : diffPp.lt(-session.comparisonRules.lowerThresholdPp)
        ? `${session.comparisonRules.lowerLabel} (<${diffFormatted}%)`
        : `${session.comparisonRules.equalLabel} (0,00%)`;

      const traceId = `TRACE_GPMB_COMPARISON_${locality.id}_${gpmb.id}`;
      const trace: CalculationTrace = {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        resultKind: 'CALCULATED',
        result: {
          exactDecimal: diffPp.toString(),
          displayedText: label,
          canonicalUnit: 'percentage_points',
          displayUnit: 'text',
          state: 'VALUE',
        },
        formula: {
          formulaId: 'GPMB_AREA_RATE_VS_BENCHMARK_108',
          formulaVersion: '2.2',
          readableExpression: `So sánh tỷ lệ diện tích GPMB địa phương (${formatVnPercent(
            locPct,
            2
          )}) với mốc danh mục 108/114 địa bàn (${formatVnPercent(
            bmPct,
            2
          )}, PARTIAL_AGGREGATE) => "${label}"`,
          expressionTree: {
            op: 'COMPARE',
            lhs: 'GPMB_AREA_RATE_i',
            rhs: 'GPMB_BENCHMARK_AREA_RATE_108',
          },
          method: 'PERCENT_POINT_DIFF',
          roundingPolicy: 'EXACT_DECIMAL_BEFORE_COMPARE',
          tolerancePolicy: '0',
        },
        scope: {
          type: 'LOCALITY_VS_AVAILABLE_108',
          sourceDatasetIds: [gpmb.id],
          selectedLocalityIds: [locality.id],
          expectedCount: 114,
          matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
          asOfDates: [gpmb.asOfDate],
        },
        operands: [
          {
            role: 'locality_area_rate_pct',
            fieldId: 'GPMB_AREA_RATE',
            exactValue: locPct.toString(),
            unit: 'percent',
            state: locAreaRate.state,
            sources: locAreaRate.trace.sourceRefs,
          },
          {
            role: 'benchmark_108_rate_pct',
            fieldId: 'GPMB_BENCHMARK_AREA_RATE',
            exactValue: bmPct.toString(),
            unit: 'percent',
            state: 'VALUE',
            sources: bm.trace.sourceRefs.slice(0, 10),
          },
        ],
        population: {
          eligibleCount: locAreaRate.trace.population.eligibleCount,
          includedCount: locAreaRate.trace.population.includedCount,
          excludedCount: locAreaRate.trace.population.excludedCount,
          missingCount: locAreaRate.trace.population.missingCount,
          includedRecordIds: locAreaRate.trace.population.includedRecordIds,
          excludedRecordIds: locAreaRate.trace.population.excludedRecordIds,
        },
        coverageDetails: locAreaRate.trace.coverageDetails,
        exclusions: locAreaRate.trace.exclusions,
        steps: [
          {
            operation: 'PERCENT_POINT_DIFF',
            inputs: [locPct.toString(), bmPct.toString()],
            output: diffPp.toString(),
            inputUnit: 'percent',
            outputUnit: 'percentage_points',
            reason:
              'Tính chênh lệch điểm phần trăm giữa tỷ lệ diện tích GPMB địa phương và mốc 108 địa bàn (72,13%)',
          },
          {
            operation: 'THRESHOLD_COMPARE',
            inputs: [
              diffPp.toString(),
              session.comparisonRules.higherThresholdPp.toString(),
              session.comparisonRules.lowerThresholdPp.toString(),
            ],
            output: label,
            reason: `So sánh trực tiếp chênh lệch ${diffFormatted}% với mốc trung bình: kết quả "${label}"`,
          },
        ],
        quality: {
          status: 'PARTIAL_AGGREGATE',
          warningIds: locAreaRate.trace.quality.warningIds,
          approvedByUser: session.comparisonRules.allowPartialBenchmarkEvaluation,
          approvalReason: session.comparisonRules.partialApprovalReason,
        },
        sourceRefs: locAreaRate.trace.sourceRefs,
        createdAt: new Date().toISOString(),
        engineVersion: '2.2.0',
        datasetHashes: [gpmb.workbookSha256],
      };

      return {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        exactDecimal: diffPp.toString(),
        numericValueForExcel: null,
        excelFormatType: 'TEXT',
        displayedText: label,
        unitLabel: '',
        state: 'VALUE',
        qualityStatus: 'PARTIAL_AGGREGATE',
        hasWarning: true,
        warningCount: 1,
        trace,
      };
    }

    // GPMB_UNCOMPLETED_PROJECTS_COUNT (Row 17)
    if (indicator.id === 'GPMB_UNCOMPLETED_PROJECTS_COUNT') {
      const uncompletedRes = getUncompletedProjectsForSession({
        session,
        gpmbDataset: gpmb,
        baselineLocalities,
      });

      const manualOverride = session.overrides?.find(
        (o) =>
          o.indicatorId === indicator.id && o.localityId === locality.id
      );

      const displayedText =
        manualOverride?.overrideValue ||
        uncompletedRes.summaryTextByLocalityId[locality.id] ||
        'Đã hoàn thành';
      const locProjects =
        uncompletedRes.projectsByLocalityId[locality.id] || [];
      const count = locProjects.length;

      const traceId = `TRACE_GPMB_UNCOMPLETED_${locality.id}_${gpmb.id}`;
      const isNoTask = displayedText === 'Không có nhiệm vụ GPMB';

      const trace: CalculationTrace = {
        traceId,
        indicatorId: indicator.id,
        indicatorLabel: indicator.label,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        resultKind: 'CALCULATED',
        result: {
          exactDecimal: count.toString(),
          displayedText,
          canonicalUnit: 'count',
          displayUnit: 'text',
          state: isNoTask ? 'NOT_APPLICABLE' : 'VALUE',
        },
        formula: {
          formulaId: 'COUNT_UNCOMPLETED_GPMB_PROJECTS',
          formulaVersion: '2.2',
          readableExpression: `Đếm số dự án GPMB có tỷ lệ hoàn thành < 100% thuộc địa bàn ${locality.canonicalNameNFC}`,
          expressionTree: { op: 'COUNT_WHERE', condition: 'rate < 100%' },
          method: 'PROJECT_STATUS_FILTER',
          roundingPolicy: 'INTEGER',
          tolerancePolicy: '0',
        },
        scope: {
          type: 'LOCALITY_PROJECTS',
          sourceDatasetIds: [gpmb.id],
          selectedLocalityIds: [locality.id],
          expectedCount: 1,
          matchingPolicyId: 'STRICT_NFC_DIACRITICS_V2_2',
          asOfDates: [gpmb.asOfDate],
        },
        operands: [
          {
            role: 'uncompleted_project_count',
            fieldId: 'uncompleted_projects',
            exactValue: count.toString(),
            unit: 'project_count',
            state: isNoTask ? 'NOT_APPLICABLE' : 'VALUE',
            sources: [],
          },
        ],
        population: {
          eligibleCount: projRecords.length,
          includedCount: count,
          excludedCount: projRecords.length - count,
          missingCount: 0,
          includedRecordIds: locProjects.map((p) => p.id),
          excludedRecordIds: [],
        },
        coverageDetails: [],
        exclusions: [],
        steps: [
          {
            operation: 'COUNT_UNCOMPLETED',
            inputs: [`${projRecords.length} dự án thuộc địa bàn`],
            output: displayedText,
            reason: `Xác định các dự án có tỷ lệ GPMB < 100% của ${locality.canonicalNameNFC}`,
          },
        ],
        quality: {
          status: 'COMPLETE',
          warningIds: [],
        },
        sourceRefs: [],
        createdAt: new Date().toISOString(),
        engineVersion: '2.2.0',
        datasetHashes: [gpmb.workbookSha256],
      };

      return {
        traceId,
        indicatorId: indicator.id,
        localityId: locality.id,
        localityName: locality.canonicalNameNFC,
        exactDecimal: count.toString(),
        numericValueForExcel: count,
        excelFormatType: 'TEXT',
        displayedText,
        unitLabel: '',
        state: isNoTask ? 'NOT_APPLICABLE' : 'VALUE',
        qualityStatus: 'COMPLETE',
        hasWarning: false,
        warningCount: 0,
        trace,
      };
    }
  }

  throw new Error(`Unsupported indicator evaluation: ${indicator.id}`);
}

export interface EvaluatedReportRow {
  rowConfig: ReportSession['templateRows'][number];
  indicator: IndicatorDefinition;
  cellsByLocalityId: Record<string, EvaluatedReportCell>;
  selectedGroupCell?: EvaluatedReportCell;
}

export interface EvaluatedSessionReport {
  session: ReportSession;
  selectedLocalities: Locality[];
  rows: EvaluatedReportRow[];
  tracesById: Map<string, CalculationTrace>;
  benchmarks: {
    disbPlanAvg?: ReturnType<typeof computeDisbPlanPerUnitBenchmark>;
    disbRateBenchmark?: ReturnType<typeof computeBenchmarkRatio>;
    revRateBenchmark?: ReturnType<typeof computeBenchmarkRatio>;
    revLandRateYBenchmark?: ReturnType<typeof computeBenchmarkRatio>;
    revLandRatePBenchmark?: ReturnType<typeof computeBenchmarkRatio>;
    gpmbRateBenchmark?: ReturnType<typeof computeBenchmarkRatio>;
    selectedGroupGpmbRate?: ReturnType<typeof computeBenchmarkRatio>;
  };
  sessionIssues: QualityIssue[];
}

export function evaluateSessionReport(params: {
  session: ReportSession;
  baselineLocalities: Locality[];
  datasets: { REV?: Dataset; DISB?: Dataset; GPMB?: Dataset; DISB_INITIAL_PLAN_24?: Dataset; REV_ANNUAL_BUDGET?: Dataset };
}): EvaluatedSessionReport {
  const { session, baselineLocalities, datasets } = params;
  const tracesById = new Map<string, CalculationTrace>();

  const decMoney = session.settings.decimalsMoney ?? session.settings.decimals ?? 2;
  const decPct = session.settings.decimalsPercent ?? session.settings.decimals ?? 2;

  const disbPlanCoverage = datasets.DISB ? reportBenchmarkCoverage(datasets.DISB,['adjusted_total_plan']) : undefined;
  const disbPlanAvg = datasets.DISB && disbPlanCoverage?.ok
    ? computeDisbPlanPerUnitBenchmark(
        datasets.DISB,
        session.settings.moneyUnit,
        decMoney
      )
    : undefined;
  if (disbPlanAvg) tracesById.set(disbPlanAvg.trace.traceId, disbPlanAvg.trace);

  const disbRateBenchmark = datasets.DISB
    ? computeBenchmarkRatio({
        requireCompleteCoverage: true,
        indicatorId: 'DISB_BENCHMARK_RATE',
        dataset: datasets.DISB,
        baselineLocalities,
        numeratorField: 'disbursed_total',
        denominatorField: 'adjusted_total_plan',
        scopeType: isDisbLimitedSource(datasets.DISB)?'LOCALITIES_AVAILABLE_N':'LOCALITIES_FULL_114',
        decimals: decPct,
      })
    : undefined;
  if (disbRateBenchmark)
    tracesById.set(disbRateBenchmark.trace.traceId, disbRateBenchmark.trace);

  const revRateBenchmark = datasets.REV
    ? computeBenchmarkRatio({
        requireCompleteCoverage: true,
        indicatorId: 'REV_RATE_Y',
        dataset: datasets.REV,
        baselineLocalities,
        numeratorField: 'actual_total_revenue',
        denominatorField: 'annual_total_budget',
                scopeType:
          baselineLocalities.length > 0 &&
          datasets.REV.unitCount >= baselineLocalities.length
            ? 'LOCALITIES_FULL_114'
            : 'LOCALITIES_AVAILABLE_N',
        decimals: decPct,
      })
    : undefined;
  if (revRateBenchmark)
    tracesById.set(revRateBenchmark.trace.traceId, revRateBenchmark.trace);

  const revLandRateYBenchmark = datasets.REV
    ? computeBenchmarkRatio({
        requireCompleteCoverage: true,
        indicatorId: 'REV_LAND_RATE_Y',
        dataset: datasets.REV,
        baselineLocalities,
        numeratorField: 'actual_land_revenue',
        denominatorField: 'annual_land_budget',
                scopeType: 'LOCALITIES_AVAILABLE_N',
        decimals: decPct,
      })
    : undefined;
  if (revLandRateYBenchmark)
    tracesById.set(
      revLandRateYBenchmark.trace.traceId,
      revLandRateYBenchmark.trace
    );

  const revLandRatePBenchmark = datasets.REV
    ? computeBenchmarkRatio({
        requireCompleteCoverage: true,
        indicatorId: 'REV_LAND_RATE_P',
        dataset: datasets.REV,
        baselineLocalities,
        numeratorField: 'actual_land_revenue',
        denominatorField: 'period_land_plan',
        scopeType: 'LOCALITIES_AVAILABLE_N',
        decimals: decPct,
      })
    : undefined;
  if (revLandRatePBenchmark)
    tracesById.set(
      revLandRatePBenchmark.trace.traceId,
      revLandRatePBenchmark.trace
    );

  const gpmbRateBenchmark = datasets.GPMB
    ? computeBenchmarkRatio({
        requireCompleteCoverage: true,
        indicatorId: 'GPMB_BENCHMARK_AREA_RATE',
        dataset: datasets.GPMB,
        baselineLocalities,
        numeratorField: 'gpmb_recorded_area',
        denominatorField: 'gpmb_declared_area',
        scopeType: 'LOCALITIES_AVAILABLE_N',
        decimals: decPct,
      })
    : undefined;
  if (gpmbRateBenchmark)
    tracesById.set(gpmbRateBenchmark.trace.traceId, gpmbRateBenchmark.trace);

  const selectedGroupGpmbRate =
    datasets.GPMB && session.selectedLocalityIds.length > 0
      ? computeBenchmarkRatio({
          requireCompleteCoverage: true,
          indicatorId: 'GPMB_AREA_RATE_SELECTED_GROUP',
          dataset: datasets.GPMB,
          baselineLocalities,
          numeratorField: 'gpmb_recorded_area',
          denominatorField: 'gpmb_declared_area',
          scopeType: 'SELECTED_UNITS',
          selectedLocalityIds: session.selectedLocalityIds,
          decimals: decPct,
        })
      : undefined;
  if (selectedGroupGpmbRate)
    tracesById.set(
      selectedGroupGpmbRate.trace.traceId,
      selectedGroupGpmbRate.trace
    );

  const selectedLocalities: Locality[] = session.selectedLocalityIds
    .map((id) => baselineLocalities.find((l) => l.id === id))
    .filter((l): l is Locality => Boolean(l));

  const revBudgetSummary = computeRevBudgetSummary(datasets.REV, baselineLocalities, session.settings.moneyUnit);
  const sortedTemplateRows = [...session.templateRows]
    .filter((r) => {
      if (!r.visible) return false;
      // All exports consume these rows. A saved partial-evaluation override
      // cannot bypass the coverage gate.
      if ((r.indicatorId==='DISB_BENCHMARK_RATE'||r.indicatorId==='DISB_COMPARISON_LABEL') && disbRateBenchmark?.exactPercent==null) return false;
      if ((r.indicatorId==='DISB_PLAN_PER_UNIT'||r.indicatorId==='DISB_PLAN_VS_AVG_COMMENT') && !disbPlanAvg) return false;
      if ((r.indicatorId==='GPMB_BENCHMARK_AREA_RATE'||r.indicatorId==='GPMB_COMPARISON_LABEL') && gpmbRateBenchmark?.exactPercent==null) return false;
      if (r.indicatorId==='REV_BENCHMARK_RATE' && revRateBenchmark?.exactPercent==null) return false;
      if (
        !session.settings.showBenchmarkRows &&
        (r.indicatorId === 'DISB_BENCHMARK_RATE' ||
          r.indicatorId === 'GPMB_BENCHMARK_AREA_RATE')
      ) {
        return false;
      }
      if (
        !session.settings.showCommentRows &&
        (r.indicatorId === 'DISB_PLAN_VS_AVG_COMMENT' ||
          r.indicatorId === 'DISB_COMPARISON_LABEL' ||
          r.indicatorId === 'GPMB_COMPARISON_LABEL')
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.order - b.order);

  let evalRowConfigs: TemplateRowCustomConfig[] = sortedTemplateRows.map((r) => {
    let customLabel = normalizeLocalityReportLabel(r.indicatorId, r.customLabel);
    if (r.indicatorId === 'DISB_BENCHMARK_RATE' || r.indicatorId === 'GPMB_BENCHMARK_AREA_RATE') {
      const ds = r.indicatorId === 'DISB_BENCHMARK_RATE' ? datasets.DISB : datasets.GPMB;
      customLabel = formatBenchmarkReportLabel({
        indicatorId: r.indicatorId, customLabel,
        unitCount: ds?new Set(ds.records.map(rec=>rec.localityId)).size:undefined, expectedCount: baselineLocalities.length || 114,
        asOfDate: ds?.asOfDate, limitedSource:r.indicatorId==='DISB_BENCHMARK_RATE'&&isDisbLimitedSource(ds),
      });
    }
    return { ...r, customLabel };
  });
  if (
    session.settings.showRevBenchmarkRow &&
    datasets.REV && revRateBenchmark?.exactPercent!=null &&
    session.settings.showBenchmarkRows !== false
  ) {
    // When displaying the common revenue rate row, it takes STT "2" while REV_RATE_Y
    // becomes a sub-row (empty STT) and drops the repeated "(đến ngày ...)" suffix.
    evalRowConfigs = evalRowConfigs.map((r) =>
      r.indicatorId === 'REV_RATE_Y'
        ? {
            ...r,
            sttLabel: '',
            customLabel: r.customLabel
              .replace(/\s*\(đến ngày[^)]*\)/gi, '')
              .replace(/\s{2,}/g, ' ')
              .trim(),
          }
        : r
    );
    const revBmConfig: TemplateRowCustomConfig = {
      rowNumber: 30,
      indicatorId: 'REV_BENCHMARK_RATE',
      sttLabel: '2',
      customLabel: formatRevBenchmarkRowLabel({
        customLabel: session.settings.revBenchmarkRowCustomLabel,
        unitCount: new Set(datasets.REV.records.map(rec=>rec.localityId)).size,
        expectedCount: baselineLocalities.length || 114,
        asOfDate: datasets.REV.asOfDate,
      }),
      groupName: 'I. Thu ngân sách nhà nước',
      visible: true,
      order: 1.5,
    };
    const revRateIdx = evalRowConfigs.findIndex((r) => r.indicatorId === 'REV_RATE_Y');
    if (revRateIdx >= 0) {
      evalRowConfigs.splice(revRateIdx, 0, revBmConfig);
    } else {
      const budgetIdx=evalRowConfigs.findIndex(r=>r.indicatorId==='REV_BUDGET_Y');
      const summaryIdx=evalRowConfigs.findIndex(r=>r.indicatorId==='REV_BUDGET_SUMMARY');
      evalRowConfigs.splice(Math.max(budgetIdx,summaryIdx)+1,0,revBmConfig);
    }
  }

  if (session.settings.showRevRealizedRow) {
    evalRowConfigs=evalRowConfigs.filter(r=>r.indicatorId!=='REV_REALIZED');
    const realized:TemplateRowCustomConfig={
      rowNumber:31,indicatorId:'REV_REALIZED',sttLabel:'2',
      customLabel:formatRevRealizedRowLabel({customLabel:session.settings.revRealizedRowCustomLabel,asOfDate:datasets.REV?.asOfDate}),
      groupName:'I. Thu ngân sách nhà nước',visible:true,order:1.25,
    };
    const budgetIndex=evalRowConfigs.findIndex(r=>r.indicatorId==='REV_BUDGET_Y');
    const rateIndex=evalRowConfigs.findIndex(r=>r.indicatorId==='REV_BENCHMARK_RATE'||r.indicatorId==='REV_RATE_Y');
    const summaryIndex=evalRowConfigs.findIndex(r=>r.indicatorId==='REV_BUDGET_SUMMARY');
    evalRowConfigs.splice(budgetIndex>=0?budgetIndex+1:Math.max(summaryIndex+1,rateIndex),0,realized);
  }

  // A suppressed benchmark must not leave its locality rate unnumbered.
  for(const [rateId,bmId,ds] of [['DISB_RATE','DISB_BENCHMARK_RATE',datasets.DISB],['GPMB_AREA_RATE','GPMB_BENCHMARK_AREA_RATE',datasets.GPMB]] as const){
    if(evalRowConfigs.some(r=>r.indicatorId===bmId))continue;
    const date=formatVnDateText(ds?.asOfDate);
    evalRowConfigs=evalRowConfigs.map(r=>r.indicatorId===rateId?{...r,sttLabel:r.sttLabel||'1',customLabel:date?r.customLabel.replace(/\s*\(đến ngày[^)]*\)\s*$/i,'')+' (đến ngày '+date+')':r.customLabel}:r);
  }
  // The new shared row is first; all visible primary rows get consecutive STT.
  const summaryIndex=evalRowConfigs.findIndex(r=>r.indicatorId==='REV_BUDGET_SUMMARY');
  if(summaryIndex>0)evalRowConfigs.unshift(...evalRowConfigs.splice(summaryIndex,1));
  let stt=0;
  evalRowConfigs=evalRowConfigs.map(r=>({...r,sttLabel:/^\d+$/.test(r.sttLabel)?String(++stt):r.sttLabel}));

  const annualIssues=compareRevAnnualBudgets(datasets.REV,datasets.REV_ANNUAL_BUDGET);
  const rows: EvaluatedReportRow[] = [];

  for (const rowCfg of evalRowConfigs) {
    if(rowCfg.indicatorId==='REV_BUDGET_Y')rowCfg.customLabel=revBudgetReportLabel(rowCfg.customLabel,datasets.REV);
    const ind = DEFAULT_INDICATORS[rowCfg.indicatorId];
    if (!ind || ind.isQualityCheckOnly) continue;

    const cellsByLocalityId: Record<string, EvaluatedReportCell> = {};
    for (const loc of selectedLocalities) {
      const evaluated = evaluateLocalityIndicator({
        indicator: ind,
        locality: loc,
        datasets,
        baselineLocalities,
        session,
        precomputedBenchmarks: {
          revBudgetSummary,
          disbPlanAvg,
          disbRateBenchmark,
          revRateBenchmark,
          gpmbRateBenchmark,
        },
      });
      if (annualIssues.length && ind.sourceType==='REV' && ind.id!=='REV_BUDGET_SUMMARY') {
        const field=ind.id==='REV_BENCHMARK_RATE'?'annual_total_budget':isRevAnnualField(ind.numeratorField)?ind.numeratorField:isRevAnnualField(ind.denominatorField)?ind.denominatorField:undefined;
        const common=ind.id==='REV_BENCHMARK_RATE';
        const warnings=field?annualIssues.filter(x=>x.fieldId===field&&(common||x.localityId===loc.id)):[];
        if(warnings.length){
          evaluated.hasWarning=true;
          evaluated.warningCount+=warnings.length;
          evaluated.trace.quality.warningIds=[...new Set([...evaluated.trace.quality.warningIds,...warnings.map(x=>x.id)])];
        }
      }
      cellsByLocalityId[loc.id] = evaluated;
      tracesById.set(evaluated.trace.traceId, evaluated.trace);
    }

    rows.push({
      rowConfig: rowCfg,
      indicator: ind,
      cellsByLocalityId,
    });
  }

  const selectedSet = new Set(session.selectedLocalityIds);
  const sessionIssues: QualityIssue[] = [...annualIssues,...collectRevSourceRateIssues(datasets.REV)];
  for(const [ds,field,fields] of [[datasets.REV,'REV_BENCHMARK_RATE',['annual_total_budget','actual_total_revenue']],[datasets.DISB,'DISB_BENCHMARK_RATE',['adjusted_total_plan','disbursed_total']],[datasets.GPMB,'GPMB_BENCHMARK_AREA_RATE',['gpmb_declared_area','gpmb_recorded_area']]] as const){
    if(!ds || ds.sourceType==='MANUAL')continue;
    const gate=reportBenchmarkCoverage(ds,[...fields]);
    if(!gate.ok)sessionIssues.push(benchmarkCoverageIssue(ds,field,gate));
  }
  if(datasets.DISB&&disbPlanCoverage&&!disbPlanCoverage.ok&&datasets.DISB.sourceType!=='MANUAL')sessionIssues.push(benchmarkCoverageIssue(datasets.DISB,'DISB_PLAN_PER_UNIT',disbPlanCoverage));
  for (const ds of [datasets.DISB, datasets.REV, datasets.GPMB]) {
    if (!ds || !Array.isArray(ds.issues)) continue;
    for (const iss of ds.issues) {
      if (iss.localityId === 'ALL' || selectedSet.has(iss.localityId)) {
        sessionIssues.push(iss);
      }
    }
  }

  return {
    session,
    selectedLocalities,
    rows,
    tracesById,
    benchmarks: {
      disbPlanAvg,
      disbRateBenchmark,
      revRateBenchmark,
      revLandRateYBenchmark,
      revLandRatePBenchmark,
      gpmbRateBenchmark,
      selectedGroupGpmbRate,
    },
    sessionIssues,
  };
}
