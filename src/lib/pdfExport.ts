import { jsPDF } from 'jspdf';
import type { PurchaseOrder, PurchaseRequisition, SupplierInvoice } from '../types/erp';

function fmtCurrency(val: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0);
}

function fmtNum(val: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(val || 0);
}

interface TableCol {
  header: string;
  width: number;
  align?: 'left' | 'right';
}

function createDoc(orientation: 'portrait' | 'landscape' = 'portrait'): {
  doc: jsPDF;
  pageWidth: number;
  pageHeight: number;
  margin: number;
} {
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  return { doc, pageWidth, pageHeight, margin: 14 };
}

function drawHeader(
  doc: jsPDF,
  pageWidth: number,
  margin: number,
  docTypeLabel: string,
  docNumber: string,
  subtitle: string
): number {
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageWidth, 24, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('MERIDIAN S/4 ENTERPRISE ERP', margin, 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text(subtitle, margin, 16.5);

  doc.setTextColor(56, 189, 248); // sky-400
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(docTypeLabel.toUpperCase(), pageWidth - margin, 10, { align: 'right' });

  doc.setTextColor(255, 255, 255);
  doc.setFont('courier', 'bold');
  doc.setFontSize(12);
  doc.text(docNumber, pageWidth - margin, 17, { align: 'right' });

  return 32;
}

function drawMetadataGrid(
  doc: jsPDF,
  pageWidth: number,
  margin: number,
  startY: number,
  fields: Array<{ label: string; value: string }>
): number {
  const cols = 3;
  const colWidth = (pageWidth - margin * 2) / cols;
  const rows = Math.ceil(fields.length / cols);
  const boxHeight = rows * 12 + 4;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, startY, pageWidth - margin * 2, boxHeight, 1.5, 1.5, 'FD');

  fields.forEach((f, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = margin + 4 + col * colWidth;
    const y = startY + 6 + row * 12;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(f.label.toUpperCase(), x, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    const clipped = doc.splitTextToSize(f.value || '—', colWidth - 8)[0] || '—';
    doc.text(clipped, x, y + 4.5);
  });

  return startY + boxHeight + 6;
}

function drawTable(
  doc: jsPDF,
  pageWidth: number,
  pageHeight: number,
  margin: number,
  startY: number,
  cols: TableCol[],
  rows: string[][]
): number {
  const totalDefined = cols.reduce((s, c) => s + c.width, 0);
  const availWidth = pageWidth - margin * 2;
  const scale = availWidth / totalDefined;
  const widths = cols.map((c) => c.width * scale);

  let y = startY;

  const drawHeaderRow = () => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.rect(margin, y, availWidth, 8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);

    let x = margin;
    cols.forEach((c, i) => {
      const tx = c.align === 'right' ? x + widths[i] - 2.5 : x + 2.5;
      doc.text(c.header, tx, y + 5.2, { align: c.align === 'right' ? 'right' : 'left' });
      x += widths[i];
    });
    y += 8;
  };

  drawHeaderRow();

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);

  rows.forEach((rowCells, rIdx) => {
    const wrappedPerCol = rowCells.map((cell, i) => doc.splitTextToSize(cell ?? '', widths[i] - 5));
    const maxLines = Math.max(1, ...wrappedPerCol.map((w) => w.length));
    const rowHeight = Math.max(7.5, maxLines * 4.2 + 3.2);

    if (y + rowHeight > pageHeight - 22) {
      doc.addPage();
      y = 16;
      drawHeaderRow();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
    }

    if (rIdx % 2 === 1) {
      doc.setFillColor(249, 250, 251);
      doc.rect(margin, y, availWidth, rowHeight, 'F');
    }
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + rowHeight, margin + availWidth, y + rowHeight);

    doc.setTextColor(15, 23, 42);
    let x = margin;
    cols.forEach((c, i) => {
      const lines = wrappedPerCol[i];
      const tx = c.align === 'right' ? x + widths[i] - 2.5 : x + 2.5;
      lines.forEach((line: string, lIdx: number) => {
        doc.text(line, tx, y + 5 + lIdx * 4.2, { align: c.align === 'right' ? 'right' : 'left' });
      });
      x += widths[i];
    });

    y += rowHeight;
  });

  return y + 6;
}

