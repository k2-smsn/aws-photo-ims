# Database

MySQL 8.4 on InnoDB with utf8mb4: 32 tables and 57 relationships. `database/schema.sql` is the source of truth;
`database/seed.sql` adds the roles, the permission codes of each role, the system settings and the starting
service categories.

## Design rules

- **No many-to-many relationships.** Every relationship is a foreign key on the child table pointing to one parent
  (one-to-many). The eight one-to-one relationships are a UNIQUE constraint on the foreign key.
- **Nothing is deleted.** There is no `ON DELETE CASCADE`. Accounts, employees, services and categories are
  deactivated; everything else changes status.
- **History tables** record every status change in the same transaction: `BOOKING_STATUS_HISTORY`,
  `BOOKING_SCHEDULE_HISTORY`, `SERVICE_STATUS_HISTORY` and `TRANSACTION_CLAIM_HISTORY`. `AUDIT_LOGS` records
  sensitive actions with the old and new values.
- **Snapshots.** A booking copies the service name, description and price at booking time, so later catalog edits
  never change old bookings.
- **Constraints in the database.** CHECK constraints list the allowed values of every status column and the rules
  of each booking type, cash payments, deliveries, overrides, ratings and amounts. UNIQUE keys cover emails,
  document numbers, token hashes and the one-to-one links.
- **Computed columns.** `QUOTATION_ITEMS.Subtotal`, `INVOICE_ITEMS.Subtotal` and `INVOICES.BalanceDue` are
  calculated by MySQL, so they cannot disagree with their source values. `QUOTATIONS.AcceptedBookingID` is a
  UNIQUE computed helper that allows only one accepted quotation per booking.
- **Tokens are hashed.** Password reset and email verification tokens are stored as SHA-256 hashes, never as the
  token itself.
- **Money** is `DECIMAL(10,2)`; **times** are stored in UTC.
- **Files** live in S3; `DELIVERIES.StorageKey` holds only the object key.

Two choices worth noting: `REFUND_TICKETS` keeps both `TransactionID` and `PaymentID`, and the API checks that
the payment belongs to that transaction's invoice. `INVOICES.AmountPaid` is stored rather than computed so
balances are quick to read; it changes only in the same transaction that marks a payment `PAID`.

## Entity relationship diagram

Crow's-foot notation. GitHub renders it below; [mermaid.live](https://mermaid.live) can export it as an image.

