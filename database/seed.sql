-- SEED DATA
-- Roles, permissions, system settings and sample categories.
-- The first ADMIN account is not created here, because it needs a real bcrypt hash. Create it with the backend
-- script `npm run seed:admin`.

INSERT INTO ROLES (RoleName, Description) VALUES
  ('CUSTOMER', 'Self-registered client of the photography business'),
  ('EMPLOYEE', 'Photographer or staff member who claims and performs jobs'),
  ('MANAGER',  'Runs business operations; may also hold an employee profile'),
  ('ADMIN',    'Manages accounts, roles, permissions, and system settings');

-- Permission codes. The API checks these, not role names.
INSERT INTO ROLE_PERMISSIONS (RoleID, PermissionCode, Description)
SELECT r.RoleID, p.code, p.descr
FROM ROLES r
JOIN (
  -- CUSTOMER
  SELECT 'CUSTOMER' AS role, 'booking.create.own'        AS code, 'Create own bookings'                 AS descr UNION ALL
  SELECT 'CUSTOMER', 'booking.view.own',          'View own bookings and transactions'          UNION ALL
  SELECT 'CUSTOMER', 'quotation.respond.own',     'Accept or reject own quotations'             UNION ALL
  SELECT 'CUSTOMER', 'schedule.respond.own',      'Accept or reject proposed schedules'         UNION ALL
  SELECT 'CUSTOMER', 'payment.create.own',        'Pay own invoices online or open cash tickets' UNION ALL
  SELECT 'CUSTOMER', 'delivery.view.own',         'Access own released deliverables'            UNION ALL
  SELECT 'CUSTOMER', 'cancellation.create.own',   'Request cancellation'                        UNION ALL
  SELECT 'CUSTOMER', 'refund.create.own',         'Request refund'                              UNION ALL
  SELECT 'CUSTOMER', 'support.create.own',        'Create and reply to own support tickets'     UNION ALL
  SELECT 'CUSTOMER', 'feedback.create.own',       'Submit feedback for completed transactions'  UNION ALL
  -- EMPLOYEE
  SELECT 'EMPLOYEE', 'job.view.pool',             'View available jobs'                         UNION ALL
  SELECT 'EMPLOYEE', 'job.claim',                 'Claim and release jobs'                      UNION ALL
  SELECT 'EMPLOYEE', 'job.update.own',            'Update status of own assigned jobs'          UNION ALL
  SELECT 'EMPLOYEE', 'delivery.submit.own',       'Submit deliveries for own jobs'              UNION ALL
  SELECT 'EMPLOYEE', 'support.handle.assigned',   'Handle assigned support tickets'             UNION ALL
  SELECT 'EMPLOYEE', 'payticket.handle',          'Accept and resolve cash payment tickets'     UNION ALL
  -- MANAGER
  SELECT 'MANAGER',  'service.manage',            'Create, edit, deactivate services and categories' UNION ALL
  SELECT 'MANAGER',  'booking.review',            'Approve, reject, propose schedules'          UNION ALL
  SELECT 'MANAGER',  'quotation.manage',          'Prepare and send quotations'                 UNION ALL
  SELECT 'MANAGER',  'transaction.manage',        'Manage all transactions'                     UNION ALL
  SELECT 'MANAGER',  'job.view.pool',             'View available jobs'                         UNION ALL
  SELECT 'MANAGER',  'job.claim',                 'Claim jobs (requires employee profile)'      UNION ALL
  SELECT 'MANAGER',  'job.intervene',             'Assign or remove employees from jobs'        UNION ALL
  SELECT 'MANAGER',  'invoice.manage',            'Manage invoices and verify payments'         UNION ALL
  SELECT 'MANAGER',  'payticket.handle',          'Accept and resolve cash payment tickets'     UNION ALL
  SELECT 'MANAGER',  'cancellation.review',       'Review cancellation requests'                UNION ALL
  SELECT 'MANAGER',  'refund.review',             'Review and process refunds'                  UNION ALL
  SELECT 'MANAGER',  'delivery.review',           'Review and release deliveries'               UNION ALL
  SELECT 'MANAGER',  'delivery.override',         'Release delivery before full payment (audited)' UNION ALL
  SELECT 'MANAGER',  'support.manage',            'Assign and handle support tickets'           UNION ALL
  SELECT 'MANAGER',  'employee.request',          'Submit employee account requests'            UNION ALL
  SELECT 'MANAGER',  'report.view',               'View business reports'                       UNION ALL
  SELECT 'MANAGER',  'audit.view.business',       'View business audit records'                 UNION ALL
  -- ADMIN
  SELECT 'ADMIN',    'account.manage',            'Create, activate, deactivate accounts'       UNION ALL
  SELECT 'ADMIN',    'employee.request.process',  'Process employee account requests'           UNION ALL
  SELECT 'ADMIN',    'role.manage',               'Manage role permissions'                     UNION ALL
  SELECT 'ADMIN',    'config.manage',             'Manage system settings'                      UNION ALL
  SELECT 'ADMIN',    'audit.view.all',            'View all audit records'
) p ON p.role = r.RoleName;

INSERT INTO SYSTEM_CONFIGURATIONS (ConfigKey, ConfigValue, Description) VALUES
  ('DEPOSIT_PERCENTAGE',            '30',  'Deposit required, as a percent of the agreed price'),
  ('PAYMENT_DEADLINE_HOURS',        '72',  'Hours a customer has to pay the deposit after approval'),
  ('QUOTATION_VALIDITY_DAYS',       '7',   'Days a sent quotation stays valid'),
  ('SCHEDULE_PROPOSAL_EXPIRY_HOURS','48',  'Hours a customer has to answer a proposed schedule'),
  ('DOWNLOAD_LINK_EXPIRY_MINUTES',  '60',  'Lifetime of presigned S3 download links'),
  ('MAX_UPLOAD_SIZE_MB',            '2048','Largest delivery file accepted'),
  ('BUSINESS_NAME',                 'Someone Photography', 'Shown in emails and invoices'),
  ('SUPPORT_EMAIL',                 'support@example.com', 'Reply-to address for system emails'),
  ('JOB_RELEASE_CUTOFF_HOURS',      '24',  'Hours before the shoot after which an employee can no longer release a claimed job'),
  ('CHECKOUT_EXPIRY_MINUTES',       '60',  'Minutes after which an unused online checkout payment is marked EXPIRED'),
  ('EMAIL_VERIFICATION_EXPIRY_HOURS','24', 'Lifetime of a customer email verification link'),
  ('PASSWORD_RESET_EXPIRY_HOURS',   '1',   'Lifetime of a forgot-password reset link'),
  ('STAFF_SET_PASSWORD_EXPIRY_HOURS','72', 'Lifetime of the set-password link emailed to a new staff account');

INSERT INTO SERVICE_CATEGORIES (CategoryName, Description) VALUES
  ('Events',    'Birthdays, debuts, weddings, corporate events'),
  ('Portraits', 'Individual, family, and graduation portraits'),
  ('Products',  'Product and commercial photography');