function drawSummaryBox(
  doc: jsPDF,
  pageWidth: number,
  pageHeight: number,
  margin: number,
  startY: number,
  items: Array<{ label: string; value: string; bold?: boolean }>
): number {
  let y = startY;
  const needed = items.length * 6.5 + 8;
  if (y + needed > pageHeight - 18) {
    doc.addPage();
    y = 16;
  }

  const boxW = 84;
  const x = pageWidth - margin - boxW;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(x, y, boxW, needed, 1.5, 1.5, 'FD');

  items.forEach((it, idx) => {
    const ry = y + 6 + idx * 6.5;
    doc.setFont('helvetica', it.bold ? 'bold' : 'normal');
    doc.setFontSize(it.bold ? 9.5 : 8.5);
    doc.setTextColor(it.bold ? 15 : 71, it.bold ? 23 : 85, it.bold ? 42 : 105);
    doc.text(it.label, x + 4, ry);
    doc.setFont('courier', it.bold ? 'bold' : 'normal');
    doc.text(it.value, x + boxW - 4, ry, { align: 'right' });
  });

  return y + needed + 6;
}

function addFooters(doc: jsPDF, docTitle: string): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, pageHeight - 12, pageWidth - 14, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`Meridian S/4 ERP · ${docTitle} · Generated ${stamp}`, 14, pageHeight - 7);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - 14, pageHeight - 7, { align: 'right' });
  }
}

export function downloadPurchaseOrderPdf(po: PurchaseOrder): void {
  const { doc, pageWidth, pageHeight, margin } = createDoc('portrait');
  let y = drawHeader(doc, pageWidth, margin, 'Purchase Order (ME23N)', po.po_number, 'Procure-to-Pay Official Order Document');

  y = drawMetadataGrid(doc, pageWidth, margin, y, [
    { label: 'Vendor', value: `${po.vendor_code} — ${po.vendor_name}` },
    { label: 'Document Date', value: po.doc_date },
    { label: 'Company / Purch Org', value: `${po.company_code} / ${po.purchasing_org_code} (Grp ${po.purchasing_group_code})` },
    { label: 'Release Status', value: po.release_status },
    { label: 'Lifecycle Status', value: po.status },
    { label: 'Payment Terms / Currency', value: `${po.payment_terms} · ${po.currency}` },
    { label: 'PR / RFQ Reference', value: po.pr_number || po.rfq_number || po.agreement_number || 'Direct PO' },
    { label: 'Released By', value: po.released_by || 'Pending' },
    { label: 'Released At', value: po.released_at ? po.released_at.slice(0, 16) : '—' },
  ]);

  const rows = po.items.map((it) => {
    const net = it.quantity * it.net_price;
    return [
      String(it.item_no),
      `${it.material_code}\n${it.material_description}`,
      `${it.plant_code} / ${it.sloc_code}`,
      `${fmtNum(it.quantity)} ${it.uom}`,
      `${fmtNum(it.received_qty)} ${it.uom}`,
      fmtCurrency(it.net_price),
      `${fmtNum(it.tax_rate)}%`,
      fmtCurrency(net),
    ];
  });

  y = drawTable(
    doc,
    pageWidth,
    pageHeight,
    margin,
    y,
    [
      { header: 'Item', width: 12 },
      { header: 'Material & Description', width: 52 },
      { header: 'Plant/SLoc', width: 24 },
      { header: 'Order Qty', width: 22, align: 'right' },
      { header: 'GR Qty', width: 20, align: 'right' },
      { header: 'Net Price', width: 22, align: 'right' },
      { header: 'Tax', width: 14, align: 'right' },
      { header: 'Net Value', width: 24, align: 'right' },
    ],
    rows
  );

  drawSummaryBox(doc, pageWidth, pageHeight, margin, y, [
    { label: 'Total Net Value', value: fmtCurrency(po.total_net_value) },
    { label: 'Total Tax / GST', value: fmtCurrency(po.total_tax_value) },
    { label: 'Total Gross Value', value: fmtCurrency(po.total_gross_value), bold: true },
  ]);

  addFooters(doc, po.po_number);
  doc.save(`${po.po_number}.pdf`);
}