```mermaid
erDiagram
    ROLES ||--o{ ROLE_PERMISSIONS : "RoleID"
    ROLES ||--o{ USER_ACCOUNTS : "RoleID"
    USER_ACCOUNTS |o--o{ USER_ACCOUNTS : "CreatedByUserID"
    USER_ACCOUNTS ||--o| CUSTOMERS : "UserID"
    USER_ACCOUNTS ||--o| EMPLOYEES : "UserID"
    USER_ACCOUNTS ||--o{ PASSWORD_RESET_TOKENS : "UserID"
    USER_ACCOUNTS ||--o{ EMAIL_VERIFICATION_TOKENS : "UserID"
    USER_ACCOUNTS |o--o{ EMPLOYEE_ACCOUNT_REQUESTS : "ProcessedByUserID"
    USER_ACCOUNTS ||--o{ EMPLOYEE_ACCOUNT_REQUESTS : "RequestedByUserID"
    USER_ACCOUNTS |o--o{ SYSTEM_CONFIGURATIONS : "UpdatedByUserID"
    USER_ACCOUNTS ||--o{ BOOKING_SCHEDULE_HISTORY : "ProposedByUserID"
    USER_ACCOUNTS |o--o{ BOOKING_STATUS_HISTORY : "ChangedByUserID"
    USER_ACCOUNTS ||--o{ QUOTATIONS : "PreparedByUserID"
    USER_ACCOUNTS ||--o{ TRANSACTION_CLAIM_HISTORY : "ActionByUserID"
    USER_ACCOUNTS |o--o{ SERVICE_STATUS_HISTORY : "UpdatedByUserID"
    USER_ACCOUNTS |o--o{ CANCELLATION_REQUESTS : "ReviewedByUserID"
    USER_ACCOUNTS |o--o{ REFUND_TICKETS : "ReviewedByUserID"
    USER_ACCOUNTS |o--o{ REFUNDS : "ProcessedByUserID"
    USER_ACCOUNTS |o--o{ DELIVERIES : "ManagedByUserID"
    USER_ACCOUNTS ||--o{ DELIVERIES : "SubmittedByUserID"
    USER_ACCOUNTS |o--o{ SUPPORT_TICKETS : "AssignedToUserID"
    USER_ACCOUNTS ||--o{ SUPPORT_TICKET_MESSAGES : "SenderUserID"
    USER_ACCOUNTS ||--o{ NOTIFICATIONS : "UserID"
    USER_ACCOUNTS |o--o{ AUDIT_LOGS : "UserID"
    CUSTOMERS ||--o{ BOOKINGS : "CustomerID"
    CUSTOMERS ||--o{ CANCELLATION_REQUESTS : "CustomerID"
    CUSTOMERS ||--o{ PAYMENT_TICKETS : "CustomerID"
    CUSTOMERS ||--o{ REFUND_TICKETS : "CustomerID"
    CUSTOMERS ||--o{ SUPPORT_TICKETS : "CustomerID"
    CUSTOMERS ||--o{ CUSTOMER_FEEDBACK : "CustomerID"
    EMPLOYEES |o--o| EMPLOYEE_ACCOUNT_REQUESTS : "CreatedEmployeeID"
    EMPLOYEES |o--o{ SERVICE_TRANSACTIONS : "EmployeeID"
    EMPLOYEES ||--o{ TRANSACTION_CLAIM_HISTORY : "EmployeeID"
    EMPLOYEES |o--o{ PAYMENT_TICKETS : "AcceptedByEmployeeID"
    EMPLOYEES |o--o{ PAYMENT_TICKETS : "ResolvedByEmployeeID"
    SERVICE_CATEGORIES ||--o{ SERVICES : "CategoryID"
    SERVICES |o--o{ BOOKINGS : "ServiceID"
    BOOKINGS ||--o{ BOOKING_SCHEDULE_HISTORY : "BookingID"
    BOOKINGS ||--o{ BOOKING_STATUS_HISTORY : "BookingID"
    BOOKINGS ||--o{ QUOTATIONS : "BookingID"
    BOOKINGS ||--o| SERVICE_TRANSACTIONS : "BookingID"
    QUOTATIONS ||--|{ QUOTATION_ITEMS : "QuotationID"
    SERVICE_TRANSACTIONS ||--o{ TRANSACTION_CLAIM_HISTORY : "TransactionID"
    SERVICE_TRANSACTIONS ||--o{ SERVICE_STATUS_HISTORY : "TransactionID"
    SERVICE_TRANSACTIONS ||--o{ CANCELLATION_REQUESTS : "TransactionID"
    SERVICE_TRANSACTIONS ||--o| INVOICES : "TransactionID"
    SERVICE_TRANSACTIONS ||--o{ REFUND_TICKETS : "TransactionID"
    SERVICE_TRANSACTIONS ||--o{ DELIVERIES : "TransactionID"
    SERVICE_TRANSACTIONS |o--o{ SUPPORT_TICKETS : "TransactionID"
    SERVICE_TRANSACTIONS ||--o| CUSTOMER_FEEDBACK : "TransactionID"
    INVOICES ||--|{ INVOICE_ITEMS : "InvoiceID"
    INVOICES ||--o{ PAYMENT_TICKETS : "InvoiceID"
    INVOICES ||--o{ PAYMENTS : "InvoiceID"
    PAYMENT_TICKETS |o--o| PAYMENTS : "PaymentTicketID"
    PAYMENTS ||--o{ REFUND_TICKETS : "PaymentID"
    REFUND_TICKETS ||--o| REFUNDS : "RefundTicketID"
    SUPPORT_TICKETS ||--o{ SUPPORT_TICKET_MESSAGES : "SupportTicketID"
    ROLES {
        int RoleID PK
        varchar RoleName UK
        varchar Description
    }
    ROLE_PERMISSIONS {
        int RolePermissionID PK
        int RoleID FK
        varchar PermissionCode
        varchar Description
    }
    USER_ACCOUNTS {
        int UserID PK
        int RoleID FK
        int CreatedByUserID FK
        varchar Email UK
        varchar PasswordHash
        boolean IsActive
        datetime EmailVerifiedAt
        datetime LastLoginAt
        datetime CreatedAt
        datetime UpdatedAt
        datetime DeactivatedAt
    }
    CUSTOMERS {
        int CustomerID PK
        int UserID FK,UK
        varchar FullName
        varchar PhoneNumber
        varchar Address
        datetime CreatedAt
        datetime UpdatedAt
    }
    EMPLOYEES {
        int EmployeeID PK
        int UserID FK,UK
        varchar FullName
        varchar PhoneNumber
        varchar JobTitle
        boolean IsActive
        date HiredAt
        datetime DeactivatedAt
        datetime CreatedAt
        datetime UpdatedAt
    }
    PASSWORD_RESET_TOKENS {
        int TokenID PK
        int UserID FK
        char TokenHash UK
        datetime CreatedAt
        datetime ExpiresAt
        datetime UsedAt
    }
    EMAIL_VERIFICATION_TOKENS {
        int VerificationID PK
        int UserID FK
        char TokenHash UK
        datetime CreatedAt
        datetime ExpiresAt
        datetime VerifiedAt
    }
    EMPLOYEE_ACCOUNT_REQUESTS {
        int EmployeeAccountRequestID PK
        int RequestedByUserID FK
        int ProcessedByUserID FK
        int CreatedEmployeeID FK,UK
        varchar FullName
        varchar Email
        varchar PhoneNumber
        varchar RequestStatus
        varchar RequestNote
        varchar AdminNote
        datetime RequestedAt
        datetime ProcessedAt
    }
    SYSTEM_CONFIGURATIONS {
        int ConfigID PK
        varchar ConfigKey UK
        varchar ConfigValue
        varchar Description
        int UpdatedByUserID FK
        datetime UpdatedAt
    }
    SERVICE_CATEGORIES {
        int CategoryID PK
        varchar CategoryName UK
        varchar Description
        boolean IsActive
    }
    SERVICES {
        int ServiceID PK
        int CategoryID FK
        varchar ServiceName
        text Description
        decimal BasePrice
        varchar PricingType
        boolean IsActive
        datetime CreatedAt
        datetime UpdatedAt
    }
    BOOKINGS {
        int BookingID PK
        int CustomerID FK
        int ServiceID FK
        varchar BookingType
        text CustomRequestDescription
        varchar EventType
        date EventDate
        time PreferredStartTime
        time PreferredEndTime
        varchar EventLocation
        int ParticipantCount
        text CustomerInstructions
        varchar ServiceNameSnapshot
        text ServiceDescriptionSnapshot
        decimal ServicePriceSnapshot
        decimal QuotedPrice
        varchar BookingStatus
        datetime PaymentDeadline
        datetime CreatedAt
        datetime UpdatedAt
    }
    BOOKING_SCHEDULE_HISTORY {
        int ScheduleHistoryID PK
        int BookingID FK
        int ProposedByUserID FK
        date PreviousEventDate
        time PreviousStartTime
        time PreviousEndTime
        date ProposedEventDate
        time ProposedStartTime
        time ProposedEndTime
        varchar ProposalStatus
        datetime ResponseAt
        datetime CreatedAt
    }
    BOOKING_STATUS_HISTORY {
        int BookingStatusHistoryID PK
        int BookingID FK
        int ChangedByUserID FK
        varchar PreviousStatus
        varchar NewStatus
        varchar Reason
        datetime ChangedAt
    }
    QUOTATIONS {
        int QuotationID PK
        int BookingID FK
        int PreparedByUserID FK
        varchar QuotationNumber UK
        int VersionNumber
        decimal TotalAmount
        varchar QuotationStatus
        datetime ValidUntil
        datetime CustomerResponseAt
        datetime CreatedAt
        int AcceptedBookingID UK
    }
    QUOTATION_ITEMS {
        int QuotationItemID PK
        int QuotationID FK
        varchar ItemDescription
        int Quantity
        decimal UnitPrice
        decimal Subtotal
    }
    SERVICE_TRANSACTIONS {
        int TransactionID PK
        int BookingID FK,UK
        int EmployeeID FK
        varchar TransactionStatus
        decimal AgreedPrice
        decimal DepositRequired
        datetime DepositDeadline
        datetime WorkStartedAt
        datetime CompletedAt
        datetime CreatedAt
        datetime UpdatedAt
    }
    TRANSACTION_CLAIM_HISTORY {
        int ClaimID PK
        int TransactionID FK
        int EmployeeID FK
        int ActionByUserID FK
        varchar ActionType
        varchar Reason
        datetime ActionAt
    }
    SERVICE_STATUS_HISTORY {
        int StatusHistoryID PK
        int TransactionID FK
        int UpdatedByUserID FK
        varchar PreviousStatus
        varchar NewStatus
        varchar Reason
        datetime UpdatedAt
    }
    CANCELLATION_REQUESTS {
        int CancellationRequestID PK
        int TransactionID FK
        int CustomerID FK
        int ReviewedByUserID FK
        varchar RequestReason
        varchar ReviewReason
        varchar RequestStatus
        datetime RequestedAt
        datetime ReviewedAt
    }
    INVOICES {
        int InvoiceID PK
        int TransactionID FK,UK
        varchar InvoiceNumber UK
        decimal TotalAmount
        decimal RequiredDepositAmount
        decimal AmountPaid
        decimal BalanceDue
        varchar InvoiceStatus
        datetime IssuedAt
        datetime DueAt
    }
    INVOICE_ITEMS {
        int InvoiceItemID PK
        int InvoiceID FK
        varchar ItemDescription
        int Quantity
        decimal UnitPrice
        decimal Subtotal
    }
    PAYMENT_TICKETS {
        int PaymentTicketID PK
        int InvoiceID FK
        int CustomerID FK
        int AcceptedByEmployeeID FK
        int ResolvedByEmployeeID FK
        decimal Amount
        varchar TicketStatus
        varchar CustomerNote
        datetime CreatedAt
        datetime AcceptedAt
        datetime ResolvedAt
    }
    PAYMENTS {
        int PaymentID PK
        int InvoiceID FK
        int PaymentTicketID FK,UK
        varchar PaymentReference UK
        varchar ProviderCheckoutID UK
        varchar PaymentMethod
        decimal PaymentAmount
        varchar PaymentStatus
        datetime CreatedAt
        datetime PaidAt
        datetime VerifiedAt
    }
    REFUND_TICKETS {
        int RefundTicketID PK
        int TransactionID FK
        int PaymentID FK
        int CustomerID FK
        int ReviewedByUserID FK
        varchar RequestReason
        varchar ReviewReason
        decimal RequestedAmount
        varchar TicketStatus
        datetime RequestedAt
        datetime ReviewedAt
    }
    REFUNDS {
        int RefundID PK
        int RefundTicketID FK,UK
        int ProcessedByUserID FK
        varchar RefundMethod
        decimal RefundAmount
        varchar RefundReference UK
        varchar RefundStatus
        datetime CreatedAt
        datetime ProcessedAt
    }
    DELIVERIES {
        int DeliveryID PK
        int TransactionID FK
        int SubmittedByUserID FK
        int ManagedByUserID FK
        varchar DeliveryURL
        varchar StorageKey
        varchar DeliveryStatus
        boolean IsPaymentOverride
        varchar OverrideReason
        datetime SubmittedAt
        datetime ReleasedAt
        datetime AcknowledgedAt
    }
    SUPPORT_TICKETS {
        int SupportTicketID PK
        int TransactionID FK
        int CustomerID FK
        int AssignedToUserID FK
        varchar Subject
        text Description
        varchar TicketStatus
        datetime CreatedAt
        datetime ResolvedAt
    }
    SUPPORT_TICKET_MESSAGES {
        int MessageID PK
        int SupportTicketID FK
        int SenderUserID FK
        text MessageContent
        datetime SentAt
    }
    CUSTOMER_FEEDBACK {
        int FeedbackID PK
        int TransactionID FK,UK
        int CustomerID FK
        tinyint Rating
        text Comment
        datetime SubmittedAt
    }
    NOTIFICATIONS {
        int NotificationID PK
        int UserID FK
        varchar Title
        varchar Message
        varchar NotificationType
        boolean IsRead
        datetime CreatedAt
        datetime ReadAt
    }
    AUDIT_LOGS {
        bigint LogID PK
        int UserID FK
        varchar EntityName
        int RecordID
        varchar ActionType
        longtext OldValues
        longtext NewValues
        varchar Reason
        datetime CreatedAt
    }
```

