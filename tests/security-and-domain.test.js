const { matchesConditions } = require('../services/automationService');
const { loginSchema, resetPasswordSchema } = require('../validators/authValidators');
const { leadCreateSchema, saleSchema, callLogSchema, followUpSchema } = require('../validators/crmValidators');
const { attachTenantScope } = require('../middleware/tenantContext');
const { requireRole, requirePermission, requireSuperAdmin, requireTenant } = require('../middleware/rbac');

describe('Validation, RBAC, Tenancy & Automation Rule Matching', () => {
  test('Zod validators enforce required fields and normalization', () => {
    expect(loginSchema.safeParse({ email: '  USER@Example.COM ', password: 'secret' }).data.email).toBe('user@example.com');
    expect(loginSchema.safeParse({ email: 'bad', password: '' }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ token: '1234567890', password: 'Password1', confirmPassword: 'Password2' }).success).toBe(false);

    const leadOk = leadCreateSchema.safeParse({ full_name: 'Rohan', phone: '9876543210', priority: 'high' });
    expect(leadOk.success).toBe(true);
    expect(leadCreateSchema.safeParse({ full_name: 'A', phone: '123' }).success).toBe(false);

    expect(saleSchema.safeParse({
      customer_id: '11111111-1111-4111-8111-111111111111',
      deal_value: '5000',
      discount: '500',
      payment_status: 'paid',
    }).success).toBe(true);

    expect(saleSchema.safeParse({
      customer_id: '11111111-1111-4111-8111-111111111111',
      deal_value: '-10',
    }).success).toBe(false);

    expect(callLogSchema.safeParse({ phone_number: '9876543210', call_type: 'outgoing', call_status: 'connected' }).success).toBe(true);
    expect(followUpSchema.safeParse({ title: 'Call back', scheduled_at: '2026-12-25T10:00' }).success).toBe(true);
  });

  test('Automation condition matcher handles empty, exact, and array conditions', () => {
    expect(matchesConditions({}, { priority: 'low' })).toBe(true);
    expect(matchesConditions({ priority: 'high' }, { priority: 'HIGH' })).toBe(true);
    expect(matchesConditions({ priority: 'urgent' }, { priority: 'low' })).toBe(false);
    expect(matchesConditions({ status: ['new', 'contacted'] }, { status: 'contacted' })).toBe(true);
    expect(matchesConditions({ status: ['new', 'contacted'] }, { status: 'lost' })).toBe(false);
  });

  test('Tenant scoping always binds organization_id', () => {
    const scoped = attachTenantScope({ status: 'active' }, 'org-uuid-123');
    expect(scoped).toEqual({ status: 'active', organization_id: 'org-uuid-123' });
  });

  test('RBAC middleware enforces roles, permissions, tenant context, and super admin', () => {
    const runMw = (mw, req) => new Promise((resolve) => {
      mw(req, {}, (err) => resolve(err || null));
    });

    const employeeReq = {
      user: { id: 'u1' },
      userRole: 'employee',
      isSuperAdmin: false,
      permissions: new Set(['leads.view']),
      tenantId: 'org-1',
    };

    return Promise.all([
      runMw(requireRole('org_admin'), employeeReq).then((e) => expect(e && e.statusCode).toBe(403)),
      runMw(requireRole('employee', 'manager'), employeeReq).then((e) => expect(e).toBeNull()),
      runMw(requirePermission('leads.view'), employeeReq).then((e) => expect(e).toBeNull()),
      runMw(requirePermission('leads.delete'), employeeReq).then((e) => expect(e && e.statusCode).toBe(403)),
      runMw(requireSuperAdmin, employeeReq).then((e) => expect(e && e.statusCode).toBe(403)),
      runMw(requireTenant, { user: { id: 'sa' }, isSuperAdmin: true, tenantId: null }).then((e) => expect(e && e.statusCode).toBe(403)),
    ]);
  });
});