export function downloadPurchaseReqPdf(pr: PurchaseRequisition): void {
  const { doc, pageWidth, pageHeight, margin } = createDoc('portrait');
  let y = drawHeader(doc, pageWidth, margin, 'Purchase Requisition (ME53N)', pr.pr_number, 'Internal Procurement Demand Document');

  y = drawMetadataGrid(doc, pageWidth, margin, y, [
    { label: 'Requester', value: pr.requester_name },
    { label: 'Document Date', value: pr.doc_date },
    { label: 'Status', value: pr.status },
    { label: 'Plant', value: `${pr.plant_code} — ${pr.plant_name}` },
    { label: 'Purchasing Group', value: `${pr.purchasing_group_code} — ${pr.purchasing_group_name}` },
    { label: 'Approved By', value: pr.approved_by || 'Pending' },
    { label: 'Justification / Notes', value: pr.notes || 'Standard replenishment' },
  ]);

  let totalEst = 0;
  const rows = pr.items.map((it) => {
    const est = it.quantity * it.estimated_price;
    totalEst += est;
    return [
      String(it.item_no),
      `${it.material_code}\n${it.material_description}`,
      `${it.plant_code} / ${it.sloc_code}`,
      `${fmtNum(it.quantity)} ${it.uom}`,
      `${fmtNum(it.ordered_qty)} ${it.uom}`,
      it.delivery_date,
      fmtCurrency(it.estimated_price),
      fmtCurrency(est),
    ];
  });

  y = drawTable(
    doc,
    pageWidth,
    pageHeight,
    margin,
    y,
    [
      { header: 'Item', width: 12 },
      { header: 'Material & Description', width: 52 },
      { header: 'Plant/SLoc', width: 24 },
      { header: 'Req Qty', width: 22, align: 'right' },
      { header: 'Ordered', width: 20, align: 'right' },
      { header: 'Deliv. Date', width: 22 },
      { header: 'Est. Price', width: 20, align: 'right' },
      { header: 'Est. Value', width: 24, align: 'right' },
    ],
    rows
  );

  drawSummaryBox(doc, pageWidth, pageHeight, margin, y, [
    { label: 'Line Items', value: String(pr.items.length) },
    { label: 'Total Est. Valuation', value: fmtCurrency(totalEst), bold: true },
  ]);

  addFooters(doc, pr.pr_number);
  doc.save(`${pr.pr_number}.pdf`);
}