## Status values

| Column | Allowed values |
|---|---|
| BOOKINGS.BookingStatus | PENDING_REVIEW, SCHEDULE_PROPOSED, AWAITING_QUOTATION, QUOTATION_SENT, AWAITING_DEPOSIT, CONFIRMED, COMPLETED, REJECTED, CANCELLED, EXPIRED |
| BOOKING_SCHEDULE_HISTORY.ProposalStatus | PENDING, ACCEPTED, REJECTED, EXPIRED, WITHDRAWN |
| QUOTATIONS.QuotationStatus | DRAFT, SENT, ACCEPTED, REJECTED, EXPIRED, SUPERSEDED |
| SERVICE_TRANSACTIONS.TransactionStatus | AWAITING_DEPOSIT, AVAILABLE (job pool), CLAIMED, IN_PROGRESS, POST_PROCESSING, READY_FOR_DELIVERY, COMPLETED, CANCELLED |
| TRANSACTION_CLAIM_HISTORY.ActionType | CLAIM, RELEASE, MANAGER_ASSIGN, MANAGER_REMOVE |
| INVOICES.InvoiceStatus | UNPAID, PARTIALLY_PAID, PAID, VOID |
| PAYMENTS.PaymentMethod / PaymentStatus | PAYMONGO, CASH / PENDING, PAID, FAILED, EXPIRED, CANCELLED |
| PAYMENT_TICKETS.TicketStatus | OPEN, ACCEPTED, RESOLVED, REJECTED, CANCELLED |
| REFUND_TICKETS.TicketStatus | PENDING, APPROVED, REJECTED, WITHDRAWN |
| REFUNDS.RefundMethod / RefundStatus | PAYMONGO, CASH / PENDING, SUCCEEDED, FAILED |
| CANCELLATION_REQUESTS.RequestStatus | PENDING, APPROVED, REJECTED, WITHDRAWN |
| DELIVERIES.DeliveryStatus | SUBMITTED, REVISION_REQUESTED, RELEASED, ACKNOWLEDGED, REPLACED |
| SUPPORT_TICKETS.TicketStatus | OPEN, IN_PROGRESS, RESOLVED, CLOSED |
| EMPLOYEE_ACCOUNT_REQUESTS.RequestStatus | PENDING, APPROVED, REJECTED, CANCELLED |

