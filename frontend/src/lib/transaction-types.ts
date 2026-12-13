export interface Transaction {
  TransactionID: number;
  BookingID: number;
  EmployeeID: number | null;
  EmployeeName: string | null;
  TransactionStatus: string;
  AgreedPrice: string;
  DepositRequired: string;
  DepositDeadline: string | null;
  WorkStartedAt: string | null;
  CompletedAt: string | null;
  CreatedAt: string;
  CustomerID: number;
  CustomerName: string;
  ServiceNameSnapshot: string | null;
  EventType: string;
  EventDate: string;
  PreferredStartTime: string;
  PreferredEndTime: string;
  EventLocation: string;
  BookingStatus: string;
  InvoiceID: number;
  InvoiceNumber: string;
  InvoiceStatus: string;
  TotalAmount: string;
  AmountPaid: string;
  BalanceDue: string;
}

export interface Invoice {
  InvoiceID: number;
  InvoiceNumber: string;
  TotalAmount: string;
  RequiredDepositAmount: string;
  AmountPaid: string;
  BalanceDue: string;
  InvoiceStatus: string;
  IssuedAt: string;
  DueAt: string | null;
}

export interface InvoiceItem {
  InvoiceItemID: number;
  ItemDescription: string;
  Quantity: number;
  UnitPrice: string;
  Subtotal: string;
}

export interface Payment {
  PaymentID: number;
  PaymentReference: string | null;
  PaymentMethod: string;
  PaymentAmount: string;
  PaymentStatus: string;
  CreatedAt: string;
  PaidAt: string | null;
}

export interface PaymentTicket {
  PaymentTicketID: number;
  InvoiceID: number;
  InvoiceNumber: string;
  CustomerName: string;
  AcceptedByName: string | null;
  Amount: string;
  TicketStatus: string;
  CustomerNote: string | null;
  CreatedAt: string;
  AcceptedAt: string | null;
  ResolvedAt: string | null;
  BalanceDue: string;
}

export interface InvoiceDetail {
  invoice: Invoice;
  transaction: Transaction;
  items: InvoiceItem[];
  payments: Payment[];
  tickets: PaymentTicket[];
}

export interface PaymentStatus {
  PaymentID: number;
  InvoiceID: number;
  PaymentStatus: string;
  PaymentAmount: string;
  PaymentMethod: string;
}

export interface ServiceHistory {
  StatusHistoryID: number;
  UpdatedByEmail: string | null;
  PreviousStatus: string | null;
  NewStatus: string;
  Reason: string | null;
  UpdatedAt: string;
}

export interface TransactionDetail {
  transaction: Transaction;
  statusHistory: ServiceHistory[];
}
