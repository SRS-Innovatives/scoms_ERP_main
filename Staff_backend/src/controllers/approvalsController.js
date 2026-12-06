/**
 * Staff — My Approvals: requests waiting at a step of the school's approval chain that
 * names this staff member's role (Principal, HOD, Hostel Warden…). Rules in
 * shared/workflow/engine.js — nobody decides their own request, and only the role the
 * current step names may decide it.
 */
const { sendSuccess } = require('../../../shared');
const engine = require('../../../shared/workflow/engine');

/** GET /approvals */
const getMyApprovals = async (req, res, next) => {
  try {
    return sendSuccess(res, await engine.pendingFor(req.user, req.institutionId), 'Requests waiting for your approval');
  } catch (err) {
    next(err);
  }
};

/** GET /approvals/:id — the request's chain and every decision so far */
const getApproval = async (req, res, next) => {
  try {
    return sendSuccess(res, await engine.historyOf(req.params.id, req.institutionId), 'Approval history');
  } catch (err) {
    next(err);
  }
};

/** POST /approvals/:id/decide { decision: APPROVED | REJECTED, comment } */
const decide = async (req, res, next) => {
  try {
    const result = await engine.decide({
      instanceId: req.params.id, institutionId: req.institutionId, user: req.user, decision: req.body.decision, comment: req.body.comment,
    });
    return sendSuccess(res, engine.progressOf(result.instance), result.message);
  } catch (err) {
    next(err);
  }
};

module.exports = { getMyApprovals, getApproval, decide };