export function downloadRfqPdf(rfq: {
  rfq_number: string;
  pr_number?: string;
  deadline_date: string;
  status: string;
  items: Array<{ item_no: number; material_code: string; material_description: string; plant_code: string; quantity: number; uom: string; target_price: number }>;
  vendors: Array<{
    vendor_code: string;
    vendor_name: string;
    quotation_status: string;
    total_quoted_value: number;
    quotations: Array<{ quoted_price: number; lead_time_days: number; remarks?: string }>;
  }>;
}): void {
  const { doc, pageWidth, pageHeight, margin } = createDoc('portrait');
  let y = drawHeader(doc, pageWidth, margin, 'Request for Quotation (ME49)', rfq.rfq_number, 'Sourcing & Vendor Price Comparison');

  y = drawMetadataGrid(doc, pageWidth, margin, y, [
    { label: 'RFQ Number', value: rfq.rfq_number },
    { label: 'Status', value: rfq.status },
    { label: 'Submission Deadline', value: rfq.deadline_date },
    { label: 'PR Reference', value: rfq.pr_number || 'Direct RFQ' },
    { label: 'Invited Vendors', value: String(rfq.vendors.length) },
  ]);

  y = drawTable(
    doc,
    pageWidth,
    pageHeight,
    margin,
    y,
    [
      { header: 'Item', width: 15 },
      { header: 'Material & Description', width: 75 },
      { header: 'Plant', width: 22 },
      { header: 'Quantity', width: 30, align: 'right' },
      { header: 'Target Price', width: 32, align: 'right' },
    ],
    rfq.items.map((it) => [
      String(it.item_no),
      `${it.material_code} — ${it.material_description}`,
      it.plant_code,
      `${fmtNum(it.quantity)} ${it.uom}`,
      fmtCurrency(it.target_price),
    ])
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Vendor Quotation Comparison (ME49)', margin, y);
  y += 4;

  drawTable(
    doc,
    pageWidth,
    pageHeight,
    margin,
    y,
    [
      { header: 'Rank', width: 16 },
      { header: 'Vendor', width: 64 },
      { header: 'Quote Status', width: 28 },
      { header: 'Unit Price', width: 26, align: 'right' },
      { header: 'Lead Days', width: 22, align: 'right' },
      { header: 'Total Quoted', width: 30, align: 'right' },
    ],
    rfq.vendors.map((v, idx) => {
      const q = v.quotations[0];
      return [
        `#${idx + 1}`,
        `${v.vendor_code} — ${v.vendor_name}`,
        v.quotation_status,
        q ? fmtCurrency(q.quoted_price) : '—',
        q ? `${q.lead_time_days}d` : '—',
        q ? fmtCurrency(v.total_quoted_value) : '—',
      ];
    })
  );

  addFooters(doc, rfq.rfq_number);
  doc.save(`${rfq.rfq_number}.pdf`);
}

export function downloadOutlineAgreementPdf(oa: {
  agreement_number: string;
  agreement_type: string;
  vendor_code: string;
  vendor_name: string;
  valid_from: string;
  valid_to: string;
  target_value: number;
  released_value: number;
  status: string;
  items: Array<{ material_code: string; material_description: string; target_qty: number; net_price: number }>;
}): void {
  const { doc, pageWidth, pageHeight, margin } = createDoc('portrait');
  let y = drawHeader(doc, pageWidth, margin, 'Outline Agreement (ME33K)', oa.agreement_number, 'Long-Term Purchasing Contract / Schedule');

  y = drawMetadataGrid(doc, pageWidth, margin, y, [
    { label: 'Agreement Type', value: oa.agreement_type.replace('_', ' ') },
    { label: 'Vendor', value: `${oa.vendor_code} — ${oa.vendor_name}` },
    { label: 'Status', value: oa.status },
    { label: 'Valid From', value: oa.valid_from },
    { label: 'Valid To', value: oa.valid_to },
    { label: 'Released / Target', value: `${fmtCurrency(oa.released_value)} / ${fmtCurrency(oa.target_value)}` },
  ]);

  y = drawTable(
    doc,
    pageWidth,
    pageHeight,
    margin,
    y,
    [
      { header: 'Material', width: 36 },
      { header: 'Description', width: 78 },
      { header: 'Target Qty', width: 30, align: 'right' },
      { header: 'Contract Price', width: 32, align: 'right' },
    ],
    oa.items.map((it) => [
      it.material_code,
      it.material_description,
      fmtNum(it.target_qty),
      fmtCurrency(it.net_price),
    ])
  );

  drawSummaryBox(doc, pageWidth, pageHeight, margin, y, [
    { label: 'Target Contract Value', value: fmtCurrency(oa.target_value) },
    { label: 'Released to Date', value: fmtCurrency(oa.released_value), bold: true },
  ]);

  addFooters(doc, oa.agreement_number);
  doc.save(`${oa.agreement_number}.pdf`);
}

export function downloadMaterialDocPdf(md: {
  mat_doc_number: string;
  doc_year: number;
  posting_date: string;
  movement_type: string;
  po_number?: string;
  reference_doc: string;
  is_reversed: number;
  header_text: string;
  items: Array<{
    material_code: string;
    material_description: string;
    plant_code: string;
    sloc_code: string;
    dest_sloc_code?: string;
    batch_number: string;
    quantity: number;
    uom: string;
    amount: number;
    debit_credit: string;
  }>;
}): void {
  const { doc, pageWidth, pageHeight, margin } = createDoc('portrait');
  const titleLabel = md.movement_type === '101' ? 'Goods Receipt (MIGO 101)' : `Material Document (Mvt ${md.movement_type})`;
  let y = drawHeader(doc, pageWidth, margin, titleLabel, md.mat_doc_number, 'Inventory Movement & Valuation Slip');

  y = drawMetadataGrid(doc, pageWidth, margin, y, [
    { label: 'Material Document', value: `${md.mat_doc_number} / ${md.doc_year}` },
    { label: 'Posting Date', value: md.posting_date },
    { label: 'Movement Type', value: md.movement_type },
    { label: 'Reference / PO', value: md.po_number || md.reference_doc || '—' },
    { label: 'Document Status', value: md.is_reversed === 1 ? 'REVERSED' : 'POSTED' },
    { label: 'Header Text', value: md.header_text || '—' },
  ]);

  const totalVal = md.items.reduce((s, it) => s + (it.amount || 0), 0);

  y = drawTable(
    doc,
    pageWidth,
    pageHeight,
    margin,
    y,
    [
      { header: 'Material & Description', width: 58 },
      { header: 'Plant/SLoc', width: 26 },
      { header: 'Dest SLoc', width: 20 },
      { header: 'Batch', width: 22 },
      { header: 'D/C', width: 12 },
      { header: 'Quantity', width: 24, align: 'right' },
      { header: 'Amount', width: 26, align: 'right' },
    ],
    md.items.map((it) => [
      `${it.material_code}\n${it.material_description}`,
      `${it.plant_code} / ${it.sloc_code}`,
      it.dest_sloc_code || '—',
      it.batch_number || '—',
      it.debit_credit,
      `${fmtNum(it.quantity)} ${it.uom}`,
      fmtCurrency(it.amount),
    ])
  );

  drawSummaryBox(doc, pageWidth, pageHeight, margin, y, [
    { label: 'Line Items', value: String(md.items.length) },
    { label: 'Total Valuation', value: fmtCurrency(totalVal), bold: true },
  ]);

  addFooters(doc, md.mat_doc_number);
  doc.save(`${md.mat_doc_number}.pdf`);
}

export function downloadPhysicalInvPdf(pi: {
  pi_doc_number: string;
  plant_code: string;
  plant_name: string;
  sloc_code: string;
  count_date: string;
  is_cycle_count: number;
  status: string;
  items: Array<{
    item_no: number;
    material_code: string;
    material_description: string;
    book_qty: number;
    counted_qty: number | null;
    variance_qty: number;
    variance_value: number;
  }>;
}): void {
  const { doc, pageWidth, pageHeight, margin } = createDoc('portrait');
  let y = drawHeader(doc, pageWidth, margin, 'Physical Inventory Sheet (MI01)', pi.pi_doc_number, 'Warehouse Cycle & Book Stock Count Sheet');

  y = drawMetadataGrid(doc, pageWidth, margin, y, [
    { label: 'PI Document', value: pi.pi_doc_number },
    { label: 'Plant / SLoc', value: `${pi.plant_code} (${pi.plant_name}) / ${pi.sloc_code}` },
    { label: 'Count Date', value: pi.count_date },
    { label: 'Count Type', value: pi.is_cycle_count ? 'Cycle Counting' : 'Annual Physical Count' },
    { label: 'Status', value: pi.status },
  ]);

  const totalVarVal = pi.items.reduce((s, it) => s + (it.variance_value || 0), 0);

  y = drawTable(
    doc,
    pageWidth,
    pageHeight,
    margin,
    y,
    [
      { header: 'Item', width: 12 },
      { header: 'Material & Description', width: 72 },
      { header: 'Book Qty', width: 26, align: 'right' },
      { header: 'Counted Qty', width: 26, align: 'right' },
      { header: 'Variance Qty', width: 26, align: 'right' },
      { header: 'Variance Value', width: 28, align: 'right' },
    ],
    pi.items.map((it) => [
      String(it.item_no),
      `${it.material_code} — ${it.material_description}`,
      fmtNum(it.book_qty),
      it.counted_qty !== null ? fmtNum(it.counted_qty) : 'Pending',
      fmtNum(it.variance_qty),
      fmtCurrency(it.variance_value),
    ])
  );

  drawSummaryBox(doc, pageWidth, pageHeight, margin, y, [
    { label: 'Net Variance Value', value: fmtCurrency(totalVarVal), bold: true },
  ]);

  addFooters(doc, pi.pi_doc_number);
  doc.save(`${pi.pi_doc_number}.pdf`);
}

export function downloadInvoicePdf(inv: SupplierInvoice): void {
  const { doc, pageWidth, pageHeight, margin } = createDoc('portrait');
  const titleLabel =
    inv.doc_type === 'CREDIT_MEMO'
      ? 'Vendor Credit Note (MIRO)'
      : inv.doc_type === 'DEBIT_MEMO'
      ? 'Vendor Debit Note (MIRO)'
      : 'Supplier Invoice (MIRO)';

  let y = drawHeader(doc, pageWidth, margin, titleLabel, inv.invoice_doc_number, 'Three-Way Match & Accounts Payable Verification');

  y = drawMetadataGrid(doc, pageWidth, margin, y, [
    { label: 'Vendor', value: `${inv.vendor_code} — ${inv.vendor_name}` },
    { label: 'Vendor Invoice Ref', value: inv.vendor_invoice_ref },
    { label: 'PO Reference', value: inv.po_number || 'Non-PO Invoice' },
    { label: 'Invoice / Posting Date', value: `${inv.invoice_date} / ${inv.posting_date}` },
    { label: 'Payment Due Date', value: inv.due_date },
    { label: 'Posting Status', value: inv.status },
    { label: '3-Way Match Status', value: inv.three_way_match_status },
    { label: 'Block Reason', value: inv.block_reason || 'None (Cleared)' },
    { label: 'Open Balance Due', value: fmtCurrency(Math.max(0, inv.gross_amount - inv.paid_amount)) },
  ]);

  y = drawTable(
    doc,
    pageWidth,
    pageHeight,
    margin,
    y,
    [
      { header: 'Item', width: 12 },
      { header: 'Material & Description', width: 52 },
      { header: 'Inv Qty', width: 18, align: 'right' },
      { header: 'PO / GR Qty', width: 24, align: 'right' },
      { header: 'Unit Price', width: 22, align: 'right' },
      { header: 'Tax %', width: 16, align: 'right' },
      { header: 'Net Amt', width: 22, align: 'right' },
      { header: 'Variance', width: 22, align: 'right' },
    ],
    inv.items.map((it) => [
      String(it.item_no),
      `${it.material_code}\n${it.material_description}`,
      fmtNum(it.quantity),
      `${fmtNum(it.po_qty)} / ${fmtNum(it.gr_qty)}`,
      fmtCurrency(it.unit_price),
      `${fmtNum(it.tax_rate)}%`,
      fmtCurrency(it.net_amount),
      fmtCurrency(it.variance_amount),
    ])
  );

  drawSummaryBox(doc, pageWidth, pageHeight, margin, y, [
    { label: 'Net Amount', value: fmtCurrency(inv.net_amount) },
    { label: 'GST / Tax Amount', value: fmtCurrency(inv.tax_amount) },
    { label: 'Gross Invoice Total', value: fmtCurrency(inv.gross_amount), bold: true },
    { label: 'Paid to Date', value: fmtCurrency(inv.paid_amount) },
    { label: 'Remaining Due', value: fmtCurrency(Math.max(0, inv.gross_amount - inv.paid_amount)), bold: true },
  ]);

  addFooters(doc, inv.invoice_doc_number);
  doc.save(`${inv.invoice_doc_number}.pdf`);
}

export function downloadAccountingDocPdf(ad: {
  acc_doc_number: string;
  company_code: string;
  posting_date: string;
  doc_type: string;
  reference_doc_type: string;
  reference_doc_number: string;
  header_text: string;
  items: Array<{
    line_no: number;
    gl_account_code: string;
    account_name: string;
    vendor_code: string | null;
    debit_credit: 'D' | 'C';
    amount: number;
    item_text: string;
  }>;
}): void {
  const { doc, pageWidth, pageHeight, margin } = createDoc('portrait');
  let y = drawHeader(doc, pageWidth, margin, `Accounting Document (${ad.doc_type})`, ad.acc_doc_number, 'General Ledger Journal Entry (FB03)');

  y = drawMetadataGrid(doc, pageWidth, margin, y, [
    { label: 'FI Document', value: ad.acc_doc_number },
    { label: 'Company Code', value: ad.company_code },
    { label: 'Posting Date', value: ad.posting_date },
    { label: 'Document Type', value: ad.doc_type },
    { label: 'Reference Doc', value: `${ad.reference_doc_type}: ${ad.reference_doc_number}` },
    { label: 'Header Text', value: ad.header_text || '—' },
  ]);

  const totalDebit = ad.items.filter((i) => i.debit_credit === 'D').reduce((s, i) => s + i.amount, 0);
  const totalCredit = ad.items.filter((i) => i.debit_credit === 'C').reduce((s, i) => s + i.amount, 0);

  y = drawTable(
    doc,
    pageWidth,
    pageHeight,
    margin,
    y,
    [
      { header: 'Line', width: 14 },
      { header: 'GL Account', width: 26 },
      { header: 'Account Name', width: 46 },
      { header: 'Item Text', width: 52 },
      { header: 'Debit', width: 26, align: 'right' },
      { header: 'Credit', width: 26, align: 'right' },
    ],
    ad.items.map((ln) => [
      `#${ln.line_no}`,
      ln.gl_account_code,
      ln.account_name,
      ln.item_text,
      ln.debit_credit === 'D' ? fmtCurrency(ln.amount) : '',
      ln.debit_credit === 'C' ? fmtCurrency(ln.amount) : '',
    ])
  );

  drawSummaryBox(doc, pageWidth, pageHeight, margin, y, [
    { label: 'Total Debits', value: fmtCurrency(totalDebit) },
    { label: 'Total Credits', value: fmtCurrency(totalCredit), bold: true },
  ]);

  addFooters(doc, ad.acc_doc_number);
  doc.save(`${ad.acc_doc_number}.pdf`);
}

export function downloadPaymentPdf(p: {
  payment_doc_number: string;
  company_code?: string;
  vendor_code?: string;
  vendor_name: string;
  payment_date: string;
  payment_method: string;
  bank_account_code?: string;
  total_amount: number;
  status: string;
  acc_doc_number?: string;
  allocations?: Array<{
    invoice_doc_number: string;
    vendor_invoice_ref?: string;
    gross_amount?: number;
    allocated_amount: number;
  }>;
}): void {
  const { doc, pageWidth, pageHeight, margin } = createDoc('portrait');
  let y = drawHeader(doc, pageWidth, margin, 'Vendor Payment Advice (F-53)', p.payment_doc_number, 'Outgoing AP Clearing & Remittance Advice');

  y = drawMetadataGrid(doc, pageWidth, margin, y, [
    { label: 'Payment Document', value: p.payment_doc_number },
    { label: 'Vendor', value: p.vendor_code ? `${p.vendor_code} — ${p.vendor_name}` : p.vendor_name },
    { label: 'Payment Date', value: p.payment_date },
    { label: 'Payment Method', value: p.payment_method },
    { label: 'Bank Clearing GL', value: p.bank_account_code || '113100' },
    { label: 'FI Accounting Doc', value: p.acc_doc_number || '—' },
    { label: 'Status', value: p.status },
    { label: 'Total Paid Amount', value: fmtCurrency(p.total_amount) },
  ]);

  if (p.allocations && p.allocations.length > 0) {
    y = drawTable(
      doc,
      pageWidth,
      pageHeight,
      margin,
      y,
      [
        { header: 'Cleared Invoice Doc', width: 46 },
        { header: 'Vendor Ref', width: 52 },
        { header: 'Invoice Gross', width: 44, align: 'right' },
        { header: 'Allocated Payment', width: 44, align: 'right' },
      ],
      p.allocations.map((a) => [
        a.invoice_doc_number,
        a.vendor_invoice_ref || '—',
        a.gross_amount !== undefined ? fmtCurrency(a.gross_amount) : '—',
        fmtCurrency(a.allocated_amount),
      ])
    );
  }

  drawSummaryBox(doc, pageWidth, pageHeight, margin, y, [
    { label: 'Payment Status', value: p.status },
    { label: 'Total Remittance', value: fmtCurrency(p.total_amount), bold: true },
  ]);

  addFooters(doc, p.payment_doc_number);
  doc.save(`${p.payment_doc_number}.pdf`);
}

export function downloadReportPdf(
  reportTitle: string,
  fileSlug: string,
  headers: string[],
  rows: string[][]
): void {
  const { doc, pageWidth, pageHeight, margin } = createDoc('landscape');
  const y = drawHeader(doc, pageWidth, margin, 'ERP Analytical Report', reportTitle, `Exported Records: ${rows.length}`);

  const equalW = 180 / Math.max(1, headers.length);
  drawTable(
    doc,
    pageWidth,
    pageHeight,
    margin,
    y,
    headers.map((h) => ({ header: h, width: equalW })),
    rows
  );

  addFooters(doc, reportTitle);
  doc.save(`${fileSlug}.pdf`);
}