## Relationships and cardinalities

| Parent | Parent side | Child side | Child | Via FK |
|---|---|---|---|---|
| ROLES | 1 | 0..* | ROLE_PERMISSIONS | RoleID |
| ROLES | 1 | 0..* | USER_ACCOUNTS | RoleID |
| USER_ACCOUNTS | 0..1 | 0..* | USER_ACCOUNTS | CreatedByUserID |
| USER_ACCOUNTS | 1 | 0..1 | CUSTOMERS | UserID |
| USER_ACCOUNTS | 1 | 0..1 | EMPLOYEES | UserID |
| USER_ACCOUNTS | 1 | 0..* | PASSWORD_RESET_TOKENS | UserID |
| USER_ACCOUNTS | 1 | 0..* | EMAIL_VERIFICATION_TOKENS | UserID |
| USER_ACCOUNTS | 0..1 | 0..* | EMPLOYEE_ACCOUNT_REQUESTS | ProcessedByUserID |
| USER_ACCOUNTS | 1 | 0..* | EMPLOYEE_ACCOUNT_REQUESTS | RequestedByUserID |
| USER_ACCOUNTS | 0..1 | 0..* | SYSTEM_CONFIGURATIONS | UpdatedByUserID |
| USER_ACCOUNTS | 1 | 0..* | BOOKING_SCHEDULE_HISTORY | ProposedByUserID |
| USER_ACCOUNTS | 0..1 | 0..* | BOOKING_STATUS_HISTORY | ChangedByUserID |
| USER_ACCOUNTS | 1 | 0..* | QUOTATIONS | PreparedByUserID |
| USER_ACCOUNTS | 1 | 0..* | TRANSACTION_CLAIM_HISTORY | ActionByUserID |
| USER_ACCOUNTS | 0..1 | 0..* | SERVICE_STATUS_HISTORY | UpdatedByUserID |
| USER_ACCOUNTS | 0..1 | 0..* | CANCELLATION_REQUESTS | ReviewedByUserID |
| USER_ACCOUNTS | 0..1 | 0..* | REFUND_TICKETS | ReviewedByUserID |
| USER_ACCOUNTS | 0..1 | 0..* | REFUNDS | ProcessedByUserID |
| USER_ACCOUNTS | 0..1 | 0..* | DELIVERIES | ManagedByUserID |
| USER_ACCOUNTS | 1 | 0..* | DELIVERIES | SubmittedByUserID |
| USER_ACCOUNTS | 0..1 | 0..* | SUPPORT_TICKETS | AssignedToUserID |
| USER_ACCOUNTS | 1 | 0..* | SUPPORT_TICKET_MESSAGES | SenderUserID |
| USER_ACCOUNTS | 1 | 0..* | NOTIFICATIONS | UserID |
| USER_ACCOUNTS | 0..1 | 0..* | AUDIT_LOGS | UserID |
| CUSTOMERS | 1 | 0..* | BOOKINGS | CustomerID |
| CUSTOMERS | 1 | 0..* | CANCELLATION_REQUESTS | CustomerID |
| CUSTOMERS | 1 | 0..* | PAYMENT_TICKETS | CustomerID |
| CUSTOMERS | 1 | 0..* | REFUND_TICKETS | CustomerID |
| CUSTOMERS | 1 | 0..* | SUPPORT_TICKETS | CustomerID |
| CUSTOMERS | 1 | 0..* | CUSTOMER_FEEDBACK | CustomerID |
| EMPLOYEES | 0..1 | 0..1 | EMPLOYEE_ACCOUNT_REQUESTS | CreatedEmployeeID |
| EMPLOYEES | 0..1 | 0..* | SERVICE_TRANSACTIONS | EmployeeID |
| EMPLOYEES | 1 | 0..* | TRANSACTION_CLAIM_HISTORY | EmployeeID |
| EMPLOYEES | 0..1 | 0..* | PAYMENT_TICKETS | AcceptedByEmployeeID |
| EMPLOYEES | 0..1 | 0..* | PAYMENT_TICKETS | ResolvedByEmployeeID |
| SERVICE_CATEGORIES | 1 | 0..* | SERVICES | CategoryID |
| SERVICES | 0..1 | 0..* | BOOKINGS | ServiceID |
| BOOKINGS | 1 | 0..* | BOOKING_SCHEDULE_HISTORY | BookingID |
| BOOKINGS | 1 | 0..* | BOOKING_STATUS_HISTORY | BookingID |
| BOOKINGS | 1 | 0..* | QUOTATIONS | BookingID |
| BOOKINGS | 1 | 0..1 | SERVICE_TRANSACTIONS | BookingID |
| QUOTATIONS | 1 | 1..* | QUOTATION_ITEMS | QuotationID |
| SERVICE_TRANSACTIONS | 1 | 0..* | TRANSACTION_CLAIM_HISTORY | TransactionID |
| SERVICE_TRANSACTIONS | 1 | 0..* | SERVICE_STATUS_HISTORY | TransactionID |
| SERVICE_TRANSACTIONS | 1 | 0..* | CANCELLATION_REQUESTS | TransactionID |
| SERVICE_TRANSACTIONS | 1 | 0..1 | INVOICES | TransactionID |
| SERVICE_TRANSACTIONS | 1 | 0..* | REFUND_TICKETS | TransactionID |
| SERVICE_TRANSACTIONS | 1 | 0..* | DELIVERIES | TransactionID |
| SERVICE_TRANSACTIONS | 0..1 | 0..* | SUPPORT_TICKETS | TransactionID |
| SERVICE_TRANSACTIONS | 1 | 0..1 | CUSTOMER_FEEDBACK | TransactionID |
| INVOICES | 1 | 1..* | INVOICE_ITEMS | InvoiceID |
| INVOICES | 1 | 0..* | PAYMENT_TICKETS | InvoiceID |
| INVOICES | 1 | 0..* | PAYMENTS | InvoiceID |
| PAYMENT_TICKETS | 0..1 | 0..1 | PAYMENTS | PaymentTicketID |
| PAYMENTS | 1 | 0..* | REFUND_TICKETS | PaymentID |
| REFUND_TICKETS | 1 | 0..1 | REFUNDS | RefundTicketID |
| SUPPORT_TICKETS | 1 | 0..* | SUPPORT_TICKET_MESSAGES | SupportTicketID |

