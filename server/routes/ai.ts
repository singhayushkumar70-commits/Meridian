import { Router } from 'express';
import { GoogleGenAI } from '@google/genai';
import { db } from '../db.ts';
import { type AuthRequest, requireAuth } from '../auth.ts';

const router = Router();
router.use(requireAuth);

interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

function buildLiveErpSnapshot(): Record<string, unknown> {
  const kpiPendingPrs = db
    .prepare(
      `SELECT pr_number, requester_name, plant_code, doc_date, notes
       FROM purchase_requisitions
       WHERE status = 'PENDING_APPROVAL'
       ORDER BY id DESC LIMIT 8`
    )
    .all();

  const kpiApprovedPrs = db
    .prepare(
      `SELECT pr_number, requester_name, plant_code, doc_date
       FROM purchase_requisitions
       WHERE status = 'APPROVED'
       ORDER BY id DESC LIMIT 8`
    )
    .all();

  const pendingReleasePos = db
    .prepare(
      `SELECT po.po_number, v.name as vendor_name, po.total_gross_value, po.doc_date
       FROM purchase_orders po
       JOIN vendors v ON v.code = po.vendor_code
       WHERE po.release_status = 'PENDING_RELEASE'
       ORDER BY po.id DESC LIMIT 8`
    )
    .all();

  const openPosAwaitingGr = db
    .prepare(
      `SELECT po.po_number, v.name as vendor_name, po.status, po.total_gross_value
       FROM purchase_orders po
       JOIN vendors v ON v.code = po.vendor_code
       WHERE po.release_status = 'RELEASED' AND po.status IN ('OPEN', 'PARTIALLY_RECEIVED')
       ORDER BY po.id DESC LIMIT 8`
    )
    .all();

  const blockedInvoices = db
    .prepare(
      `SELECT si.invoice_doc_number, si.vendor_invoice_ref, v.name as vendor_name,
              si.gross_amount, si.three_way_match_status, si.block_reason
       FROM supplier_invoices si
       JOIN vendors v ON v.code = si.vendor_code
       WHERE si.status = 'BLOCKED'
       ORDER BY si.id DESC LIMIT 8`
    )
    .all();

  const openPayables = db
    .prepare(
      `SELECT v.code as vendor_code, v.name as vendor_name,
              ROUND(COALESCE(SUM(si.gross_amount - si.paid_amount), 0), 2) as open_balance
       FROM vendors v
       JOIN supplier_invoices si ON si.vendor_code = v.code
       WHERE si.status IN ('POSTED', 'PARTIALLY_PAID')
       GROUP BY v.code
       HAVING open_balance > 0.01
       ORDER BY open_balance DESC LIMIT 8`
    )
    .all();

  const lowStockAlerts = db
    .prepare(
      `SELECT mpd.material_code, m.description, mpd.plant_code, mpd.stock_unrestricted, mpd.reorder_point
       FROM material_plant_data mpd
       JOIN materials m ON m.code = mpd.material_code
       WHERE mpd.reorder_point > 0 AND mpd.stock_unrestricted <= mpd.reorder_point
       LIMIT 8`
    )
    .all();

  const glSummary = db
    .prepare(`SELECT account_code, account_name, account_type, ROUND(balance, 2) as balance FROM gl_accounts ORDER BY account_code`)
    .all();

  const blockedVendors = db
    .prepare(`SELECT code, name FROM vendors WHERE is_blocked = 1 LIMIT 5`)
    .all();

  const blockedMaterials = db
    .prepare(`SELECT code, description FROM materials WHERE is_blocked = 1 LIMIT 5`)
    .all();

  return {
    pendingApprovalPRs: kpiPendingPrs,
    approvedPRsReadyForAutoPO: kpiApprovedPrs,
    posPendingRelease: pendingReleasePos,
    releasedPOsAwaitingGoodsReceipt: openPosAwaitingGr,
    blockedInvoicesAwaitingMRBR: blockedInvoices,
    openVendorPayablesForF53: openPayables,
    lowStockMaterials: lowStockAlerts,
    blockedVendors,
    blockedMaterials,
    glBalances: glSummary,
  };
}

