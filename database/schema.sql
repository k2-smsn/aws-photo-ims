-- PHOTOGRAPHY SERVICE INFORMATION MANAGEMENT SYSTEM
-- Database schema for Amazon RDS for MySQL 8.4, InnoDB, utf8mb4.
--
-- Table names are UPPER_SNAKE_CASE and must stay exact, because RDS for MySQL on Linux compares table names
-- with case.
-- All DATETIME values are stored in UTC. The application connection sets time_zone to '+00:00'.
-- No foreign key uses ON DELETE CASCADE. Records are deactivated, never deleted, so history stays intact.
-- Status columns are VARCHAR with a CHECK constraint, so the allowed values are visible in the schema.
-- There are no many-to-many relationships. Every foreign key is on a child table, and every one-to-one
-- relationship is enforced with a UNIQUE constraint.

SET NAMES utf8mb4;

-- ACCOUNTS AND ACCESS

CREATE TABLE ROLES (
  RoleID        INT AUTO_INCREMENT PRIMARY KEY,
  RoleName      VARCHAR(30)  NOT NULL,
  Description   VARCHAR(255) NULL,
  CONSTRAINT uq_roles_rolename UNIQUE (RoleName),
  CONSTRAINT ck_roles_rolename CHECK (RoleName IN ('CUSTOMER','EMPLOYEE','MANAGER','ADMIN'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ROLE_PERMISSIONS (
  RolePermissionID INT AUTO_INCREMENT PRIMARY KEY,
  RoleID           INT          NOT NULL,
  PermissionCode   VARCHAR(60)  NOT NULL,
  Description      VARCHAR(255) NULL,
  CONSTRAINT fk_roleperm_role FOREIGN KEY (RoleID) REFERENCES ROLES (RoleID),
  CONSTRAINT uq_roleperm_role_code UNIQUE (RoleID, PermissionCode)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE USER_ACCOUNTS (
  UserID           INT AUTO_INCREMENT PRIMARY KEY,
  RoleID           INT          NOT NULL,
  CreatedByUserID  INT          NULL,               -- NULL for a self-registered or seeded account.
  Email            VARCHAR(255) NOT NULL,
  PasswordHash     VARCHAR(255) NOT NULL,           -- Password hash made with bcrypt.
  IsActive         BOOLEAN      NOT NULL DEFAULT TRUE,
  EmailVerifiedAt  DATETIME     NULL,
  LastLoginAt      DATETIME     NULL,
  CreatedAt        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UpdatedAt        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  DeactivatedAt    DATETIME     NULL,
  CONSTRAINT uq_users_email UNIQUE (Email),
  CONSTRAINT fk_users_role      FOREIGN KEY (RoleID)          REFERENCES ROLES (RoleID),
  CONSTRAINT fk_users_createdby FOREIGN KEY (CreatedByUserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE CUSTOMERS (
  CustomerID   INT AUTO_INCREMENT PRIMARY KEY,
  UserID       INT          NOT NULL,
  FullName     VARCHAR(150) NOT NULL,
  PhoneNumber  VARCHAR(30)  NULL,
  Address      VARCHAR(255) NULL,
  CreatedAt    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UpdatedAt    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT uq_customers_user UNIQUE (UserID),
  CONSTRAINT fk_customers_user FOREIGN KEY (UserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE EMPLOYEES (
  EmployeeID     INT AUTO_INCREMENT PRIMARY KEY,
  UserID         INT          NOT NULL,
  FullName       VARCHAR(150) NOT NULL,
  PhoneNumber    VARCHAR(30)  NULL,
  JobTitle       VARCHAR(80)  NULL,
  IsActive       BOOLEAN      NOT NULL DEFAULT TRUE,
  HiredAt        DATE         NULL,
  DeactivatedAt  DATETIME     NULL,
  CreatedAt      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UpdatedAt      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT uq_employees_user UNIQUE (UserID),
  CONSTRAINT fk_employees_user FOREIGN KEY (UserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE PASSWORD_RESET_TOKENS (
  TokenID    INT AUTO_INCREMENT PRIMARY KEY,
  UserID     INT      NOT NULL,
  TokenHash  CHAR(64) NOT NULL,          -- SHA-256 of the emailed token; the token itself is never stored.
  CreatedAt  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ExpiresAt  DATETIME NOT NULL,
  UsedAt     DATETIME NULL,
  CONSTRAINT uq_pwreset_tokenhash UNIQUE (TokenHash),
  CONSTRAINT fk_pwreset_user FOREIGN KEY (UserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE EMAIL_VERIFICATION_TOKENS (
  VerificationID INT AUTO_INCREMENT PRIMARY KEY,
  UserID         INT      NOT NULL,
  TokenHash      CHAR(64) NOT NULL,      -- SHA-256 of the emailed token.
  CreatedAt      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ExpiresAt      DATETIME NOT NULL,
  VerifiedAt     DATETIME NULL,
  CONSTRAINT uq_emailver_tokenhash UNIQUE (TokenHash),
  CONSTRAINT fk_emailver_user FOREIGN KEY (UserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE EMPLOYEE_ACCOUNT_REQUESTS (
  EmployeeAccountRequestID INT AUTO_INCREMENT PRIMARY KEY,
  RequestedByUserID  INT          NOT NULL,   -- The manager who asked.
  ProcessedByUserID  INT          NULL,       -- The admin who processed it; NULL until processed.
  CreatedEmployeeID  INT          NULL,       -- Set when approved.
  FullName           VARCHAR(150) NOT NULL,
  Email              VARCHAR(255) NOT NULL,
  PhoneNumber        VARCHAR(30)  NULL,
  RequestStatus      VARCHAR(20)  NOT NULL DEFAULT 'PENDING',
  RequestNote        VARCHAR(500) NULL,
  AdminNote          VARCHAR(500) NULL,
  RequestedAt        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ProcessedAt        DATETIME     NULL,
  CONSTRAINT uq_empreq_createdemployee UNIQUE (CreatedEmployeeID),
  CONSTRAINT ck_empreq_status CHECK (RequestStatus IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
  CONSTRAINT fk_empreq_requestedby FOREIGN KEY (RequestedByUserID) REFERENCES USER_ACCOUNTS (UserID),
  CONSTRAINT fk_empreq_processedby FOREIGN KEY (ProcessedByUserID) REFERENCES USER_ACCOUNTS (UserID),
  CONSTRAINT fk_empreq_employee    FOREIGN KEY (CreatedEmployeeID) REFERENCES EMPLOYEES (EmployeeID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Settings that administrators can change, such as the deposit percent and deadlines.
CREATE TABLE SYSTEM_CONFIGURATIONS (
  ConfigID         INT AUTO_INCREMENT PRIMARY KEY,
  ConfigKey        VARCHAR(100)  NOT NULL,
  ConfigValue      VARCHAR(1000) NOT NULL,
  Description      VARCHAR(255)  NULL,
  UpdatedByUserID  INT           NULL,
  UpdatedAt        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT uq_sysconfig_key UNIQUE (ConfigKey),
  CONSTRAINT fk_sysconfig_updatedby FOREIGN KEY (UpdatedByUserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- SERVICES AND BOOKINGS

CREATE TABLE SERVICE_CATEGORIES (
  CategoryID    INT AUTO_INCREMENT PRIMARY KEY,
  CategoryName  VARCHAR(100) NOT NULL,
  Description   VARCHAR(500) NULL,
  IsActive      BOOLEAN      NOT NULL DEFAULT TRUE,
  CONSTRAINT uq_categories_name UNIQUE (CategoryName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE SERVICES (
  ServiceID    INT AUTO_INCREMENT PRIMARY KEY,
  CategoryID   INT           NOT NULL,
  ServiceName  VARCHAR(150)  NOT NULL,
  Description  TEXT          NULL,
  BasePrice    DECIMAL(10,2) NOT NULL,
  PricingType  VARCHAR(20)   NOT NULL DEFAULT 'FIXED',   -- FIXED shows the exact price, STARTING_AT shows a starting price.
  IsActive     BOOLEAN       NOT NULL DEFAULT TRUE,
  CreatedAt    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UpdatedAt    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT ck_services_price CHECK (BasePrice >= 0),
  CONSTRAINT ck_services_pricingtype CHECK (PricingType IN ('FIXED','STARTING_AT')),
  CONSTRAINT fk_services_category FOREIGN KEY (CategoryID) REFERENCES SERVICE_CATEGORIES (CategoryID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE BOOKINGS (
  BookingID                   INT AUTO_INCREMENT PRIMARY KEY,
  CustomerID                  INT           NOT NULL,
  ServiceID                   INT           NULL,      -- NULL for custom requests.
  BookingType                 VARCHAR(10)   NOT NULL,
  CustomRequestDescription    TEXT          NULL,      -- What the customer needs, for custom requests.
  EventType                   VARCHAR(100)  NOT NULL,
  EventDate                   DATE          NOT NULL,  -- Current agreed schedule; earlier ones are in BOOKING_SCHEDULE_HISTORY.
  PreferredStartTime          TIME          NOT NULL,
  PreferredEndTime            TIME          NOT NULL,
  EventLocation               VARCHAR(255)  NOT NULL,
  ParticipantCount            INT           NULL,
  CustomerInstructions        TEXT          NULL,
  ServiceNameSnapshot         VARCHAR(150)  NULL,
  ServiceDescriptionSnapshot  TEXT          NULL,
  ServicePriceSnapshot        DECIMAL(10,2) NULL,      -- Catalog price at booking time.
  QuotedPrice                 DECIMAL(10,2) NULL,      -- Final price once a quotation is accepted.
  BookingStatus               VARCHAR(30)   NOT NULL DEFAULT 'PENDING_REVIEW',
  PaymentDeadline             DATETIME      NULL,
  CreatedAt                   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UpdatedAt                   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT ck_bookings_type CHECK (
    (BookingType = 'CATALOG' AND ServiceID IS NOT NULL) OR
    (BookingType = 'CUSTOM'  AND ServiceID IS NULL AND CustomRequestDescription IS NOT NULL)
  ),
  CONSTRAINT ck_bookings_times CHECK (PreferredEndTime > PreferredStartTime),
  CONSTRAINT ck_bookings_participants CHECK (ParticipantCount IS NULL OR ParticipantCount > 0),
  CONSTRAINT ck_bookings_status CHECK (BookingStatus IN (
    'PENDING_REVIEW','SCHEDULE_PROPOSED','AWAITING_QUOTATION','QUOTATION_SENT',
    'AWAITING_DEPOSIT','CONFIRMED','COMPLETED','REJECTED','CANCELLED','EXPIRED')),
  CONSTRAINT fk_bookings_customer FOREIGN KEY (CustomerID) REFERENCES CUSTOMERS (CustomerID),
  CONSTRAINT fk_bookings_service  FOREIGN KEY (ServiceID)  REFERENCES SERVICES (ServiceID),
  INDEX ix_bookings_status (BookingStatus),
  INDEX ix_bookings_eventdate (EventDate)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE BOOKING_SCHEDULE_HISTORY (
  ScheduleHistoryID   INT AUTO_INCREMENT PRIMARY KEY,
  BookingID           INT          NOT NULL,
  ProposedByUserID    INT          NOT NULL,
  PreviousEventDate   DATE         NOT NULL,
  PreviousStartTime   TIME         NOT NULL,
  PreviousEndTime     TIME         NOT NULL,
  ProposedEventDate   DATE         NOT NULL,
  ProposedStartTime   TIME         NOT NULL,
  ProposedEndTime     TIME         NOT NULL,
  ProposalStatus      VARCHAR(20)  NOT NULL DEFAULT 'PENDING',
  ResponseAt          DATETIME     NULL,
  CreatedAt           DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ck_schedhist_status CHECK (ProposalStatus IN ('PENDING','ACCEPTED','REJECTED','EXPIRED','WITHDRAWN')),
  CONSTRAINT ck_schedhist_times CHECK (ProposedEndTime > ProposedStartTime),
  CONSTRAINT fk_schedhist_booking    FOREIGN KEY (BookingID)        REFERENCES BOOKINGS (BookingID),
  CONSTRAINT fk_schedhist_proposedby FOREIGN KEY (ProposedByUserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE BOOKING_STATUS_HISTORY (
  BookingStatusHistoryID INT AUTO_INCREMENT PRIMARY KEY,
  BookingID        INT          NOT NULL,
  ChangedByUserID  INT          NULL,       -- NULL for a system change, such as payment deadline expiry.
  PreviousStatus   VARCHAR(30)  NULL,       -- NULL for the first record.
  NewStatus        VARCHAR(30)  NOT NULL,
  Reason           VARCHAR(500) NULL,
  ChangedAt        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bookstat_booking   FOREIGN KEY (BookingID)       REFERENCES BOOKINGS (BookingID),
  CONSTRAINT fk_bookstat_changedby FOREIGN KEY (ChangedByUserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE QUOTATIONS (
  QuotationID          INT AUTO_INCREMENT PRIMARY KEY,
  BookingID            INT           NOT NULL,
  PreparedByUserID     INT           NOT NULL,
  QuotationNumber      VARCHAR(30)   NOT NULL,
  VersionNumber        INT           NOT NULL,
  TotalAmount          DECIMAL(10,2) NOT NULL,
  QuotationStatus      VARCHAR(20)   NOT NULL DEFAULT 'DRAFT',
  ValidUntil           DATETIME      NULL,
  CustomerResponseAt   DATETIME      NULL,
  CreatedAt            DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- A booking has at most one ACCEPTED quotation. The helper column below is not shown on the ERD. It holds the
  -- BookingID only while the quotation is accepted, so the UNIQUE index enforces the rule.
  AcceptedBookingID    INT AS (CASE WHEN QuotationStatus = 'ACCEPTED' THEN BookingID ELSE NULL END) VIRTUAL,
  CONSTRAINT uq_quotations_number UNIQUE (QuotationNumber),
  CONSTRAINT uq_quotations_booking_version UNIQUE (BookingID, VersionNumber),
  CONSTRAINT uq_quotations_one_accepted UNIQUE (AcceptedBookingID),
  CONSTRAINT ck_quotations_status CHECK (QuotationStatus IN ('DRAFT','SENT','ACCEPTED','REJECTED','EXPIRED','SUPERSEDED')),
  CONSTRAINT ck_quotations_total CHECK (TotalAmount >= 0),
  CONSTRAINT fk_quotations_booking    FOREIGN KEY (BookingID)        REFERENCES BOOKINGS (BookingID),
  CONSTRAINT fk_quotations_preparedby FOREIGN KEY (PreparedByUserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE QUOTATION_ITEMS (
  QuotationItemID  INT AUTO_INCREMENT PRIMARY KEY,
  QuotationID      INT           NOT NULL,
  ItemDescription  VARCHAR(255)  NOT NULL,
  Quantity         INT           NOT NULL,
  UnitPrice        DECIMAL(10,2) NOT NULL,
  Subtotal         DECIMAL(12,2) AS (Quantity * UnitPrice) STORED,   -- Computed by the database.
  CONSTRAINT ck_quoteitems_qty CHECK (Quantity > 0),
  CONSTRAINT ck_quoteitems_price CHECK (UnitPrice >= 0),
  CONSTRAINT fk_quoteitems_quotation FOREIGN KEY (QuotationID) REFERENCES QUOTATIONS (QuotationID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- TRANSACTIONS AND EMPLOYEE OPERATIONS

CREATE TABLE SERVICE_TRANSACTIONS (
  TransactionID      INT AUTO_INCREMENT PRIMARY KEY,
  BookingID          INT           NOT NULL,
  EmployeeID         INT           NULL,      -- Current handler; NULL while the job is in the pool.
  TransactionStatus  VARCHAR(30)   NOT NULL DEFAULT 'AWAITING_DEPOSIT',
  AgreedPrice        DECIMAL(10,2) NOT NULL,
  DepositRequired    DECIMAL(10,2) NOT NULL,
  DepositDeadline    DATETIME      NULL,
  WorkStartedAt      DATETIME      NULL,
  CompletedAt        DATETIME      NULL,
  CreatedAt          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UpdatedAt          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT uq_transactions_booking UNIQUE (BookingID),
  CONSTRAINT ck_transactions_status CHECK (TransactionStatus IN (
    'AWAITING_DEPOSIT','AVAILABLE','CLAIMED','IN_PROGRESS','POST_PROCESSING',
    'READY_FOR_DELIVERY','COMPLETED','CANCELLED')),
  CONSTRAINT ck_transactions_amounts CHECK (AgreedPrice >= 0 AND DepositRequired >= 0 AND DepositRequired <= AgreedPrice),
  CONSTRAINT fk_transactions_booking  FOREIGN KEY (BookingID)  REFERENCES BOOKINGS (BookingID),
  CONSTRAINT fk_transactions_employee FOREIGN KEY (EmployeeID) REFERENCES EMPLOYEES (EmployeeID),
  INDEX ix_transactions_status (TransactionStatus)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE TRANSACTION_CLAIM_HISTORY (
  ClaimID         INT AUTO_INCREMENT PRIMARY KEY,
  TransactionID   INT          NOT NULL,
  EmployeeID      INT          NOT NULL,   -- The employee who gained or lost the job.
  ActionByUserID  INT          NOT NULL,   -- Who performed the action, an employee or a manager.
  ActionType      VARCHAR(20)  NOT NULL,
  Reason          VARCHAR(500) NULL,
  ActionAt        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ck_claimhist_action CHECK (ActionType IN ('CLAIM','RELEASE','MANAGER_ASSIGN','MANAGER_REMOVE')),
  CONSTRAINT fk_claimhist_transaction FOREIGN KEY (TransactionID)  REFERENCES SERVICE_TRANSACTIONS (TransactionID),
  CONSTRAINT fk_claimhist_employee    FOREIGN KEY (EmployeeID)     REFERENCES EMPLOYEES (EmployeeID),
  CONSTRAINT fk_claimhist_actionby    FOREIGN KEY (ActionByUserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE SERVICE_STATUS_HISTORY (
  StatusHistoryID  INT AUTO_INCREMENT PRIMARY KEY,
  TransactionID    INT          NOT NULL,
  UpdatedByUserID  INT          NULL,      -- NULL for a system change, such as the payment webhook moving it to AVAILABLE.
  PreviousStatus   VARCHAR(30)  NULL,
  NewStatus        VARCHAR(30)  NOT NULL,
  Reason           VARCHAR(500) NULL,
  UpdatedAt        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_svcstat_transaction FOREIGN KEY (TransactionID)   REFERENCES SERVICE_TRANSACTIONS (TransactionID),
  CONSTRAINT fk_svcstat_updatedby   FOREIGN KEY (UpdatedByUserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE CANCELLATION_REQUESTS (
  CancellationRequestID INT AUTO_INCREMENT PRIMARY KEY,
  TransactionID     INT          NOT NULL,
  CustomerID        INT          NOT NULL,
  ReviewedByUserID  INT          NULL,
  RequestReason     VARCHAR(1000) NOT NULL,
  ReviewReason      VARCHAR(1000) NULL,
  RequestStatus     VARCHAR(20)  NOT NULL DEFAULT 'PENDING',
  RequestedAt       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ReviewedAt        DATETIME     NULL,
  CONSTRAINT ck_cancel_status CHECK (RequestStatus IN ('PENDING','APPROVED','REJECTED','WITHDRAWN')),
  CONSTRAINT fk_cancel_transaction FOREIGN KEY (TransactionID)    REFERENCES SERVICE_TRANSACTIONS (TransactionID),
  CONSTRAINT fk_cancel_customer    FOREIGN KEY (CustomerID)       REFERENCES CUSTOMERS (CustomerID),
  CONSTRAINT fk_cancel_reviewedby  FOREIGN KEY (ReviewedByUserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- INVOICING AND PAYMENTS

CREATE TABLE INVOICES (
  InvoiceID              INT AUTO_INCREMENT PRIMARY KEY,
  TransactionID          INT           NOT NULL,
  InvoiceNumber          VARCHAR(30)   NOT NULL,
  TotalAmount            DECIMAL(10,2) NOT NULL,
  RequiredDepositAmount  DECIMAL(10,2) NOT NULL,
  AmountPaid             DECIMAL(10,2) NOT NULL DEFAULT 0.00,   -- Sum of PAID payments, updated in the same database transaction.
  BalanceDue             DECIMAL(10,2) AS (TotalAmount - AmountPaid) STORED,  -- Computed by the database.
  InvoiceStatus          VARCHAR(20)   NOT NULL DEFAULT 'UNPAID',
  IssuedAt               DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  DueAt                  DATETIME      NULL,
  CONSTRAINT uq_invoices_transaction UNIQUE (TransactionID),
  CONSTRAINT uq_invoices_number UNIQUE (InvoiceNumber),
  CONSTRAINT ck_invoices_status CHECK (InvoiceStatus IN ('UNPAID','PARTIALLY_PAID','PAID','VOID')),
  CONSTRAINT ck_invoices_amounts CHECK (TotalAmount >= 0 AND AmountPaid >= 0 AND AmountPaid <= TotalAmount
                                        AND RequiredDepositAmount >= 0 AND RequiredDepositAmount <= TotalAmount),
  CONSTRAINT fk_invoices_transaction FOREIGN KEY (TransactionID) REFERENCES SERVICE_TRANSACTIONS (TransactionID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE INVOICE_ITEMS (
  InvoiceItemID    INT AUTO_INCREMENT PRIMARY KEY,
  InvoiceID        INT           NOT NULL,
  ItemDescription  VARCHAR(255)  NOT NULL,
  Quantity         INT           NOT NULL,
  UnitPrice        DECIMAL(10,2) NOT NULL,
  Subtotal         DECIMAL(12,2) AS (Quantity * UnitPrice) STORED,
  CONSTRAINT ck_invitems_qty CHECK (Quantity > 0),
  CONSTRAINT ck_invitems_price CHECK (UnitPrice >= 0),
  CONSTRAINT fk_invitems_invoice FOREIGN KEY (InvoiceID) REFERENCES INVOICES (InvoiceID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE PAYMENT_TICKETS (
  PaymentTicketID       INT AUTO_INCREMENT PRIMARY KEY,
  InvoiceID             INT           NOT NULL,
  CustomerID            INT           NOT NULL,
  AcceptedByEmployeeID  INT           NULL,
  ResolvedByEmployeeID  INT           NULL,
  Amount                DECIMAL(10,2) NOT NULL,
  TicketStatus          VARCHAR(20)   NOT NULL DEFAULT 'OPEN',
  CustomerNote          VARCHAR(1000) NULL,
  CreatedAt             DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  AcceptedAt            DATETIME      NULL,
  ResolvedAt            DATETIME      NULL,
  CONSTRAINT ck_payticket_status CHECK (TicketStatus IN ('OPEN','ACCEPTED','RESOLVED','REJECTED','CANCELLED')),
  CONSTRAINT ck_payticket_amount CHECK (Amount > 0),
  CONSTRAINT fk_payticket_invoice    FOREIGN KEY (InvoiceID)            REFERENCES INVOICES (InvoiceID),
  CONSTRAINT fk_payticket_customer   FOREIGN KEY (CustomerID)           REFERENCES CUSTOMERS (CustomerID),
  CONSTRAINT fk_payticket_acceptedby FOREIGN KEY (AcceptedByEmployeeID) REFERENCES EMPLOYEES (EmployeeID),
  CONSTRAINT fk_payticket_resolvedby FOREIGN KEY (ResolvedByEmployeeID) REFERENCES EMPLOYEES (EmployeeID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE PAYMENTS (
  PaymentID           INT AUTO_INCREMENT PRIMARY KEY,
  InvoiceID           INT           NOT NULL,
  PaymentTicketID     INT           NULL,      -- Cash payments only.
  PaymentReference    VARCHAR(100)  NULL,      -- PayMongo payment ID (`pay_` prefix) or cash receipt number.
  ProviderCheckoutID  VARCHAR(100)  NULL,      -- PayMongo checkout session ID (`cs_` prefix).
  PaymentMethod       VARCHAR(20)   NOT NULL,
  PaymentAmount       DECIMAL(10,2) NOT NULL,
  PaymentStatus       VARCHAR(20)   NOT NULL DEFAULT 'PENDING',
  CreatedAt           DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PaidAt              DATETIME      NULL,
  VerifiedAt          DATETIME      NULL,
  CONSTRAINT uq_payments_ticket UNIQUE (PaymentTicketID),
  CONSTRAINT uq_payments_reference UNIQUE (PaymentReference),
  CONSTRAINT uq_payments_checkout UNIQUE (ProviderCheckoutID),
  CONSTRAINT ck_payments_method CHECK (PaymentMethod IN ('PAYMONGO','CASH')),
  CONSTRAINT ck_payments_cash_has_ticket CHECK (PaymentMethod <> 'CASH' OR PaymentTicketID IS NOT NULL),
  CONSTRAINT ck_payments_status CHECK (PaymentStatus IN ('PENDING','PAID','FAILED','EXPIRED','CANCELLED')),
  CONSTRAINT ck_payments_amount CHECK (PaymentAmount > 0),
  CONSTRAINT fk_payments_invoice FOREIGN KEY (InvoiceID)       REFERENCES INVOICES (InvoiceID),
  CONSTRAINT fk_payments_ticket  FOREIGN KEY (PaymentTicketID) REFERENCES PAYMENT_TICKETS (PaymentTicketID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- REFUNDS

CREATE TABLE REFUND_TICKETS (
  RefundTicketID    INT AUTO_INCREMENT PRIMARY KEY,
  TransactionID     INT           NOT NULL,
  PaymentID         INT           NOT NULL,   -- The exact original payment. The application checks that it belongs to this transaction.
  CustomerID        INT           NOT NULL,
  ReviewedByUserID  INT           NULL,
  RequestReason     VARCHAR(1000) NOT NULL,
  ReviewReason      VARCHAR(1000) NULL,
  RequestedAmount   DECIMAL(10,2) NOT NULL,
  TicketStatus      VARCHAR(20)   NOT NULL DEFAULT 'PENDING',
  RequestedAt       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ReviewedAt        DATETIME      NULL,
  CONSTRAINT ck_refticket_status CHECK (TicketStatus IN ('PENDING','APPROVED','REJECTED','WITHDRAWN')),
  CONSTRAINT ck_refticket_amount CHECK (RequestedAmount > 0),
  CONSTRAINT fk_refticket_transaction FOREIGN KEY (TransactionID)    REFERENCES SERVICE_TRANSACTIONS (TransactionID),
  CONSTRAINT fk_refticket_payment     FOREIGN KEY (PaymentID)        REFERENCES PAYMENTS (PaymentID),
  CONSTRAINT fk_refticket_customer    FOREIGN KEY (CustomerID)       REFERENCES CUSTOMERS (CustomerID),
  CONSTRAINT fk_refticket_reviewedby  FOREIGN KEY (ReviewedByUserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE REFUNDS (
  RefundID           INT AUTO_INCREMENT PRIMARY KEY,
  RefundTicketID     INT           NOT NULL,
  ProcessedByUserID  INT           NULL,      -- The manager who processed it.
  RefundMethod       VARCHAR(20)   NOT NULL,
  RefundAmount       DECIMAL(10,2) NOT NULL,
  RefundReference    VARCHAR(100)  NULL,      -- PayMongo refund ID (`ref_` prefix) or cash receipt number.
  RefundStatus       VARCHAR(20)   NOT NULL DEFAULT 'PENDING',
  CreatedAt          DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ProcessedAt        DATETIME      NULL,
  CONSTRAINT uq_refunds_ticket UNIQUE (RefundTicketID),
  CONSTRAINT uq_refunds_reference UNIQUE (RefundReference),
  CONSTRAINT ck_refunds_method CHECK (RefundMethod IN ('PAYMONGO','CASH')),
  CONSTRAINT ck_refunds_status CHECK (RefundStatus IN ('PENDING','SUCCEEDED','FAILED')),
  CONSTRAINT ck_refunds_amount CHECK (RefundAmount > 0),
  CONSTRAINT fk_refunds_ticket      FOREIGN KEY (RefundTicketID)    REFERENCES REFUND_TICKETS (RefundTicketID),
  CONSTRAINT fk_refunds_processedby FOREIGN KEY (ProcessedByUserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- DELIVERY, SUPPORT AND SYSTEM RECORDS

CREATE TABLE DELIVERIES (
  DeliveryID          INT AUTO_INCREMENT PRIMARY KEY,
  TransactionID       INT           NOT NULL,
  SubmittedByUserID   INT           NOT NULL,   -- The employee who submitted it.
  ManagedByUserID     INT           NULL,       -- The manager who reviewed or released it; NULL before review.
  DeliveryURL         VARCHAR(1000) NULL,       -- External link, such as a Google Drive folder.
  StorageKey          VARCHAR(500)  NULL,       -- S3 object key of an uploaded file.
  DeliveryStatus      VARCHAR(20)   NOT NULL DEFAULT 'SUBMITTED',
  IsPaymentOverride   BOOLEAN       NOT NULL DEFAULT FALSE,  -- Released before full payment, which needs a reason and an audit record.
  OverrideReason      VARCHAR(500)  NULL,
  SubmittedAt         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ReleasedAt          DATETIME      NULL,
  AcknowledgedAt      DATETIME      NULL,
  CONSTRAINT ck_deliveries_target CHECK (DeliveryURL IS NOT NULL OR StorageKey IS NOT NULL),
  CONSTRAINT ck_deliveries_override CHECK (IsPaymentOverride = FALSE OR OverrideReason IS NOT NULL),
  CONSTRAINT ck_deliveries_status CHECK (DeliveryStatus IN ('SUBMITTED','REVISION_REQUESTED','RELEASED','ACKNOWLEDGED','REPLACED')),
  CONSTRAINT fk_deliveries_transaction FOREIGN KEY (TransactionID)     REFERENCES SERVICE_TRANSACTIONS (TransactionID),
  CONSTRAINT fk_deliveries_submittedby FOREIGN KEY (SubmittedByUserID) REFERENCES USER_ACCOUNTS (UserID),
  CONSTRAINT fk_deliveries_managedby   FOREIGN KEY (ManagedByUserID)   REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE SUPPORT_TICKETS (
  SupportTicketID   INT AUTO_INCREMENT PRIMARY KEY,
  TransactionID     INT           NULL,       -- NULL for a general inquiry.
  CustomerID        INT           NOT NULL,
  AssignedToUserID  INT           NULL,       -- NULL until a manager assigns it.
  Subject           VARCHAR(200)  NOT NULL,
  Description       TEXT          NOT NULL,
  TicketStatus      VARCHAR(20)   NOT NULL DEFAULT 'OPEN',
  CreatedAt         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ResolvedAt        DATETIME      NULL,
  CONSTRAINT ck_support_status CHECK (TicketStatus IN ('OPEN','IN_PROGRESS','RESOLVED','CLOSED')),
  CONSTRAINT fk_support_transaction FOREIGN KEY (TransactionID)    REFERENCES SERVICE_TRANSACTIONS (TransactionID),
  CONSTRAINT fk_support_customer    FOREIGN KEY (CustomerID)       REFERENCES CUSTOMERS (CustomerID),
  CONSTRAINT fk_support_assignedto  FOREIGN KEY (AssignedToUserID) REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE SUPPORT_TICKET_MESSAGES (
  MessageID        INT AUTO_INCREMENT PRIMARY KEY,
  SupportTicketID  INT      NOT NULL,
  SenderUserID     INT      NOT NULL,
  MessageContent   TEXT     NOT NULL,
  SentAt           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_supportmsg_ticket FOREIGN KEY (SupportTicketID) REFERENCES SUPPORT_TICKETS (SupportTicketID),
  CONSTRAINT fk_supportmsg_sender FOREIGN KEY (SenderUserID)    REFERENCES USER_ACCOUNTS (UserID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE CUSTOMER_FEEDBACK (
  FeedbackID     INT AUTO_INCREMENT PRIMARY KEY,
  TransactionID  INT      NOT NULL,
  CustomerID     INT      NOT NULL,
  Rating         TINYINT  NOT NULL,
  Comment        TEXT     NULL,
  SubmittedAt    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_feedback_transaction UNIQUE (TransactionID),
  CONSTRAINT ck_feedback_rating CHECK (Rating BETWEEN 1 AND 5),
  CONSTRAINT fk_feedback_transaction FOREIGN KEY (TransactionID) REFERENCES SERVICE_TRANSACTIONS (TransactionID),
  CONSTRAINT fk_feedback_customer    FOREIGN KEY (CustomerID)    REFERENCES CUSTOMERS (CustomerID)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE NOTIFICATIONS (
  NotificationID    INT AUTO_INCREMENT PRIMARY KEY,
  UserID            INT          NOT NULL,
  Title             VARCHAR(200) NOT NULL,
  Message           VARCHAR(1000) NOT NULL,
  NotificationType  VARCHAR(40)  NOT NULL,
  IsRead            BOOLEAN      NOT NULL DEFAULT FALSE,
  CreatedAt         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ReadAt            DATETIME     NULL,
  CONSTRAINT fk_notifications_user FOREIGN KEY (UserID) REFERENCES USER_ACCOUNTS (UserID),
  INDEX ix_notifications_user_unread (UserID, IsRead)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE AUDIT_LOGS (
  LogID       BIGINT AUTO_INCREMENT PRIMARY KEY,
  UserID      INT          NULL,        -- NULL for a system action.
  EntityName  VARCHAR(60)  NOT NULL,    -- Table name, such as 'BOOKINGS'.
  RecordID    INT          NULL,        -- Points to a row of the table in EntityName, so it cannot be a foreign key.
  ActionType  VARCHAR(40)  NOT NULL,    -- Such as CREATE, UPDATE, STATUS_CHANGE, LOGIN or OVERRIDE.
  OldValues   JSON         NULL,
  NewValues   JSON         NULL,
  Reason      VARCHAR(500) NULL,
  CreatedAt   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_audit_user FOREIGN KEY (UserID) REFERENCES USER_ACCOUNTS (UserID),
  INDEX ix_audit_entity (EntityName, RecordID),
  INDEX ix_audit_created (CreatedAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