## Business rules and how each is enforced

1. Role/profile combinations: CUSTOMER role has a CUSTOMERS row; EMPLOYEE has an EMPLOYEES row; MANAGER may have one. *App logic.*
2. Booking and service transaction are separate. *Separate tables.*
3. A booking produces at most one transaction. *UNIQUE SERVICE_TRANSACTIONS.BookingID.*
4. One invoice per transaction; one or more items; many payments. *UNIQUE INVOICES.TransactionID.*
5. Only one accepted quotation per booking. *UNIQUE computed AcceptedBookingID.*
6. Service optional for custom requests. *CHECK ck_bookings_type.*
7. Unassigned transactions wait in the job pool; claims are kept in history. *EmployeeID nullable + TRANSACTION_CLAIM_HISTORY.*
8. Cash goes through payment tickets; online payments go straight to PAYMENTS. *CHECK ck_payments_cash_has_ticket.*
9. Refunds reference the original payment and never change it. *REFUND_TICKETS.PaymentID + separate REFUNDS.*
10. Deliveries withheld until fully paid unless an audited override. *App logic + IsPaymentOverride/OverrideReason + AUDIT_LOGS.*
11. Support tickets assigned to a manager or employee account. *AssignedToUserID.*
12. AUDIT_LOGS.RecordID is polymorphic, not a FK.
13. Reports are calculated from operational tables; no report tables.
14. No many-to-many relationships.

## Data dictionary

### ROLES

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| RoleID | INT | no | PK |
| RoleName | VARCHAR(30) | no | UNIQUE |
| Description | VARCHAR(255) | yes |  |

### ROLE_PERMISSIONS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| RolePermissionID | INT | no | PK |
| RoleID | INT | no | FK → ROLES.RoleID |
| PermissionCode | VARCHAR(60) | no |  |
| Description | VARCHAR(255) | yes |  |

Composite UNIQUE: (RoleID, PermissionCode)

### USER_ACCOUNTS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| UserID | INT | no | PK |
| RoleID | INT | no | FK → ROLES.RoleID |
| CreatedByUserID | INT | yes | FK → USER_ACCOUNTS.UserID |
| Email | VARCHAR(255) | no | UNIQUE |
| PasswordHash | VARCHAR(255) | no |  |
| IsActive | BOOLEAN | no |  |
| EmailVerifiedAt | DATETIME | yes |  |
| LastLoginAt | DATETIME | yes |  |
| CreatedAt | DATETIME | no |  |
| UpdatedAt | DATETIME | no |  |
| DeactivatedAt | DATETIME | yes |  |

