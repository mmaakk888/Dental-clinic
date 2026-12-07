import type { CellObject, WorkBook, WorkSheet } from 'xlsx';
import type { LabMonthlyStatement } from './labStatement';

/**
 * Excel copy of the monthly lab statement, meant to be read line by line
 * against the lab's own invoice. Numbers stay numeric so he can sum and filter
 * them in Excel; text stays text so a file number or a name is never reinterpreted.
 */

export const LAB_STATEMENT_HEADERS = [
  'اسم المريض', 'رقم الملف', 'نوع التركيبة', 'الخامة', 'عدد الوحدات', 'تاريخ الحالة',
  'تكلفة المعمل', 'المسدد للمعمل', 'المتبقي للمعمل', 'المحصل من المريض', 'المحجوز في اليد', 'ملاحظة',
] as const;

const MONEY_FORMAT = '#,##0.00';
const DATE_FORMAT = 'yyyy/mm/dd';

const excelDateSerial = (iso: string): number | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isFinite(time) ? Math.round(time / 86_400_000) + 25_569 : null;
};

const textCell = (value: string): CellObject => ({ t: 's', v: value, z: '@' });
const moneyCell = (value: number): CellObject => ({ t: 'n', v: Math.round(value * 100) / 100, z: MONEY_FORMAT });
const numberCell = (value: number): CellObject => ({ t: 'n', v: value, z: '0.##' });
const dateCell = (iso?: string): CellObject => {
  const serial = iso ? excelDateSerial(iso) : null;
  return serial === null ? textCell(iso || '') : { t: 'n', v: serial, z: DATE_FORMAT };
};

const columnName = (index: number): string => {
  let name = '';
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    name = String.fromCharCode(65 + ((value - 1) % 26)) + name;
  }
  return name;
};

const putRow = (sheet: WorkSheet, rowIndex: number, cells: (CellObject | null)[]): void => {
  cells.forEach((cell, column) => { if (cell) sheet[`${columnName(column)}${rowIndex}`] = cell; });
};

export async function createLabStatementWorkbook(statement: LabMonthlyStatement, monthTitle: string): Promise<WorkBook> {
  const XLSX = await import('xlsx');
  const sheet: WorkSheet = {};
  let row = 1;

  putRow(sheet, row++, [textCell('كشف حساب المعمل الشهري')]);
  putRow(sheet, row++, [textCell('المعمل'), textCell(statement.labName)]);
  putRow(sheet, row++, [textCell('الشهر'), textCell(monthTitle)]);
  putRow(sheet, row++, [textCell('عدد الحالات'), numberCell(statement.totals.cases)]);
  row += 1;

  const headerRow = row;
  putRow(sheet, row++, LAB_STATEMENT_HEADERS.map(header => textCell(header)));

  const firstDataRow = row;
  for (const item of statement.rows) {
    const note = item.linked ? (item.deliveryExpectedDate ? `تسليم متوقع ${item.deliveryExpectedDate}` : '')
      : 'غير مرتبطة بخدمة في ملف المريض؛ لا يدخل تحصيلها في الإجمالي';
    putRow(sheet, row++, [
      textCell(item.patientName), textCell(item.fileNo), textCell(item.kind), textCell(item.material),
      numberCell(item.units), dateCell(item.date), moneyCell(item.labTotal), moneyCell(item.labPaid),
      moneyCell(item.labRemaining), item.collected === null ? textCell('—') : moneyCell(item.collected),
      item.heldForLab === null ? textCell('—') : moneyCell(item.heldForLab), textCell(note),
    ]);
  }
  const lastDataRow = row - 1;
  if (!statement.rows.length) {
    putRow(sheet, row++, [textCell('لا توجد حالات لهذا المعمل في الشهر المختار.')]);
  }

  row += 1;
  putRow(sheet, row++, [
    textCell('الإجمالي'), null, null, null,
    numberCell(statement.rows.reduce((sum, item) => sum + item.units, 0)),
    null, moneyCell(statement.totals.labTotal), moneyCell(statement.totals.labPaid),
    moneyCell(statement.totals.labRemaining), moneyCell(statement.totals.collected), moneyCell(statement.totals.heldForLab),
    null,
  ]);
  row += 1;
  putRow(sheet, row++, [textCell('مدفوعات سُجلت خلال هذا الشهر (كل حالات المعمل)'), moneyCell(statement.paymentsInMonth)]);
  if (statement.totals.unlinkedCases > 0) {
    putRow(sheet, row++, [textCell(`منها ${statement.totals.unlinkedCases} حالة غير مرتبطة بخدمة، بتكلفة ${statement.totals.unlinkedLabTotal}`)]);
  }
  if (statement.undatedCases > 0) {
    putRow(sheet, row++, [textCell(`و${statement.undatedCases} حالة بدون تاريخ صالح لا تدخل أي شهر، بتكلفة ${statement.undatedLabTotal}`)]);
  }

  sheet['!ref'] = `A1:${columnName(LAB_STATEMENT_HEADERS.length - 1)}${row - 1}`;
  sheet['!cols'] = [{ wch: 26 }, { wch: 10 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 14 },
    { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 16 }, { wch: 16 }, { wch: 46 }];
  if (lastDataRow >= firstDataRow) {
    sheet['!autofilter'] = { ref: `A${headerRow}:${columnName(LAB_STATEMENT_HEADERS.length - 1)}${lastDataRow}` };
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'كشف حساب المعمل');
  workbook.Workbook = { Views: [{ RTL: true }] };
  return workbook;
}

const safeFileName = (value: string): string => value.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

export async function downloadLabStatementSpreadsheet(
  statement: LabMonthlyStatement,
  monthTitle: string,
  authorize: () => void,
): Promise<void> {
  authorize();
  const workbook = await createLabStatementWorkbook(statement, monthTitle);
  const XLSX = await import('xlsx');
  const bytes = XLSX.write(workbook, { type: 'array', bookType: 'xlsx', compression: true });
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `كشف حساب المعمل ${safeFileName(statement.labName)} ${statement.month}.xlsx`;
  try {
    authorize();
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
