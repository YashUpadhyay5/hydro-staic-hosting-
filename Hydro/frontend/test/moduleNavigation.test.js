import test from 'node:test';
import assert from 'node:assert/strict';

import { getAllowedModulesForRole, modulesConfig } from '../src/core/config/modules.js';
import {
  HRMS_MODULES,
  filterSidebarItemForRole,
  getInitialViewForPath,
  getModuleConfig,
  getModuleScopeForView,
  getModuleScopeFromPath,
  getPathForView,
  getTitleForView,
} from '../src/modules/hrms/moduleScopes.js';

test('Platform Hub exposes compact entries for Core HRMS, Operations, Organization, Invoice Extractor, and Workflow', () => {
  assert.deepEqual(
    modulesConfig.map(m => ({ id: m.id, name: m.name, path: m.path })),
    [
      { id: 'core-hrms', name: 'Core HRMS', path: '/core-hrms' },
      { id: 'operations', name: 'Operations', path: '/operations' },
      { id: 'organization', name: 'Organization', path: '/organization' },
      { id: 'invoice', name: 'Invoice Extractor', path: '/invoice' },
      { id: 'workflow', name: 'Workflow', path: '/workflow' },
    ]
  );

  assert.deepEqual(
    HRMS_MODULES.map(m => ({ id: m.id, items: m.items.map(i => i.id) })),
    [
      {
        id: 'core-hrms',
        items: ['dashboard-view', 'employees-view', 'attendance-view', 'leaves-view', 'documents-view', 'payroll-view'],
      },
      {
        id: 'operations',
        items: ['operations-dashboard-view', 'live-tracking-view', 'route-replay-view', 'geofence-view', 'site-info-view', 'expenses-view'],
      },
      {
        id: 'organization',
        items: ['media-view', 'notifications-view', 'whatsapp-settings-view', 'settings-view'],
      },
    ]
  );
});

test('module roots land on their own default views without leaking stale state', () => {
  assert.equal(getInitialViewForPath('/core-hrms'), 'dashboard-view');
  assert.equal(getInitialViewForPath('/operations'), 'operations-dashboard-view');
  assert.equal(getInitialViewForPath('/operations/dashboard'), 'operations-dashboard-view');
  assert.equal(getModuleScopeForView('operations-dashboard-view'), 'operations');
  assert.equal(getInitialViewForPath('/organization'), 'media-view');
  assert.equal(getInitialViewForPath('/hrms'), 'dashboard-view');

  assert.equal(getModuleScopeFromPath('/core-hrms'), 'core-hrms');
  assert.equal(getModuleScopeFromPath('/operations/expenses'), 'operations');
  assert.equal(getModuleScopeFromPath('/organization/settings'), 'organization');
});

test('legacy /hrms/* paths and module paths resolve views and module scopes consistently', () => {
  assert.equal(getInitialViewForPath('/hrms/documents'), 'documents-view');
  assert.equal(getInitialViewForPath('/core-hrms/documents'), 'documents-view');
  assert.equal(getModuleScopeForView('documents-view'), 'core-hrms');

  assert.equal(getInitialViewForPath('/hrms/expenses'), 'expenses-view');
  assert.equal(getInitialViewForPath('/operations/expenses'), 'expenses-view');
  assert.equal(getModuleScopeForView('expenses-view'), 'operations');

  assert.equal(getInitialViewForPath('/hrms/notifications'), 'notifications-view');
  assert.equal(getInitialViewForPath('/organization/notifications'), 'notifications-view');
  assert.equal(getModuleScopeForView('notifications-view'), 'organization');

  assert.equal(getInitialViewForPath('/core-hrms/attendance/tracking?id=EMP1'), 'employee-tracking-view');
  assert.equal(getModuleScopeForView('employee-tracking-view'), 'core-hrms');

  assert.equal(getInitialViewForPath('/core-hrms/regularization'), 'regularization-view');
  assert.equal(getInitialViewForPath('/hrms/regularization'), 'regularization-view');
  assert.equal(getModuleScopeForView('regularization-view'), 'core-hrms');
});

test('getPathForView routes every view under its owning module and round-trips cleanly', () => {
  const cases = [
    ['dashboard-view', '/core-hrms'],
    ['documents-view', '/core-hrms/documents'],
    ['payroll-view', '/core-hrms/payroll'],
    ['regularization-view', '/core-hrms/regularization'],
    ['operations-dashboard-view', '/operations'],
    ['live-tracking-view', '/operations/live-tracking'],
    ['expenses-view', '/operations/expenses'],
    ['media-view', '/organization/media'],
    ['notifications-view', '/organization/notifications'],
    ['settings-view', '/organization/settings'],
  ];

  for (const [view, expectedPath] of cases) {
    assert.equal(getPathForView(view), expectedPath);
    assert.equal(getInitialViewForPath(expectedPath), view);
  }

  const trackingUrl = getPathForView('employee-tracking-view', 'EMP0021', 'Aman', 'attendance-view', '2026-11-27');
  assert.match(trackingUrl, /^\/core-hrms\/attendance\/tracking\?id=EMP0021/);
  assert.equal(getTitleForView('documents-view'), 'Document Center');
  assert.equal(getModuleConfig('operations').label, 'Operations');
});

test('role restrictions still hide payroll, documents, and settings for restricted managers', () => {
  const admin = { role: 'ADMIN' };
  const trackingMgr = { role: 'TRACKING_MANAGER' };
  const fieldInvoiceMgr = { role: 'FIELD_INVOICE_MANAGER' };

  assert.equal(filterSidebarItemForRole({ id: 'documents-view' }, admin), true);
  assert.equal(filterSidebarItemForRole({ id: 'documents-view' }, trackingMgr), false);
  assert.equal(filterSidebarItemForRole({ id: 'payroll-view' }, fieldInvoiceMgr), false);
  assert.equal(filterSidebarItemForRole({ id: 'expenses-view' }, trackingMgr), true);
  assert.equal(filterSidebarItemForRole({ id: 'settings-view' }, trackingMgr), false);
  assert.equal(filterSidebarItemForRole({ id: 'media-view' }, trackingMgr), true);
});

test('mobile/field EMPLOYEE users only receive access to the workflow module', () => {
  const empModules = getAllowedModulesForRole('EMPLOYEE').map((m) => m.id);
  const empLowerModules = getAllowedModulesForRole('employee').map((m) => m.id);
  const adminModules = getAllowedModulesForRole('ADMIN').map((m) => m.id);

  assert.deepEqual(empModules, ['workflow']);
  assert.deepEqual(empLowerModules, ['workflow']);
  assert.deepEqual(adminModules, ['core-hrms', 'operations', 'organization', 'invoice', 'workflow']);
});