### CUSTOMERS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| CustomerID | INT | no | PK |
| UserID | INT | no | FK → USER_ACCOUNTS.UserID, UNIQUE |
| FullName | VARCHAR(150) | no |  |
| PhoneNumber | VARCHAR(30) | yes |  |
| Address | VARCHAR(255) | yes |  |
| CreatedAt | DATETIME | no |  |
| UpdatedAt | DATETIME | no |  |

### EMPLOYEES

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| EmployeeID | INT | no | PK |
| UserID | INT | no | FK → USER_ACCOUNTS.UserID, UNIQUE |
| FullName | VARCHAR(150) | no |  |
| PhoneNumber | VARCHAR(30) | yes |  |
| JobTitle | VARCHAR(80) | yes |  |
| IsActive | BOOLEAN | no |  |
| HiredAt | DATE | yes |  |
| DeactivatedAt | DATETIME | yes |  |
| CreatedAt | DATETIME | no |  |
| UpdatedAt | DATETIME | no |  |

### PASSWORD_RESET_TOKENS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| TokenID | INT | no | PK |
| UserID | INT | no | FK → USER_ACCOUNTS.UserID |
| TokenHash | CHAR(64) | no | UNIQUE |
| CreatedAt | DATETIME | no |  |
| ExpiresAt | DATETIME | no |  |
| UsedAt | DATETIME | yes |  |

### EMAIL_VERIFICATION_TOKENS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| VerificationID | INT | no | PK |
| UserID | INT | no | FK → USER_ACCOUNTS.UserID |
| TokenHash | CHAR(64) | no | UNIQUE |
| CreatedAt | DATETIME | no |  |
| ExpiresAt | DATETIME | no |  |
| VerifiedAt | DATETIME | yes |  |

### EMPLOYEE_ACCOUNT_REQUESTS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| EmployeeAccountRequestID | INT | no | PK |
| RequestedByUserID | INT | no | FK → USER_ACCOUNTS.UserID |
| ProcessedByUserID | INT | yes | FK → USER_ACCOUNTS.UserID |
| CreatedEmployeeID | INT | yes | FK → EMPLOYEES.EmployeeID, UNIQUE |
| FullName | VARCHAR(150) | no |  |
| Email | VARCHAR(255) | no |  |
| PhoneNumber | VARCHAR(30) | yes |  |
| RequestStatus | VARCHAR(20) | no |  |
| RequestNote | VARCHAR(500) | yes |  |
| AdminNote | VARCHAR(500) | yes |  |
| RequestedAt | DATETIME | no |  |
| ProcessedAt | DATETIME | yes |  |

### SYSTEM_CONFIGURATIONS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| ConfigID | INT | no | PK |
| ConfigKey | VARCHAR(100) | no | UNIQUE |
| ConfigValue | VARCHAR(1000) | no |  |
| Description | VARCHAR(255) | yes |  |
| UpdatedByUserID | INT | yes | FK → USER_ACCOUNTS.UserID |
| UpdatedAt | DATETIME | no |  |

### SERVICE_CATEGORIES

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| CategoryID | INT | no | PK |
| CategoryName | VARCHAR(100) | no | UNIQUE |
| Description | VARCHAR(500) | yes |  |
| IsActive | BOOLEAN | no |  |

### SERVICES

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| ServiceID | INT | no | PK |
| CategoryID | INT | no | FK → SERVICE_CATEGORIES.CategoryID |
| ServiceName | VARCHAR(150) | no |  |
| Description | TEXT | yes |  |
| BasePrice | DECIMAL(10,2) | no |  |
| PricingType | VARCHAR(20) | no |  |
| IsActive | BOOLEAN | no |  |
| CreatedAt | DATETIME | no |  |
| UpdatedAt | DATETIME | no |  |

### BOOKINGS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| BookingID | INT | no | PK |
| CustomerID | INT | no | FK → CUSTOMERS.CustomerID |
| ServiceID | INT | yes | FK → SERVICES.ServiceID |
| BookingType | VARCHAR(10) | no |  |
| CustomRequestDescription | TEXT | yes |  |
| EventType | VARCHAR(100) | no |  |
| EventDate | DATE | no |  |
| PreferredStartTime | TIME | no |  |
| PreferredEndTime | TIME | no |  |
| EventLocation | VARCHAR(255) | no |  |
| ParticipantCount | INT | yes |  |
| CustomerInstructions | TEXT | yes |  |
| ServiceNameSnapshot | VARCHAR(150) | yes |  |
| ServiceDescriptionSnapshot | TEXT | yes |  |
| ServicePriceSnapshot | DECIMAL(10,2) | yes |  |
| QuotedPrice | DECIMAL(10,2) | yes |  |
| BookingStatus | VARCHAR(30) | no |  |
| PaymentDeadline | DATETIME | yes |  |
| CreatedAt | DATETIME | no |  |
| UpdatedAt | DATETIME | no |  |

### BOOKING_SCHEDULE_HISTORY

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| ScheduleHistoryID | INT | no | PK |
| BookingID | INT | no | FK → BOOKINGS.BookingID |
| ProposedByUserID | INT | no | FK → USER_ACCOUNTS.UserID |
| PreviousEventDate | DATE | no |  |
| PreviousStartTime | TIME | no |  |
| PreviousEndTime | TIME | no |  |
| ProposedEventDate | DATE | no |  |
| ProposedStartTime | TIME | no |  |
| ProposedEndTime | TIME | no |  |
| ProposalStatus | VARCHAR(20) | no |  |
| ResponseAt | DATETIME | yes |  |
| CreatedAt | DATETIME | no |  |