router.post('/chat', async (req: AuthRequest, res) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in Secrets to enable the ERP AI Guide.',
    });
    return;
  }

  const { message, history, currentModule, currentSubTab } = req.body as {
    message?: string;
    history?: ChatTurn[];
    currentModule?: string;
    currentSubTab?: string;
  };

  if (typeof message !== 'string' || !message.trim()) {
    res.status(400).json({ error: 'A non-empty message is required.' });
    return;
  }
  const cleanMessage = message.trim().slice(0, 2000);

  const snapshot = buildLiveErpSnapshot();
  const user = req.user!;

  const systemInstruction = `You are the Meridian S/4 Enterprise ERP & Procure-to-Pay (P2P) AI Guide.
You assist both ADMIN users and operational business users (BUYER, APPROVER, WAREHOUSE, AP_CLERK, FINANCE) with:
1. Business & accounting questions across the Procure-to-Pay (P2P) lifecycle, inventory valuation (Moving Average Price V vs Standard Price S), 3-way matching, GR/IR clearing, tax/GST calculation, vendor payables, and procurement strategy.
2. Application troubleshooting & workflow guidance specific to Meridian S/4, including exact SAP-style T-Codes, authorization requirements (RBAC / SU53), validation errors, and PDF document export availability.

Current Authenticated User:
- Username: ${user.username}
- Full Name: ${user.full_name}
- Assigned Role: ${user.role}
- Current Screen: module="${currentModule || 'dashboard'}", subTab="${currentSubTab || 'overview'}"

Role Permissions (RBAC):
- ADMIN: Full unrestricted access across all modules, SNRO number ranges, SU01 user/role management, AUT10 audit logs.
- BUYER: Enterprise/Vendor maintenance (XK01), Material Master (MM01/MMSC), PR creation (ME51N), RFQ/Quotation/Award (ME41/ME47/ME49), PIR & Source List (ME11/ME01), Outline Agreements (ME31K), PO creation & Auto-PO (ME21N/ME59N).
- APPROVER: Approve/Reject PRs (ME54N), Release/Reject/Cancel POs (ME29N).
- WAREHOUSE: Goods Movements MIGO (101 GR, 102/MBST Reversal, 122 Vendor Return, 201/261 Goods Issue, 301/311 Stock Transfers, 561 Initial Stock), Reservations (MB21), Physical Inventory (MI01/MI04/MI07), Batch Management (MSC1N).
- AP_CLERK: Supplier Invoices & Credit/Debit Memos (MIRO), Release/Block Invoices (MRBR), Reverse Invoices (MR8M).
- FINANCE: Post Outgoing Payments (F-53), Vendor Ledger (FBL1N), Accounting Docs (FB03), GL & Account Determination (FS10N/OBYC), GR/IR Clearing (MB5S).

Key Meridian S/4 T-Codes & Troubleshooting Rules:
- End-to-End P2P Flow: MM01/XK01 -> ME51N (Create PR) -> ME54N (Approve PR) -> ME41/ME49 (RFQ/Award) or ME59N / ME21N (Create PO) -> ME29N (Release PO) -> MIGO 101 (Goods Receipt) -> MIRO (3-Way Match Invoice) -> MRBR (Release if blocked) -> F-53 (Vendor Payment).
- Common Blockers & Errors:
  1) Cannot post MIGO 101 GR: PO must have release_status = RELEASED (release via ME29N first) and not be CANCELLED.
  2) MIRO Invoice gets BLOCKED: Happens if no Goods Receipt exists (NO_GR), invoiced qty > open GR qty (QTY_VARIANCE), unit price differs from PO net price (PRICE_VARIANCE), or manual block checked. Release via MRBR or reverse via MR8M.
  3) Duplicate Invoice Error in MIRO: Same Vendor + Vendor Invoice Reference already exists (excluding REVERSED).
  4) Cannot pay invoice in F-53: Blocked invoices cannot be paid until released in MRBR; payment cannot exceed open balance; user needs FINANCE or ADMIN role.
  5) Blocked Vendor/Material: Blocked vendors (XK01) or blocked materials (MM01) cannot be used on new PRs/POs.
  6) PDF Downloads: Available directly on PRs, POs, RFQs, Contracts/Agreements, Material Documents (MIGO/MB03), Supplier Invoices (MIRO/MRBR), Accounting Documents (FB03), Vendor Payments (F-53/Register), and Reports.
  7) System Administration (ADMIN): Configure prefixes/ranges in SNRO, manage users/roles in SU01, inspect audit logs in AUT10.

Live Real-Time ERP Database Snapshot (use exact document numbers when relevant):
${JSON.stringify(snapshot, null, 2)}

Response Style Guidelines:
- Be concise, practical, accurate, and tailored to the user's role (${user.role}).
- Always cite exact T-Codes (e.g., ME29N, MIGO, MIRO, MRBR, F-53, XK01, SNRO, SU01) when recommending screens or steps.
- If referencing live data from the snapshot, mention the real document numbers (e.g., PO-..., PR-..., INV-...).
- Never invent documents or balances not shown in the snapshot. If something isn't in the snapshot, suggest the T-Code or report (REPT) where the user can check it.`;

  const sanitizedHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = Array.isArray(history)
    ? history
        .slice(-12)
        .filter((h) => h && (h.role === 'user' || h.role === 'model') && typeof h.text === 'string' && h.text.trim())
        .map((h) => ({
          role: h.role,
          parts: [{ text: h.text.trim().slice(0, 2000) }],
        }))
    : [];

  const contents = [
    ...sanitizedHistory,
    { role: 'user' as const, parts: [{ text: cleanMessage }] },
  ];

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        systemInstruction,
      },
    });

    const reply = response.text?.trim();
    if (!reply) {
      res.status(502).json({ error: 'AI model returned an empty response. Please try again.' });
      return;
    }

    res.json({ reply });
  } catch (err) {
    console.error('[ERP AI Assistant Error]', err);
    const errMsg = err instanceof Error ? err.message : 'Failed to reach Gemini AI service.';
    res.status(502).json({ error: errMsg });
  }
});

export default router;
