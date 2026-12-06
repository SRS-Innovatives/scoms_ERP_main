/**
 * My Approvals (Workflow Engine) in the staff app: who gets it, where it sits, what it calls,
 * and the My Leave list reading the server's { leaves, usedByType } answer.
 */
const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock('../src/services/api/client', () => ({ apiClient: { get: (...a: unknown[]) => mockGet(...a), post: (...a: unknown[]) => mockPost(...a) } }));
jest.mock('../src/navigation/navigationRef', () => ({ navigationRef: { isReady: () => true, navigate: jest.fn() } }));

// openLink only needs the registry's types (the layout rules are in moduleLayout.test.ts)
jest.mock('../src/navigation/moduleRegistry', () => ({}));

import { decideApproval, fetchApprovalHistory, fetchApprovals } from '../src/modules/approvals/services/approvalsService';
import { fetchMyLeaves } from '../src/modules/leave/services/leaveService';
import { moduleForLink } from '../src/modules/notifications/push/openLink';
import { LEGACY_REQUIRES, MODULE_KEYS } from '../src/navigation/moduleKeys';

const { APPS } = require('../../shared/appModules/catalog');

beforeEach(() => { mockGet.mockReset(); mockPost.mockReset(); });

test('the catalog has My Approvals for every staff role, behind the Workflow Engine module', () => {
  const mod = APPS.STAFF_APP.modules.find((m: { key: string }) => m.key === 'approvals');
  expect(mod).toBeTruthy();
  expect(mod.requires).toBe('workflow_engine');
  expect(mod.routes).toEqual(['/approvals']);
  expect([...mod.roles].sort()).toEqual([...APPS.STAFF_APP.roles].sort());
  expect(MODULE_KEYS.approvals).toBe('approvals');
  expect(LEGACY_REQUIRES.approvals).toBe('workflow_engine');
});

test('"waiting for your approval" notifications open My Approvals', () => {
  expect(moduleForLink('/staff/approvals')).toBe('approvals');
  // the older links still go where they did
  expect(moduleForLink('/staff/leave/student-approvals')).toBe('student_leave');
  expect(moduleForLink('/staff/scholarship-approvals')).toBe('scholarship_approvals');
});

test('the list, the history and a decision call the right server routes', async () => {
  mockGet.mockResolvedValueOnce({ data: { data: [{ id: 'i1', type: 'STAFF_LEAVE', step: 1, totalSteps: 2 }] } });
  expect(await fetchApprovals()).toHaveLength(1);
  expect(mockGet).toHaveBeenLastCalledWith('/approvals');

  mockGet.mockResolvedValueOnce({ data: { data: { log: [{ step: 1, decision: 'APPROVED' }] } } });
  expect(await fetchApprovalHistory('i1')).toEqual([{ step: 1, decision: 'APPROVED' }]);
  expect(mockGet).toHaveBeenLastCalledWith('/approvals/i1');

  mockPost.mockResolvedValueOnce({ data: { message: 'Approved — sent on to Principal (step 2 of 2)' } });
  expect(await decideApproval('i1', 'APPROVED')).toMatch(/sent on to Principal/);
  expect(mockPost).toHaveBeenLastCalledWith('/approvals/i1/decide', { decision: 'APPROVED' });

  mockPost.mockResolvedValueOnce({ data: { message: 'Rejected' } });
  await decideApproval('i1', 'REJECTED', 'exams that week');
  expect(mockPost).toHaveBeenLastCalledWith('/approvals/i1/decide', { decision: 'REJECTED', comment: 'exams that week' });
});

test('My Leave reads the list out of { leaves, usedByType } (it used to show nothing)', async () => {
  const leave = { id: 'l1', status: 'PENDING', approvalChain: { step: 1, totalSteps: 2, waitingForLabel: 'HOD' } };
  mockGet.mockResolvedValueOnce({ data: { data: { leaves: [leave], usedByType: { CASUAL: 0 } } } });
  expect(await fetchMyLeaves()).toEqual([leave]);
  // a plain list (an older server) still works
  mockGet.mockResolvedValueOnce({ data: { data: [leave] } });
  expect(await fetchMyLeaves()).toEqual([leave]);
  mockGet.mockResolvedValueOnce({ data: { data: null } });
  expect(await fetchMyLeaves()).toEqual([]);
});