### BOOKING_STATUS_HISTORY

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| BookingStatusHistoryID | INT | no | PK |
| BookingID | INT | no | FK → BOOKINGS.BookingID |
| ChangedByUserID | INT | yes | FK → USER_ACCOUNTS.UserID |
| PreviousStatus | VARCHAR(30) | yes |  |
| NewStatus | VARCHAR(30) | no |  |
| Reason | VARCHAR(500) | yes |  |
| ChangedAt | DATETIME | no |  |

### QUOTATIONS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| QuotationID | INT | no | PK |
| BookingID | INT | no | FK → BOOKINGS.BookingID |
| PreparedByUserID | INT | no | FK → USER_ACCOUNTS.UserID |
| QuotationNumber | VARCHAR(30) | no | UNIQUE |
| VersionNumber | INT | no |  |
| TotalAmount | DECIMAL(10,2) | no |  |
| QuotationStatus | VARCHAR(20) | no |  |
| ValidUntil | DATETIME | yes |  |
| CustomerResponseAt | DATETIME | yes |  |
| CreatedAt | DATETIME | no |  |
| AcceptedBookingID | INT | yes | UNIQUE, computed: case when QuotationStatus = 'ACCEPTED' then BookingID else NULL end |

Composite UNIQUE: (BookingID, VersionNumber)

### QUOTATION_ITEMS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| QuotationItemID | INT | no | PK |
| QuotationID | INT | no | FK → QUOTATIONS.QuotationID |
| ItemDescription | VARCHAR(255) | no |  |
| Quantity | INT | no |  |
| UnitPrice | DECIMAL(10,2) | no |  |
| Subtotal | DECIMAL(12,2) | yes | computed: Quantity * UnitPrice |

### SERVICE_TRANSACTIONS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| TransactionID | INT | no | PK |
| BookingID | INT | no | FK → BOOKINGS.BookingID, UNIQUE |
| EmployeeID | INT | yes | FK → EMPLOYEES.EmployeeID |
| TransactionStatus | VARCHAR(30) | no |  |
| AgreedPrice | DECIMAL(10,2) | no |  |
| DepositRequired | DECIMAL(10,2) | no |  |
| DepositDeadline | DATETIME | yes |  |
| WorkStartedAt | DATETIME | yes |  |
| CompletedAt | DATETIME | yes |  |
| CreatedAt | DATETIME | no |  |
| UpdatedAt | DATETIME | no |  |

### TRANSACTION_CLAIM_HISTORY

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| ClaimID | INT | no | PK |
| TransactionID | INT | no | FK → SERVICE_TRANSACTIONS.TransactionID |
| EmployeeID | INT | no | FK → EMPLOYEES.EmployeeID |
| ActionByUserID | INT | no | FK → USER_ACCOUNTS.UserID |
| ActionType | VARCHAR(20) | no |  |
| Reason | VARCHAR(500) | yes |  |
| ActionAt | DATETIME | no |  |

### SERVICE_STATUS_HISTORY

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| StatusHistoryID | INT | no | PK |
| TransactionID | INT | no | FK → SERVICE_TRANSACTIONS.TransactionID |
| UpdatedByUserID | INT | yes | FK → USER_ACCOUNTS.UserID |
| PreviousStatus | VARCHAR(30) | yes |  |
| NewStatus | VARCHAR(30) | no |  |
| Reason | VARCHAR(500) | yes |  |
| UpdatedAt | DATETIME | no |  |

### CANCELLATION_REQUESTS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| CancellationRequestID | INT | no | PK |
| TransactionID | INT | no | FK → SERVICE_TRANSACTIONS.TransactionID |
| CustomerID | INT | no | FK → CUSTOMERS.CustomerID |
| ReviewedByUserID | INT | yes | FK → USER_ACCOUNTS.UserID |
| RequestReason | VARCHAR(1000) | no |  |
| ReviewReason | VARCHAR(1000) | yes |  |
| RequestStatus | VARCHAR(20) | no |  |
| RequestedAt | DATETIME | no |  |
| ReviewedAt | DATETIME | yes |  |

### INVOICES

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| InvoiceID | INT | no | PK |
| TransactionID | INT | no | FK → SERVICE_TRANSACTIONS.TransactionID, UNIQUE |
| InvoiceNumber | VARCHAR(30) | no | UNIQUE |
| TotalAmount | DECIMAL(10,2) | no |  |
| RequiredDepositAmount | DECIMAL(10,2) | no |  |
| AmountPaid | DECIMAL(10,2) | no |  |
| BalanceDue | DECIMAL(10,2) | yes | computed: TotalAmount - AmountPaid |
| InvoiceStatus | VARCHAR(20) | no |  |
| IssuedAt | DATETIME | no |  |
| DueAt | DATETIME | yes |  |

### INVOICE_ITEMS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| InvoiceItemID | INT | no | PK |
| InvoiceID | INT | no | FK → INVOICES.InvoiceID |
| ItemDescription | VARCHAR(255) | no |  |
| Quantity | INT | no |  |
| UnitPrice | DECIMAL(10,2) | no |  |
| Subtotal | DECIMAL(12,2) | yes | computed: Quantity * UnitPrice |

### PAYMENT_TICKETS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| PaymentTicketID | INT | no | PK |
| InvoiceID | INT | no | FK → INVOICES.InvoiceID |
| CustomerID | INT | no | FK → CUSTOMERS.CustomerID |
| AcceptedByEmployeeID | INT | yes | FK → EMPLOYEES.EmployeeID |
| ResolvedByEmployeeID | INT | yes | FK → EMPLOYEES.EmployeeID |
| Amount | DECIMAL(10,2) | no |  |
| TicketStatus | VARCHAR(20) | no |  |
| CustomerNote | VARCHAR(1000) | yes |  |
| CreatedAt | DATETIME | no |  |
| AcceptedAt | DATETIME | yes |  |
| ResolvedAt | DATETIME | yes |  |

### PAYMENTS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| PaymentID | INT | no | PK |
| InvoiceID | INT | no | FK → INVOICES.InvoiceID |
| PaymentTicketID | INT | yes | FK → PAYMENT_TICKETS.PaymentTicketID, UNIQUE |
| PaymentReference | VARCHAR(100) | yes | UNIQUE |
| ProviderCheckoutID | VARCHAR(100) | yes | UNIQUE |
| PaymentMethod | VARCHAR(20) | no |  |
| PaymentAmount | DECIMAL(10,2) | no |  |
| PaymentStatus | VARCHAR(20) | no |  |
| CreatedAt | DATETIME | no |  |
| PaidAt | DATETIME | yes |  |
| VerifiedAt | DATETIME | yes |  |

### REFUND_TICKETS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| RefundTicketID | INT | no | PK |
| TransactionID | INT | no | FK → SERVICE_TRANSACTIONS.TransactionID |
| PaymentID | INT | no | FK → PAYMENTS.PaymentID |
| CustomerID | INT | no | FK → CUSTOMERS.CustomerID |
| ReviewedByUserID | INT | yes | FK → USER_ACCOUNTS.UserID |
| RequestReason | VARCHAR(1000) | no |  |
| ReviewReason | VARCHAR(1000) | yes |  |
| RequestedAmount | DECIMAL(10,2) | no |  |
| TicketStatus | VARCHAR(20) | no |  |
| RequestedAt | DATETIME | no |  |
| ReviewedAt | DATETIME | yes |  |

### REFUNDS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| RefundID | INT | no | PK |
| RefundTicketID | INT | no | FK → REFUND_TICKETS.RefundTicketID, UNIQUE |
| ProcessedByUserID | INT | yes | FK → USER_ACCOUNTS.UserID |
| RefundMethod | VARCHAR(20) | no |  |
| RefundAmount | DECIMAL(10,2) | no |  |
| RefundReference | VARCHAR(100) | yes | UNIQUE |
| RefundStatus | VARCHAR(20) | no |  |
| CreatedAt | DATETIME | no |  |
| ProcessedAt | DATETIME | yes |  |

### DELIVERIES

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| DeliveryID | INT | no | PK |
| TransactionID | INT | no | FK → SERVICE_TRANSACTIONS.TransactionID |
| SubmittedByUserID | INT | no | FK → USER_ACCOUNTS.UserID |
| ManagedByUserID | INT | yes | FK → USER_ACCOUNTS.UserID |
| DeliveryURL | VARCHAR(1000) | yes |  |
| StorageKey | VARCHAR(500) | yes |  |
| DeliveryStatus | VARCHAR(20) | no |  |
| IsPaymentOverride | BOOLEAN | no |  |
| OverrideReason | VARCHAR(500) | yes |  |
| SubmittedAt | DATETIME | no |  |
| ReleasedAt | DATETIME | yes |  |
| AcknowledgedAt | DATETIME | yes |  |

### SUPPORT_TICKETS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| SupportTicketID | INT | no | PK |
| TransactionID | INT | yes | FK → SERVICE_TRANSACTIONS.TransactionID |
| CustomerID | INT | no | FK → CUSTOMERS.CustomerID |
| AssignedToUserID | INT | yes | FK → USER_ACCOUNTS.UserID |
| Subject | VARCHAR(200) | no |  |
| Description | TEXT | no |  |
| TicketStatus | VARCHAR(20) | no |  |
| CreatedAt | DATETIME | no |  |
| ResolvedAt | DATETIME | yes |  |

### SUPPORT_TICKET_MESSAGES

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| MessageID | INT | no | PK |
| SupportTicketID | INT | no | FK → SUPPORT_TICKETS.SupportTicketID |
| SenderUserID | INT | no | FK → USER_ACCOUNTS.UserID |
| MessageContent | TEXT | no |  |
| SentAt | DATETIME | no |  |

### CUSTOMER_FEEDBACK

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| FeedbackID | INT | no | PK |
| TransactionID | INT | no | FK → SERVICE_TRANSACTIONS.TransactionID, UNIQUE |
| CustomerID | INT | no | FK → CUSTOMERS.CustomerID |
| Rating | TINYINT | no |  |
| Comment | TEXT | yes |  |
| SubmittedAt | DATETIME | no |  |

### NOTIFICATIONS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| NotificationID | INT | no | PK |
| UserID | INT | no | FK → USER_ACCOUNTS.UserID |
| Title | VARCHAR(200) | no |  |
| Message | VARCHAR(1000) | no |  |
| NotificationType | VARCHAR(40) | no |  |
| IsRead | BOOLEAN | no |  |
| CreatedAt | DATETIME | no |  |
| ReadAt | DATETIME | yes |  |

### AUDIT_LOGS

| Column | Type | Null | Key / constraint |
|---|---|---|---|
| LogID | BIGINT | no | PK |
| UserID | INT | yes | FK → USER_ACCOUNTS.UserID |
| EntityName | VARCHAR(60) | no |  |
| RecordID | INT | yes |  |
| ActionType | VARCHAR(40) | no |  |
| OldValues | JSON | yes |  |
| NewValues | JSON | yes |  |
| Reason | VARCHAR(500) | yes |  |
| CreatedAt | DATETIME | no |  |
